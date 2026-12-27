//! The rows that a tab shows: scope, type, search of the document, order, search of the table, filters, as tabRows of src/model/tables.ts and viewRows of src/model/table-view.ts.

use crate::argument::Argument;
use crate::cells::{Batch, Cell, Cells, Given, Needle, TextKind, string};
use crate::collate::{Item, Weights, in_ascii, ranks};
use crate::columns::{NO_NODE, Reads, Row, TABS, rows_of};
use crate::packages::Seen;
use crate::state::{Made, Seeded, weights_of, with, words_of};
use crate::tabs::*;
use spdx3_rs::{Document, Object};
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::rc::Rc;

/// The column of a question without an order.
const NO_COLUMN: u32 = u32::MAX;
/// The rank of a cell without a text, which stands last in both directions.
const BLANK: u32 = u32::MAX;

/// The properties that the table shows in columns of their own by tab, and whether each holds references.
pub type Properties = Rc<[Vec<(String, bool)>; TAB_COUNT]>;

struct Sheet {
    rows: Vec<Row>,
    columns: Vec<Column>,
    /// The last package that the tab was limited to, and its rows.
    scoped: Option<(u32, Vec<u32>)>,
}

/// Made at the first search, sort or filter that needs it.
#[derive(Default)]
struct Column {
    cells: Option<Vec<Cell>>,
    ranks: Option<Vec<u32>>,
}

/// What is shown of one state of the document. Rows have numbers in document order.
pub struct View {
    cells: Cells,
    /// The columns of TABS and then those of `Properties`.
    columns: [Vec<Reads>; TAB_COUNT],
    sheets: [Option<Sheet>; TAB_COUNT],
    /// The question that the fields below answer.
    asked: Vec<u8>,
    tab: u8,
    /// Rows after the search of the table and before the filters.
    searched: Vec<u32>,
    shown: Vec<u32>,
    /// Whether each filter lets a row through, by column.
    filters: Vec<(usize, Vec<bool>)>,
    /// A column whose texts JS ranks: pairs of the place of a text and a row.
    waiting: Vec<(u32, u32)>,
}

impl Row {
    fn object(self, tabs: &Tabs) -> Option<Object<'_>> {
        (self.node != NO_NODE).then(|| tabs.node(self.node).object())
    }
}

impl View {
    pub fn new(document: &Document, given: Rc<Given>, properties: &Properties) -> View {
        View {
            cells: Cells::new(given),
            columns: std::array::from_fn(|tab| {
                let shown = properties[tab].iter().map(|(name, has_references)| {
                    Reads::Property(document.key(name), *has_references)
                });
                TABS[tab]
                    .iter()
                    .map(|&(_, reads)| reads)
                    .chain(shown)
                    .collect()
            }),
            sheets: Default::default(),
            asked: Vec::new(),
            tab: 0,
            searched: Vec::new(),
            shown: Vec::new(),
            filters: Vec::new(),
            waiting: Vec::new(),
        }
    }

    fn open(&self) -> &Sheet {
        self.sheets[self.tab as usize]
            .as_ref()
            .expect("a question opened the tab")
    }

    fn sheet(&mut self, tabs: &Tabs, tab: u8) -> &mut Sheet {
        let columns = &self.columns[tab as usize];
        self.sheets[tab as usize].get_or_insert_with(|| Sheet {
            rows: rows_of(tabs, tab, &self.cells.given),
            columns: columns.iter().map(|_| Column::default()).collect(),
            scoped: None,
        })
    }

    /// The rows of a tab in the scope of a package: only its contents limit them, and only in three tabs. A graph has its dependencies and neighbors too: `Tabs::scope_members`.
    pub fn in_scope(&mut self, tabs: &Tabs, tab: u8, scope: u32) -> Vec<u32> {
        let sheet = self.sheet(tabs, tab);
        let count = sheet.rows.len() as u32;
        if ![VULNERABILITIES, FILES, RELATIONSHIPS].contains(&tab)
            || scope == NO_NODE
            || tabs.kind(scope).tab != PACKAGES
        {
            return (0..count).collect();
        }
        if let Some((_, rows)) = sheet.scoped.as_ref().filter(|(of, _)| *of == scope) {
            return rows.clone();
        }
        let mut within = vec![false; tabs.node_end()];
        within[scope as usize] = true;
        tabs.contents(scope, &mut Seen::new(tabs))
            .into_iter()
            .for_each(|node| within[node as usize] = true);
        let is_in = |node: u32| within.get(node as usize) == Some(&true);
        let View { cells, sheets, .. } = self;
        let rows = &sheets[tab as usize].as_ref().expect("it is made").rows;
        let passes = |&row: &u32| {
            let Row { node, at } = rows[row as usize];
            match tab {
                FILES => is_in(node),
                VULNERABILITIES => is_in(cells.given.findings[at[0] as usize][1]),
                _ => [0, 1].into_iter().any(|side| {
                    let end = cells.end_of(tabs, node, side, at[side]);
                    matches!(end, Some(End::Node(node)) if is_in(node))
                }),
            }
        };
        let found: Vec<u32> = (0..count).filter(passes).collect();
        self.sheet(tabs, tab).scoped = Some((scope, found.clone()));
        found
    }

