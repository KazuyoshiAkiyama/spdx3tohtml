//! What belongs to an element that limits the graph, with the rules of scopeMembers in test/today/scope.ts.

use crate::packages::Seen;
use crate::tabs::{End, Property, Tabs};
use spdx3_rs::{Link, LinkKey, Node, Text, Value};
use std::mem::replace;

/// The nodes that have an id.
pub fn nodes_with(id: Text) -> Vec<u32> {
    id.nodes().map(|node| node.at().into()).collect()
}

/// The id that an item names, itself or as an object with it.
pub fn id_of(item: Value<'_>) -> Option<Text<'_>> {
    match item {
        Value::Text(id) => Some(id),
        Value::Object(object) => object.text("spdxId").or_else(|| object.text("@id")),
        _ => None,
    }
}

/// The references to the id of a node. An element can have the id of one before it, and then has the references of that one.
pub fn referrers<'a>(node: Node<'a>) -> impl Iterator<Item = Link<'a>> + use<'a> {
    let first = node.id().and_then(|id| id.nodes().next());
    first.unwrap_or(node).referrers()
}

impl Tabs {
    /// refIds of src/model/document.ts: the ids that a property names.
    pub fn ids(&self, node: u32, property: Property) -> Vec<Text<'_>> {
        let items = self.items(self.node(node).object(), property);
        items.filter_map(id_of).collect()
    }
    /// The first node with each id that a property names, but not what an object inside the node names.
    pub fn first_named(&self, node: u32, property: Property) -> impl Iterator<Item = u32> {
        let ids = self.ids(node, property).into_iter();
        ids.filter_map(|id| id.nodes().next().map(|node| node.at().into()))
    }
    /// The nodes that a property names, with repeats.
    pub fn named(&self, node: u32, property: Property) -> Vec<u32> {
        let ids = self.ids(node, property);
        ids.into_iter().flat_map(nodes_with).collect()
    }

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
