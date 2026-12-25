//! What a package contains and which packages a file belongs to, with the rules of src/model/table-index.ts and scope.ts.

use spdx3_rs::column::{Bits, of_key, pair};
use spdx3_rs::image::*;
use spdx3_rs::index::FROM;
use spdx3_rs::pause::{Pace, pause};
use crate::tabs::*;

impl Tabs {
    /// The elements that relationships of type `contains` name as contained in the element.
    fn members(&self, element: u32, mut visit: impl FnMut(u32)) {
        let id = self.own_id(element);
        if id == NONE || self.owner(id) != element {
            return;
        }
        for (relationship, _) in self.index.ends_into.get(id as usize).filter(|&(source, code)| code == FROM && self.kind(source).relationship_type == b"contains") {
            self.owners_of_ids(self.targets(relationship)).for_each(&mut visit);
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
                self.members(element, |member| if seen.meets(member as usize) { found.push(member) });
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

    /// The packages that hold a file, or else the collections that hold it, in ascending order.
    pub fn owners(&self, file: u32) -> impl Iterator<Item = u32> {
        let first = self.first_owner.get(file as usize);
        (first > 0).then(|| first - 1).into_iter().chain(of_key(&self.more_owners, file))
    }

    /// Walks down from the packages and the collections, because a walk up from each file takes quadratic time when files contain files.
    pub async fn place_files(&mut self) {
        let mut pace = Pace::default();
        let (mut files, mut holders) = (Bits::new(self.len()), Bits::new(self.len()));
        for (group, (facts, plan)) in self.index.groups.iter().zip(&self.plans).enumerate() {
            if plan.tab == FILES {
                self.store.places.rows(group).for_each(|element| files.set(element as usize));
            }
            if facts.from > 0 && self.index.kinds[facts.kind as usize].relationship_type == b"contains" {
                self.store.places.rows(group).for_each(|relationship| self.owners_of_ids(self.sources(relationship)).for_each(|holder| holders.set(holder as usize)));
            }
            pace.did(self.store.places.range(group).len()).await;
        }
        self.files = files;
        self.holders = holders;

        let mut seen = Bits::new(self.len());
        let mut owners = Owners { first: vec![0; self.len()], more: Vec::new() };
        for package in self.elements_where(|plan| plan.tab == PACKAGES) {
            let held = self.held(package, &mut seen);
            pace.did(held.len()).await;
            held.into_iter().filter(|&member| self.files.has(member as usize)).for_each(|member| owners.add(member, package));
        }
        let mut of_collections = Vec::new();
        for collection in self.elements_where(|plan| plan.is_collection && plan.tab != PACKAGES) {
            let mut members = self.held(collection, &mut seen);
            let fields = self.fields_of(collection);
            let slots = [fields[ELEMENT], fields[ROOT_ELEMENT]].into_iter().flat_map(|slot| self.ref_slots(slot));
            members.extend(self.owners_of_ids(slots.map(|slot| self.at(slot, collection) & PAYLOAD)));
            pace.did(members.len()).await;
            members.sort_unstable();
            members.dedup();
            of_collections.extend(members.into_iter().filter(|&member| self.files.has(member as usize) && owners.first[member as usize] == 0).map(|member| pair(member, collection)));
        }
        of_collections.into_iter().for_each(|owner| owners.add((owner >> 32) as u32, owner as u32));
        owners.more.sort_unstable();
        pause().await;

        // Pairs of a snippet and its file, for the snippets so far, which are in ascending order.
        let mut holders = Vec::new();
        let mut of_snippets = Vec::new();
        for snippet in self.elements_where(|plan| plan.tab == FILES && plan.fields[SNIPPET_FROM] != NONE) {
            let named = self.ref_slots(self.fields_of(snippet)[SNIPPET_FROM]);
            let file = self.owners_of_ids(named.into_iter().map(|slot| self.at(slot, snippet) & PAYLOAD)).next();
            let Some(file) = file.filter(|_| owners.first[snippet as usize] == 0) else { continue };
            let holder = of_key(&holders, file).next().unwrap_or(file);
            holders.push(pair(snippet, holder));
            of_snippets.extend(owners.of(holder).map(|owner| pair(snippet, owner)));
        }
        self.extra_contents = of_snippets.iter().map(|pair| pair.rotate_left(32)).filter(|pair| self.tab((pair >> 32) as u32) == PACKAGES).collect();
        self.extra_contents.sort_unstable();
        of_snippets.into_iter().for_each(|owner| owners.add((owner >> 32) as u32, owner as u32));
        owners.more.sort_unstable();
        self.first_owner = owners.first.into_iter().collect();
        self.more_owners = owners.more;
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

/// The owners of each file while they are collected, in ascending order for a file.
struct Owners {
    /// Element -> its first owner + 1, or 0.
    first: Vec<u32>,
    /// Pairs of a file and a further owner.
    more: Vec<u64>,
}

impl Owners {
    fn add(&mut self, file: u32, owner: u32) {
        match &mut self.first[file as usize] {
            first @ 0 => *first = owner + 1,
            _ => self.more.push(pair(file, owner)),
        }
    }
    fn of(&self, file: u32) -> impl Iterator<Item = u32> {
        let first = self.first[file as usize];
        (first > 0).then(|| first - 1).into_iter().chain(of_key(&self.more, file))
    }
}
