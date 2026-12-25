//! The document in linear memory: the sections of the image, with narrow columns in place of words. The page reader makes it, and nothing changes it.

use crate::column::Column;
use crate::image::*;
use core::arch::wasm32::*;

/// Strings with a byte 0 behind each.
#[derive(Default)]
pub struct Texts {
    pub start: Column,
    pub bytes: Vec<u8>,
    pub count: usize,
}

impl Texts {
    pub fn with_capacity(count: usize, bytes: usize) -> Texts {
        let mut start = Column::ascending(count + 1, bytes);
        start.push(0);
        Texts { start, bytes: Vec::with_capacity(bytes), count }
    }
    /// Ends the string whose bytes were added last.
    pub fn end(&mut self) {
        self.bytes.push(0);
        self.start.push(self.bytes.len() as u32);
    }
    pub fn get(&self, at: usize) -> &[u8] {
        let range = self.start.range(at);
        &self.bytes[range.start..range.end - 1]
    }
}

/// The elements of each group. A block of 128 elements has a table of its groups, each with the row where the block begins, and an element has the number of its group in that table.
#[derive(Default)]
pub struct Places {
    local: Vec<u8>,
    tables: Vec<u32>,
    groups: Vec<[u32; 2]>,
    /// The members of a group are at `group_start[group]..group_start[group + 1]`, in ascending order.
    pub group_start: Vec<u32>,
    pub members: Column,
    pub count: usize,
}

impl Places {
    /// `group_of` gives the group of each element.
    pub fn new(group_of: impl ExactSizeIterator<Item = u32> + Clone, group_count: usize) -> Places {
        let count = group_of.len();
        let mut local = Vec::with_capacity(count.next_multiple_of(128));
        let (mut tables, mut groups) = (Vec::with_capacity(count.div_ceil(128)), Vec::<[u32; 2]>::new());
        let mut rows = vec![0; group_count + 1];
        // Group -> its last entry in `groups`.
        let mut entry_of = vec![0; group_count];
        let mut table = 0;
        for (element, group) in group_of.clone().enumerate() {
            if element % 128 == 0 {
                table = groups.len();
                tables.push(table as u32);
            }
            let group = group as usize;
            let mut entry = entry_of[group];
            if entry < table || groups.get(entry).is_none_or(|&[other, _]| other != group as u32) {
                entry = groups.len();
                entry_of[group] = entry;
                groups.push([group as u32, rows[group]]);
            }
            local.push((entry - table) as u8);
            rows[group] += 1;
        }
        groups.shrink_to_fit();
        local.resize(local.capacity(), u8::MAX);
        let mut sum = 0;
        for start in &mut rows {
            sum += core::mem::replace(start, sum);
        }
        let mut next = rows.clone();
        let mut members = vec![0; count];
        for (element, group) in group_of.enumerate() {
            members[next[group as usize] as usize] = element as u32;
            next[group as usize] += 1;
        }
        Places { local, tables, groups, group_start: rows, members: members.into_iter().collect(), count }
    }
    #[inline(always)]
    fn entry(&self, element: usize) -> [u32; 2] {
        self.groups[self.tables[element / 128] as usize + self.local[element] as usize]
    }
    #[inline(always)]
    pub fn group(&self, element: u32) -> usize {
        self.entry(element as usize)[0] as usize
    }
    /// The row of an element in its group: the row at the start of the block, and one for each earlier element of the group in the block.
    #[inline(always)]
    pub fn row(&self, element: u32) -> usize {
        let element = element as usize;
        let mut row = self.entry(element)[1];
        let wanted = u8x16_splat(self.local[element]);
        let (vectors, rest) = (element % 128 / 16, element % 16);
        for (at, vector) in self.local[element / 128 * 128..].chunks_exact(16).take(vectors + 1).enumerate() {
            // SAFETY: the vector has 16 bytes.
            let same = i8x16_bitmask(u8x16_eq(unsafe { v128_load(vector.as_ptr().cast()) }, wanted)) as u32;
            row += if at == vectors { same & ((1 << rest) - 1) } else { same }.count_ones();
        }
        row as usize
    }
    pub fn range(&self, group: usize) -> core::ops::Range<usize> {
        self.group_start[group] as usize..self.group_start[group + 1] as usize
    }
    pub fn rows(&self, group: usize) -> impl Iterator<Item = u32> {
        self.range(group).map(|at| self.members.get(at))
    }
}

