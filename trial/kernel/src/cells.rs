//! The cells of the tabs Packages and Files, with the rules of packageCells and fileCells in src/model/tables.ts.
//!
//! A cell is one word. TEXT and ID: the string. LITERAL: the first line of a text. ARRAY: a list in `lists`.
//! OWN: a number. COLUMN: a string of `given`. NULL: nothing. In a list, OBJECT is an element, shown by its label, and ID an id that no element has.

use crate::tabs::*;
use spdx3_rs::column::{Bits, of_key, pair};
use spdx3_rs::image::*;
use spdx3_rs::index::distinct;
use spdx3_rs::intern::Interned;
use spdx3_rs::search::{Hits, Lowered, holds};

enum Reads {
    Name,
    Id,
    Type,
    Text(usize),
    FirstLine(usize),
    Refs(usize),
    Related(&'static str),
    Hashes,
    PackageUrls,
    Identifiers(&'static [&'static [u8]]),
    Notice,
    Files,
    DependencyCount,
    Dependencies,
    Kind,
    Packages,
    /// JS computes these cells and hands them in.
    Given,
}

/// The order of COLUMNS in trial/rows.mjs.
const COLUMNS: [Reads; 26] = [
    Reads::Name,
    Reads::Id,
    Reads::Type,
    Reads::Text(VERSION),
    Reads::Refs(SUPPLIER),
    Reads::Refs(ORIGINATOR),
    Reads::Text(DOWNLOAD),
    Reads::Hashes,
    Reads::Text(HOME_PAGE),
    Reads::Related("hasConcludedLicense"),
    Reads::Related("hasDeclaredLicense"),
    Reads::FirstLine(COPYRIGHT),
    Reads::PackageUrls,
    Reads::Identifiers(&[b"cpe22", b"cpe23"]),
    Reads::Notice,
    Reads::FirstLine(COMMENT),
    Reads::Text(PURPOSE),
    Reads::Files,
    Reads::DependencyCount,
    Reads::Dependencies,
    Reads::Given,
    Reads::Given,
    Reads::Kind,
    Reads::Packages,
    Reads::Refs(SNIPPET_FROM),
    Reads::Text(CONTENT_TYPE),
];

pub const COLUMN_COUNT: usize = COLUMNS.len();

pub fn given_columns() -> impl Iterator<Item = usize> {
    (0..COLUMN_COUNT).filter(|&column| matches!(COLUMNS[column], Reads::Given))
}

pub fn columns_of(tab: u8) -> &'static [usize] {
    match tab {
        PACKAGES => &[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
        _ => &[0, 1, 7, 9, 10, 11, 15, 16, 22, 23, 24, 25],
    }
}

// What stands beside a list in `lists`: a comma or a line end is between its items, or they are pairs of an algorithm, or NULL, and the value of a hash.
const COMMA: u32 = 0;
const LINE: u32 = 1;
const HASH: u32 = 2;

const KINDS: [&str; 3] = ["snippet", "directory", "file"];

/// A string from JS: as shown, in lower case, and the length of the part that a filter counts.
struct Given {
    shown: Vec<u8>,
    lower: Vec<u8>,
    value: usize,
}

pub struct Cells {
    pub lists: Interned,
    given: Vec<Given>,
    /// Column, then pairs of an element and a cell, sorted.
    given_cells: [Vec<u64>; COLUMN_COUNT],
}

impl Default for Cells {
    fn default() -> Cells {
        let given = KINDS.map(|kind| Given { shown: kind.into(), lower: kind.into(), value: kind.len() });
        Cells { lists: Interned::new(), given: given.into(), given_cells: Default::default() }
    }
}

pub fn first_line(text: &[u8]) -> &[u8] {
    let line = text.split(|&byte| byte == b'\n').next().unwrap_or(text);
    if line.len() < text.len() { line.strip_suffix(b"\r").unwrap_or(line) } else { line }
}

