//! The links between elements, with the rules of src/model/links.ts. Links out of an element are read from its values, and only links into an id are stored.

use crate::column::{Bits, Entries, Links, bits_of, pair};
use crate::image::*;
use crate::store::Store;

pub const FROM: u8 = 0;
pub const TO: u8 = 1;
const NO_LINK: u8 = 255;

pub const PACKAGES: u32 = 0;
pub const FILES: u32 = 2;
pub const DOCUMENT_TAB: u32 = 5;

pub const CONTAINS: u32 = 0;
pub const DEPENDS: u32 = 1;
pub const DECLARED: u32 = 2;
pub const CONCLUDED: u32 = 3;

pub const RELATIONSHIP: u32 = 1;
pub const DOCUMENT: u32 = 2;
pub const COLLECTION: u32 = 4;
pub const SNIPPET: u32 = 8;
pub const VALUE_CLASS: u32 = 16;

// The order of ROLES in trial/tables.mjs, from 1.
const TYPE: usize = 1;
const NAME: usize = 2;
const SPDX_ID: usize = 3;
pub const AT_ID: usize = 4;
pub const RELATIONSHIP_TYPE: usize = 5;
const EXPRESSION: usize = 6;
pub const SNIPPET_FROM: usize = 7;
pub const HASHES: usize = 8;
pub const ELEMENT: usize = 9;
pub const ROOT_ELEMENT: usize = 10;
pub const FILE_KIND: usize = 11;
pub const ALGORITHM: usize = 12;
pub const HASH_VALUE: usize = 13;

/// Role -> place of the value in the pattern, or NONE.
pub type Fields = [u32; 14];

#[derive(Default)]
pub struct Tables {
    pub link: Vec<u8>,
    pub role: Vec<u8>,
    /// 4 words a kind: tab, relationship that the index follows, flags, place of the primary type.
    pub kinds: Vec<u32>,
}

pub struct Program {
    pub fields: Fields,
    pub own: u32,
    /// Where its places and codes start in `places` and `codes`: first the ends `from`, up to `ends` the ends `to`, then the property references.
    first: u32,
    count: u32,
    pub from: u32,
    pub ends: u32,
    /// An element can name an id twice under one key.
    repeats: bool,
    /// The pattern holds the id with the number of the element.
    pub holds_own: bool,
    pub tab: u32,
    pub fact: u32,
    pub flags: u32,
    pub primary_type: u32,
}

#[derive(Default)]
pub struct Index {
    pub programs: Vec<Program>,
    /// Cells of the pattern as `Store::place` gives them.
    places: Vec<u32>,
    codes: Vec<u8>,
    pub document: u32,
    pub counts: [u32; 7],
    /// Ids that an element has. Id code p stands for the id of element p, if p is the first with it.
    owned: Bits,
    /// Pairs of an id and an element, for every element of an id that several elements have, sorted.
    pub repeated: Vec<u64>,
    /// From the ends of relationships, with FROM or TO, and from the property references.
    pub ends_into: Links,
    pub references_into: Links,
    /// Elements of the Files tab.
    pub files: Bits,
    /// Elements that contain others.
    pub holders: Bits,
    /// Owners of files that no package contains, as pairs of file and owner, sorted.
    pub extra_owners: Vec<u64>,
    /// Snippets in the contents of the packages of their files, as pairs of package and snippet, sorted.
    pub extra_contents: Vec<u64>,
}

/// A store with its index.
#[derive(Default)]
pub struct Document {
    pub store: Store,
    pub tables: Tables,
    pub index: Index,
}

