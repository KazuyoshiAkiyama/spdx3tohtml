//! Edits as changes of the library, with the rules of src/model/edit.ts.

use crate::argument::Argument;
use crate::state::{with, words_of};
use crate::tabs::{Property, Tabs};
use crate::whole::references;
use spdx3_rs::{Change, Key, LinkKey, Node, NodeId, Object, Text, Value};
use std::collections::BTreeSet;

const ENDS: [Property; 2] = [Property::From, Property::To];

/// The members of a collection: MEMBER_KEYS of src/model/integrity.ts.
const MEMBERS: [Property; 2] = [Property::Element, Property::RootElement];

/// What the removal of a node removes and changes.
struct Cascade<'a> {
    /// The node, and the relationships that have no `from` or no `to` left.
    removed: BTreeSet<u32>,
    /// The other relationships and the collections that can name a removed node, with the property.
    changed: Vec<(u32, Property)>,
    /// The ids that no node has any more.
    gone: BTreeSet<Text<'a>>,
}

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
            // creationInfoValue of src/model/edit.ts takes no CreationInfo whose `type` is a list.
            .filter(|&node| has(node, "type", |kind| matches!(kind, Value::Text(_))))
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

    /// What removeElementCascade of src/model/edit.ts removes and changes when `withReferrers` is false. If another node has its id too, only the node goes.
    fn cascade(&self, node: u32) -> Cascade<'_> {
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
            // Several references of an element come in a row.
            let mut last = None;
            for link in node.referrers() {
                let (from, object) = (u32::from(link.from.at()), link.from.object());
                let is_end = match link.key {
                    LinkKey::Property(key) if !self.is_member_key(key) => continue,
                    LinkKey::Property(_) => false,
                    _ => true,
                };
                if last.replace((from, is_end)) == Some((from, is_end)) || removed.contains(&from) {
                    continue;
                }
                if is_end
                    && ENDS
                        .iter()
                        .any(|&end| self.without(object, end, &gone).next().is_none())
                {
                    removed.insert(from);
                    queue.push(from);
                    continue;
                }
                changed.insert(from);
            }
        }
        let changed = changed.into_iter().filter(|from| !removed.contains(from));
        let changed = changed.flat_map(|from| {
            let ends = ENDS
                .into_iter()
                .filter(move |_| self.kind(from).is_relationship);
            ends.chain(MEMBERS).map(move |property| (from, property))
        });
        let changed = changed.collect();
        Cascade {
            removed,
            changed,
            gone,
        }
    }

    fn is_member_key(&self, key: Key) -> bool {
        MEMBERS.iter().any(|&of| self.key(of) == Some(key))
    }

    /// The change that removes a node with its `Cascade`.
    pub fn removal(&self, node: u32) -> Change {
        let Cascade {
            removed,
            changed,
            gone,
        } = self.cascade(node);
        let mut change = Change::new();
        for (from, property) in changed {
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

    /// deleteImpact of src/model/edit.ts: how many relationships go and change, how many references stay, and how many collections lose a member.
    fn impact(&self, node: u32) -> [u32; 4] {
        let Cascade {
            removed,
            changed,
            gone,
        } = self.cascade(node);
        // The relationships and the collections that lose a reference, and how many the collections lose.
        let (mut relationships, mut collections, mut lost) = (BTreeSet::new(), BTreeSet::new(), 0);
        for (from, property) in changed {
            let ids = self.items(self.node(from).object(), property);
            let mut going = BTreeSet::new();
            for id in ids
                .filter_map(Value::as_text)
                .filter(|id| gone.contains(id))
            {
                going.insert(id);
            }
            if going.is_empty() {
                continue;
            }
            if ENDS.contains(&property) {
                relationships.insert(from);
            } else {
                collections.insert(from);
                lost += going.len();
            }
        }
        let mut references = 0;
        for &id in &gone {
            // Several references of an element come in a row.
            let (mut last, mut keys) = (None, Vec::new());
            for link in id.nodes().flat_map(Node::referrers) {
                let from = u32::from(link.from.at());
                let LinkKey::Property(key) = link.key else {
                    continue;
                };
                if last.replace(from) != Some(from) {
                    keys.clear();
                }
                if keys.contains(&key) || removed.contains(&from) {
                    continue;
                }
                keys.push(key);
                references += self.refers(link.from, key, id) as usize;
            }
        }
        [
            removed.len() - 1,
            relationships.len(),
            references - lost,
            collections.len(),
        ]
        .map(|count| count as u32)
    }

    /// Whether `references` of whole.rs has the reference too, because `Node::referrers` can give more.
    fn refers(&self, node: Node, key: Key, id: Text) -> bool {
        let object = node.object();
        let Some(name) = self
            .document
            .key_name(key)
            .filter(|name| !matches!(*name, "from" | "to"))
        else {
            return false;
        };
        // The quick test first, because every element of a document can refer to one id.
        let mut is_found = matches!(object.value(key), Some(Value::Text(value)) if value.id() == id.id() || value == id);
        if !is_found {
            references(object, &mut |other, named| {
                is_found |= other == name && named == id
            });
        }
        is_found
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
        let objects = nodes
            .into_iter()
            .map(|node| tabs.node(node).object().to_string());
        let objects = objects.collect::<Vec<_>>().join(",");
        state.answer([], format!("[{objects}]"));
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

/// The answer is that of `Tabs::impact`.
#[unsafe(no_mangle)]
extern "C" fn impact(node: u32) {
    with(|state| {
        let impact = state.made().tabs.impact(node);
        state.answer([impact.to_vec()], []);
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