/// individualLabel of the source, for an id that no element has.
fn individual_label(id: &[u8]) -> Option<&'static [u8]> {
    let rest = id.strip_prefix(b"http")?;
    let rest = rest.strip_prefix(b"s").unwrap_or(rest).strip_prefix(b"://spdx.org/rdf/")?;
    let mut parts = rest.split(|&byte| byte == b'/');
    let (version, terms, namespace, name) = (parts.next()?, parts.next()?, parts.next()?, parts.next()?);
    if parts.next().is_some() || version.is_empty() || terms != b"terms" || namespace.is_empty() || !namespace.iter().all(u8::is_ascii_alphabetic) {
        return None;
    }
    match name {
        b"NoneElement" | b"NoneLicense" => Some(b"NONE"),
        b"NoAssertionElement" | b"NoAssertionLicense" => Some(b"NOASSERTION"),
        _ => None,
    }
}

/// Is it one of NO_TEXT in the source, with white space of JavaScript around it?
fn says_nothing(text: &[u8]) -> bool {
    let is_space = |character: char| character == '\u{feff}' || character != '\u{85}' && character.is_whitespace();
    core::str::from_utf8(text).is_ok_and(|text| matches!(text.trim_matches(is_space), "" | "NONE" | "NOASSERTION"))
}

/// The length of a text in WTF-8 as JavaScript counts it.
fn utf16_length(text: &[u8]) -> u32 {
    text.iter().map(|&byte| (byte & 0xc0 != 0x80) as u32 + (byte >= 0xf0) as u32).sum()
}

/// A needle, and the strings that hold it.
pub struct Needle<'a> {
    text: &'a [u8],
    hits: Hits,
    lowered: &'a Lowered,
}

impl<'a> Needle<'a> {
    pub fn new(tabs: &Tabs, lowered: &'a Lowered, text: &'a [u8]) -> Needle<'a> {
        Needle { text, hits: tabs.string_hits(lowered, text), lowered }
    }
    pub fn elements(&self, tabs: &Tabs) -> Bits {
        tabs.element_hits(&self.hits)
    }
}

/// The parts of drawn cells: 3 words for each, the end of its text, the end of its second text, and a number.
#[derive(Default)]
pub struct Batch {
    pub parts: Vec<u32>,
    pub bytes: Vec<u8>,
}

impl Batch {
    fn part(&mut self, texts: [&[u8]; 2], number: u32) {
        for text in texts {
            self.bytes.extend_from_slice(text);
            self.parts.push(self.bytes.len() as u32);
        }
        self.parts.push(number);
    }
}

impl Tabs {
    fn text_cell(&self, slot: u32, element: u32) -> u32 {
        if self.has_text(slot, element) { self.at(slot, element) } else { cell(NULL, 0) }
    }
    /// The nodes of inlineOrReferencedNodes of the source, each with the element that holds its values.
    pub fn nodes(&self, element: u32, field: usize, mut visit: impl FnMut(u32, &Fields)) {
        self.store.items(self.fields_of(element)[field], |item| {
            let id = match self.store.kind_at(item) {
                ID => item as u32,
                OBJECT => match self.store.shape(self.store.pattern[item]) {
                    &[key] if self.store.keys.get(key as usize) == b"@id" => self.id_slot(item),
                    _ => NONE,
                },
                _ => return,
            };
            if id == NONE {
                return visit(element, &self.fields(item));
            }
            let id = self.at(id, element) & PAYLOAD;
            let node = self.owner(id);
            // A blank node, or an element whose class is no Element, is a value.
            if node != NONE && (self.plan(node).is_value || self.store.text(cell(ID, id)).starts_with(b"_:")) {
                visit(node, self.fields_of(node));
            }
        });
    }
    /// The algorithm of each hash, or NULL, and its value.
    fn hashes(&self, element: u32, found: &mut Vec<u32>) {
        self.nodes(element, HASHES, |holder, fields| {
            let value = self.text_cell(fields[HASH_VALUE], holder);
            if kind(value) != NULL {
                found.extend([self.text_cell(fields[ALGORITHM], holder), value]);
            }
        });
    }
    fn identifiers(&self, element: u32, types: &[&[u8]], found: &mut Vec<u32>) {
        self.nodes(element, IDENTIFIERS, |holder, fields| {
            let (of, value) = (self.text_cell(fields[IDENTIFIER_TYPE], holder), self.text_cell(fields[IDENTIFIER], holder));
            if kind(value) != NULL && types.contains(&&*self.store.text(of)) {
                found.push(value);
            }
        });
    }
    /// The strings of a value that is a string or a list.
    fn strings(&self, element: u32, field: usize, mut visit: impl FnMut(u32)) {
        self.store.items(self.fields_of(element)[field], |item| {
            if self.store.kind_at(item) == TEXT {
                visit(self.at(item as u32, element));
            }
        });
    }
    fn chip(&self, id: u32) -> u32 {
        match self.owner(id) {
            NONE => cell(ID, id),
            element => cell(OBJECT, element),
        }
    }
    fn id_text(&self, element: u32) -> Vec<u8> {
        match self.own_id(element) {
            NONE => Vec::new(),
            id => self.store.text(cell(ID, id)),
        }
    }
}