    /// Makes the column of a property. JS has to put the values in words that are no text and no reference: the answer is their rows and their JSON.
    pub fn read_property(&mut self, tabs: &Tabs, tab: u8, column: usize) -> (Vec<u32>, String) {
        let Reads::Property(key, _) = self.columns[tab as usize][column] else {
            unreachable!("only the column of a property is read");
        };
        if self.sheet(tabs, tab).columns[column].cells.is_some() {
            return Default::default();
        }
        self.make_columns(tabs, tab, [column]);
        let sheet = self.sheet(tabs, tab);
        let cells = sheet.columns[column].cells.iter().flatten();
        let unread: Vec<u32> = (0..)
            .zip(cells)
            .filter(|&(_, &cell)| cell == Cell::Unread)
            .map(|(row, _)| row)
            .collect();
        let values: Vec<String> = unread
            .iter()
            .filter_map(|&row| {
                let object = sheet.rows[row as usize].object(tabs)?;
                Some(object.value(key?)?.to_string())
            })
            .collect();
        (unread, format!("[{}]", values.join(",")))
    }

    /// Takes the texts of the rows of `read_property`.
    pub fn set_property(&mut self, tab: u8, column: usize, mut texts: Argument) {
        let sheet = self.sheets[tab as usize].as_mut().expect("it is made");
        let cells = sheet.columns[column].cells.as_mut().expect("it is made");
        let given = Rc::make_mut(&mut self.cells.given);
        while !texts.is_empty() {
            let (row, kind, text) = (texts.word(), texts.word(), texts.text());
            cells[row as usize] = given.add_text(text, text.len(), kind.into());
        }
    }

    /// Makes the cells of the columns that have none. Row by row, so that the object of each row is looked up once.
    fn make_columns(&mut self, tabs: &Tabs, tab: u8, columns: impl IntoIterator<Item = usize>) {
        let sheet = self.sheet(tabs, tab);
        let missing: Vec<usize> = columns
            .into_iter()
            .filter(|&column| sheet.columns[column].cells.is_none())
            .collect();
        if missing.is_empty() {
            return;
        }
        let rows = std::mem::take(&mut sheet.rows);
        let mut made = vec![Vec::with_capacity(rows.len()); missing.len()];
        let mut seen = Seen::new(tabs);
        let mut last = None;
        for &row in &rows {
            let object = row.object(tabs);
            for (made, &column) in made.iter_mut().zip(&missing) {
                let reads = self.columns[tab as usize][column];
                made.push(match made.last() {
                    // A relationship can name thousands of elements, and has a row for each.
                    Some(&same) if last == Some(row.node) && reads.is_property() => same,
                    _ => self.cells.cell(
                        tabs,
                        [tab as u32, column as u32],
                        reads,
                        row,
                        object,
                        &mut seen,
                    ),
                });
            }
            last = Some(row.node);
        }
        let sheet = self.sheet(tabs, tab);
        sheet.rows = rows;
        missing
            .into_iter()
            .zip(made)
            .for_each(|(column, made)| sheet.columns[column].cells = Some(made));
    }

