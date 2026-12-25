//! What a package contains and which packages a file belongs to, with the rules of src/model/table-index.ts and scope.ts. The answers are made when asked.

use spdx3_rs::column::{Bits, of_key, pair};
use spdx3_rs::image::*;
use spdx3_rs::index::{FROM, TO};
use crate::tabs::*;

impl Tabs {
    /// Elements that relationships of type `contains` name next to the element, at the other end.
    fn contained_ends(&self, element: u32, side: u8, mut visit: impl FnMut(u32)) {
        let id = self.own_id(element);
        if id == NONE || self.owner(id) != element {
            return;
        }
        for (relationship, _) in self.index.ends_into.get(id as usize).filter(|&(source, code)| code == side && self.kind(source).relationship_type == b"contains") {
            if side == FROM {
                self.owners_of_ids(self.targets(relationship)).for_each(&mut visit);
            } else {
                self.owners_of_ids(self.sources(relationship)).for_each(&mut visit);
            }
        }
    }

    /// What the element holds, also through others, but not what a package inside it holds, in no order. `seen` is empty before and after.
    fn held(&self, holder: u32, seen: &mut Bits) -> Vec<u32> {
        let mut found = Vec::new();
        seen.set(holder as usize);
        let mut element = holder;
        let mut next = 0;
        loop {
            if element == holder || self.holders.has(element as usize) && self.tab(element) != PACKAGES {
                self.contained_ends(element, FROM, |member| if seen.meets(member as usize) { found.push(member) });
            }
            let Some(&member) = found.get(next) else { break };
            element = member;
            next += 1;
        }
        seen.unset(holder as usize);
        found.iter().for_each(|&member| seen.unset(member as usize));
        found
    }

    /// The contents of a package, in no order, and nothing for another element.
    pub fn contents(&self, element: u32, seen: &mut Bits) -> Vec<u32> {
        if self.tab(element) != PACKAGES {
            return Vec::new();
        }
        let mut found = self.held(element, seen);
        found.extend(of_key(&self.extra_contents, element));
        found
    }

    /// The packages that hold a file, or else the collections that hold it. `seen` is empty before and after.
    pub fn owners(&self, file: u32, seen: &mut Bits) -> Vec<u32> {
        let mut packages = Vec::new();
        if !self.files.has(file as usize) {
            return packages;
        }
        let mut elements = vec![file];
        let mut next = 0;
        while let Some(&element) = elements.get(next) {
            next += 1;
            self.contained_ends(element, TO, |holder| {
                if seen.meets(holder as usize) {
                    if self.tab(holder) == PACKAGES { &mut packages } else { &mut elements }.push(holder);
                }
            });
        }
        packages.iter().chain(&elements).for_each(|&element| seen.unset(element as usize));
        packages.sort_unstable();
        packages.extend(of_key(&self.extra_owners, file));
        packages
    }

    pub fn place_files(&mut self) {
        self.files = Bits::new(self.len());
        self.holders = Bits::new(self.len());
        let (mut files, mut holders) = (Bits::new(self.len()), Bits::new(self.len()));
        for (group, (facts, plan)) in self.index.groups.iter().zip(&self.plans).enumerate() {
            if plan.tab == FILES {
                self.store.places.rows(group).for_each(|element| files.set(element as usize));
            }
            if facts.from > 0 && self.index.kinds[facts.kind as usize].relationship_type == b"contains" {
                self.store.places.rows(group).for_each(|relationship| self.owners_of_ids(self.sources(relationship)).for_each(|holder| holders.set(holder as usize)));
            }
        }
        self.files = files;
        self.holders = holders;

        let mut seen = Bits::new(self.len());
        let mut extra_owners = Vec::new();
        for collection in self.elements_where(|plan| plan.is_collection && plan.tab != PACKAGES) {
            let mut members = self.held(collection, &mut seen);
            let fields = self.fields_of(collection);
            let slots = [fields[ELEMENT], fields[ROOT_ELEMENT]].into_iter().flat_map(|slot| self.ref_slots(slot));
            members.extend(self.owners_of_ids(slots.map(|slot| self.at(slot, collection) & PAYLOAD)));
            members.sort_unstable();
            members.dedup();
            extra_owners.extend(members.into_iter().filter(|&member| self.files.has(member as usize) && self.owners(member, &mut seen).is_empty()).map(|member| pair(member, collection)));
        }
        extra_owners.sort_unstable();
        self.extra_owners = extra_owners;

        // Pairs of a snippet and its file, for the snippets so far, which are in ascending order.
        let mut holders = Vec::new();
        let mut of_snippets = Vec::new();
        for snippet in self.elements_where(|plan| plan.tab == FILES && plan.fields[SNIPPET_FROM] != NONE) {
            let named = self.ref_slots(self.fields_of(snippet)[SNIPPET_FROM]);
            let file = self.owners_of_ids(named.into_iter().map(|slot| self.at(slot, snippet) & PAYLOAD)).next();
            let Some(file) = file.filter(|_| self.owners(snippet, &mut seen).is_empty()) else { continue };
            let holder = of_key(&holders, file).next().unwrap_or(file);
            holders.push(pair(snippet, holder));
            of_snippets.extend(self.owners(holder, &mut seen).into_iter().map(|owner| pair(snippet, owner)));
        }
        self.extra_contents = of_snippets.iter().map(|pair| pair.rotate_left(32)).filter(|pair| self.tab((pair >> 32) as u32) == PACKAGES).collect();
        self.extra_contents.sort_unstable();
        self.extra_owners.extend(of_snippets);
        self.extra_owners.sort_unstable();
    }

    /// 3 words a package: element, files, dependencies.
    pub fn package_counts(&self) -> Vec<u32> {
        let mut seen = Bits::new(self.len());
        let mut counts = Vec::new();
        for package in self.elements_where(|plan| plan.tab == PACKAGES) {
            let files = self.contents(package, &mut seen).iter().filter(|&&member| self.files.has(member as usize)).count();
            counts.extend([package, files as u32, self.dependencies(package).len() as u32]);
        }
        counts
    }

    pub fn scope(&self, element: u32) -> Vec<u32> {
        let (mut inside, mut walked) = (Bits::new(self.len()), Bits::new(self.len()));
        self.contents(element, &mut walked).iter().for_each(|&member| inside.set(member as usize));
        let mut queue = vec![element];
        while let Some(next) = queue.pop() {
            if walked.meets(next as usize) {
                inside.set(next as usize);
                queue.extend(self.dependencies(next));
            }
        }
        let id = self.own_id(element);
        for relationship in self.relationships_of(id) {
            let (sources, targets) = (self.sources(relationship), self.targets(relationship));
            if sources.clone().any(|end| end == id) {
                self.owners_of_ids(targets.clone()).for_each(|end| inside.set(end as usize));
            }
            if targets.clone().any(|end| end == id) {
                self.owners_of_ids(sources).for_each(|end| inside.set(end as usize));
            }
        }
        inside.list()
    }
}