impl Cells {
    /// Takes strings and cells from JS in place of the ones before: the number of strings, 3 words for each with the ends of its text, of the counted part and of its lower case, then column, element and the end of the strings of each cell, and the bytes.
    pub fn give(&mut self, words: &[u32], bytes: &[u8]) {
        let (texts, cells) = words[1..].split_at(words[0] as usize * 3);
        self.given.truncate(KINDS.len());
        self.given_cells = Default::default();
        let mut from = 0;
        for ends in texts.chunks_exact(3) {
            let [shown, value, lower] = [ends[0], ends[1], ends[2]].map(|end| end as usize);
            self.given.push(Given { shown: bytes[from..shown].to_vec(), lower: bytes[shown..lower].to_vec(), value: value - from });
            from = lower;
        }
        let mut from = 0;
        for word in cells.chunks_exact(3) {
            let list: Vec<u32> = (from..word[2]).map(|at| cell(COLUMN, KINDS.len() as u32 + at)).collect();
            from = word[2];
            let code = self.list(&list, COMMA);
            self.given_cells[word[0] as usize].push(pair(word[1], code));
        }
        self.given_cells.iter_mut().for_each(|cells| cells.sort_unstable());
    }

    fn list(&mut self, items: &[u32], between: u32) -> u32 {
        if items.is_empty() {
            return cell(NULL, 0);
        }
        let bytes: Vec<u8> = items.iter().flat_map(|item| item.to_le_bytes()).collect();
        cell(ARRAY, self.lists.code(&bytes, between))
    }
    fn items(&self, word: u32) -> impl Iterator<Item = u32> + Clone {
        let bytes = if kind(word) == ARRAY { self.lists.strings.get(payload(word)) } else { &[] };
        bytes.chunks_exact(4).map(|item| u32::from_le_bytes(item.try_into().unwrap()))
    }

    /// `seen` is empty before and after.
    pub fn cell(&mut self, tabs: &Tabs, column: usize, element: u32, seen: &mut Bits) -> u32 {
        let plan = tabs.plan(element);
        let text = |field: usize| tabs.text_cell(plan.fields[field], element);
        let elements = |found: &mut dyn Iterator<Item = u32>| found.map(|element| cell(OBJECT, element)).collect::<Vec<_>>();
        let list = match COLUMNS[column] {
            Reads::Name => {
                let (name, id) = (text(NAME), tabs.own_id(element));
                return if id == NONE {
                    if kind(name) == NULL { tabs.kind(element).class_cell } else { name }
                } else if kind(name) == NULL || tabs.store.text(name) == tabs.store.text(cell(ID, id)) {
                    cell(ID, id)
                } else {
                    name
                };
            }
            Reads::Id => {
                return match tabs.own_id(element) {
                    NONE => cell(NULL, 0),
                    id => cell(ID, id),
                };
            }
            Reads::Type => return tabs.kind(element).class_cell,
            Reads::Text(field) => return text(field),
            Reads::FirstLine(field) => {
                let word = text(field);
                let is_cut = kind(word) == TEXT && tabs.store.texts.get(payload(word)).contains(&b'\n');
                return if is_cut { cell(LITERAL, payload(word) as u32) } else { word };
            }
            Reads::Hashes => {
                let mut found = Vec::new();
                tabs.hashes(element, &mut found);
                return self.list(&found, HASH);
            }
            Reads::Kind => {
                let is_directory = || kind(text(FILE_KIND)) == TEXT && tabs.store.text(text(FILE_KIND)) == b"directory";
                return cell(COLUMN, if plan.is_snippet { 0 } else if is_directory() { 1 } else { 2 });
            }
            Reads::Files => return cell(OWN, tabs.contents(element, seen).iter().filter(|&&member| tabs.files.has(member as usize)).count() as u32),
            Reads::DependencyCount => return cell(OWN, tabs.dependencies(element).len() as u32),
            Reads::Given => return of_key(&self.given_cells[column], element).next().unwrap_or(cell(NULL, 0)),
            Reads::Refs(field) => distinct(tabs.ref_slots(plan.fields[field]).into_iter().map(|slot| tabs.at(slot, element) & PAYLOAD)).into_iter().map(|id| tabs.chip(id)).collect(),
            Reads::Related(of) => tabs.related(element, of).into_iter().map(|id| tabs.chip(id)).collect(),
            Reads::Dependencies => elements(&mut tabs.dependencies(element).into_iter()),
            Reads::Packages => elements(&mut tabs.owners(element)),
            Reads::PackageUrls => {
                let mut found = Vec::new();
                tabs.strings(element, PACKAGE_URL, |word| found.push(word));
                tabs.identifiers(element, &[b"packageUrl", b"purl"], &mut found);
                distinct(found.into_iter())
            }
            Reads::Identifiers(types) => {
                let mut found = Vec::new();
                tabs.identifiers(element, types, &mut found);
                found
            }
            Reads::Notice => {
                let mut contents = tabs.contents(element, seen);
                contents.sort_unstable();
                let mut found = Vec::new();
                for holder in [element].into_iter().chain(contents) {
                    for field in [COPYRIGHT, ATTRIBUTION] {
                        tabs.strings(holder, field, |word| found.push(word));
                    }
                }
                let mut found = distinct(found.into_iter());
                found.retain(|&word| !says_nothing(tabs.store.texts.get(payload(word))));
                return self.list(&found, LINE);
            }
        };
        self.list(&list, COMMA)
    }

