//! What belongs to an element that limits the graph, with the rules of scopeMembers in src/model/scope.ts.

use crate::packages::Seen;
use crate::state::with;
use crate::tabs::{Property, Tabs};
use spdx3_rs::{LinkKey, Object, Text, Value};
use std::mem::replace;

/// refIds of src/model/document.ts: the ids of the items of a value that can be a list.
pub fn ids<'a>(
    tabs: &Tabs,
    object: Object<'a>,
    property: Property,
) -> impl Iterator<Item = Text<'a>> + use<'a> {
    tabs.items(object, property).filter_map(id_of)
}

/// The nodes that have an id.
pub fn nodes_with<'a>(id: Text<'a>) -> impl Iterator<Item = u32> + use<'a> {
    id.nodes().map(|node| node.at().into())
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
    /// The element, its contents, all that it depends on, also through others, and what its relationships join to it, in ascending order.
    pub fn scope_members(&self, scope: u32) -> Vec<u32> {
        let mut is_member = vec![false; self.node_end()];
        // A relationship of many elements is read once.
        let mut is_read = vec![false; self.node_end()];
        let first_with = |id: Text| nodes_with(id).next();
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
                    queue.extend(
                        ids(self, relationship, Property::To)
                            .filter_map(first_with)
                            .filter(|&target| !replace(&mut is_member[target as usize], true)),
                    );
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
                if ids(self, relationship, near).any(|end| Some(end) == id) {
                    ids(self, relationship, far)
                        .filter_map(first_with)
                        .for_each(|end| is_member[end as usize] = true);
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
