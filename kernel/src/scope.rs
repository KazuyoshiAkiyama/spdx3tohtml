//! What belongs to an element that limits the graph.

use crate::cards::card_needs;
use crate::ids::referrers;
use crate::packages::Seen;
use crate::pairs::NONE;
use crate::tabs::{CardNeeds, End, Tabs, nodes_of};
use spdx3_rs::LinkKey;
use std::collections::BTreeSet;
use std::mem::replace;

impl Tabs {
    /// Marks the element and what the package tree has below its card: what the needs of the cards join, with the files and the makers that cause them, and the packages in packages.
    fn mark_needs(&self, scope: u32, is_member: &mut [bool]) {
        let CardNeeds {
            card_of,
            needs,
            contents,
            ..
        } = self.card_needs.get_or_init(|| card_needs(self));
        // An element without a card is alone.
        let place = |node: u32| match card_of[node as usize] {
            NONE => card_of.len() as u32 + node,
            card => card,
        };
        let steps = needs
            .iter()
            .map(|&(from, to, relationship)| (from, to, Some(relationship)));
        let contents = contents
            .iter()
            .map(|&(holder, inner)| (holder, inner, None));
        let mut steps = Vec::from_iter(steps.chain(contents).map(|step| (place(step.0), step)));
        steps.sort_unstable();
        is_member[scope as usize] = true;
        let mut seen = BTreeSet::from([place(scope)]);
        let mut open = vec![place(scope)];
        // One relationship can join many to many.
        let mut causes = BTreeSet::new();
        while let Some(at) = open.pop() {
            // A file can need something too.
            let alone = at.checked_sub(card_of.len() as u32);
            for end in alone
                .into_iter()
                .flat_map(|node| nodes_of(self.dependencies(node)))
            {
                is_member[end as usize] |= !self.kind(end).is_relationship;
                if seen.insert(place(end)) {
                    open.push(place(end));
                }
            }
            let start = steps.partition_point(|step| step.0 < at);
            let own = steps[start..].iter().take_while(|step| step.0 == at);
            for &(_, (from, to, relationship)) in own {
                is_member[from as usize] = true;
                is_member[to as usize] = true;
                causes.extend(relationship);
                if seen.insert(place(to)) {
                    open.push(place(to));
                }
            }
        }
        for relationship in causes {
            let links = self.node(relationship).links();
            let ends = links.filter(|link| matches!(link.key, LinkKey::From | LinkKey::To));
            for node in nodes_of(ends.map(|link| link.to.into())) {
                is_member[node as usize] |= !self.kind(node).is_relationship;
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