    /// Sets the rows whose cell passes the test. Each list and each node is tested once.
    fn test(
        &mut self,
        tabs: &Tabs,
        column: usize,
        found: &mut [bool],
        test: impl Fn(&Cells, Cell) -> bool,
    ) {
        self.make_columns(tabs, self.tab, [column]);
        let cells = self.open().columns[column].cells.iter().flatten();
        let lists = self.cells.list_count();
        let mut known = vec![None; lists + tabs.node_end()];
        for (found, &cell) in found.iter_mut().zip(cells).filter(|(found, _)| !**found) {
            let mut other = None;
            let known = match cell {
                Cell::List(list) => &mut known[list as usize],
                Cell::Node(node) => &mut known[lists + node as usize],
                _ => &mut other,
            };
            *found = *known.get_or_insert_with(|| test(&self.cells, cell));
        }
    }

    /// The rows with a cell that holds the needle, or with `whole_nodes` also those whose node has it anywhere.
    /// Cells of the node's own strings are made only for the rows whose node has it.
    fn search(&mut self, tabs: &Tabs, needle: &Needle, whole_nodes: bool) -> Vec<bool> {
        let mut is_hit = vec![false; tabs.node_end()];
        let hits = needle
            .hits
            .nodes(&tabs.document)
            .expect("the document has not changed");
        hits.for_each(|node| is_hit[u32::from(node.at()) as usize] = true);
        let hit: Vec<bool> = self
            .open()
            .rows
            .iter()
            .map(|row| is_hit.get(row.node as usize) == Some(&true))
            .collect();
        let columns = &self.columns[self.tab as usize];
        let (own, others): (Vec<usize>, Vec<usize>) =
            (0..columns.len()).partition(|&column| columns[column].is_own(tabs, needle.text));
        let mut found = if whole_nodes {
            hit.clone()
        } else {
            vec![false; hit.len()]
        };
        if !found.contains(&false) {
            return found;
        }
        self.make_columns(tabs, self.tab, others.iter().copied());
        for column in others {
            self.test(tabs, column, &mut found, |cells, cell| {
                cells.holds(tabs, cell, needle)
            });
        }
        let mut seen = Seen::new(tabs);
        for at in 0..hit.len() {
            if hit[at] && !found[at] {
                let row = self.open().rows[at];
                let object = row.object(tabs);
                found[at] = own.iter().any(|&column| {
                    let reads = self.columns[self.tab as usize][column];
                    let cell = self.cells.cell(
                        tabs,
                        [self.tab as u32, column as u32],
                        reads,
                        row,
                        object,
                        &mut seen,
                    );
                    self.cells.holds(tabs, cell, needle)
                });
            }
        }
        found
    }

    /// The question: tab, node of the scope or NO_NODE, type or nothing, column of the order or NO_COLUMN, 1 for descending, search of the document, search of the table, and for each filter its column, its text, and the number of its values or NO_VALUES before them.
    /// Texts to search are trimmed and in lower case. The rank of the column and the columns of properties that it reads must be there.
    /// The answer is the number of rows. The one to the last question is kept.
    pub fn ask(&mut self, tabs: &Tabs, asked: Vec<u8>) -> u32 {
        const NO_VALUES: u32 = u32::MAX;
        if asked == self.asked {
            return self.shown.len() as u32;
        }
        let mut question = Argument(&asked);
        let (tab, scope, class) = (question.word() as u8, question.word(), question.text());
        let (order, descending) = (question.word(), question.word() == 1);
        let (query, within) = (question.text(), question.text());
        self.tab = tab;
        let mut kept = self.in_scope(tabs, tab, scope);
        let rows = self.open().rows.len();
        if !class.is_empty() {
            kept.retain(|&row| {
                let node = self.open().rows[row as usize].node;
                node != NO_NODE && tabs.has_class(tabs.node(node), class)
            });
        }
        for (text, whole_nodes) in [(query, true), (within, false)] {
            if text.is_empty() {
                continue;
            }
            let found = self.search(
                tabs,
                &Needle::new(tabs, text, &self.open().rows),
                whole_nodes,
            );
            kept.retain(|&row| found[row as usize]);
        }
        if order != NO_COLUMN {
            let ranks = self.open().columns[order as usize]
                .ranks
                .as_ref()
                .expect("the column was ranked");
            let mut keys: Vec<u64> = kept
                .iter()
                .map(|&row| {
                    let rank = ranks[row as usize];
                    let rank = if descending && rank != BLANK {
                        BLANK - 1 - rank
                    } else {
                        rank
                    };
                    (rank as u64) << 32 | row as u64
                })
                .collect();
            keys.sort_unstable();
            kept = keys.into_iter().map(|key| key as u32).collect();
        }
        self.searched = kept;
        self.filters.clear();
        while !question.is_empty() {
            let (column, contains, values) =
                (question.word() as usize, question.text(), question.word());
            let mut found = vec![values == NO_VALUES; rows];
            if values != NO_VALUES {
                let allowed: HashSet<&str, Seeded> = (0..values).map(|_| question.text()).collect();
                self.test(tabs, column, &mut found, |cells, cell| {
                    let mut passes = false;
                    cells.each_value(tabs, cell, |value, _| passes |= allowed.contains(value));
                    passes
                });
            }
            if !contains.is_empty() {
                let needle = Needle::new(tabs, contains, &self.open().rows);
                let mut holding = vec![false; rows];
                self.test(tabs, column, &mut holding, |cells, cell| {
                    cells.holds(tabs, cell, &needle)
                });
                found
                    .iter_mut()
                    .zip(holding)
                    .for_each(|(found, holds)| *found &= holds);
            }
            self.filters.push((column, found));
        }
        self.shown = self.filtered(None);
        self.asked = asked;
        self.shown.len() as u32
    }

