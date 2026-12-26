//! The rows that a tab shows: search of the document, order, search of the table, filters, as viewRows of src/model/table-view.ts.

use crate::cells::{Batch, Cell, Cells, Given, Needle};
use crate::collate::{Item, Weights, in_ascii, ranks};
use crate::columns::{Row, TABS, rows_of};
use crate::packages::Seen;
use crate::passage::Argument;
use crate::state::{Made, weights_of, with, words_of};
use crate::tabs::{TAB_COUNT, Tabs};
use std::borrow::Cow;
use std::collections::HashMap;
use std::ops::Range;
use std::rc::Rc;

/// The column of a question without an order.
const NO_COLUMN: u32 = u32::MAX;
/// The rank of a cell without a text, which stands last in both directions.
const BLANK: u32 = u32::MAX;

struct Sheet {
    rows: Vec<Row>,
    columns: Vec<Column>,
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
    sheets: [Option<Sheet>; TAB_COUNT],
    tab: u8,
    /// Rows after the search of the table and before the filters.
    searched: Vec<u32>,
    shown: Vec<u32>,
    /// Whether each filter lets a row through, by column.
    filters: Vec<(usize, Vec<bool>)>,
    /// A column whose texts JS ranks: pairs of the place of a text and a row.
    waiting: Vec<(u32, u32)>,
}

impl View {
    pub fn new(given: Rc<Given>) -> View {
        View {
            cells: Cells::new(given),
            sheets: Default::default(),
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
        self.sheets[tab as usize].get_or_insert_with(|| Sheet {
            rows: rows_of(tabs, tab),
            columns: TABS[tab as usize]
                .iter()
                .map(|_| Column::default())
                .collect(),
        })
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
        for &row in &rows {
            let object = tabs.node(row.node).object();
            for (made, &column) in made.iter_mut().zip(&missing) {
                made.push(self.cells.cell(tabs, tab, column, row, object, &mut seen));
            }
        }
        let sheet = self.sheet(tabs, tab);
        sheet.rows = rows;
        missing
            .into_iter()
            .zip(made)
            .for_each(|(column, made)| sheet.columns[column].cells = Some(made));
    }

    /// Sets the rows whose cell passes the test. Each list is tested once.
    fn test(
        &mut self,
        tabs: &Tabs,
        column: usize,
        found: &mut [bool],
        test: impl Fn(&Cells, Cell) -> bool,
    ) {
        self.make_columns(tabs, self.tab, [column]);
        let cells = self.open().columns[column].cells.iter().flatten();
        let mut known = vec![None; self.cells.list_count()];
        for (found, &cell) in found.iter_mut().zip(cells) {
            *found |= match cell {
                Cell::List(list) => {
                    *known[list as usize].get_or_insert_with(|| test(&self.cells, cell))
                }
                _ => test(&self.cells, cell),
            };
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
            .map(|row| is_hit[row.node as usize])
            .collect();
        let columns = TABS[self.tab as usize];
        let (own, others): (Vec<usize>, Vec<usize>) =
            (0..columns.len()).partition(|&column| columns[column].1.is_own(tabs, needle.text));
        let mut found = if whole_nodes {
            hit.clone()
        } else {
            vec![false; hit.len()]
        };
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
                let object = tabs.node(row.node).object();
                found[at] = own.iter().any(|&column| {
                    let cell = self
                        .cells
                        .cell(tabs, self.tab, column, row, object, &mut seen);
                    self.cells.holds(tabs, cell, needle)
                });
            }
        }
        found
    }