    /// Adds the text of a cell, in lower case if `lowered` is there.
    pub fn push_text(&self, tabs: &Tabs, word: u32, lowered: Option<&Lowered>, out: &mut Vec<u8>) {
        let string = |word: u32, out: &mut Vec<u8>| match lowered {
            Some(lowered) => out.extend(tabs.lower(lowered, word)),
            None => tabs.store.push_text(out, word),
        };
        match kind(word) {
            LITERAL => {
                let mut text = Vec::new();
                string(cell(TEXT, payload(word) as u32), &mut text);
                out.extend_from_slice(first_line(&text));
            }
            ARRAY => {
                let between: [&[u8]; 2] = match self.lists.beside[payload(word)] {
                    COMMA => [b", ", b", "],
                    LINE => [b"\n", b"\n"],
                    _ => [b"\n", b": "],
                };
                let mut last = NULL;
                for (at, item) in self.items(word).enumerate() {
                    if at > 0 && last != NULL {
                        out.extend_from_slice(between[at % 2]);
                    }
                    last = kind(item);
                    match kind(item) {
                        OBJECT => string(tabs.label(payload(item) as u32), out),
                        ID => match individual_label(&tabs.store.text(item)) {
                            Some(label) if lowered.is_some() => out.extend(label.to_ascii_lowercase()),
                            Some(label) => out.extend_from_slice(label),
                            None => string(item, out),
                        },
                        COLUMN => self.push_given(item, lowered, out),
                        _ => string(item, out),
                    }
                }
            }
            OWN => out.extend_from_slice(payload(word).to_string().as_bytes()),
            COLUMN => self.push_given(word, lowered, out),
            _ => string(word, out),
        }
    }
    fn push_given(&self, word: u32, lowered: Option<&Lowered>, out: &mut Vec<u8>) {
        let given = &self.given[payload(word)];
        out.extend_from_slice(if lowered.is_some() { &given.lower } else { &given.shown });
    }
    /// The strings of a cell that shows one hash. Many cells do, and need no copy of their text.
    pub fn hash<'a>(&self, tabs: &'a Tabs, word: u32) -> Option<[&'a [u8]; 3]> {
        let mut items = self.items(word);
        let (Some(algorithm), Some(value), None) = (items.next(), items.next(), items.next()) else { return None };
        let is_hash = self.lists.beside[payload(word)] == HASH && kind(algorithm) == TEXT;
        is_hash.then(|| [tabs.store.texts.get(payload(algorithm)), b": ", tabs.store.texts.get(payload(value))])
    }
    pub fn text(&self, tabs: &Tabs, word: u32) -> Vec<u8> {
        let mut text = Vec::new();
        self.push_text(tabs, word, None, &mut text);
        text
    }

    /// Does the shown text hold the needle?
    pub fn holds(&self, tabs: &Tabs, word: u32, needle: &Needle) -> bool {
        let hits = &needle.hits;
        let whole = || {
            let mut text = Vec::new();
            self.push_text(tabs, word, Some(needle.lowered), &mut text);
            holds(&text, needle.text)
        };
        match kind(word) {
            TEXT | ID => hits.has(word),
            NULL => false,
            LITERAL => hits.texts.has(payload(word)) && whole(),
            // A needle has no space at its ends, so only one of these takes it over two items.
            ARRAY if !needle.text.iter().any(|byte| b",:\n".contains(byte)) => self.items(word).any(|item| match kind(item) {
                OBJECT => hits.has(tabs.label(payload(item) as u32)),
                TEXT => hits.has(item),
                NULL => false,
                _ => self.items_hold(tabs, item, needle),
            }),
            _ => whole(),
        }
    }
    fn items_hold(&self, tabs: &Tabs, item: u32, needle: &Needle) -> bool {
        if kind(item) == COLUMN {
            return holds(&self.given[payload(item)].lower, needle.text);
        }
        individual_label(&tabs.store.text(item)).map_or_else(|| needle.hits.has(item), |label| holds(&label.to_ascii_lowercase(), needle.text))
    }

    /// The values that a filter offers for a cell, and whether each is shown as an identifier. A value can come more than once.
    pub fn each_value(&self, tabs: &Tabs, word: u32, mut visit: impl FnMut(&[u8], bool)) {
        if kind(word) != ARRAY {
            return visit(&self.text(tabs, word), kind(word) == ID);
        }
        for item in self.items(word) {
            let (value, is_identifier) = match kind(item) {
                OBJECT => {
                    let label = tabs.store.text(tabs.label(payload(item) as u32));
                    let is_identifier = label == tabs.id_text(payload(item) as u32);
                    (label, is_identifier)
                }
                COLUMN => {
                    let given = &self.given[payload(item)];
                    (given.shown[..given.value].to_vec(), false)
                }
                _ => {
                    let id = tabs.store.text(item);
                    individual_label(&id).map_or_else(|| (id.clone(), true), |label| (label.to_vec(), false))
                }
            };
            visit(&value, is_identifier);
        }
    }

    /// Adds the parts of a cell as trial/rows.mjs reads them.
    pub fn draw(&self, tabs: &Tabs, column: usize, element: u32, word: u32, batch: &mut Batch) {
        match COLUMNS[column] {
            Reads::Given => {}
            Reads::Id => {
                let own = tabs.own_id(element);
                // 1 and 2 for the property that holds the id, 0 for none.
                let key = if own == NONE { 0 } else { 1 + (tabs.id_key(element) == "@id") as u32 };
                batch.part([&self.text(tabs, word), b""], key);
            }
            Reads::FirstLine(_) if kind(word) == LITERAL => batch.part([tabs.store.texts.get(payload(word)), b""], 0),
            Reads::Files | Reads::DependencyCount => batch.part([b"", b""], payload(word) as u32),
            Reads::Hashes => {
                let items: Vec<u32> = self.items(word).collect();
                for hash in items.chunks_exact(2) {
                    let mut text = tabs.store.text(hash[0]);
                    if !text.is_empty() {
                        text.extend_from_slice(b": ");
                    }
                    let lead = utf16_length(&text);
                    tabs.store.push_text(&mut text, hash[1]);
                    batch.part([&text, b""], lead);
                }
            }
            Reads::Notice => self.items(word).for_each(|item| batch.part([tabs.store.texts.get(payload(item)), b""], 0)),
            Reads::Refs(_) | Reads::Related(_) | Reads::Dependencies | Reads::Packages => {
                for item in self.items(word) {
                    if kind(item) == OBJECT {
                        let element = payload(item) as u32;
                        batch.part([&tabs.store.text(tabs.label(element)), &tabs.id_text(element)], element);
                    } else {
                        let id = tabs.store.text(item);
                        batch.part([individual_label(&id).unwrap_or(&id), &id], NONE);
                    }
                }
            }
            _ => batch.part([&self.text(tabs, word), b""], (kind(word) == ID) as u32),
        }
    }
}
