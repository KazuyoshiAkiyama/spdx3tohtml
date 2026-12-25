//! The rows that a tab shows: search of the document, order, search of the table, filters, as viewRows of src/model/table-view.ts.

use crate::cells::{Batch, COLUMN_COUNT, Cells, Needle, columns_of, given_columns};
use crate::collate::{Item, Weights, ranks};
use crate::tabs::Tabs;
use spdx3_rs::column::{Bits, Column, pair};
use spdx3_rs::image::*;
use spdx3_rs::intern::Interned;
use spdx3_rs::search::Lowered;

/// Reads words and strings from an argument of JS.
struct Argument<'a>(&'a [u8]);

impl<'a> Argument<'a> {
    fn take(&mut self, length: usize) -> &'a [u8] {
        let (taken, rest) = self.0.split_at(length);
        self.0 = rest;
        taken
    }
    fn word(&mut self) -> u32 {
        u32::from_le_bytes(self.take(4).try_into().unwrap())
    }
    fn text(&mut self) -> &'a [u8] {
        let length = self.word() as usize;
        self.take(length)
    }
}

/// The rank of a cell without a text, which stands last in both directions.
const BLANK: u32 = u32::MAX;

/// A tab. Its rows have numbers in document order.
#[derive(Default)]
struct Sheet {
    elements: Vec<u32>,
    /// The cells of a column, made at its first search, sort or filter.
    columns: [Option<Column>; COLUMN_COUNT],
    ranks: [Option<Vec<u32>>; COLUMN_COUNT],
}

#[derive(Default)]
pub struct View {
    cells: Cells,
    sheets: [Option<Sheet>; 2],
    tab: u8,
    /// Rows after the search of the table and before the filters.
    searched: Vec<u32>,
    shown: Vec<u32>,
    /// The rows that each filter lets through, by column.
    filters: Vec<(usize, Bits)>,
    /// A column whose texts JS ranks: pairs of the place of a text and a row.
    waiting: Vec<u64>,
}

impl View {
    /// Takes the cells that JS computes, as `Cells::give` reads them, and forgets what was made of the ones before.
    pub fn give(&mut self, words: &[u32], bytes: &[u8]) {
        self.cells.give(words, bytes);
        for sheet in self.sheets.iter_mut().flatten() {
            given_columns().for_each(|column| (sheet.columns[column], sheet.ranks[column]) = (None, None));
        }
    }

    fn sheet(&mut self, tabs: &Tabs, tab: u8) -> &mut Sheet {
        self.sheets[(tab > 0) as usize].get_or_insert_with(|| Sheet { elements: tabs.elements_where(|plan| plan.tab == tab), ..Default::default() })
    }

    fn make_column(&mut self, tabs: &Tabs, tab: u8, column: usize) {
        if self.sheet(tabs, tab).columns[column].is_none() {
            let mut seen = Bits::new(tabs.len());
            let elements = core::mem::take(&mut self.sheet(tabs, tab).elements);
            let made = elements.iter().map(|&element| self.cells.cell(tabs, column, element, &mut seen)).collect();
            let sheet = self.sheet(tabs, tab);
            sheet.columns[column] = Some(made);
            sheet.elements = elements;
        }
    }

    /// Sets the rows whose cell passes the test. Neighbours are often equal, and each list is tested once.
    fn test(&mut self, tabs: &Tabs, tab: u8, column: usize, found: &mut Bits, test: impl Fn(&Cells, u32) -> bool) {
        self.make_column(tabs, tab, column);
        let sheet = self.sheets[(tab > 0) as usize].as_ref().unwrap();
        let cells = sheet.columns[column].as_ref().unwrap();
        let (mut tested, mut passing) = (Bits::new(self.cells.lists.beside.len()), Bits::new(self.cells.lists.beside.len()));
        let mut passes = |word: u32| {
            let list = payload(word);
            if kind(word) != ARRAY {
                return test(&self.cells, word);
            }
            if tested.meets(list) && test(&self.cells, word) {
                passing.set(list);
            }
            passing.has(list)
        };
        let mut last = (NONE, false);
        for (part, low, high) in cells.parts(0, sheet.elements.len()) {
            if low == high {
                if passes(low) {
                    found.fill(part);
                }
                continue;
            }
            for (row, word) in part.clone().zip(cells.numbers(part)) {
                if last.0 != word {
                    last = (word, passes(word));
                }
                if last.1 {
                    found.set(row);
                }
            }
        }
    }

