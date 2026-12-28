//! What the page asks about an edit before it is made, beside what a removal takes.

use crate::argument::Argument;
use crate::scope::referrers;
use crate::state::{with, words_of};
use crate::tabs::{Property, REMOVED, Tabs, distinct};
use spdx3_rs::{LinkKey, Text, TextId, Value, json_string};
use std::collections::BTreeSet;

fn texts_in<'a>(value: Value<'a>, visit: &mut dyn FnMut(Text<'a>)) {
    match value {
        Value::Text(text) => visit(text),
        Value::Array(items) => items.iter().for_each(|item| texts_in(item, visit)),
        Value::Object(object) => object.iter().for_each(|(_, value)| texts_in(value, visit)),
        _ => {}
    }
}

fn first_with(id: Text) -> Option<u32> {
    id.nodes().next().map(|node| node.at().into())
}

impl Tabs {
    /// What copyFragment of src/model/fragment.ts reads for a copy of the nodes, which it still filters: them, the relationships between them, and the blank nodes that all of those name, also through others.
    fn fragment(&self, chosen: Vec<u32>) -> BTreeSet<u32> {
        let own: BTreeSet<u32> = chosen.iter().map(|&at| self.first(self.node(at))).collect();
        let is_own = |id: Text| first_with(id).is_some_and(|node| own.contains(&node));
        let mut found = BTreeSet::from_iter(chosen);
        for &node in &own {
            let mut last = None;
            for link in self.node(node).referrers() {
                let from = u32::from(link.from.at());
                if link.key == LinkKey::From
                    && last.replace(from) != Some(from)
                    && self.ids(from, Property::From).into_iter().all(is_own)
                    && self.ids(from, Property::To).into_iter().any(is_own)
                {
                    found.insert(from);
                }
            }
        }
        // An empty `spdxId` is the id of an element that is a blank node by its `@id`.
        let without_id: Vec<u32> = self.document.all("").map(|node| node.at().into()).collect();
        let mut queue: Vec<u32> = found.iter().copied().collect();
        while let Some(node) = queue.pop() {
            texts_in(Value::Object(self.node(node).object()), &mut |text| {
                if !text.to_str().starts_with("_:") {
                    return;
                }
                let has_it = |node: &u32| {
                    self.string(self.node(*node).object(), Property::AtId) == Some(text)
                };
                let named = text.nodes().map(|node| node.at().into());
                for blank in named.chain(without_id.iter().copied().filter(has_it)) {
                    if found.insert(blank) {
                        queue.push(blank);
                    }
                }
            });
        }
        found
    }

    /// The relationships that name the node at an end, once for each, in ascending order, and whether they do so only in an object or in a list inside.
    fn relationships_at(&self, node: u32, end: LinkKey) -> Vec<(u32, bool)> {
        let links = referrers(self.node(node)).filter(|link| link.key == end);
        let mut found: Vec<(u32, bool)> = Vec::new();
        for link in links {
            let from = link.from.at().into();
            match found.last_mut() {
                Some((last, is_inside)) if *last == from => *is_inside &= link.is_inside,
                _ => found.push((from, link.is_inside)),
            }
        }
        found
    }