    /// The rows that all filters let through, but for the filter of one column.
    fn filtered(&self, except: Option<usize>) -> Vec<u32> {
        let mut rows = self.searched.clone();
        self.filters
            .iter()
            .filter(|(column, _)| Some(*column) != except)
            .for_each(|(_, passes)| rows.retain(|&row| passes[row as usize]));
        rows
    }

    /// The place of the first shown row that has these numbers, where NO_NODE fits all, then its numbers, and how many rows have them.
    pub fn find_row(&self, wanted: [u32; 3]) -> (Vec<u32>, u32) {
        let rows = &self.open().rows;
        let mut fitting = (0..).zip(&self.shown).filter_map(|(at, &row)| {
            let Row {
                node,
                at: [first, second],
            } = rows[row as usize];
            let numbers = [node, first, second];
            let fits = |(number, wanted)| wanted == NO_NODE || number == wanted;
            numbers
                .into_iter()
                .zip(wanted)
                .all(fits)
                .then_some([at, node, first, second])
        });
        let first = fitting.next();
        let count = fitting.count() as u32 + first.is_some() as u32;
        (first.into_iter().flatten().collect(), count)
    }

    /// Ranks the texts of a column. The answer is empty if that is done. Else JS has to rank the texts, and the answer is the end of each and whether it is a number.
    pub fn rank(
        &mut self,
        tabs: &Tabs,
        tab: u8,
        column: usize,
        weights: &Weights,
        texts: &mut String,
    ) -> [Vec<u32>; 2] {
        texts.clear();
        self.make_columns(tabs, tab, [column]);
        let made = &mut self.sheet(tabs, tab).columns[column];
        if made.ranks.is_some() {
            return Default::default();
        }
        let of_rows = made.cells.as_ref().expect("the column was made");
        if let Some(numbers) = of_rows
            .iter()
            .map(|&cell| match cell {
                Cell::Number(number) => Some(number),
                _ => None,
            })
            .collect()
        {
            made.ranks = Some(numbers);
            return Default::default();
        }
        let mut order: Vec<(Cell, u32)> = of_rows.iter().copied().zip(0..).collect();
        order.sort_unstable();
        // The cells that differ, and their rows with the place of the cell.
        let mut different: Vec<Cell> = Vec::new();
        let mut rows = Vec::with_capacity(order.len());
        for same in order.chunk_by(|a, b| a.0 == b.0) {
            let cell = same[0].0;
            if !self.cells.is_blank(tabs, cell) {
                rows.extend(same.iter().map(|&(_, row)| (different.len() as u32, row)));
                different.push(cell);
            }
        }
        self.waiting = rows;
        let is_number = |&cell: &Cell| self.cells.kind(cell) == TextKind::Number;
        let numbers: Vec<u32> = different
            .iter()
            .map(|cell| is_number(cell) as u32)
            .collect();
        let parts: Vec<Option<[&str; 3]>> = different
            .iter()
            .map(|&cell| {
                self.cells
                    .parts(tabs, cell)
                    .filter(|parts| parts.iter().all(|part| part.is_ascii()))
            })
            .collect();
        // The texts of the cells that have no such parts.
        let made: Option<Vec<String>> = different
            .iter()
            .zip(&parts)
            .filter(|(_, parts)| parts.is_none())
            .map(|(&cell, _)| in_ascii(&self.cells.text(tabs, cell), weights))
            .collect();
        // Ids share their starts, which are found by their place in memory. The first head is empty.
        let mut heads = vec![""];
        let mut head_of: HashMap<_, _, Seeded> = HashMap::default();
        let items: Option<Vec<Item>> = made.as_ref().map(|made| {
            let mut made = made.iter();
            parts
                .iter()
                .zip(&different)
                .map(|(parts, cell)| match *parts {
                    None => Item {
                        head: 0,
                        rest: [made.next().expect("it was made"), "", ""],
                    },
                    Some([start, end, _]) if matches!(cell, Cell::Id(_)) && !end.is_empty() => {
                        let head = *head_of
                            .entry(start.as_bytes().as_ptr_range())
                            .or_insert_with(|| {
                                heads.push(start);
                                heads.len() as u32 - 1
                            });
                        Item {
                            head,
                            rest: [end, "", ""],
                        }
                    }
                    Some(rest) => Item { head: 0, rest },
                })
                .collect()
        });
        if !numbers.contains(&1)
            && let Some(ranks) = items.and_then(|items| ranks(&items, &heads, weights))
        {
            self.set_ranks(tab, column, &ranks);
            return Default::default();
        }
        let shown = different
            .into_iter()
            .map(|cell| self.cells.text(tabs, cell));
        [join(texts, shown), numbers]
    }

