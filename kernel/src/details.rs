//! What the details panel shows of an element beside its own properties.

use crate::labels::Names;
use crate::packages::nodes_of;
use crate::scope::{nodes_with, referrers};
use crate::state::{Seeded, with};
use crate::tabs::{End, Property, Tabs, items_of, join};
use spdx3_rs::{LinkKey, TextId, json_string};
use std::collections::HashMap;

/// RELATED_LIST_LIMIT of src/model/popup.ts.
const LISTED: usize = 50;

/// CANDIDATE_LENGTH_LIMIT of src/model/suggest.ts.
const VALUE_LENGTH: usize = 200;

/// EDGE_PROPERTY_KEYS of src/model/query.ts.
const EDGES: [Property; 2] = [Property::RootElement, Property::Subject];

impl Tabs {
    /// The license relationships from the node with the licenses that they name, the relationships from only the node to itself, and the JSON of relationLines and relatedOf of src/model/popup.ts.
    fn details(&self, node: u32) -> ([Vec<u32>; 2], String) {
        let id = self.node(node).id();
        let own = End::Node(self.first(self.node(node)));
        let mut names = Names::default();
        // [0] is for the relationships from the node and [1] for those to it: the types in the order in which they first come, each with the number of its other ends.
        let mut counts: [Vec<(u32, usize)>; 2] = Default::default();
        // Nodes, each with the place of a type or property in `names`.
        let mut related: [Vec<(u32, u32)>; 2] = Default::default();
        let (mut properties, mut licenses, mut loops) = (Vec::new(), Vec::new(), Vec::new());
        // Several references of an element come in a row.
        let (mut last, mut last_edge) = (None, None);
        for link in referrers(self.node(node)) {
            let from = u32::from(link.from.at());
            if let LinkKey::Property(key) = link.key {
                let edge = EDGES
                    .into_iter()
                    .find(|&property| self.key(property) == Some(key));
                // The reference can also stand in an object inside the element.
                if let Some(edge) = edge
                    && last_edge.replace((from, key)) != Some((from, key))
                    && self.ids(from, edge).into_iter().any(|own| Some(own) == id)
                {
                    properties.push((from, names.place(edge.name())));
                }
                continue;
            }
            if last.replace(from) == Some(from) {
                continue;
            }
            let relationship = link.from.relationship().expect("it has ends");
            let ends: [Vec<End>; 2] = [
                relationship.from().map(End::from).collect(),
                relationship.to().map(End::from).collect(),
            ];
            if !ends[0].is_empty()
                && ends[0].iter().all(|end| *end == own)
                && ends[1].contains(&own)
            {
                loops.push(from);
            }
            let Some(kind) = self.text(link.from.object(), Property::RelationshipType) else {
                continue;
            };
            let name = names.place_of(kind, str::to_string);
            for (at, near) in ends.iter().enumerate() {
                let far = &ends[1 - at];
                if !near.contains(&own) {
                    continue;
                }
                if at == 0 && (kind == "hasDeclaredLicense" || kind == "hasConcludedLicense") {
                    licenses.push(from);
                    licenses.extend(nodes_of(far.iter().copied()));
                }
                if far.is_empty() {
                    continue;
                }
                match counts[at].iter_mut().find(|(known, _)| *known == name) {
                    Some((_, count)) => *count += far.len(),
                    None => counts[at].push((name, far.len())),
                }
                related[at].extend(nodes_of(far.iter().copied()).map(|node| (node, name)));
            }
        }
        for edge in EDGES.into_iter().filter(|_| id.is_some()) {
            let ids = self.ids(node, edge).into_iter();
            let first = ids.filter_map(|id| nodes_with(id).first().copied());
            related[0].extend(first.map(|node| (node, names.place(edge.name()))));
        }
        related[1].append(&mut properties);
        licenses.sort_unstable();
        licenses.dedup();

        let name = |place: u32| json_string(&names.all[place as usize]);
        let list = |mut pairs: Vec<(u32, u32)>| {
            pairs.retain(|&(other, _)| other != node && !self.kind(other).is_relationship);
            let mut listed: Vec<(u32, u32)> = Vec::new();
            for &pair in &pairs {
                if listed.len() == LISTED {
                    break;
                }
                if !listed.contains(&pair) {
                    listed.push(pair);
                }
            }
            pairs.sort_unstable();
            pairs.dedup();
            let listed = listed.into_iter().map(|(node, kind)| {
                let label = self
                    .node_label(node)
                    .map_or("".into(), |label| label.to_str());
                let (kind, label) = (name(kind), json_string(&label));
                format!(r#"{{"index":{node},"type":{kind},"name":{label}}}"#)
            });
            let listed = listed.collect::<Vec<_>>().join(",");
            format!(r#"{{"listed":[{listed}],"total":{}}}"#, pairs.len())
        };
        let relations = counts.each_ref().map(|counts| {
            let counts = counts.iter();
            let each = counts.map(|&(kind, count)| format!("[{},{count}]", name(kind)));
            each.collect::<Vec<_>>().join(",")
        });
        let ([out, into], [references, referenced_by]) = (relations, related.map(list));
        let json = format!(
            r#"{{"out":[{out}],"in":[{into}],"related":{{"referencedBy":{referenced_by},"references":{references}}}}}"#
        );
        ([licenses, loops], json)
    }
}

/// Makes the first or the second half of the index of the references, which else the first question about a node makes.
#[unsafe(no_mangle)]
extern "C" fn prepare_references(second: u32) {
    with(|state| {
        let document = &state.made().tabs.document;
        if second == 0 {
            document.prepare_referrers();
        } else {
            document.nodes().find_map(|node| node.referrers().next());
        }
    })
}

/// The answer is that of `Tabs::details`.
#[unsafe(no_mangle)]
extern "C" fn details(node: u32) {
    with(|state| {
        let (nodes, json) = state.made().tabs.details(node);
        state.answer(nodes, json);
    })
}

/// The answer is the JSON of the `@context`, or nothing.
#[unsafe(no_mangle)]
extern "C" fn context() {
    with(|state| {
        let context = state.made().tabs.document.context_json();
        let context = context.map_or(String::new(), |context| context.to_string());
        state.answer([], context);
    })
}

/// The answer is the id of the node, or nothing with 0.
#[unsafe(no_mangle)]
extern "C" fn id_of_node(node: u32) -> u32 {
    with(|state| {
        let id = state.made().tabs.node(node).id().map(|id| id.to_string());
        let has_id = id.is_some();
        state.answer([], id.unwrap_or_default());
        has_id as u32
    })
}

/// The input is the name of a property. The answer is its strings in all elements that a field offers, by their ends, and how often each is there. A string can come more than once. With `any` it is only whether there is one.
#[unsafe(no_mangle)]
extern "C" fn values(any: u32) -> u32 {
    with(|state| {
        let input = std::mem::take(&mut state.input);
        let name = str::from_utf8(&input).expect("JS writes UTF-8");
        let document = &state.made().tabs.document;
        let key = document.key(name);
        let offered = |text: TextId| {
            let text = document.text(text)?.to_str();
            let is_offered = !text.is_empty()
                && !text.contains('\n')
                && text.encode_utf16().count() <= VALUE_LENGTH;
            is_offered.then_some(text)
        };
        let mut texts = document
            .nodes()
            .flat_map(|node| items_of(key.and_then(|key| node.object().value(key))))
            .filter_map(|value| Some(value.as_text()?.id()));
        if any != 0 {
            return texts.any(|text| offered(text).is_some()) as u32;
        }
        let mut counts: HashMap<TextId, u32, Seeded> = HashMap::default();
        texts.for_each(|text| *counts.entry(text).or_default() += 1);
        let (mut all, mut numbers) = (String::new(), Vec::new());
        let texts = counts
            .into_iter()
            .filter_map(|(text, count)| offered(text).inspect(|_| numbers.push(count)));
        let ends = join(&mut all, texts);
        state.answer([ends, numbers], all);
        1
    })
}