    /// The JSON of a document with what legalRelationshipTypes of src/model/relationship-rules.ts reads: the types and ids of the two nodes, and a relationship for each class and type of those that lead from the first to the second.
    fn pair(&self, source: u32, target: u32) -> String {
        let element = |node: u32| {
            let object = self.node(node).object();
            let properties = [Property::Type, Property::SpdxId].into_iter();
            let properties = properties.filter_map(|property| {
                let value = self.value(object, property)?;
                Some(format!(r#""{}":{value}"#, property.name()))
            });
            format!("{{{}}}", properties.collect::<Vec<_>>().join(","))
        };
        let mut all = vec![element(source), element(target)];
        if let [Some(from), Some(to)] = [source, target].map(|node| self.node(node).id()) {
            let targets = self.relationships_at(target, LinkKey::To);
            let joining = self.relationships_at(source, LinkKey::From).into_iter();
            let joining = joining.filter(|&(node, is_inside)| {
                let names = |end, id| self.ids(node, end).contains(&id);
                let at = targets.binary_search_by_key(&node, |&(other, _)| other);
                at.is_ok_and(|at| {
                    (!is_inside || names(Property::From, from))
                        && (!targets[at].1 || names(Property::To, to))
                })
            });
            let kinds = joining.filter_map(|(node, _)| {
                let kind = self.string(self.node(node).object(), Property::RelationshipType)?;
                Some((self.kind_at(node), kind.id()))
            });
            let [from, to] = [from, to].map(|id| json_string(&id.to_str()));
            all.extend(distinct(kinds).into_iter().map(|(class, kind): (u32, TextId)| {
                let class = json_string(self.class(class));
                let kind = self.document.text(kind).map(|kind| kind.to_str());
                let kind = json_string(&kind.unwrap_or_default());
                format!(r#"{{"type":{class},"from":{from},"to":[{to}],"relationshipType":{kind}}}"#)
            }));
        }
        format!(r#"{{"@graph":[{}]}}"#, all.join(","))
    }

    /// Those of the nodes whose id a relationship of the type joins to that of the target, from them or to them.
    fn joined_already(&self, target: u32, kind: &str, is_from: bool, nodes: Vec<u32>) -> Vec<u32> {
        let (near, end, far) = match is_from {
            true => (LinkKey::To, Property::To, Property::From),
            false => (LinkKey::From, Property::From, Property::To),
        };
        let Some(id) = self.node(target).id() else {
            return Vec::new();
        };
        let mut joined = vec![false; self.node_end()];
        for (node, is_inside) in self.relationships_at(target, near) {
            let has_kind = self.string(self.node(node).object(), Property::RelationshipType);
            if has_kind.is_some_and(|own| own == kind)
                && (!is_inside || self.ids(node, end).contains(&id))
            {
                for other in self.first_named(node, far) {
                    joined[other as usize] = true;
                }
            }
        }
        let is_joined = |&node: &u32| joined[self.first(self.node(node)) as usize];
        nodes.into_iter().filter(is_joined).collect()
    }
}

/// The input is nodes. The answer is that of `Tabs::fragment`, in ascending order.
#[unsafe(no_mangle)]
extern "C" fn fragment() {
    with(|state| {
        let nodes = words_of(&state.input);
        let found = state.made().tabs.fragment(nodes);
        state.answer([found.into_iter().collect()], []);
    })
}

/// The answer is that of `Tabs::pair`.
#[unsafe(no_mangle)]
extern "C" fn pair(source: u32, target: u32) {
    with(|state| {
        let pair = state.made().tabs.pair(source, target);
        state.answer([], pair);
    })
}

/// The input is a type of relationships and then nodes. The answer is that of `Tabs::joined_already`.
#[unsafe(no_mangle)]
extern "C" fn joined_already(target: u32, is_from: u32) {
    with(|state| {
        let input = std::mem::take(&mut state.input);
        let mut argument = Argument(&input);
        let kind = argument.text();
        let nodes = words_of(argument.0);
        let tabs = &state.made().tabs;
        let joined = tabs.joined_already(target, kind, is_from == 1, nodes);
        state.answer([joined], []);
    })
}

/// The input is ids. The answer has 1 for each that a node has, and 0 for the others.
#[unsafe(no_mangle)]
extern "C" fn known() {
    with(|state| {
        let input = std::mem::take(&mut state.input);
        let (mut ids, mut known) = (Argument(&input), Vec::new());
        let document = &state.made().tabs.document;
        while !ids.is_empty() {
            known.push(document.get(ids.text()).is_some() as u32);
        }
        state.answer([known], []);
    })
}

/// The answer is relationshipEnds of test/today/edit.ts for the nodes from `from` and before `to`, as JSON. 1 if the document has more nodes.
#[unsafe(no_mangle)]
extern "C" fn relationship_ends(from: u32, to: u32) -> u32 {
    with(|state| {
        let tabs = &state.made().tabs;
        let end = tabs.node_end() as u32;
        let ends = (from..to.min(end)).filter(|&node| tabs.kind_at(node) != REMOVED);
        let ends = ends.filter_map(|node| {
            let id = tabs.node(node).object().text("spdxId")?.to_str();
            if id.is_empty() {
                return None;
            }
            let class = tabs.class(tabs.kind_at(node));
            let name = tabs.node_label(node).map(|name| name.to_str());
            let [id, class, name] = [&*id, class, &name.unwrap_or_default()].map(json_string);
            Some(format!(
                r#"{{"index":{node},"id":{id},"type":{class},"name":{name}}}"#
            ))
        });
        let ends = ends.collect::<Vec<_>>().join(",");
        state.answer([], format!("[{ends}]"));
        u32::from(to < end)
    })
}
