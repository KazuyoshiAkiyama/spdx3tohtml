//! What the tables show of the older document: a row for each element, relationship and finding that is gone, after the rows of the shown one, and the column of the changes.

use crate::argument::Argument;
use crate::cells::{Given, TextKind};
use crate::columns::{NO_NODE, Reads, Row};
use crate::difference::{Change, Changes, Difference, Kind};
use crate::state::{Made, State, with, words_of};
use crate::tabs::*;
use crate::view::{Properties, View};
use std::rc::Rc;

pub struct Older {
    pub tabs: Rc<Tabs>,
    /// Its own cells. It has rows for the whole document.
    pub view: View,
    pub difference: Rc<Difference>,
    /// How many rows are gone, by tab.
    pub counts: [u32; TAB_COUNT],
}

impl Changes {
    /// Of rows in the order of `rows_of`.
    fn of_rows(&self, tab: u8, rows: &[Row]) -> Vec<Option<Change>> {
        let mut known = self.rows.iter().peekable();
        let change_of = |row: &Row| match tab {
            RELATIONSHIPS => {
                let place = (row.node, row.at);
                while known
                    .next_if(|known| (known.node, known.at) < place)
                    .is_some()
                {}
                let found = known.peek().filter(|known| (known.node, known.at) == place);
                found.map(|known| known.change)
            }
            VULNERABILITIES => self.findings.get(row.at[0] as usize).copied().flatten(),
            _ => self.elements.get(row.node as usize).copied().flatten(),
        };
        rows.iter().map(change_of).collect()
    }
}

impl Older {
    pub fn new(difference: Rc<Difference>, given: Rc<Given>, properties: &Properties) -> Older {
        let tabs = difference.matching.old.source.tabs.clone();
        let Changes {
            elements,
            rows,
            findings,
        } = &difference.before;
        let mut counts = [0; TAB_COUNT];
        for (node, _) in (0..).zip(elements).filter(|(_, change)| change.is_some()) {
            counts[tabs.kind(node).tab as usize] += 1;
        }
        counts[RELATIONSHIPS as usize] = rows.len() as u32;
        counts[VULNERABILITIES as usize] = findings.iter().flatten().count() as u32;
        let mut view = View::new(&tabs.document, given, properties);
        view.add_column(Reads::Change);
        Older {
            view,
            tabs,
            counts,
            difference,
        }
    }

    /// Adds the rows that are gone, each with its place in the tab of the older document. Gives the changes of all rows.
    pub fn add_rows(&mut self, tab: u8, rows: &mut Vec<Row>) -> Vec<Option<Change>> {
        let Difference { before, after, .. } = &*self.difference;
        let mut changes = after.of_rows(tab, rows);
        let there = self.view.rows_in(&self.tabs, tab);
        for (at, gone) in (0..).zip(before.of_rows(tab, there)) {
            if gone.is_some() {
                rows.push(Row {
                    node: NO_NODE,
                    at: [at, 0],
                });
                changes.push(gone);
            }
        }
        changes
    }

    /// Whether each of the rows of `add_rows` is in the scope of a node of the shown document. None is if the older document does not have the node.
    pub fn in_scope(&mut self, tab: u8, scope: u32, gone: &[Row]) -> Vec<bool> {
        let partners = &self.difference.matching.partners;
        let Some(scope) = partners.iter().position(|&partner| partner == Some(scope)) else {
            return vec![false; gone.len()];
        };
        let within = self.view.in_scope(&self.tabs, tab, scope as u32);
        let is_in = |row: &Row| within.binary_search(&row.at[0]).is_ok();
        gone.iter().map(is_in).collect()
    }
}

impl State {
    /// The tabs and the view of the older document with 1, and of the shown one with 0.
    pub fn viewed(&mut self, is_older: u32) -> (&Tabs, &mut View) {
        let Made { tabs, view, .. } = self.made();
        match is_older {
            1 => {
                let older = view.older.as_mut().expect("the documents are compared");
                (&older.tabs, &mut older.view)
            }
            _ => (tabs, view),
        }
    }
}

/// Ends the comparison: from now on the tables show it. The input is the number of the findings of the shown document, the code of the change of each, and for each finding of the older one 1 if it is gone.
#[unsafe(no_mangle)]
extern "C" fn show_changes() {
    with(|state| {
        let words = words_of(&state.input);
        let (after, before) = words[1..].split_at(words[0] as usize);
        let difference = state.noted();
        difference.after.findings = after
            .iter()
            .map(|&code| Some(Change::from_code(code)))
            .collect();
        let gone = |&is_gone: &u32| (is_gone == 1).then_some(Change::new(Kind::Removed));
        difference.before.findings = before.iter().map(gone).collect();
        state.renew_view(true);
    })
}