    /// Takes the ranks of the texts of `rank`.
    pub fn set_ranks(&mut self, tab: u8, column: usize, ranks: &[u32]) {
        let sheet = self.sheets[tab as usize]
            .as_mut()
            .expect("the column was made");
        let mut of_rows = vec![BLANK; sheet.rows.len()];
        std::mem::take(&mut self.waiting)
            .into_iter()
            .for_each(|(text, row)| of_rows[row as usize] = ranks[text as usize]);
        sheet.columns[column].ranks = Some(of_rows);
    }

    /// The values that the filter of a column offers, by rank, or if JS has to rank them in the order of their first rows and of their places in that cell. The lists are the end of each text, the number of its rows, and 1 for an identifier. Then whether they are by rank.
    pub fn facets(
        &mut self,
        tabs: &Tabs,
        column: usize,
        weights: &Weights,
    ) -> ([Vec<u32>; 3], String, bool) {
        self.make_columns(tabs, self.tab, [column]);
        let of_rows = self.open().columns[column]
            .cells
            .as_ref()
            .expect("the column was made");
        let mut cells: Vec<(Cell, u32)> = self
            .filtered(Some(column))
            .into_iter()
            .map(|row| of_rows[row as usize])
            .zip(0..)
            .collect();
        cells.sort_unstable();
        struct Fact {
            text: Range<usize>,
            count: u32,
            is_identifier: bool,
            /// The cell that was counted last.
            cell: Option<Cell>,
        }
        let groups: Vec<_> = cells.chunk_by(|a, b| a.0 == b.0).collect();
        // By their first rows, so that the values are found in the order of the rows.
        let mut order: Vec<(u32, u32)> = (0..)
            .zip(&groups)
            .map(|(at, group)| (group[0].1, at))
            .collect();
        order.sort_unstable();
        let mut place_of: HashMap<String, usize, Seeded> =
            HashMap::with_capacity_and_hasher(groups.len(), Seeded);
        let mut facts: Vec<Fact> = Vec::new();
        let mut found = String::new();
        for (_, at) in order {
            let group = groups[at as usize];
            let cell = group[0].0;
            self.cells.each_value(tabs, cell, |value, is_identifier| {
                let place = place_of.get(value).copied().unwrap_or_else(|| {
                    let start = found.len();
                    found.push_str(value);
                    place_of.insert(value.into(), facts.len());
                    facts.push(Fact {
                        text: start..found.len(),
                        count: 0,
                        is_identifier: false,
                        cell: None,
                    });
                    facts.len() - 1
                });
                let fact = &mut facts[place];
                fact.is_identifier |= is_identifier;
                if fact.cell.replace(cell) != Some(cell) {
                    fact.count += group.len() as u32;
                }
            });
        }
        let values: Option<Vec<Cow<str>>> = facts
            .iter()
            .map(|fact| {
                let value = &found[fact.text.clone()];
                if value.is_ascii() {
                    Some(value.into())
                } else {
                    in_ascii(value, weights).map(Cow::from)
                }
            })
            .collect();
        let ranks = values.and_then(|values| {
            ranks(
                &values
                    .iter()
                    .map(|value| Item {
                        head: 0,
                        rest: [value, "", ""],
                    })
                    .collect::<Vec<_>>(),
                &[""],
                weights,
            )
        });
        let mut order: Vec<(u32, u32)> = (0..)
            .zip(&facts)
            .map(|(at, fact)| {
                let rank = match &ranks {
                    Some(_) if fact.text.is_empty() => BLANK,
                    Some(ranks) => ranks[at as usize],
                    None => 0,
                };
                (rank, at)
            })
            .collect();
        order.sort_unstable();
        let facts = || order.iter().map(|&(_, at)| &facts[at as usize]);
        let mut texts = String::with_capacity(found.len());
        let ends = join(&mut texts, facts().map(|fact| &found[fact.text.clone()]));
        let (counts, identifiers) = facts()
            .map(|fact| (fact.count, fact.is_identifier as u32))
            .unzip();
        ([ends, counts, identifiers], texts, ranks.is_some())
    }

