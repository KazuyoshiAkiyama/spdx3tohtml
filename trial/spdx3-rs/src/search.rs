//! Search over all values of the elements.

use crate::column::Bits;
use crate::image::*;
use crate::index::Document;
use crate::store::{Store, Texts};
use core::arch::wasm32::*;

/// The strings and ids that hold a needle.
pub struct Hits {
    pub texts: Bits,
    pub ids: Bits,
}

impl Hits {
    #[inline(always)]
    pub fn has(&self, word: u32) -> bool {
        match kind(word) {
            TEXT | LITERAL => self.texts.has(payload(word)),
            ID => self.ids.has(payload(word)),
            _ => false,
        }
    }
    pub fn any(&self) -> bool {
        self.texts.any() || self.ids.any()
    }
}

/// The strings whose lower case is not the one of their ASCII letters. The caller makes it, which keeps the case table of std out of the module.
#[derive(Default)]
pub struct Lowered {
    /// Cells, in ascending order.
    of: Vec<u32>,
    strings: Texts,
}

impl Lowered {
    /// The strings to lower. The characters of 3 bytes from U+3000 to U+9FFF have no case.
    pub fn ask(store: &Store) -> (Lowered, Vec<u8>) {
        let (mut of, mut bytes) = (Vec::new(), Vec::new());
        for &word in &store.wide {
            let from = bytes.len();
            store.push_text(&mut bytes, word);
            if bytes[from..].iter().any(|&byte| byte >= 0xc0 && !(0xe3..=0xe9).contains(&byte)) {
                bytes.push(0);
                of.push(word);
            } else {
                bytes.truncate(from);
            }
        }
        (Lowered { of, strings: Texts::with_capacity(0, 0) }, bytes)
    }
    /// Lowering keeps each byte 0, so the number of them in a string tells where its lower case ends.
    pub fn set(&mut self, store: &Store, lower: &[u8]) {
        let mut ends = lower.iter().enumerate().filter(|&(_, &byte)| byte == 0).map(|(at, _)| at);
        let (mut from, mut text) = (0, Vec::new());
        self.of.retain(|&word| {
            text.clear();
            store.push_text(&mut text, word);
            let end = ends.nth(text.iter().filter(|&&byte| byte == 0).count()).unwrap();
            let lower = &lower[from..end];
            from = end + 1;
            let differs = !text.eq_ignore_ascii_case(lower);
            if differs {
                self.strings.bytes.extend_from_slice(lower);
                self.strings.end();
            }
            differs
        });
        self.strings.count = self.of.len();
        self.strings.start.finish();
    }
    pub fn get(&self, word: u32) -> Option<&[u8]> {
        self.of.binary_search(&word).ok().map(|at| self.strings.get(at))
    }
}

/// Calls `hit` once for each string that holds the needle. The needle is in lower case, and ASCII letters of the strings match in both cases.
fn scan(strings: &Texts, needle: &[u8], mut hit: impl FnMut(usize)) {
    let (mut at, mut string) = (0, 0);
    while at + needle.len() <= strings.bytes.len() {
        let (next, found) = find(&strings.bytes, needle, at);
        at = next;
        if !found {
            continue;
        }
        let mut end = strings.start.get(string + 1) as usize;
        if end <= at {
            string = strings.start.place_of(at as u32, string + 1, strings.count);
            end = strings.start.get(string + 1) as usize;
        }
        // A needle with a byte 0 can lie over the end of a string.
        if at + needle.len() < end {
            hit(string);
            string += 1;
            at = end;
        } else {
            at += 1;
        }
    }
}

