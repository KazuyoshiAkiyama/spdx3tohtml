//! What belongs to an element that limits the graph, with the rules of scopeMembers in src/model/scope.ts.

use crate::packages::Seen;
use crate::state::with;
use crate::tabs::{Property, Tabs};
use spdx3_rs::{LinkKey, Object, Text, Value};
use std::mem::replace;

/// refIds of src/model/document.ts: the ids of the items of a value that can be a list.
pub fn ids<'a>(tabs: &Tabs, object: Object<'a>, property: Property) -> Vec<Text<'a>> {
    tabs.items(object, property).filter_map(id_of).collect()
}

/// The nodes that have an id.
pub fn nodes_with(id: Text) -> Vec<u32> {
    id.nodes().map(|node| node.at().into()).collect()
}

pub fn first_with(id: Text) -> Option<u32> {
    id.nodes().next().map(|node| node.at().into())
}

/// The id that an item names, itself or as an object with it.
pub fn id_of(item: Value<'_>) -> Option<Text<'_>> {
    match item {
        Value::Text(id) => Some(id),
        Value::Object(object) => object.text("spdxId").or_else(|| object.text("@id")),
        _ => None,
    }
}

impl Tabs {
    /// The nodes that a property names, with repeats.
    pub fn named(&self, node: u32, property: Property) -> Vec<u32> {
        let mut found = Vec::new();
        for id in ids(self, self.node(node).object(), property) {
            found.extend(id.nodes().map(|node| u32::from(node.at())));
        }
        found
    }

    /// The element, its contents, all that it depends on, also through others, and what its relationships join to it, in ascending order. Nothing if it is not there.
    pub fn scope_members(&self, scope: u32) -> Vec<u32> {
        if self.document.node(scope.into()).is_none() {
            return Vec::new();
        }
        let mut is_member = vec![false; self.node_end()];
        // A relationship of many elements is read once.
        let mut is_read = vec![false; self.node_end()];
        is_member[scope as usize] = true;
        let mut queue = vec![scope];
        while let Some(node) = queue.pop() {
            for link in self.node(node).referrers() {
                let relationship = link.from.object();
                if link.key == LinkKey::From
                    && !replace(&mut is_read[u32::from(link.from.at()) as usize], true)
                    && self
                        .string(relationship, Property::RelationshipType)
                        .is_some_and(|kind| kind == "dependsOn")
                {
                    for target in ids(self, relationship, Property::To) {
                        if let Some(target) = first_with(target)
                            && !replace(&mut is_member[target as usize], true)
                        {
                            queue.push(target);
                        }
                    }
                }
            }
        }
        for member in self.contents(scope, &mut Seen::new(self)) {
            is_member[member as usize] = true;
        }
        // An element can have the id of one before it, and then has the relationships of that one.
        let id = self.node(scope).id();
        let named = id.and_then(|id| id.nodes().next());
        let mut last = None;
        for link in named.into_iter().flat_map(|node| node.referrers()) {
            if matches!(link.key, LinkKey::Property(_))
                || last.replace(link.from.at()) == Some(link.from.at())
            {
                continue;
            }
            let relationship = link.from.object();
            for (near, far) in [
                (Property::From, Property::To),
                (Property::To, Property::From),
            ] {
                if id.is_some_and(|id| ids(self, relationship, near).contains(&id)) {
                    for end in ids(self, relationship, far) {
                        if let Some(end) = first_with(end) {
                            is_member[end as usize] = true;
                        }
                    }
                }
            }
        }
        (0..)
            .zip(is_member)
            .filter(|&(_, is)| is)
            .map(|(node, _)| node)
            .collect()
    }
}

/// The answer is that of `Tabs::scope_members`.
#[unsafe(no_mangle)]
extern "C" fn scope(node: u32) {
    with(|state| {
        let members = state.made().tabs.scope_members(node);
        state.answer([members], []);
    })
}