    /// The whole text of a column in the shown rows from a place. A value that JS puts in words comes as its JSON, and the second list has the places of these texts.
    pub fn texts(
        &mut self,
        tabs: &Tabs,
        column: usize,
        from: usize,
        count: usize,
    ) -> ([Vec<u32>; 2], String) {
        self.make_columns(tabs, self.tab, [column]);
        let reads = self.columns[self.tab as usize][column];
        let Sheet { rows, columns, .. } = self.open();
        let cells = columns[column].cells.as_ref().expect("the column was made");
        let (mut texts, mut in_json) = (String::new(), Vec::new());
        let asked = self.shown.iter().skip(from).take(count);
        let shown = (0..).zip(asked).map(|(at, &row)| {
            let row = row as usize;
            match (cells[row], reads) {
                (Cell::FirstLine(whole), _) => string(tabs, whole),
                (Cell::Given(_) | Cell::Unread, Reads::Property(Some(key), _)) => {
                    in_json.push(at);
                    let value = rows[row].object(tabs).and_then(|object| object.value(key));
                    value.map_or("null".into(), |value| value.to_string().into())
                }
                (cell, _) => self.cells.text(tabs, cell),
            }
        });
        let ends = join(&mut texts, shown);
        ([ends, in_json], texts)
    }

    /// The shown rows from a place, with the cells of the first `drawn`. The lists are the nodes and the two lists of `Row::at`, the number of parts up to the end of each cell, and those of `Batch`. The cells of a row are in the order of TABS, and then those of the properties: the JSON of the value, and what it names. A row after one of the same node has no parts of properties, because a relationship can name thousands of elements and has a row for each.
    pub fn rows(
        &mut self,
        tabs: &Tabs,
        from: usize,
        count: usize,
        drawn: usize,
    ) -> ([Vec<u32>; 7], String) {
        let tab = self.tab;
        let rows: Vec<Row> = self
            .shown
            .iter()
            .skip(from)
            .take(count)
            .map(|&row| self.open().rows[row as usize])
            .collect();
        let mut ends = Vec::new();
        let mut batch = Batch::default();
        let mut seen = Seen::new(tabs);
        for (at, &row) in rows.iter().take(drawn).enumerate() {
            let object = row.object(tabs);
            let is_repeated = at > 0 && rows[at - 1].node == row.node;
            for (column, &reads) in (0..).zip(&self.columns[tab as usize]) {
                if !(is_repeated && reads.is_property()) {
                    let cell =
                        self.cells
                            .cell(tabs, [tab as u32, column], reads, row, object, &mut seen);
                    self.cells.draw(tabs, reads, object, cell, &mut batch);
                }
                ends.push(batch.numbers.len() as u32);
            }
        }
        (
            [
                rows.iter().map(|row| row.node).collect(),
                rows.iter().map(|row| row.at[0]).collect(),
                rows.iter().map(|row| row.at[1]).collect(),
                ends,
                batch.first_ends,
                batch.second_ends,
                batch.numbers,
            ],
            batch.texts,
        )
    }
}

/// The input is the question of `View::ask`. Gives the number of rows.
#[unsafe(no_mangle)]
extern "C" fn view() -> u32 {
    with(|state| {
        let question = std::mem::take(&mut state.input);
        let Made { tabs, view, .. } = state.made();
        view.ask(tabs, question)
    })
}

