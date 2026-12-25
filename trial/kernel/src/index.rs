//! Links, contents and owners, with the rules of src/model/links.ts and src/model/table-index.ts.

use crate::image::*;

pub const FROM: u8 = 0;
pub const TO: u8 = 1;
const NO_LINK: u8 = 255;

pub const PACKAGES: u32 = 0;
pub const FILES: u32 = 2;
const DOCUMENT_TAB: u32 = 5;

pub const CONTAINS: u32 = 0;
pub const DEPENDS: u32 = 1;
pub const DECLARED: u32 = 2;
pub const CONCLUDED: u32 = 3;

pub const RELATIONSHIP: u32 = 1;
const DOCUMENT: u32 = 2;
const COLLECTION: u32 = 4;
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
const ELEMENT: usize = 9;
const ROOT_ELEMENT: usize = 10;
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
    /// Where its places and codes start in `slots` and `codes`: first the ends `from`, up to `ends` the ends `to`, then the property references.
    first: u32,
    count: u32,
    pub from: u32,
    pub ends: u32,
    repeats: bool,
    pub tab: u32,
    pub fact: u32,
    pub flags: u32,
    pub primary_type: u32,
}

/// The items of a key are `items[start[key]..start[key + 1]]`.
#[derive(Default)]
pub struct Lists {
    pub start: Vec<u32>,
    pub items: Vec<u32>,
}

impl Lists {
    pub fn get(&self, key: usize) -> &[u32] {
        &self.items[self.start[key] as usize..self.start[key + 1] as usize]
    }
    /// `each` calls its visitor with the same pairs of key and item both times.
    fn grouped(keys: usize, each: impl Fn(&mut dyn FnMut(u32, u32))) -> Lists {
        let mut start = vec![0; keys + 1];
        each(&mut |key, _| start[key as usize + 1] += 1);
        sum_starts(&mut start);
        let mut next = start.clone();
        let mut items = vec![0; start[keys] as usize];
        each(&mut |key, item| {
            items[next[key as usize] as usize] = item;
            next[key as usize] += 1;
        });
        Lists { start, items }
    }
}

fn sum_starts(start: &mut [u32]) {
    for at in 1..start.len() {
        start[at] += start[at - 1];
    }
}

#[derive(Default)]
pub struct Index {
    pub group_start: Vec<u32>,
    pub row_of: Vec<u32>,
    pub members: Vec<u32>,
    pub programs: Vec<Program>,
    slots: Vec<u32>,
    codes: Vec<u8>,
    pub document: u32,
    pub counts: [u32; 7],
    /// Id -> first element with it.
    pub owner: Vec<u32>,
    /// (id, element) for every element of an id that several elements have, sorted.
    pub repeated: Vec<(u32, u32)>,
    pub out: Lists,
    pub out_code: Vec<u8>,
    pub into: Lists,
    pub into_code: Vec<u8>,
    pub contents: Lists,
    pub owners: Lists,
}

/// An image with its index.
#[derive(Default)]
pub struct Document {
    pub image: Image,
    pub tables: Tables,
    pub index: Index,
}

impl Image {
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
            COLUMN => kind(self.values[self.column_at[payload(word)] as usize]),
            OWN => ID,
            other => other,
        }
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

