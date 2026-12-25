//! The elements as JSON with an indent of 2, each element two levels deep.

use crate::image::*;
use crate::index::Document;
use crate::store::Store;
use core::arch::wasm32::*;

/// The JSON of a group: `bytes` up to the first place, the value of that place, the bytes up to the next one.
struct Template {
    bytes: Vec<u8>,
    places: Vec<(u32, u32)>,
}

#[derive(Default)]
pub struct Export {
    templates: Vec<Option<Template>>,
    /// The row of the next element of each group.
    next_row: Vec<u32>,
    element: u32,
}

fn new_line(out: &mut Vec<u8>, depth: usize) {
    out.push(b'\n');
    out.resize(out.len() + depth, b' ');
}

/// The inside of a JSON string, as JSON.stringify writes it.
pub fn escape(out: &mut Vec<u8>, text: &[u8]) {
    let (mut at, mut copied) = (0, 0);
    while at < text.len() {
        if at + 16 <= text.len() {
            // SAFETY: the load ends at or before the end of text.
            let block = unsafe { v128_load(text.as_ptr().add(at).cast()) };
            let quotes = v128_or(i8x16_eq(block, i8x16_splat(b'"' as i8)), i8x16_eq(block, i8x16_splat(b'\\' as i8)));
            let others = v128_or(u8x16_lt(block, u8x16_splat(32)), u8x16_eq(block, u8x16_splat(0xed)));
            match i8x16_bitmask(v128_or(quotes, others)) {
                0 => {
                    at += 16;
                    continue;
                }
                mask => at += mask.trailing_zeros() as usize,
            }
        }
        let byte = text[at];
        let lone = byte == 0xed && text[at + 1] >= 0xa0;
        if byte >= 32 && byte != b'"' && byte != b'\\' && !lone {
            at += 1;
            continue;
        }
        out.extend_from_slice(&text[copied..at]);
        let hex = |digit: u16| b"0123456789abcdef"[digit as usize & 15];
        let unit = if lone { 0xd000 | (text[at + 1] as u16 & 63) << 6 | text[at + 2] as u16 & 63 } else { byte as u16 };
        match byte {
            b'"' | b'\\' => out.extend([b'\\', byte]),
            8 => out.extend(b"\\b"),
            9 => out.extend(b"\\t"),
            10 => out.extend(b"\\n"),
            12 => out.extend(b"\\f"),
            13 => out.extend(b"\\r"),
            _ => out.extend([b'\\', b'u', hex(unit >> 12), hex(unit >> 8), hex(unit >> 4), hex(unit)]),
        }
        at += if lone { 3 } else { 1 };
        copied = at;
    }
    out.extend_from_slice(&text[copied..]);
}

impl Store {
    fn write_string(&self, out: &mut Vec<u8>, word: u32) {
        let at = payload(word);
        match kind(word) {
            ID if self.escapes_ids => self.id_parts(at).iter().for_each(|part| escape(out, part)),
            ID => self.push_text(out, word),
            LITERAL => out.extend_from_slice(self.texts.get(at)),
            _ => escape(out, self.texts.get(at)),
        }
    }

    fn template(&self, slot: usize, depth: usize, template: &mut Template) -> usize {
        let word = self.pattern[slot];
        let out = &mut template.bytes;
        match kind(word) {
            NULL => out.extend_from_slice(b"null"),
            OBJECT | ARRAY => {
                let shape = if kind(word) == OBJECT { self.shape(word) } else { &[] };
                let count = if kind(word) == OBJECT { shape.len() } else { payload(word) };
                let [open, close] = if kind(word) == OBJECT { *b"{}" } else { *b"[]" };
                out.push(open);
                let mut at = slot + 1;
                for item in 0..count {
                    let out = &mut template.bytes;
                    if item > 0 {
                        out.push(b',');
                    }
                    new_line(out, depth + 2);
                    if let Some(&key) = shape.get(item) {
                        out.push(b'"');
                        escape(out, self.keys.get(key as usize));
                        out.extend_from_slice(b"\": ");
                    }
                    at = self.template(at, depth + 2, template);
                }
                if count > 0 {
                    new_line(&mut template.bytes, depth);
                }
                template.bytes.push(close);
                return at;
            }
            _ => {
                let quoted = self.kind_at(slot) != LITERAL;
                if quoted {
                    out.push(b'"');
                }
                match kind(word) {
                    COLUMN => template.places.push((out.len() as u32, self.column_at[payload(word)])),
                    OWN => template.places.push((out.len() as u32, NONE)),
                    _ => self.write_string(out, word),
                }
                if quoted {
                    out.push(b'"');
                }
            }
        }
        slot + 1
    }