/// The answer is that of `View::find_row`.
#[unsafe(no_mangle)]
extern "C" fn find_row(node: u32, first: u32, second: u32) -> u32 {
    with(|state| {
        let (row, count) = state.made().view.find_row([node, first, second]);
        state.answer([row], []);
        count
    })
}

/// The number of rows of a tab in a scope, as `View::in_scope`.
#[unsafe(no_mangle)]
extern "C" fn count(tab: u8, scope: u32) -> u32 {
    with(|state| {
        let Made { tabs, view, .. } = state.made();
        view.in_scope(tabs, tab, scope).len() as u32
    })
}

/// The input is, for each property with a column, its tab, its name and 1 if it holds references. What was made of the version that is shown goes.
#[unsafe(no_mangle)]
extern "C" fn set_properties() {
    with(|state| {
        let input = std::mem::take(&mut state.input);
        let (mut argument, mut properties) = (Argument(&input), <[Vec<_>; TAB_COUNT]>::default());
        while !argument.is_empty() {
            let tab = argument.word() as usize;
            properties[tab].push((argument.text().to_string(), argument.word() == 1));
        }
        state.properties = Rc::new(properties);
        state.renew_view();
    })
}

/// The answer is that of `View::read_property`.
#[unsafe(no_mangle)]
extern "C" fn read_property(tab: u8, column: usize) {
    with(|state| {
        let Made { tabs, view, .. } = state.made();
        let (rows, json) = view.read_property(tabs, tab, column);
        state.answer([rows], json);
    })
}

/// The input is row, kind and text of each value of `read_property`.
#[unsafe(no_mangle)]
extern "C" fn set_property(tab: u8, column: usize) {
    with(|state| {
        let input = std::mem::take(&mut state.input);
        state
            .made()
            .view
            .set_property(tab, column, Argument(&input));
    })
}

#[unsafe(no_mangle)]
extern "C" fn rows(from: usize, count: usize, drawn: usize) {
    with(|state| {
        let Made { tabs, view, .. } = state.made();
        let (lists, texts) = view.rows(tabs, from, count, drawn);
        state.answer(lists, texts);
    })
}

/// The answer is that of `View::texts`.
#[unsafe(no_mangle)]
extern "C" fn texts(column: usize, from: usize, count: usize) {
    with(|state| {
        let Made { tabs, view, .. } = state.made();
        let (lists, texts) = view.texts(tabs, column, from, count);
        state.answer(lists, texts);
    })
}

/// The input is the weights of the characters. The answer is the ends of the texts that JS has to rank, and the texts.
#[unsafe(no_mangle)]
extern "C" fn rank(tab: u8, column: usize) {
    with(|state| {
        let weights = weights_of(&state.input);
        let Made { tabs, view, .. } = state.made();
        let mut texts = String::new();
        let lists = view.rank(tabs, tab, column, &weights, &mut texts);
        state.answer(lists, texts);
    })
}

/// The input is the rank of each text of `rank`.
#[unsafe(no_mangle)]
extern "C" fn set_ranks(tab: u8, column: usize) {
    with(|state| {
        let ranks = words_of(&state.input);
        state.made().view.set_ranks(tab, column, &ranks);
    })
}

/// The input is the weights of the characters. The answer is that of `View::facets`.
#[unsafe(no_mangle)]
extern "C" fn facets(column: usize) -> u32 {
    with(|state| {
        let weights = weights_of(&state.input);
        let Made { tabs, view, .. } = state.made();
        let (lists, texts, is_ranked) = view.facets(tabs, column, &weights);
        state.answer(lists, texts);
        is_ranked as u32
    })
}

/// The input is the number of findings, the two nodes of each, and then tab, column, node or finding, shown text, counted text and kind of each text, ascending by the first three. They take the place of the ones before.
#[unsafe(no_mangle)]
extern "C" fn give() {
    with(|state| {
        let mut given = Given::default();
        let mut argument = Argument(&state.input);
        given.findings = (0..argument.word())
            .map(|_| [argument.word(), argument.word()])
            .collect();
        while !argument.is_empty() {
            given.add(
                [argument.word(), argument.word(), argument.word()],
                argument.text(),
                argument.text(),
                argument.word().into(),
            );
        }
        let now = state.now;
        state.versions[now].given = Rc::new(given);
        state.renew_view();
    })
}