    /// The question: tab, column of the order or NO_COLUMN, 1 for descending, search of the document, search of the table, and for each filter its column, its text, and the number of its values or NO_VALUES before them.
    /// Texts to search are trimmed and in lower case. The rank of the column must be there.
    /// The answer is the number of rows before and after the filters.
    pub fn ask(&mut self, tabs: &Tabs, mut question: Argument) -> [u32; 2] {
        const NO_VALUES: u32 = u32::MAX;
        let (tab, order, descending) =
            (question.word() as u8, question.word(), question.word() == 1);
        let (query, within) = (question.text(), question.text());
        self.tab = tab;
        let rows = self.sheet(tabs, tab).rows.len();
        let mut kept: Vec<u32> = (0..rows as u32).collect();
        for (text, whole_nodes) in [(query, true), (within, false)] {
            if text.is_empty() {
                continue;
            }
            let found = self.search(tabs, &Needle::new(tabs, text), whole_nodes);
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
                let mut allowed: Vec<&str> = (0..values).map(|_| question.text()).collect();
                allowed.sort_unstable();
                self.test(tabs, column, &mut found, |cells, cell| {
                    let mut passes = false;
                    cells.each_value(tabs, cell, |value, _| {
                        passes |= allowed.binary_search(&value).is_ok()
                    });
                    passes
                });
            }
            if !contains.is_empty() {
                let needle = Needle::new(tabs, contains);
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
        [self.searched.len() as u32, self.shown.len() as u32]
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

    /// The nodes of the shown rows.
    pub fn nodes(&self) -> Vec<u32> {
        let rows = &self.open().rows;
        self.shown
            .iter()
            .map(|&row| rows[row as usize].node)
            .collect()
    }

    /// Ranks the texts of a column. The answer is empty if that is done. Else JS has to rank the texts, whose ends are the answer.
    pub fn rank(
        &mut self,
        tabs: &Tabs,
        tab: u8,
        column: usize,
        weights: &Weights,
        texts: &mut String,
    ) -> Vec<u32> {
        texts.clear();
        self.make_columns(tabs, tab, [column]);
        let made = &mut self.sheet(tabs, tab).columns[column];
        if made.ranks.is_some() {
            return Vec::new();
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
            return Vec::new();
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
        let mut head_of = HashMap::new();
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
        if let Some(ranks) = items.and_then(|items| ranks(&items, &heads, weights)) {
            self.set_ranks(tab, column, &ranks);
            return Vec::new();
        }
        different
            .into_iter()
            .map(|cell| {
                texts.push_str(&self.cells.text(tabs, cell));
                texts.len() as u32
            })
            .collect()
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

    /// The values that the filter of a column offers, in the order of their first rows and of their places in that cell. The lists are the end of each text, the number of its rows, 1 for an identifier, and its rank. The last one is empty if JS has to rank the texts.
    pub fn facets(
        &mut self,
        tabs: &Tabs,
        column: usize,
        weights: &Weights,
    ) -> ([Vec<u32>; 4], String) {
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
            first: [u32; 2],
            text: Range<usize>,
            count: u32,
            is_identifier: bool,
            /// The cell that was counted last.
            cell: Option<Cell>,
        }
        let mut place_of: HashMap<String, usize> = HashMap::new();
        let mut facts: Vec<Fact> = Vec::new();
        let mut found = String::new();
        for same in cells.chunk_by(|a, b| a.0 == b.0) {
            let (cell, row) = same[0];
            let mut within = 0;
            self.cells.each_value(tabs, cell, |value, is_identifier| {
                let first = [row, within];
                within += 1;
                let place = place_of.get(value).copied().unwrap_or_else(|| {
                    let start = found.len();
                    found.push_str(value);
                    place_of.insert(value.into(), facts.len());
                    facts.push(Fact {
                        first,
                        text: start..found.len(),
                        count: 0,
                        is_identifier: false,
                        cell: None,
                    });
                    facts.len() - 1
                });
                let fact = &mut facts[place];
                fact.first = fact.first.min(first);
                fact.is_identifier |= is_identifier;
                if fact.cell.replace(cell) != Some(cell) {
                    fact.count += same.len() as u32;
                }
            });
        }
        facts.sort_unstable_by_key(|fact| fact.first);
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
        let mut texts = String::with_capacity(found.len());
        let ends = facts
            .iter()
            .map(|fact| {
                texts.push_str(&found[fact.text.clone()]);
                texts.len() as u32
            })
            .collect();
        let (counts, identifiers) = facts
            .iter()
            .map(|fact| (fact.count, fact.is_identifier as u32))
            .unzip();
        (
            [ends, counts, identifiers, ranks.unwrap_or_default()],
            texts,
        )
    }

    /// The shown rows from a place. The lists are 3 words for each row, the number of parts up to the end of each cell, and those of `Batch`. The cells of a row are in the order of TABS.
    pub fn rows(&mut self, tabs: &Tabs, from: usize, count: usize) -> ([Vec<u32>; 5], String) {
        let rows: Vec<Row> = self
            .shown
            .iter()
            .skip(from)
            .take(count)
            .map(|&row| self.open().rows[row as usize])
            .collect();
        let words = rows
            .iter()
            .flat_map(|row| [row.node, row.from, row.to])
            .collect();
        let mut ends = Vec::new();
        let mut batch = Batch::default();
        let mut seen = Seen::new(tabs);
        for row in rows {
            let object = tabs.node(row.node).object();
            for column in 0..TABS[self.tab as usize].len() {
                let cell = self
                    .cells
                    .cell(tabs, self.tab, column, row, object, &mut seen);
                self.cells
                    .draw(tabs, self.tab, column, row, cell, &mut batch);
                ends.push(batch.numbers.len() as u32);
            }
        }
        (
            [
                words,
                ends,
                batch.first_ends,
                batch.second_ends,
                batch.numbers,
            ],
            batch.texts,
        )
    }
}

/// The input is the question of `View::ask`. The answer is the number of rows before and after the filters.
#[unsafe(no_mangle)]
extern "C" fn view() {
    with(|state| {
        let question = std::mem::take(&mut state.input);
        let Made { tabs, view, .. } = state.made();
        let counts = view.ask(tabs, Argument(&question));
        state.answer([counts.to_vec()], []);
    })
}

/// The nodes of the shown rows.
#[unsafe(no_mangle)]
extern "C" fn shown() {
    with(|state| {
        let nodes = state.made().view.nodes();
        state.answer([nodes], []);
    })
}

#[unsafe(no_mangle)]
extern "C" fn rows(from: usize, count: usize) {
    with(|state| {
        let Made { tabs, view, .. } = state.made();
        let (lists, texts) = view.rows(tabs, from, count);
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
        let ends = view.rank(tabs, tab, column, &weights, &mut texts);
        state.answer([ends], texts);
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
extern "C" fn facets(column: usize) {
    with(|state| {
        let weights = weights_of(&state.input);
        let Made { tabs, view, .. } = state.made();
        let (lists, texts) = view.facets(tabs, column, &weights);
        state.answer(lists, texts);
    })
}

/// The input is tab, column, node, shown text and counted text of each text, ascending by the first three. They take the place of the ones before.
#[unsafe(no_mangle)]
extern "C" fn give() {
    with(|state| {
        let mut given = Given::default();
        let mut argument = Argument(&state.input);
        while !argument.is_empty() {
            given.add(
                [argument.word(), argument.word(), argument.word()],
                argument.text(),
                argument.text(),
            );
        }
        let given = Rc::new(given);
        state.versions[state.now].given = given.clone();
        state.made().view = View::new(given);
    })
}
