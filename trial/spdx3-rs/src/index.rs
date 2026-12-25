//! The elements and the links between them. Links out of an element are read from its values, and only links into an id are stored.

use crate::class;
use crate::column::{Bits, Entries, Links, bits_of, pair};
use crate::image::*;
use crate::pause::{Pace, pause};
use crate::schema::REFERENCE_KEYS;
use crate::store::Store;

pub const FROM: u8 = 0;
pub const TO: u8 = 1;
const NO_LINK: u8 = 255;

/// Facts that all elements with equal types and an equal relationship type share.
pub struct Kind {
    /// The name of the primary type, or nothing.
    pub class: String,
    /// The primary type as a cell, or NULL.
    pub class_cell: u32,
    pub is_relationship: bool,
    /// The relationship type, or nothing.
    pub relationship_type: Vec<u8>,
    /// The relationship type as a cell, or NULL.
    pub relationship_cell: u32,
}

/// Facts that all elements of a group share.
pub struct Group {
    pub kind: u32,
    /// The slot of its id, or NONE.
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
}

#[derive(Default)]
pub struct Index {
    pub kinds: Vec<Kind>,
    pub groups: Vec<Group>,
    /// Key -> link code, or NO_LINK.
    link_of: Vec<u8>,
    /// The keys `spdxId` and `@id`, or NONE.
    id_keys: [u32; 2],
    /// Cells of the pattern as `Store::place` gives them.
    places: Vec<u32>,
    codes: Vec<u8>,
    /// Ids that an element has. Id code p stands for the id of element p, if p is the first with it.
    owned: Bits,
    /// Pairs of an id and an element, for every element of an id that several elements have, sorted.
    pub repeated: Vec<u64>,
    /// From the ends of relationships, with FROM or TO, and from the property references.
    pub ends_into: Links,
    pub references_into: Links,
}

/// A store with its index.
#[derive(Default)]
pub struct Document {
    pub store: Store,
    pub index: Index,
}

/// The names of the link codes: `from`, `to`, and then the other reference keys.
pub fn link_names() -> impl Iterator<Item = &'static str> {
    ["from", "to"].into_iter().chain(REFERENCE_KEYS.iter().copied().filter(|&key| key != "from" && key != "to"))
}

pub fn link_code(name: &str) -> Option<u8> {
    link_names().position(|other| other == name).map(|code| code as u8)
}