    /// The input: tab, column of the order or NONE, 1 for descending, search of the document, search of the table, and for each filter its column, its text, and the number of its values or NONE before them.
    /// Needles are in lower case. The rank of the column must be there.
    pub fn ask(&mut self, tabs: &Tabs, lowered: &Lowered, input: &[u8]) -> [usize; 2] {
        let mut argument = Argument(input);
        let (tab, order, descending) = (argument.word() as u8, argument.word(), argument.word() == 1);
        let (query, within) = (argument.text(), argument.text());
        self.tab = tab;
        let count = self.sheet(tabs, tab).elements.len();
        let mut kept: Vec<u32> = (0..count as u32).collect();
        for (needle, whole_elements) in [(query, true), (within, false)] {
            if needle.is_empty() {
                continue;
            }
            let needle = Needle::new(tabs, lowered, needle);
            let mut found = Bits::new(count);
            for &column in columns_of(tab) {
                self.test(tabs, tab, column, &mut found, |cells, word| cells.holds(tabs, word, &needle));
            }
            if whole_elements {
                let elements = needle.elements(tabs);
                self.sheet(tabs, tab).elements.iter().enumerate().filter(|&(_, &element)| elements.has(element as usize)).for_each(|(row, _)| found.set(row));
            }
            kept.retain(|&row| found.has(row as usize));
        }
        if order != NONE {
            let ranks = self.sheet(tabs, tab).ranks[order as usize].as_ref().unwrap();
            let mut keys: Vec<u64> = kept.iter().map(|&row| {
                let rank = ranks[row as usize];
                pair(if descending && rank != BLANK { BLANK - 1 - rank } else { rank }, row)
            }).collect();
            keys.sort_unstable();
            kept = keys.into_iter().map(|key| key as u32).collect();
        }
        self.searched = kept;
        self.filters.clear();
        while !argument.0.is_empty() {
            let (column, contains, values) = (argument.word() as usize, argument.text(), argument.word());
            let mut found = Bits::new(count);
            if values == NONE {
                found.fill(0..count);
            } else {
                let mut allowed: Vec<&[u8]> = (0..values).map(|_| argument.text()).collect();
                allowed.sort_unstable();
                self.test(tabs, tab, column, &mut found, |cells, word| {
                    let mut passes = false;
                    cells.each_value(tabs, word, |value, _| passes |= allowed.binary_search(&value).is_ok());
                    passes
                });
            }
            if !contains.is_empty() {
                let needle = Needle::new(tabs, lowered, contains);
                let mut holding = Bits::new(count);
                self.test(tabs, tab, column, &mut holding, |cells, word| cells.holds(tabs, word, &needle));
                found.keep(&holding);
            }
            self.filters.push((column, found));
        }
        self.shown = self.filtered(NONE as usize);
        [self.searched.len(), self.shown.len()]
    }

    /// The rows that all filters let through, but for the filter of one column.
    fn filtered(&self, except: usize) -> Vec<u32> {
        let mut rows = self.searched.clone();
        self.filters.iter().filter(|(column, _)| *column != except).for_each(|(_, found)| rows.retain(|&row| found.has(row as usize)));
        rows
    }

    pub fn elements(&self) -> Vec<u32> {
        let elements = &self.sheets[(self.tab > 0) as usize].as_ref().unwrap().elements;
        self.shown.iter().map(|&row| elements[row as usize]).collect()
    }

    /// Ranks the texts of a column. The answer is empty if that is done. Else JS has to rank the texts, whose ends are the answer.
    pub fn rank(&mut self, tabs: &Tabs, tab: u8, column: usize, weights: &Weights, bytes: &mut Vec<u8>) -> Vec<u32> {
        bytes.clear();
        if self.sheet(tabs, tab).ranks[column].is_some() {
            return Vec::new();
        }
        self.make_column(tabs, tab, column);
        let sheet = self.sheets[(tab > 0) as usize].as_mut().unwrap();
        let count = sheet.elements.len();
        let mut ranks_of_rows = vec![BLANK; count];
        let mut rows: Vec<u64> = Vec::with_capacity(count);
        for (part, _, _) in sheet.columns[column].as_ref().unwrap().parts(0, count) {
            rows.extend(part.clone().zip(sheet.columns[column].as_ref().unwrap().numbers(part)).map(|(row, word)| pair(word, row as u32)));
        }
        if rows.first().is_some_and(|&row| kind((row >> 32) as u32) == OWN) {
            rows.into_iter().for_each(|row| ranks_of_rows[row as u32 as usize] = payload((row >> 32) as u32) as u32);
            sheet.ranks[column] = Some(ranks_of_rows);
            return Vec::new();
        }
        rows.sort_unstable();
        let store = &tabs.store;
        // From here the first number of a pair is the place of the text, without the blank ones.
        let mut words: Vec<u32> = Vec::new();
        let (mut last, mut is_blank) = (NONE, false);
        rows.retain_mut(|row| {
            let word = (*row >> 32) as u32;
            if word != last {
                last = word;
                is_blank = match kind(word) {
                    NULL => true,
                    TEXT => false,
                    ID => store.id_parts(payload(word)).iter().all(|part| part.is_empty()),
                    _ => self.cells.text(tabs, word).is_empty(),
                };
                if !is_blank {
                    words.push(word);
                }
            }
            *row = pair((words.len() as u32).wrapping_sub(1), *row as u32);
            !is_blank
        });
        let made: Vec<Vec<u8>> = words.iter().map(|&word| if matches!(kind(word), TEXT | ID) || self.cells.hash(tabs, word).is_some() { Vec::new() } else { self.cells.text(tabs, word) }).collect();
        let items: Vec<Item> = words.iter().zip(&made).map(|(&word, made)| match kind(word) {
            TEXT => Item { head: 0, rest: [store.texts.get(payload(word)), b"", b""] },
            ID => Item { head: store.prefix_of.get(payload(word)), rest: [store.tails.get(payload(word)), b"", b""] },
            _ => Item { head: 0, rest: self.cells.hash(tabs, word).unwrap_or([made, b"", b""]) },
        }).collect();
        // The first prefix is empty.
        let heads: Vec<&[u8]> = (0..store.prefixes.count).map(|prefix| store.prefixes.get(prefix)).collect();
        if let Some(ranks) = ranks(&items, &heads, weights) {
            rows.into_iter().for_each(|row| ranks_of_rows[row as u32 as usize] = ranks[(row >> 32) as usize]);
            sheet.ranks[column] = Some(ranks_of_rows);
            return Vec::new();
        }
        let mut ends = Vec::with_capacity(words.len());
        for word in words {
            self.cells.push_text(tabs, word, None, bytes);
            ends.push(bytes.len() as u32);
        }
        self.waiting = rows;
        ends
    }