/// The next place of the needle and true, or the place to go on from and false after 64 kB.
// Not one loop over all bytes: V8 has no on-stack replacement for WebAssembly, so a running call never gets the TurboFan code.
#[inline(never)]
fn find(bytes: &[u8], needle: &[u8], mut at: usize) -> (usize, bool) {
    let last = needle.len() - 1;
    let fold = |byte: u8| i8x16_splat(if byte.is_ascii_lowercase() { 0x20 } else { 0 });
    let (first_byte, last_byte) = (i8x16_splat(needle[0] as i8), i8x16_splat(needle[last] as i8));
    let (first_fold, last_fold) = (fold(needle[0]), fold(needle[last]));
    let end = (at + (1 << 16)).min(bytes.len() - last);
    while at < end {
        let mut candidates = if at + last + 16 <= bytes.len() {
            // SAFETY: at + last + 16 <= bytes.len(), and both loads end there or before.
            let (head, tail) = unsafe { (v128_load(bytes.as_ptr().add(at).cast()), v128_load(bytes.as_ptr().add(at + last).cast())) };
            i8x16_bitmask(v128_and(i8x16_eq(v128_or(head, first_fold), first_byte), i8x16_eq(v128_or(tail, last_fold), last_byte)))
        } else {
            u16::MAX
        };
        while candidates != 0 {
            let found = at + candidates.trailing_zeros() as usize;
            candidates &= candidates - 1;
            if bytes.get(found..found + needle.len()).is_some_and(|text| text.eq_ignore_ascii_case(needle)) {
                return (found, true);
            }
        }
        at += 16;
    }
    (at, false)
}

/// Half of a pair of surrogates. A text can hold it as a part of a character of 4 bytes.
fn has_half(needle: &[u8]) -> bool {
    needle.windows(2).any(|bytes| bytes[0] == 0xed && bytes[1] >= 0xa0)
}

/// The UTF-16 of a text in WTF-8.
pub fn utf16(text: &[u8]) -> Vec<u16> {
    let mut units = Vec::with_capacity(text.len());
    for (at, &first) in text.iter().enumerate().filter(|(_, byte)| **byte & 0xc0 != 0x80) {
        let next = |places: usize| (text[at + places] & 63) as u32;
        match first {
            0..0x80 => units.push(first as u16),
            0x80..0xe0 => units.push(((first as u32 & 31) << 6 | next(1)) as u16),
            0xe0..0xf0 => units.push(((first as u32 & 15) << 12 | next(1) << 6 | next(2)) as u16),
            _ => {
                let above = ((first as u32 & 7) << 18 | next(1) << 12 | next(2) << 6 | next(3)) - 0x10000;
                units.extend([0xd800 | (above >> 10) as u16, 0xdc00 | (above & 0x3ff) as u16]);
            }
        }
    }
    units
}

pub fn holds(text: &[u8], needle: &[u8]) -> bool {
    if has_half(needle) {
        let (text, needle) = (utf16(text), utf16(needle));
        return text.windows(needle.len()).any(|part| part == needle);
    }
    text.windows(needle.len()).any(|part| part == needle)
}

impl Document {
    pub fn string_hits(&self, lowered: &Lowered, needle: &[u8]) -> Hits {
        let store = &self.store;
        let mut hits = Hits { texts: Bits::new(store.texts.count), ids: Bits::new(store.tails.count) };
        if has_half(needle) {
            (0..store.texts.count).filter(|&text| holds(&self.lower(lowered, cell(TEXT, text as u32)), needle)).for_each(|text| hits.texts.set(text));
            (0..store.tails.count).filter(|&id| holds(&self.lower(lowered, cell(ID, id as u32)), needle)).for_each(|id| hits.ids.set(id));
            return hits;
        }
        scan(&store.texts, needle, |text| hits.texts.set(text));
        let cut = needle.iter().rposition(|&byte| byte == b'/' || byte == b'#').map_or(0, |at| at + 1);
        if cut == 0 {
            scan(&store.tails, needle, |id| hits.ids.set(id));
        }
        const HOLDS: u8 = 1;
        const ENDS_WITH_HEAD: u8 = 2;
        let mut prefixes = vec![0; store.prefixes.count];
        let mut any = false;
        scan(&store.prefixes, needle, |prefix| {
            prefixes[prefix] = HOLDS;
            any = true;
        });
        let (head, rest) = needle.split_at(cut);
        if cut > 0 && !rest.is_empty() {
            for (at, how) in prefixes.iter_mut().enumerate() {
                let prefix = store.prefixes.get(at);
                if *how == 0 && prefix.len() >= cut && prefix[prefix.len() - cut..].eq_ignore_ascii_case(head) {
                    *how = ENDS_WITH_HEAD;
                    any = true;
                }
            }
        }
        if any {
            for (ids, low, high) in store.prefix_of.parts(0, store.tails.count) {
                let known = &prefixes[low as usize..=(high as usize).min(prefixes.len() - 1)];
                if known.iter().all(|&how| how == 0) {
                    continue;
                }
                if known.iter().all(|&how| how == HOLDS) {
                    hits.ids.fill(ids);
                    continue;
                }
                for (id, prefix) in ids.clone().zip(store.prefix_of.numbers(ids)) {
                    let how = prefixes[prefix as usize];
                    if how == HOLDS || how == ENDS_WITH_HEAD && store.tails.get(id).get(..rest.len()).is_some_and(|tail| tail.eq_ignore_ascii_case(rest)) {
                        hits.ids.set(id);
                    }
                }
            }
        }
        scan(&lowered.strings, needle, |at| {
            let word = lowered.of[at];
            if kind(word) == ID { &mut hits.ids } else { &mut hits.texts }.set(payload(word));
        });
        hits
    }