    /// `bytes` and the template of a group behind them.
    fn group_template(&self, group: usize, bytes: Vec<u8>) -> Template {
        let mut template = Template { bytes, places: Vec::new() };
        self.template(self.groups[group * 2] as usize, 4, &mut template);
        template
    }

    fn part_template(&self, group: usize, is_wanted: impl Fn(&[u8]) -> bool) -> Template {
        let mut template = Template { bytes: vec![b'{'], places: Vec::new() };
        let top = self.groups[group * 2] as usize;
        let mut at = top + 1;
        for key in self.shape(self.pattern[top]).iter().map(|&key| self.keys.get(key as usize)) {
            if !is_wanted(key) {
                at = self.skip(at);
                continue;
            }
            template.bytes.extend_from_slice(if template.bytes.len() > 1 { b",\"" } else { b"\"" });
            escape(&mut template.bytes, key);
            template.bytes.extend_from_slice(b"\":");
            at = self.template(at, 0, &mut template);
        }
        template.bytes.push(b'}');
        template
    }

    fn fill(&self, template: &Template, out: &mut Vec<u8>, element: u32, row: usize) {
        let mut copied = 0;
        for &(end, column) in &template.places {
            out.extend_from_slice(&template.bytes[copied..end as usize]);
            copied = end as usize;
            self.write_string(out, if column == NONE { cell(ID, element) } else { self.values.get(column as usize + row) });
        }
        out.extend_from_slice(&template.bytes[copied..]);
    }
}

impl Document {
    /// The JSON of some elements, with a comma between them. `is_wanted` tells which properties of a group are written.
    pub fn write_elements(&self, elements: &[u32], is_wanted: impl Fn(usize, &[u8]) -> bool) -> Vec<u8> {
        let mut out = Vec::new();
        let mut templates: Vec<Option<Template>> = self.index.groups.iter().map(|_| None).collect();
        for &element in elements {
            if !out.is_empty() {
                out.push(b',');
            }
            let places = &self.store.places;
            let group = places.group(element);
            let template = templates[group].get_or_insert_with(|| self.store.part_template(group, |key| is_wanted(group, key)));
            self.store.fill(template, &mut out, element, places.row(element));
        }
        out
    }

    /// Writes elements from `from` on until `out` holds `size` bytes, and gives the next element.
    pub fn export(&self, state: &mut Export, out: &mut Vec<u8>, from: u32, size: usize) -> u32 {
        if from == 0 || from != state.element {
            state.templates = self.index.groups.iter().map(|_| None).collect();
            state.next_row = vec![0; self.index.groups.len()];
            (0..from).for_each(|element| state.next_row[self.store.places.group(element)] += 1);
        }
        out.clear();
        out.reserve_exact(size + (1 << 16));
        let mut element = from;
        while (element as usize) < self.len() && out.len() < size {
            out.extend_from_slice(if element == 0 { b"\n    " } else { b",\n    " });
            let group = self.store.places.group(element);
            let row = state.next_row[group];
            state.next_row[group] += 1;
            let rows = self.store.places.range(group).len();
            if rows == 1 {
                // A group of one element has no places.
                *out = self.store.group_template(group, core::mem::take(out)).bytes;
            } else {
                let template = state.templates[group].get_or_insert_with(|| self.store.group_template(group, Vec::new()));
                self.store.fill(template, out, element, row as usize);
                if row as usize + 1 == rows {
                    state.templates[group] = None;
                }
            }
            element += 1;
        }
        state.element = element;
        element
    }
}
