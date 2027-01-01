//! What a package contains and which packages a file belongs to, with the rules of test/today/table-index.ts.

use crate::contents::Contents;
use crate::ids::referrers;
use crate::links::dependency_test;
use crate::pairs::seconds;
use crate::tabs::nodes_of;
use crate::tabs::*;
use spdx3_rs::LinkKey;
use std::collections::BTreeSet;

/// The nodes that a walk has met. Each walk leaves it empty.
pub struct Seen(Vec<bool>);

impl Seen {
    pub fn new(tabs: &Tabs) -> Seen {
        Seen(vec![false; tabs.node_end()])
    }
    fn meets(&mut self, node: u32) -> bool {
        !std::mem::replace(&mut self.0[node as usize], true)
    }
}

impl Contents {
    /// Walks down from the packages and the collections, because a walk up from each file takes quadratic time when files contain files.
    pub fn new(tabs: &Tabs) -> Contents {
        let is_file = |node: u32| tabs.kind(node).tab == FILES;
        let mut seen = Seen::new(tabs);
        let mut contents = Contents {
            first_owner: vec![0; tabs.node_end()],
            ..Contents::default()
        };
        for package in tabs.nodes_where(|kind| kind.tab == PACKAGES) {
            let made = BTreeSet::from_iter(tabs.generated_files(package));
            tabs.held(package, &mut seen)
                .into_iter()
                .filter(|member| is_file(*member) && !made.contains(member))
                .for_each(|member| contents.add(member, package));
            contents
                .makers
                .extend(made.iter().map(|&file| (file, package)));
        }
        contents.makers.sort_unstable();
        let mut of_collections = Vec::new();
        for collection in tabs.nodes_where(|kind| {
            kind.is("ElementCollection") && !kind.is("SpdxDocument") && kind.tab != PACKAGES
        }) {
            let mut members = tabs.held(collection, &mut seen);
            let named = [Property::Element, Property::RootElement]
                .into_iter()
                .flat_map(|property| tabs.first_named(collection, property));
            members.extend(named);
            members.sort_unstable();
            members.dedup();
            of_collections.extend(
                members
                    .into_iter()
                    .filter(|&member| is_file(member) && !contents.is_owned(member))
                    .map(|member| (member, collection)),
            );
        }
        of_collections
            .into_iter()
            .for_each(|(file, owner)| contents.add(file, owner));
        contents.more_owners.sort_unstable();

        // Pairs of a snippet and its file, for the snippets so far, which are in ascending order.
        let mut holders = Vec::new();
        let mut of_snippets = Vec::new();
        let mut of_makers = BTreeSet::new();
        for snippet in tabs
            .nodes_where(|kind| kind.tab == FILES && tabs.has(Property::SnippetFrom))
            .filter(|&snippet| !contents.is_owned(snippet))
        {
            let Some(file) = tabs.first_named(snippet, Property::SnippetFrom).next() else {
                continue;
            };
            let holder = seconds(&holders, file).next().unwrap_or(file);
            holders.push((snippet, holder));
            of_snippets.extend(contents.owners(holder).map(|owner| (snippet, owner)));
            of_makers.extend(seconds(&contents.makers, holder).map(|maker| (snippet, maker)));
        }
        contents.snippets = of_snippets
            .iter()
            .filter(|&&(_, owner)| tabs.kind(owner).tab == PACKAGES)
            .map(|&(snippet, owner)| (owner, snippet))
            .collect();
        contents.snippets.sort_unstable();
        of_snippets
            .into_iter()
            .filter(|pair| !of_makers.contains(pair))
            .for_each(|(snippet, owner)| contents.add(snippet, owner));
        contents.more_owners.sort_unstable();
        contents.makers.extend(of_makers);
        contents.makers.sort_unstable();
        contents
    }
}

impl Tabs {
    /// Reads what is left, and makes what needs all nodes.
    pub fn finished(mut self) -> Tabs {
        self.read_all();
        self.contents = Contents::new(&self);
        self
    }

    fn generated_files(&self, package: u32) -> impl Iterator<Item = u32> {
        nodes_of(self.joined(package, Fact::Generates)).filter(|&node| self.kind(node).tab == FILES)
    }

    /// What the node holds, also through others, and the files that it generates, but not what those or a package inside it hold, in no order.
    fn held(&self, holder: u32, seen: &mut Seen) -> Vec<u32> {
        let mut found = Vec::new();
        seen.meets(holder);
        let mut node = holder;
        let mut next = 0;
        loop {
            let kind = self.kind(node);
            if kind.is_holder && (node == holder || kind.tab != PACKAGES) {
                found.extend(
                    nodes_of(self.joined(node, Fact::Contains))
                        .filter(|&member| seen.meets(member)),
                );
            }
            let Some(&member) = found.get(next) else {
                break;
            };
            node = member;
            next += 1;
        }
        if self.kind(holder).tab == PACKAGES && self.kind(holder).is_holder {
            found.extend(
                self.generated_files(holder)
                    .filter(|&file| seen.meets(file)),
            );
        }
        for &node in found.iter().chain([&holder]) {
            seen.0[node as usize] = false;
        }
        found
    }

    /// The contents of a package, in ascending order, and nothing for another node.
    pub fn contents(&self, node: u32, seen: &mut Seen) -> Vec<u32> {
        if self.kind(node).tab != PACKAGES {
            return Vec::new();
        }
        let mut found = self.held(node, seen);
        found.extend(seconds(&self.contents.snippets, node));
        found.sort_unstable();
        found
    }

    pub fn files(&self, node: u32, seen: &mut Seen) -> Vec<u32> {
        let mut members = self.contents(node, seen);
        members.retain(|&member| self.kind(member).tab == FILES);
        members
    }

    /// What the relationships of an element say that it depends on.
    pub fn dependencies(&self, node: u32) -> Vec<End> {
        let mut found = Vec::new();
        // The references are those of the first node with the id.
        if self.first(self.node(node)) != node {
            return found;
        }
        for link in referrers(self.node(node)).filter(|link| link.key == LinkKey::From) {
            let kind = self.text(link.from.object(), Property::RelationshipType);
            let Some(is_need) = kind.and_then(|kind| dependency_test(&kind.to_str())) else {
                continue;
            };
            let ends = link.from.relationship().expect("it has `from`").to();
            let ends = ends.map(End::from);
            found.extend(ends.filter(|&end| is_need(self, node, end)));
        }
        distinct(found.into_iter())
    }
}