    /// Takes the ranks of the texts from JS.
    pub fn set_ranks(&mut self, tabs: &Tabs, tab: u8, column: usize, ranks: &[u32]) {
        let rows = core::mem::take(&mut self.waiting);
        let sheet = self.sheet(tabs, tab);
        let mut ranks_of_rows = vec![BLANK; sheet.elements.len()];
        rows.into_iter().for_each(|row| ranks_of_rows[row as u32 as usize] = ranks[(row >> 32) as usize]);
        sheet.ranks[column] = Some(ranks_of_rows);
    }

    /// The values that the filter of a column offers, 5 words a value: the end of its text, the number of rows, 1 for an identifier, the place of its first row and its place in that cell.
    pub fn facets(&mut self, tabs: &Tabs, column: usize, bytes: &mut Vec<u8>) -> Vec<u32> {
        self.make_column(tabs, self.tab, column);
        let words = self.sheets[(self.tab > 0) as usize].as_ref().unwrap().columns[column].as_ref().unwrap();
        let mut cells: Vec<u64> = self.filtered(column).into_iter().enumerate().map(|(place, row)| pair(words.get(row as usize), place as u32)).collect();
        cells.sort_unstable();
        let mut values = Interned::new();
        // For each value: its first place, and the number of rows; and if it is an identifier.
        let mut facts: Vec<([u32; 2], u32, bool)> = Vec::new();
        // For each value: the last cell that counted it.
        let mut counted: Vec<usize> = Vec::new();
        for (cell, same) in cells.chunk_by(|a, b| a >> 32 == b >> 32).enumerate() {
            let mut within = 0;
            self.cells.each_value(tabs, (same[0] >> 32) as u32, |value, is_identifier| {
                let first = [same[0] as u32, within];
                within += 1;
                let at = values.code(value, 0) as usize;
                if at == facts.len() {
                    facts.push((first, 0, false));
                    counted.push(usize::MAX);
                }
                let count = if core::mem::replace(&mut counted[at], cell) == cell { 0 } else { same.len() as u32 };
                let fact = &mut facts[at];
                *fact = (fact.0.min(first), fact.1 + count, fact.2 || is_identifier);
            });
        }
        *bytes = Vec::new();
        facts.into_iter().enumerate().flat_map(|(at, ([place, within], count, is_identifier))| {
            bytes.extend_from_slice(values.strings.get(at));
            [bytes.len() as u32, count, is_identifier as u32, place, within]
        }).collect()
    }

    /// The shown rows from a place: their elements, the end of the parts of each cell, and the parts. The cells of a row are in the order of `columns_of`.
    pub fn rows(&mut self, tabs: &Tabs, from: usize, count: usize) -> (Vec<u32>, Vec<u8>) {
        let elements = &self.sheets[(self.tab > 0) as usize].as_ref().unwrap().elements;
        let end = (from + count).min(self.shown.len());
        let mut words: Vec<u32> = self.shown[from.min(end)..end].iter().map(|&row| elements[row as usize]).collect();
        let mut batch = Batch::default();
        let mut seen = Bits::new(tabs.len());
        for at in 0..words.len() {
            let element = words[at];
            for &column in columns_of(self.tab) {
                let word = self.cells.cell(tabs, column, element, &mut seen);
                self.cells.draw(tabs, column, element, word, &mut batch);
                words.push(batch.parts.len() as u32 / 3);
            }
        }
        words.extend(batch.parts);
        (words, batch.bytes)
    }
}