    /// The elements with a string of the hits.
    pub fn element_hits(&self, hits: &Hits) -> Bits {
        let (store, places) = (&self.store, &self.store.places);
        if !hits.any() {
            return Bits::new(self.len());
        }
        // OWN in a pattern is the id whose code is the number of the element.
        let mut found = Bits::first(&hits.ids, self.len());
        for (group, _) in self.index.groups.iter().enumerate().filter(|(_, facts)| !facts.holds_own) {
            places.rows(group).for_each(|element| found.unset(element as usize));
        }
        let summaries = Hits { texts: hits.texts.summary(), ids: hits.ids.summary() };
        for group in 0..self.index.groups.len() {
            let rows = places.range(group);
            let pattern = &store.pattern[store.groups[group * 2] as usize..store.groups[group * 2 + 2] as usize];
            if pattern.iter().any(|&word| hits.has(word)) {
                places.rows(group).for_each(|element| found.set(element as usize));
                continue;
            }
            for &word in pattern.iter().filter(|&&word| kind(word) == COLUMN) {
                let from = store.column_at[payload(word)] as usize;
                if kind(store.values.get(from)) == ID {
                    self.column_hits(from, rows.clone(), &hits.ids, &summaries.ids, &mut found);
                } else {
                    self.column_hits(from, rows.clone(), &hits.texts, &summaries.texts, &mut found);
                }
            }
        }
        found
    }

    /// `rows` are the places of the elements in `members`, and the values of the column start at `from`.
    #[inline(never)]
    fn column_hits(&self, from: usize, rows: core::ops::Range<usize>, hits: &Bits, summary: &Bits, found: &mut Bits) {
        let values = &self.store.values;
        for (part, low, high) in values.parts(from, from + rows.len()) {
            // A block can lie over two columns of different kinds.
            if kind(low) == kind(high) && !summary.may_have(payload(low), payload(high)) {
                continue;
            }
            let first = rows.start + part.start - from;
            for (at, value) in values.numbers(part).enumerate() {
                if hits.has(payload(value)) {
                    found.set(self.store.places.members.get(first + at) as usize);
                }
            }
        }
    }

    /// An empty needle finds every element.
    pub fn search(&self, lowered: &Lowered, needle: &[u8]) -> Vec<u32> {
        if needle.is_empty() {
            return (0..self.len() as u32).collect();
        }
        self.element_hits(&self.string_hits(lowered, needle)).list()
    }

    /// The text of a cell in lower case.
    pub fn lower(&self, lowered: &Lowered, word: u32) -> Vec<u8> {
        lowered.get(word).map_or_else(|| self.store.text(word).to_ascii_lowercase(), <[u8]>::to_vec)
    }
}
