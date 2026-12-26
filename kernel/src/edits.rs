//! Edits as changes of the library, with the rules of src/model/edit.ts.

use crate::argument::Argument;
use crate::state::{with, words_of};
use crate::tabs::{Property, Tabs};
use spdx3_rs::{Change, LinkKey, NodeId, Object, Text, Value};
use std::collections::BTreeSet;

/// The operations: the place of its name in OPERATIONS of src/kernel/kernel.ts, the node, the property and the JSON of each.
pub fn change_of(mut operations: Argument) -> Change {
    let mut change = Change::new();
    while !operations.is_empty() {
        let (operation, node, key, text) = (
            operations.word(),
            NodeId::from(operations.word()),
            operations.text(),
            operations.text(),
        );
        match operation {
            0 => change.append(text),
            1 => change.set(node, key, text),
            2 => change.unset(node, key),
            3 => change.rename(node, text),
            _ => unreachable!("an operation has a place in OPERATIONS"),
        };
    }
    change
}

impl Tabs {
    /// What createElement and addExternalMaps read of the document: the SpdxDocument, and the first CreationInfo with an id, or else the first node with one inside, in document order.
    pub fn frame(&self) -> Vec<u32> {
        let has = |node: u32, key: &str, test: fn(&Value) -> bool| {
            self.node(node).object().get(key).as_ref().is_some_and(test)
        };
        let info = self
            .nodes_where(|kind| kind.is("CreationInfo"))
            .find(|&node| has(node, "@id", |id| matches!(id, Value::Text(_))));
        let info = info.or_else(|| {
            self.nodes_where(|_| true).find(|&node| {
                has(node, "creationInfo", |info| {
                    matches!(info, Value::Object(_))
                })
            })
        });
        let mut found: Vec<u32> = self.first_spdx_document.into_iter().chain(info).collect();
        found.sort_unstable();
        found.dedup();
        found
    }

    /// Has a node the id, or an object inside a node as its `spdxId`?
    pub fn is_defined(&self, id: &str) -> bool {
        fn has(value: Value, id: &str) -> bool {
            match value {
                Value::Object(object) => {
                    object.text("spdxId").is_some_and(|own| own == id)
                        || object.iter().any(|(_, value)| has(value, id))
                }
                Value::Array(items) => items.iter().any(|item| has(item, id)),
                _ => false,
            }
        }
        self.document.get(id).is_some() || {
            // Looks at all strings of the document.
            let hits = self.document.find(id);
            hits.nodes(&self.document)
                .expect("the document has not changed")
                .any(|node| has(Value::Object(node.object()), id))
        }
    }

    /// Removes a node, the relationships that have no `from` or no `to` left without it, and its id from the ends of others and from the members of collections: removeElementCascade without the elements that refer to it. If another node has the id too, only the node goes.
    pub fn removal(&self, node: u32) -> Change {
        let mut removed = BTreeSet::from([node]);
        let mut changed = BTreeSet::new();
        let mut gone: BTreeSet<Text> = BTreeSet::new();
        let mut queue = vec![node];
        while let Some(node) = queue.pop() {
            let node = self.node(node);
            let Some(id) = node.id().filter(|id| id.nodes().nth(1).is_none()) else {
                continue;
            };
            gone.insert(id);
            for link in node.referrers() {
                let (from, object) = (u32::from(link.from.at()), link.from.object());
                let properties = match link.key {
                    LinkKey::Property(key) => match self.document.key_name(key) {
                        Some("element") => [Property::Element].as_slice(),
                        Some("rootElement") => &[Property::RootElement],
                        _ => continue,
                    },
                    _ => &[Property::From, Property::To],
                };
                if removed.contains(&from) {
                    continue;
                }
                if properties.len() == 2
                    && properties
                        .iter()
                        .any(|&end| self.without(object, end, &gone).next().is_none())
                {
                    removed.insert(from);
                    queue.push(from);
                    continue;
                }
                changed.extend(properties.iter().map(|&property| (from, property)));
            }
        }
        let mut change = Change::new();
        for (from, property) in changed
            .into_iter()
            .filter(|(from, _)| !removed.contains(from))
        {
            let object = self.node(from).object();
            let rest: Vec<String> = self
                .without(object, property, &gone)
                .map(|item| item.to_string())
                .collect();
            if rest.len() < self.items(object, property).count() {
                change.set(
                    NodeId::from(from),
                    property.name(),
                    &format!("[{}]", rest.join(",")),
                );
            }
        }
        for node in removed {
            change.remove(NodeId::from(node));
        }
        change
    }

    fn without<'a>(
        &self,
        object: Object<'a>,
        property: Property,
        gone: &BTreeSet<Text>,
    ) -> impl Iterator<Item = Value<'a>> {
        self.items(object, property)
            .filter(|item| !item.as_text().is_some_and(|id| gone.contains(&id)))
    }
}

/// The input is nodes. The answer is the JSON of a list of them.
#[unsafe(no_mangle)]
extern "C" fn elements() {
    with(|state| {
        let nodes = words_of(&state.input);
        let tabs = &state.made().tabs;
        let objects: Vec<String> = nodes
            .into_iter()
            .map(|node| tabs.node(node).object().to_string())
            .collect();
        state.answer([], format!("[{}]", objects.join(",")));
    })
}

/// The answer is that of `Tabs::frame`.
#[unsafe(no_mangle)]
extern "C" fn frame() {
    with(|state| {
        let nodes = state.made().tabs.frame();
        state.answer([nodes], []);
    })
}

/// The input is an id. 1 if it is defined as `Tabs::is_defined` says. The answer is the nodes that have it.
#[unsafe(no_mangle)]
extern "C" fn defined() -> u32 {
    with(|state| {
        let id = String::from_utf8(std::mem::take(&mut state.input)).expect("JS writes UTF-8");
        let tabs = &state.made().tabs;
        let (nodes, is_defined) = (
            tabs.document
                .all(&id)
                .map(|node| node.at().into())
                .collect(),
            tabs.is_defined(&id),
        );
        state.answer([nodes], []);
        is_defined as u32
    })
}

/// The input is the operations of `change_of`. The answer is the nodes that they were for, or with 1 the reason why they are refused.
#[unsafe(no_mangle)]
extern "C" fn edit() -> u32 {
    with(|state| {
        let change = change_of(Argument(&state.input));
        state.apply(change)
    })
}

/// Removes a node as `Tabs::removal` says. The same answer as `edit`.
#[unsafe(no_mangle)]
extern "C" fn remove_node(node: u32) -> u32 {
    with(|state| {
        let change = state.made().tabs.removal(node);
        state.apply(change)
    })
}