impl Document {
    pub fn len(&self) -> usize {
        self.image.group_of.len()
    }
    #[inline(always)]
    pub fn at(&self, slot: u32, element: u32) -> u32 {
        let word = self.image.pattern[slot as usize];
        match kind(word) {
            COLUMN => self.image.values[self.image.column_at[payload(word)] as usize + self.index.row_of[element as usize] as usize],
            OWN => cell(ID, element),
            _ => word,
        }
    }
    pub fn fields(&self, slot: usize) -> Fields {
        let mut found = [NONE; 14];
        let mut at = slot + 1;
        for &key in self.image.shape(self.image.pattern[slot]) {
            let role = self.tables.role[key as usize] as usize;
            if role > 0 {
                found[role] = at as u32;
            }
            at = self.image.skip(at);
        }
        found
    }
    fn is_id(&self, slot: u32) -> bool {
        slot != NONE && self.image.kind_at(slot as usize) == ID
    }
    pub fn id_slot(&self, fields: &Fields) -> u32 {
        [fields[SPDX_ID], fields[AT_ID]].into_iter().find(|&slot| self.is_id(slot)).unwrap_or(NONE)
    }
    /// The places of the ids that refIds of the source reads.
    pub fn ref_slots(&self, slot: u32) -> Vec<u32> {
        let mut found = Vec::new();
        self.image.items(slot, |item| {
            let id = match self.image.kind_at(item) {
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
        let top = self.image.groups[group * 2] as usize;
        let mut slot = top + 1;
        for &key in self.image.shape(self.image.pattern[top]) {
            if self.tables.link[key as usize] == link {
                return slot as u32;
            }
            slot = self.image.skip(slot);
        }
        NONE
    }
    pub fn program(&self, element: u32) -> &Program {
        &self.index.programs[self.image.group_of[element as usize] as usize]
    }
    pub fn rows(&self, group: usize) -> &[u32] {
        &self.index.members[self.index.group_start[group] as usize..self.index.group_start[group + 1] as usize]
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
    pub fn owner(&self, id: u32) -> u32 {
        self.index.owner[id as usize]
    }
    pub fn sources(&self, relationship: u32) -> &[u32] {
        &self.index.out.get(relationship as usize)[..self.program(relationship).from as usize]
    }
    pub fn targets(&self, relationship: u32) -> &[u32] {
        let program = self.program(relationship);
        &self.index.out.get(relationship as usize)[program.from as usize..program.ends as usize]
    }
    pub fn elements_where(&self, test: impl Fn(&Program) -> bool) -> Vec<u32> {
        let mut found = Vec::new();
        for (group, program) in self.index.programs.iter().enumerate() {
            if test(program) {
                found.extend_from_slice(self.rows(group));
            }
        }
        found.sort_unstable();
        found
    }
    pub fn has_text(&self, slot: u32, element: u32) -> bool {
        slot != NONE && self.image.kind_at(slot as usize) == TEXT && !self.image.texts.get(payload(self.at(slot, element))).is_empty()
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
        self.image.items(program.fields[TYPE], |item| {
            if place == program.primary_type && self.image.kind_at(item) == TEXT {
                label = self.at(item as u32, element);
            }
            place += 1;
        });
        label
    }

    pub fn build_index(&mut self, tables: Tables) {
        self.tables = tables;
        self.index = Index::default();
        self.place_groups();
        self.make_programs();
        self.count_tabs();
        self.find_owners();
        self.link();
        self.link_back();
        self.hold();
    }

    fn place_groups(&mut self) {
        let group_of = &self.image.group_of;
        let mut start = vec![0; self.image.groups.len() / 2];
        let mut row_of = Vec::with_capacity(group_of.len());
        for &group in group_of {
            let rows = &mut start[group as usize + 1];
            row_of.push(*rows);
            *rows += 1;
        }
        sum_starts(&mut start);
        let mut members = vec![0; group_of.len()];
        for (element, &group) in group_of.iter().enumerate() {
            members[(start[group as usize] + row_of[element]) as usize] = element as u32;
        }
        self.index.group_start = start;
        self.index.row_of = row_of;
        self.index.members = members;
    }

    fn make_programs(&mut self) {
        let (mut slots, mut codes) = (Vec::new(), Vec::new());
        let mut programs = Vec::with_capacity(self.image.groups.len() / 2 - 1);
        for group in 0..self.image.groups.len() / 2 - 1 {
            let top = self.image.groups[group * 2] as usize;
            let kind = self.image.groups[group * 2 + 1] as usize * 4;
            let facts = &self.tables.kinds[kind..kind + 4];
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
                tab: facts[0],
                fact: facts[1],
                flags: facts[2],
                primary_type: facts[3],
            });
        }
        self.index.slots = slots;
        self.index.codes = codes;
        self.index.programs = programs;
    }

    fn linked(&self, slot: usize, slots: &mut Vec<u32>, codes: &mut Vec<u8>) -> usize {
        let mut at = slot + 1;
        for &key in self.image.shape(self.image.pattern[slot]) {
            let code = self.tables.link[key as usize];
            at = if code == NO_LINK || code <= TO { self.image.skip(at) } else { self.references(at, code, slots, codes) };
        }
        at
    }
    fn references(&self, mut slot: usize, code: u8, slots: &mut Vec<u32>, codes: &mut Vec<u8>) -> usize {
        match self.image.kind_at(slot) {
            ID => {
                slots.push(slot as u32);
                codes.push(code);
                slot + 1
            }
            ARRAY => {
                let count = payload(self.image.pattern[slot]);
                slot += 1;
                for _ in 0..count {
                    slot = self.references(slot, code, slots, codes);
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
            let rows = index.group_start[group + 1] - index.group_start[group];
            let shown = if program.flags & RELATIONSHIP != 0 { program.from.max(1) * (program.ends - program.from).max(1) } else { 1 };
            index.counts[program.tab as usize] += rows * shown;
            if program.flags & DOCUMENT != 0 {
                index.document = index.document.min(index.members[index.group_start[group] as usize]);
            }
        }
        if index.document != NONE {
            index.counts[DOCUMENT_TAB as usize] += 1;
            index.counts[index.programs[self.image.group_of[index.document as usize] as usize].tab as usize] -= 1;
        }
    }

    fn find_owners(&mut self) {
        let mut owner = vec![NONE; self.image.prefix_of.len()];
        let mut repeated = Vec::new();
        for element in 0..self.len() as u32 {
            let id = self.own_id(element);
            if id == NONE {
                continue;
            }
            let first = &mut owner[id as usize];
            if *first == NONE {
                *first = element;
            } else {
                repeated.extend([(id, *first), (id, element)]);
            }
        }
        repeated.sort_unstable();
        repeated.dedup();
        self.index.owner = owner;
        self.index.repeated = repeated;
    }

    fn link(&mut self) {
        let index = &self.index;
        let room = index.programs.iter().enumerate().map(|(group, program)| program.count as usize * self.rows(group).len()).sum();
        let mut target: Vec<u32> = Vec::with_capacity(room);
        let mut code: Vec<u8> = Vec::with_capacity(room);
        let mut start = Vec::with_capacity(self.len() + 1);
        start.push(0);
        // For an element that can name an id twice under one key: id -> its last edge, plus 1, and from there back.
        let mut latest = vec![0u32; if index.programs.iter().any(|program| program.repeats) { index.owner.len() } else { 0 }];
        let mut earlier = Vec::new();
        for element in 0..self.len() as u32 {
            let program = self.program(element);
            let places = program.first as usize..(program.first + program.count) as usize;
            let first = target.len() + program.ends as usize;
            earlier.clear();
            for (at, (&slot, &link)) in index.slots[places.clone()].iter().zip(&index.codes[places]).enumerate() {
                let id = self.at(slot, element) & PAYLOAD;
                if program.repeats && at >= program.ends as usize {
                    let mut edge = latest[id as usize] as usize;
                    while edge > first && code[edge - 1] != link {
                        edge = earlier[edge - 1 - first] as usize;
                    }
                    if edge > first {
                        continue;
                    }
                    earlier.push(latest[id as usize]);
                    latest[id as usize] = target.len() as u32 + 1;
                }
                target.push(id);
                code.push(link);
            }
            start.push(target.len() as u32);
        }
        self.index.out = Lists { start, items: target };
        self.index.out_code = code;
    }

    /// The edges into an id: relationship ends, then property references, each in document order.
    fn link_back(&mut self) {
        let mut start = vec![0; self.index.owner.len() + 1];
        for &id in &self.index.out.items {
            start[id as usize + 1] += 1;
        }
        sum_starts(&mut start);
        let mut next = start.clone();
        let mut items = vec![0; self.index.out.items.len()];
        let mut codes = vec![0; items.len()];
        for ends in [true, false] {
            for element in 0..self.len() {
                let (from, end) = (self.index.out.start[element] as usize, self.index.out.start[element + 1] as usize);
                let middle = from + self.program(element as u32).ends as usize;
                for edge in if ends { from..middle } else { middle..end } {
                    let at = &mut next[self.index.out.items[edge] as usize];
                    items[*at as usize] = element as u32;
                    codes[*at as usize] = self.index.out_code[edge];
                    *at += 1;
                }
            }
        }
        self.index.into = Lists { start, items };
        self.index.into_code = codes;
    }

    fn hold(&mut self) {
        let n = self.len();
        let held = Lists::grouped(n, |visit| {
            for (group, program) in self.index.programs.iter().enumerate() {
                if program.fact != CONTAINS || program.flags & RELATIONSHIP == 0 {
                    continue;
                }
                for &relationship in self.rows(group) {
                    for &source in self.sources(relationship) {
                        let holder = self.owner(source);
                        if holder == NONE {
                            continue;
                        }
                        for &target in self.targets(relationship) {
                            if self.owner(target) != NONE {
                                visit(holder, self.owner(target));
                            }
                        }
                    }
                }
            }
        });
        let mut walk = Walk { last: vec![0; n], number: 0 };
        let mut contents = Lists { start: Vec::with_capacity(n + 1), items: Vec::new() };
        contents.start.push(0);
        let mut found = Vec::new();
        for element in 0..n as u32 {
            if self.tab(element) == PACKAGES {
                self.contained_outside_nested_packages(element, &held, &mut walk, &mut found);
                found.sort_unstable();
                contents.items.extend_from_slice(&found);
            }
            contents.start.push(contents.items.len() as u32);
        }
        contents.items.shrink_to_fit();

        let mut in_package = vec![false; n];
        for &member in &contents.items {
            in_package[member as usize] = true;
        }
        let mut extra = Vec::new();
        for collection in self.elements_where(|program| program.flags & COLLECTION != 0 && program.tab != PACKAGES) {
            self.contained_outside_nested_packages(collection, &held, &mut walk, &mut found);
            let fields = &self.program(collection).fields;
            for slot in [fields[ELEMENT], fields[ROOT_ELEMENT]].into_iter().flat_map(|slot| self.ref_slots(slot)) {
                let member = self.owner(self.at(slot, collection) & PAYLOAD);
                if member != NONE && walk.meets(member) {
                    found.push(member);
                }
            }
            extra.extend(found.iter().filter(|&&member| self.tab(member) == FILES && !in_package[member as usize]).map(|&member| (member, collection)));
        }
        drop((held, walk));
        self.index.owners = self.owners_of(&contents, &extra);

        let mut holder_of = std::collections::BTreeMap::new();
        let mut of_snippets = Vec::new();
        for snippet in self.elements_where(|program| program.tab == FILES && program.fields[SNIPPET_FROM] != NONE) {
            let named = self.ref_slots(self.program(snippet).fields[SNIPPET_FROM]);
            let file = named.into_iter().map(|slot| self.owner(self.at(slot, snippet) & PAYLOAD)).find(|&file| file != NONE);
            let Some(file) = file.filter(|_| self.index.owners.get(snippet as usize).is_empty()) else { continue };
            let holder = *holder_of.get(&file).unwrap_or(&file);
            holder_of.insert(snippet, holder);
            of_snippets.extend(self.index.owners.get(holder as usize).iter().map(|&owner| (owner, snippet)));
        }
        if !of_snippets.is_empty() {
            let (in_packages, others): (Vec<_>, Vec<_>) = of_snippets.into_iter().partition(|&(owner, _)| self.tab(owner) == PACKAGES);
            contents = Lists::grouped(n, |visit| {
                for package in 0..n as u32 {
                    contents.get(package as usize).iter().for_each(|&member| visit(package, member));
                }
                in_packages.iter().for_each(|&(package, snippet)| visit(package, snippet));
            });
            for package in 0..n {
                let (from, end) = (contents.start[package] as usize, contents.start[package + 1] as usize);
                contents.items[from..end].sort_unstable();
            }
            extra.extend(others.into_iter().map(|(owner, snippet)| (snippet, owner)));
            self.index.owners = self.owners_of(&contents, &extra);
        }
        self.index.contents = contents;
    }

    fn owners_of(&self, contents: &Lists, extra: &[(u32, u32)]) -> Lists {
        Lists::grouped(self.len(), |visit| {
            for package in 0..self.len() {
                for &member in contents.get(package) {
                    if self.tab(member) == FILES {
                        visit(member, package as u32);
                    }
                }
            }
            extra.iter().for_each(|&(member, owner)| visit(member, owner));
        })
    }

    fn contained_outside_nested_packages(&self, holder: u32, held: &Lists, walk: &mut Walk, found: &mut Vec<u32>) {
        walk.number += 1;
        walk.meets(holder);
        found.clear();
        found.extend(held.get(holder as usize).iter().copied().filter(|&member| walk.meets(member)));
        let mut next = 0;
        while next < found.len() {
            let element = found[next];
            next += 1;
            let members = held.get(element as usize);
            if !members.is_empty() && self.tab(element) != PACKAGES {
                found.extend(members.iter().copied().filter(|&member| walk.meets(member)));
            }
        }
    }
}

struct Walk {
    last: Vec<u32>,
    number: u32,
}

impl Walk {
    fn meets(&mut self, element: u32) -> bool {
        core::mem::replace(&mut self.last[element as usize], self.number) != self.number
    }
}