impl Document {
    pub fn len(&self) -> usize {
        self.store.places.count
    }
    pub fn at(&self, slot: u32, element: u32) -> u32 {
        self.store.at(slot, element)
    }
    pub fn fields(&self, slot: usize) -> Fields {
        let mut found = [NONE; 14];
        let mut at = slot + 1;
        for &key in self.store.shape(self.store.pattern[slot]) {
            let role = self.tables.role[key as usize] as usize;
            if role > 0 {
                found[role] = at as u32;
            }
            at = self.store.skip(at);
        }
        found
    }
    fn is_id(&self, slot: u32) -> bool {
        slot != NONE && self.store.kind_at(slot as usize) == ID
    }
    pub fn id_slot(&self, fields: &Fields) -> u32 {
        [fields[SPDX_ID], fields[AT_ID]].into_iter().find(|&slot| self.is_id(slot)).unwrap_or(NONE)
    }
    /// The places of the ids that refIds of the source reads.
    pub fn ref_slots(&self, slot: u32) -> Vec<u32> {
        let mut found = Vec::new();
        self.store.items(slot, |item| {
            let id = match self.store.kind_at(item) {
                ID => item as u32,
                OBJECT => self.id_slot(&self.fields(item)),
                _ => NONE,
            };
            if id != NONE {
                found.push(id);
            }
        });
        found
    }
    pub fn slot_of_link(&self, group: usize, link: u8) -> u32 {
        let top = self.store.groups[group * 2] as usize;
        let mut slot = top + 1;
        for &key in self.store.shape(self.store.pattern[top]) {
            if self.tables.link[key as usize] == link {
                return slot as u32;
            }
            slot = self.store.skip(slot);
        }
        NONE
    }
    pub fn program(&self, element: u32) -> &Program {
        &self.index.programs[self.store.places.group(element)]
    }
    pub fn tab(&self, element: u32) -> u32 {
        if element == self.index.document { DOCUMENT_TAB } else { self.program(element).tab }
    }
    pub fn own_id(&self, element: u32) -> u32 {
        match self.program(element).own {
            NONE => NONE,
            slot => self.at(slot, element) & PAYLOAD,
        }
    }
    /// The first element with the id, or NONE.
    pub fn owner(&self, id: u32) -> u32 {
        if self.index.owned.has(id as usize) { id } else { NONE }
    }
    pub fn owners_of_ids(&self, ids: impl Iterator<Item = u32>) -> impl Iterator<Item = u32> {
        ids.map(|id| self.owner(id)).filter(|&owner| owner != NONE)
    }
    fn ids_at(&self, element: u32, places: core::ops::Range<u32>) -> impl Iterator<Item = u32> + Clone {
        let row = self.store.places.row(element);
        self.index.places[places.start as usize..places.end as usize].iter().map(move |&place| self.store.value(place, row, element) & PAYLOAD)
    }
    pub fn sources(&self, relationship: u32) -> impl Iterator<Item = u32> + Clone {
        let program = self.program(relationship);
        self.ids_at(relationship, program.first..program.first + program.from)
    }
    pub fn targets(&self, relationship: u32) -> impl Iterator<Item = u32> + Clone {
        let program = self.program(relationship);
        self.ids_at(relationship, program.first + program.from..program.first + program.ends)
    }
    /// The property references of an element: each id once under a key.
    pub fn references(&self, element: u32) -> Vec<(u32, u8)> {
        let program = self.program(element);
        let places = program.first + program.ends..program.first + program.count;
        let codes = &self.index.codes[places.start as usize..places.end as usize];
        let found = self.ids_at(element, places).zip(codes.iter().copied());
        if !program.repeats {
            return found.collect();
        }
        let found: Vec<(u32, u8)> = found.collect();
        // From the top: 29 bits of the id, 8 of the code, 27 of the place.
        let mut sorted: Vec<u64> = found.iter().enumerate().map(|(at, &(id, code))| pair(id << 3 | code as u32 >> 5, (code as u32) << 27 | at as u32)).collect();
        sorted.sort_unstable();
        sorted.dedup_by_key(|pair| *pair >> 27);
        let mut kept: Vec<u32> = sorted.into_iter().map(|pair| pair as u32 & 0x7ff_ffff).collect();
        kept.sort_unstable();
        kept.into_iter().map(|at| found[at as usize]).collect()
    }
    pub fn elements_where(&self, test: impl Fn(&Program) -> bool) -> Vec<u32> {
        let mut found = Vec::new();
        for (group, program) in self.index.programs.iter().enumerate() {
            if test(program) {
                found.extend(self.store.places.rows(group));
            }
        }
        found.sort_unstable();
        found
    }
    pub fn has_text(&self, slot: u32, element: u32) -> bool {
        slot != NONE && self.store.kind_at(slot as usize) == TEXT && !self.store.texts.get(payload(self.at(slot, element))).is_empty()
    }
    /// The string of displayName of the source.
    pub fn label(&self, element: u32) -> u32 {
        let program = self.program(element);
        for slot in [program.fields[EXPRESSION], program.fields[NAME]] {
            if self.has_text(slot, element) {
                return self.at(slot, element);
            }
        }
        if program.own != NONE {
            return self.at(program.own, element);
        }
        let (mut place, mut label) = (0, cell(NULL, 0));
        self.store.items(program.fields[TYPE], |item| {
            if place == program.primary_type && self.store.kind_at(item) == TEXT {
                label = self.at(item as u32, element);
            }
            place += 1;
        });
        label
    }