impl Document {
    pub fn len(&self) -> usize {
        self.store.places.count
    }
    pub fn at(&self, slot: u32, element: u32) -> u32 {
        self.store.at(slot, element)
    }
    /// The slot of the value of a key in the object at `slot`, or NONE.
    pub fn member(&self, slot: usize, key: u32) -> u32 {
        let mut at = slot + 1;
        for &other in self.store.shape(self.store.pattern[slot]) {
            if other == key {
                return at as u32;
            }
            at = self.store.skip(at);
        }
        NONE
    }
    /// The number of a key, or NONE.
    pub fn key(&self, name: &str) -> u32 {
        (0..self.store.keys.len()).find(|&key| self.store.keys.get(key) == name.as_bytes()).map_or(NONE, |key| key as u32)
    }
    fn is_id(&self, slot: u32) -> bool {
        slot != NONE && self.store.kind_at(slot as usize) == ID
    }
    /// The slot of the id of the object at `slot`, or NONE.
    pub fn id_slot(&self, slot: usize) -> u32 {
        self.index.id_keys.map(|key| self.member(slot, key)).into_iter().find(|&slot| self.is_id(slot)).unwrap_or(NONE)
    }
    /// The places of the ids that a value names, as strings or as objects with an id.
    pub fn ref_slots(&self, slot: u32) -> Vec<u32> {
        let mut found = Vec::new();
        self.store.items(slot, |item| {
            let id = match self.store.kind_at(item) {
                ID => item as u32,
                OBJECT => self.id_slot(item),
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
            if self.index.link_of[key as usize] == link {
                return slot as u32;
            }
            slot = self.store.skip(slot);
        }
        NONE
    }
    pub fn group(&self, element: u32) -> &Group {
        &self.index.groups[self.store.places.group(element)]
    }
    pub fn kind(&self, element: u32) -> &Kind {
        &self.index.kinds[self.group(element).kind as usize]
    }
    /// The name of the property that holds the id of an element with one.
    pub fn id_key(&self, element: u32) -> &'static str {
        let top = self.store.groups[self.store.places.group(element) * 2] as usize;
        if self.is_id(self.member(top, self.index.id_keys[0])) { "spdxId" } else { "@id" }
    }
    pub fn own_id(&self, element: u32) -> u32 {
        match self.group(element).own {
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
        let facts = self.group(relationship);
        self.ids_at(relationship, facts.first..facts.first + facts.from)
    }
    pub fn targets(&self, relationship: u32) -> impl Iterator<Item = u32> + Clone {
        let facts = self.group(relationship);
        self.ids_at(relationship, facts.first + facts.from..facts.first + facts.ends)
    }
    /// The property references of an element: each id once under a key.
    pub fn references(&self, element: u32) -> Vec<(u32, u8)> {
        let facts = self.group(element);
        let places = facts.first + facts.ends..facts.first + facts.count;
        let codes = &self.index.codes[places.start as usize..places.end as usize];
        let found = self.ids_at(element, places).zip(codes.iter().copied());
        if !facts.repeats {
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
    pub fn has_text(&self, slot: u32, element: u32) -> bool {
        slot != NONE && self.store.kind_at(slot as usize) == TEXT && !self.store.texts.get(payload(self.at(slot, element))).is_empty()
    }
    /// Makes the index of the store.
    pub async fn new(store: Store) -> Document {
        let mut document = Document { store, index: Index::default() };
        let keys = &document.store.keys;
        document.index.link_of = (0..keys.len()).map(|key| core::str::from_utf8(keys.get(key)).ok().and_then(link_code).unwrap_or(NO_LINK)).collect();
        document.index.id_keys = ["spdxId", "@id"].map(|name| document.key(name));
        document.make_kinds();
        document.make_groups();
        pause().await;
        document.find_owners().await;
        document.index.ends_into = Links::new(document.store.tails.count, 1, async |entries| document.each_edge::<true>(entries).await).await;
        let code_bits = bits_of(document.index.codes.iter().copied().max().unwrap_or(0) as usize);
        document.index.references_into = Links::new(document.store.tails.count, code_bits, async |entries| document.each_edge::<false>(entries).await).await;
        document
    }

    fn make_kinds(&mut self) {
        let store = &self.store;
        let (type_key, relationship_key) = (self.key("type"), self.key("relationshipType"));
        let mut kinds: Vec<Option<Kind>> = Vec::new();
        for group in store.groups[..store.groups.len() - 2].chunks_exact(2) {
            let (top, kind) = (group[0] as usize, group[1] as usize);
            if kinds.len() <= kind {
                kinds.resize_with(kind + 1, || None);
            }
            // All elements of a group have equal types, so the pattern holds them.
            kinds[kind].get_or_insert_with(|| {
                let mut types = Vec::new();
                store.items(self.member(top, type_key), |item| {
                    if self.has_text(item as u32, 0) {
                        types.push(store.pattern[item]);
                    }
                });
                let names: Vec<_> = types.iter().map(|&cell| String::from_utf8_lossy(store.texts.get(payload(cell)))).collect();
                let names: Vec<&str> = names.iter().map(|name| &**name).collect();
                let primary = class::primary(&names);
                let slot = self.member(top, relationship_key);
                let relationship_cell = if self.has_text(slot, 0) { store.pattern[slot as usize] } else { cell(NULL, 0) };
                Kind {
                    class: primary.map_or("", |at| names[at]).to_string(),
                    class_cell: primary.map_or(cell(NULL, 0), |at| types[at]),
                    is_relationship: names.iter().any(|name| name.ends_with("Relationship")),
                    relationship_type: store.text(relationship_cell),
                    relationship_cell,
                }
            });
        }
        self.index.kinds = kinds.into_iter().flatten().collect();
    }

    fn make_groups(&mut self) {
        let (mut slots, mut codes) = (Vec::new(), Vec::new());
        let mut groups = Vec::with_capacity(self.store.groups.len() / 2 - 1);
        for group in 0..self.store.groups.len() / 2 - 1 {
            let top = self.store.groups[group * 2] as usize;
            let kind_at = self.store.groups[group * 2 + 1];
            let first = slots.len();
            let mut from = 0;
            if self.index.kinds[kind_at as usize].is_relationship {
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
            groups.push(Group {
                kind: kind_at,
                own: self.id_slot(top),
                first: first as u32,
                count: (slots.len() - first) as u32,
                from: from as u32,
                ends: ends as u32,
                repeats,
                holds_own: self.store.pattern[top..self.store.groups[group * 2 + 2] as usize].iter().any(|&word| kind(word) == OWN),
            });
        }
        self.index.places = slots.into_iter().map(|slot| self.store.place(slot)).collect();
        self.index.codes = codes;
        self.index.groups = groups;
    }

    fn linked(&self, slot: usize, slots: &mut Vec<u32>, codes: &mut Vec<u8>) -> usize {
        let mut at = slot + 1;
        for &key in self.store.shape(self.store.pattern[slot]) {
            let code = self.index.link_of[key as usize];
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
                let id = self.id_slot(slot);
                if id != NONE {
                    slots.push(id);
                    codes.push(code);
                }
                self.linked(slot, slots, codes)
            }
            _ => slot + 1,
        }
    }

    async fn find_owners(&mut self) {
        let mut owned = Bits::new(self.store.tails.count);
        let mut repeated = Vec::new();
        let mut pace = Pace::default();
        for (group, facts) in self.index.groups.iter().enumerate().filter(|(_, facts)| facts.own != NONE) {
            for element in self.store.places.rows(group) {
                let id = self.at(facts.own, element) & PAYLOAD;
                if id == element {
                    owned.set(id as usize);
                } else {
                    repeated.extend([pair(id, id), pair(id, element)]);
                }
            }
            pace.did(self.store.places.range(group).len()).await;
        }
        repeated.sort_unstable();
        repeated.dedup();
        self.index.owned = owned;
        self.index.repeated = repeated;
    }

    /// Visits all ends of relationships, or all property references, in document order.
    async fn each_edge<const ENDS: bool>(&self, entries: &mut Entries) {
        let mut next_row = vec![0; self.index.groups.len()];
        let mut pace = Pace::default();
        for from in (0..self.len()).step_by(1024) {
            self.edges_of::<ENDS>(from as u32..(from + 1024).min(self.len()) as u32, &mut next_row, entries);
            pace.did(1024).await;
        }
    }

    // Not one loop over all elements: V8 has no on-stack replacement for WebAssembly, so a running call never gets the TurboFan code.
    #[inline(never)]
    fn edges_of<const ENDS: bool>(&self, elements: core::ops::Range<u32>, next_row: &mut [u32], entries: &mut Entries) {
        for element in elements {
            let group = self.store.places.group(element);
            let facts = &self.index.groups[group];
            let row = next_row[group] as usize;
            next_row[group] += 1;
            if !ENDS && facts.repeats {
                self.references(element).into_iter().for_each(|(id, code)| entries.add(id as usize, element, code));
                continue;
            }
            let places = if ENDS { facts.first..facts.first + facts.ends } else { facts.first + facts.ends..facts.first + facts.count };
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
