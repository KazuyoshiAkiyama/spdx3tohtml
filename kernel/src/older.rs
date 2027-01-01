//! The column of the changes since the older document.

use crate::argument::Argument;
use crate::cells::TextKind;
use crate::columns::Row;
use crate::difference::{Change, Kind};
use crate::tabs::*;
use crate::view::View;
use std::rc::Rc;

impl View {
    pub fn change_counts(&mut self, tabs: &Tabs, tab: u8, scope: u32) -> [u32; 3] {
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
    pub fn changed_rows(&mut self, tabs: &Tabs, tab: u8) -> Option<[Vec<u32>; 3]> {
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

    pub fn set_changes(&mut self, tab: u8, mut texts: Argument) {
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
