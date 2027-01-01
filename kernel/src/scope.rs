//! What belongs to an element that limits the graph, with the rules of scopeMembers in test/today/scope.ts.

use crate::ids::referrers;
use crate::packages::Seen;
use crate::tabs::{End, Tabs};
use spdx3_rs::LinkKey;
use std::mem::replace;

impl Tabs {
    /// Marks the element, its contents, all that it depends on, also through others, and what its relationships join to it. Nothing if it is not there.
    pub fn scope_members(&self, scope: u32) -> Vec<bool> {
        let mut is_member = vec![false; self.node_end()];
        let Some(node) = self.document.node(scope.into()) else {
            return is_member;
        };
        is_member[scope as usize] = true;
        let mut queue = vec![scope];
        while let Some(node) = queue.pop() {
            for target in self.dependencies(node) {
                if !replace(&mut is_member[target as usize], true) {
                    queue.push(target);
                }
            }
        }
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