    pub fn build_index(&mut self, tables: Tables) {
        self.tables = tables;
        self.index = Index::default();
        self.make_programs();
        self.count_tabs();
        self.find_owners();
        self.index.ends_into = Links::new(self.store.tails.count, 1, |entries| self.each_edge::<true>(entries));
        self.index.references_into = Links::new(self.store.tails.count, bits_of(self.index.codes.iter().copied().max().unwrap_or(0) as usize), |entries| self.each_edge::<false>(entries));
        self.place_files();
    }

    fn make_programs(&mut self) {
        let (mut slots, mut codes) = (Vec::new(), Vec::new());
        let mut programs = Vec::with_capacity(self.store.groups.len() / 2 - 1);
        for group in 0..self.store.groups.len() / 2 - 1 {
            let top = self.store.groups[group * 2] as usize;
            let facts_at = self.store.groups[group * 2 + 1] as usize * 4;
            let facts = &self.tables.kinds[facts_at..facts_at + 4];
            let first = slots.len();
            let mut from = 0;
            if facts[2] & RELATIONSHIP != 0 {
                slots.extend(self.ref_slots(self.slot_of_link(group, FROM)));
                from = slots.len() - first;
                codes.resize(slots.len(), FROM);
                slots.extend(self.ref_slots(self.slot_of_link(group, TO)));
                codes.resize(slots.len(), TO);
            }
            let ends = slots.len() - first;
            self.linked(top, &mut slots, &mut codes);
            let mut seen = [false; 256];
            let repeats = codes[first + ends..].iter().any(|&code| core::mem::replace(&mut seen[code as usize], true));
            let fields = self.fields(top);
            programs.push(Program {
                own: self.id_slot(&fields),
                fields,
                first: first as u32,
                count: (slots.len() - first) as u32,
                from: from as u32,
                ends: ends as u32,
                repeats,
                holds_own: self.store.pattern[top..self.store.groups[group * 2 + 2] as usize].iter().any(|&word| kind(word) == OWN),
                tab: facts[0],
                fact: facts[1],
                flags: facts[2],
                primary_type: facts[3],
            });
        }
        self.index.places = slots.into_iter().map(|slot| self.store.place(slot)).collect();
        self.index.codes = codes;
        self.index.programs = programs;
    }

