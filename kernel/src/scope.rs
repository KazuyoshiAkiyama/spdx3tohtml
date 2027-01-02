//! What belongs to an element that limits the graph.

use crate::cards::{card_needs, card_or_node};
use crate::ids::referrers;
use crate::packages::Seen;
use crate::pairs::seconds;
use crate::tabs::{CardNeeds, End, Property, Tabs, nodes_of};
use spdx3_rs::LinkKey;
use std::collections::BTreeSet;
use std::mem::replace;

impl Tabs {
    /// Marks the element and what the package tree has below its card, with the files that cause the needs.
    fn mark_needs(&self, scope: u32, is_member: &mut [bool]) {
        let CardNeeds {
            card_of,
            steps,
            files,
            made,
            products,
            ..
        } = card_needs(self);
        let place = |node: u32| card_or_node(card_of, node);
        is_member[scope as usize] = true;
        let mut seen = BTreeSet::from([place(scope)]);
        let mut open = vec![place(scope)];
        // Each relationship, and a package at its end of `LinkKey::From`, or with true at the other one.
        let mut causes = BTreeSet::new();
        let mut used = BTreeSet::new();
        while let Some(at) = open.pop() {
            // A file without a card can need something too.
            let alone = at.checked_sub(card_of.len() as u32).into_iter();
            let needed = alone.flat_map(|node| nodes_of(self.dependencies(node)));
            let needed = needed.filter(|&end| !self.kind(end).is_relationship);
            let start = steps.partition_point(|step| step.0 < at);
            let own = steps[start..].iter().take_while(|step| step.0 == at);
            let own = own.map(|&(_, (from, to, relationship))| {
                is_member[from as usize] = true;
                let ends = [(from, false), (to, true)];
                causes.extend(
                    relationship
                        .iter()
                        .flat_map(|&it| ends.map(|end| (it, end))),
                );
                to
            });
            let mut needed = Vec::from_iter(own.chain(needed));
            let start = made.partition_point(|made| made.0 < at);
            for &(_, root, build) in made[start..].iter().take_while(|made| made.0 == at) {
                is_member[root as usize] = true;
                if used.insert(build) {
                    needed.extend(seconds(products, build));
                }
            }
            // The graph shows what is not in the document beside the relationship.
            for to in needed.into_iter().filter(|&to| self.has_node(to)) {
                is_member[to as usize] = true;
                if seen.insert(place(to)) {
                    open.push(place(to));
                }
            }
        }
        let causes = Vec::from_iter(causes);
        for causes in causes.chunk_by(|a, b| a.0 == b.0) {
            let relationship = self.node(causes[0].0);
            let kind = self.text(relationship.object(), Property::RelationshipType);
            // The maker has other files than the one that causes the need.
            let is_generation = kind.is_some_and(|kind| kind == "generates");
            let packages = causes.iter().map(|&(_, end)| end);
            let packages = packages.filter(|&(_, is_needed)| !(is_needed && is_generation));
            let packages = Vec::from_iter(packages.map(|(package, _)| package));
            let links = relationship.links();
            let ends = links.filter(|link| matches!(link.key, LinkKey::From | LinkKey::To));
            for end in nodes_of(ends.map(|link| link.to.into())) {
                let is_in = |&package: &u32| files.binary_search(&(package, end)).is_ok();
                is_member[end as usize] |=
                    !self.kind(end).is_relationship && packages.iter().any(is_in);
            }
        }
    }

    /// Marks the element, its contents, all that is below it in the package tree, and what its relationships join to it. Nothing if it is not there.
    pub fn scope_members(&self, scope: u32) -> Vec<bool> {
        let mut is_member = vec![false; self.node_end()];
        let Some(node) = self.document.node(scope.into()) else {
            return is_member;
        };
        self.mark_needs(scope, &mut is_member);
        for member in self.contents(scope, &mut Seen::new(self)) {
            is_member[member as usize] = true;
        }
        let mut last = None;
        for link in referrers(node) {
            let other_end = match link.key {
                LinkKey::From => LinkKey::To,
                LinkKey::To => LinkKey::From,
                _ => continue,
            };
            let this = Some((link.from.at(), link.key));
            if replace(&mut last, this) == this {
                continue;
            }
            for other in link.from.links().filter(|other| other.key == other_end) {
                if let End::Node(member) = other.to.into() {
                    is_member[member as usize] = true;
                }
            }
        }
        is_member
    }
}