#[derive(Default)]
pub struct Store {
    pub places: Places,
    pub groups: Vec<u32>,
    pub pattern: Vec<u32>,
    pub column_at: Vec<u32>,
    pub values: Column,
    pub shape_start: Vec<u32>,
    pub shape_keys: Vec<u32>,
    pub keys: Strings,
    pub texts: Texts,
    pub prefix_of: Column,
    pub tails: Texts,
    pub prefixes: Texts,
    pub wide: Vec<u32>,
    /// An id has a character that JSON escapes.
    pub escapes_ids: bool,
    pub root: Vec<u8>,
    pub kinds: Vec<u8>,
}

impl Store {
    pub fn id_parts(&self, id: usize) -> [&[u8]; 2] {
        [self.prefixes.get(self.prefix_of.get(id) as usize), self.tails.get(id)]
    }
    /// Adds the text of a cell, and nothing for NULL.
    pub fn push_text(&self, out: &mut Vec<u8>, word: u32) {
        match kind(word) {
            ID => self.id_parts(payload(word)).iter().for_each(|part| out.extend_from_slice(part)),
            NULL => {}
            _ => out.extend_from_slice(self.texts.get(payload(word))),
        }
    }
    pub fn text(&self, word: u32) -> Vec<u8> {
        let mut text = Vec::new();
        self.push_text(&mut text, word);
        text
    }
    pub fn shape(&self, word: u32) -> &[u32] {
        &self.shape_keys[self.shape_start[payload(word)] as usize..self.shape_start[payload(word) + 1] as usize]
    }
    pub fn skip(&self, mut slot: usize) -> usize {
        let mut left = 1;
        while left > 0 {
            let word = self.pattern[slot];
            slot += 1;
            left += match kind(word) {
                OBJECT => self.shape(word).len(),
                ARRAY => payload(word),
                _ => 0,
            };
            left -= 1;
        }
        slot
    }
    /// The kind of the value at a place. All values of a column have one kind.
    pub fn kind_at(&self, slot: usize) -> u32 {
        let word = self.pattern[slot];
        match kind(word) {
            COLUMN => kind(self.values.get(self.column_at[payload(word)] as usize)),
            OWN => ID,
            other => other,
        }
    }
    /// A cell of the pattern without the way over `column_at`: COLUMN holds the place of the first value.
    pub fn place(&self, slot: u32) -> u32 {
        let word = self.pattern[slot as usize];
        if kind(word) == COLUMN { cell(COLUMN, self.column_at[payload(word)]) } else { word }
    }
    /// The value at a place of an element, which is at `row` of its group.
    #[inline(always)]
    pub fn value(&self, place: u32, row: usize, element: u32) -> u32 {
        match kind(place) {
            COLUMN => self.values.get(payload(place) + row),
            OWN => cell(ID, element),
            _ => place,
        }
    }
    pub fn at(&self, slot: u32, element: u32) -> u32 {
        let place = self.place(slot);
        self.value(place, if kind(place) == COLUMN { self.places.row(element) } else { 0 }, element)
    }
    pub fn items(&self, slot: u32, mut visit: impl FnMut(usize)) {
        if slot == NONE {
            return;
        }
        let mut slot = slot as usize;
        let word = self.pattern[slot];
        if kind(word) != ARRAY {
            return visit(slot);
        }
        slot += 1;
        for _ in 0..payload(word) {
            visit(slot);
            slot = self.skip(slot);
        }
    }
}