    fn linked(&self, slot: usize, slots: &mut Vec<u32>, codes: &mut Vec<u8>) -> usize {
        let mut at = slot + 1;
        for &key in self.store.shape(self.store.pattern[slot]) {
            let code = self.tables.link[key as usize];
            at = if code == NO_LINK || code <= TO { self.store.skip(at) } else { self.reference_slots(at, code, slots, codes) };
        }
        at
    }
    fn reference_slots(&self, mut slot: usize, code: u8, slots: &mut Vec<u32>, codes: &mut Vec<u8>) -> usize {
        match self.store.kind_at(slot) {
            ID => {
                slots.push(slot as u32);
                codes.push(code);
                slot + 1
            }
            ARRAY => {
                let count = payload(self.store.pattern[slot]);
                slot += 1;
                for _ in 0..count {
                    slot = self.reference_slots(slot, code, slots, codes);
                }
                slot
            }
            OBJECT => {
                let id = self.id_slot(&self.fields(slot));
                if id != NONE {
                    slots.push(id);
                    codes.push(code);
                }
                self.linked(slot, slots, codes)
            }
            _ => slot + 1,
        }
    }

    fn count_tabs(&mut self) {
        let index = &mut self.index;
        index.document = NONE;
        for (group, program) in index.programs.iter().enumerate() {
            let range = self.store.places.range(group);
            let rows = range.len() as u32;
            let shown = if program.flags & RELATIONSHIP != 0 { program.from.max(1) * (program.ends - program.from).max(1) } else { 1 };
            index.counts[program.tab as usize] += rows * shown;
            if program.flags & DOCUMENT != 0 {
                index.document = index.document.min(self.store.places.members.get(range.start));
            }
        }
        if index.document != NONE {
            index.counts[DOCUMENT_TAB as usize] += 1;
            index.counts[index.programs[self.store.places.group(index.document)].tab as usize] -= 1;
        }
    }

    fn find_owners(&mut self) {
        let mut owned = Bits::new(self.store.tails.count);
        let mut repeated = Vec::new();
        for (group, program) in self.index.programs.iter().enumerate().filter(|(_, program)| program.own != NONE) {
            for element in self.store.places.rows(group) {
                let id = self.at(program.own, element) & PAYLOAD;
                if id == element {
                    owned.set(id as usize);
                } else {
                    repeated.extend([pair(id, id), pair(id, element)]);
                }
            }
        }
        repeated.sort_unstable();
        repeated.dedup();
        self.index.owned = owned;
        self.index.repeated = repeated;
    }

    /// Visits all ends of relationships, or all property references, in document order.
    fn each_edge<const ENDS: bool>(&self, entries: &mut Entries) {
        let mut next_row = vec![0; self.index.programs.len()];
        for from in (0..self.len()).step_by(1024) {
            self.edges_of::<ENDS>(from as u32..(from + 1024).min(self.len()) as u32, &mut next_row, entries);
        }
    }

    // Not one loop over all elements: a browser puts its faster code of a function in place only at the next call.
    #[inline(never)]
    fn edges_of<const ENDS: bool>(&self, elements: core::ops::Range<u32>, next_row: &mut [u32], entries: &mut Entries) {
        for element in elements {
            let group = self.store.places.group(element);
            let program = &self.index.programs[group];
            let row = next_row[group] as usize;
            next_row[group] += 1;
            if !ENDS && program.repeats {
                self.references(element).into_iter().for_each(|(id, code)| entries.add(id as usize, element, code));
                continue;
            }
            let places = if ENDS { program.first..program.first + program.ends } else { program.first + program.ends..program.first + program.count };
            for at in places {
                let id = self.store.value(self.index.places[at as usize], row, element) & PAYLOAD;
                entries.add(id as usize, element, self.index.codes[at as usize]);
            }
        }
    }
}

/// The numbers without repeats, in the order of their first places.
pub fn distinct(numbers: impl Iterator<Item = u32>) -> Vec<u32> {
    let mut found: Vec<u64> = numbers.enumerate().map(|(at, number)| pair(number, at as u32)).collect();
    if found.len() > 1 {
        found.sort_unstable();
        found.dedup_by_key(|pair| *pair >> 32);
        found.iter_mut().for_each(|pair| *pair = pair.rotate_left(32));
        found.sort_unstable();
        found.iter_mut().for_each(|pair| *pair = pair.rotate_left(32));
    }
    found.into_iter().map(|pair| (pair >> 32) as u32).collect()
}