/// The code of the change of an element of the shown document, or with the places of two ends of a row of a relationship. u32::MAX if it has none.
#[unsafe(no_mangle)]
extern "C" fn change_of(node: u32, from: u32, to: u32) -> u32 {
    with(|state| {
        let after = &state.difference().after;
        let found = if from == u32::MAX {
            after.elements.get(node as usize).copied().flatten()
        } else {
            let rows = &after.rows;
            let place = rows.binary_search_by_key(&(node, [from, to]), |row| (row.node, row.at));
            place.ok().map(|at| rows[at].change)
        };
        found.map_or(u32::MAX, Change::code)
    })
}

/// The node of the shown document that is the partner of one of the older one, or u32::MAX.
#[unsafe(no_mangle)]
extern "C" fn partner(node: u32) -> u32 {
    with(|state| state.difference().matching.partners[node as usize].unwrap_or(u32::MAX))
}

/// The number of added, removed and changed rows of a tab in a scope, as `View::in_scope`.
#[unsafe(no_mangle)]
extern "C" fn change_counts(tab: u8, scope: u32) {
    with(|state| {
        let (tabs, view) = state.viewed(0);
        let counts = view.change_counts(tabs, tab, scope);
        state.answer([counts.to_vec()], []);
    })
}

/// 1 if JS has to put the changes of a tab in words. Then the answer is the changed rows, as the node and the two lists of `Row::at`.
#[unsafe(no_mangle)]
extern "C" fn read_changes(tab: u8) -> u32 {
    with(|state| {
        let (tabs, view) = state.viewed(0);
        let rows = view.changed_rows(tabs, tab);
        let is_left = rows.is_some();
        state.answer(rows.unwrap_or_default(), []);
        is_left as u32
    })
}

/// The input is the shown text and the counted text of a change with each code, up to the first one that is empty, and then of each row of `read_changes`.
#[unsafe(no_mangle)]
extern "C" fn set_changes(tab: u8) {
    with(|state| {
        let input = std::mem::take(&mut state.input);
        let (_, view) = state.viewed(0);
        view.set_changes(tab, Argument(&input));
    })
}

impl View {
    fn change_counts(&mut self, tabs: &Tabs, tab: u8, scope: u32) -> [u32; 3] {
        let rows = self.in_scope(tabs, tab, scope);
        let changes = &self.sheet(tabs, tab).changes;
        let mut counts = [0; 3];
        for change in rows.iter().filter_map(|&row| changes[row as usize]) {
            if change.kind != Kind::Same {
                counts[change.kind as usize] += 1;
            }
        }
        counts
    }

    /// None if the column is made.
    fn changed_rows(&mut self, tabs: &Tabs, tab: u8) -> Option<[Vec<u32>; 3]> {
        let sheet = self.sheet(tabs, tab);
        let column = sheet.columns.last().expect("it is the last one");
        if column.cells.is_some() {
            return None;
        }
        let rows = sheet.rows.iter().zip(&sheet.changes);
        let changed = rows.filter(|(_, change)| change.is_some_and(|of| of.kind == Kind::Changed));
        let rows: Vec<Row> = changed.map(|(&row, _)| row).collect();
        Some([
            rows.iter().map(|row| row.node).collect(),
            rows.iter().map(|row| row.at[0]).collect(),
            rows.iter().map(|row| row.at[1]).collect(),
        ])
    }

    fn set_changes(&mut self, tab: u8, mut texts: Argument) {
        let sheet = self.sheets[tab as usize].as_mut().expect("it is made");
        let given = Rc::make_mut(&mut self.cells.given);
        let mut next = |texts: &mut Argument| {
            let (shown, counted) = (texts.text(), texts.text());
            (!shown.is_empty()).then(|| given.add_text(shown, counted.len(), TextKind::Text))
        };
        let of_codes: Vec<_> = std::iter::from_fn(|| next(&mut texts)).collect();
        let cells = sheet.changes.iter().map(|change| match change {
            Some(Change {
                kind: Kind::Changed,
                ..
            }) => next(&mut texts),
            Some(change) => Some(of_codes[change.code() as usize]),
            None => None,
        });
        let cells = cells.map(Option::unwrap_or_default).collect();
        let column = sheet.columns.last_mut().expect("it is the last one");
        column.cells = Some(cells);
    }
}
