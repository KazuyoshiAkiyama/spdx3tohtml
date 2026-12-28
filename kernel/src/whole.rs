//! The graph of all elements in its two styles, and what a filter leaves of it, with the rules of test/today/presentation.ts and query.ts.
//! In the simplified style, relationships are edges. In the full one each relationship is a node and each reference an edge.

use crate::graph::{Edge, Graph, NONE, Outside, individual};
use crate::labels::{CREATION_INFO, Labels, Names, ROOT_ELEMENT, SUBJECT};
use crate::scope::{id_of, nodes_with};
use crate::state::Seeded;
use crate::tabs::{Property, Tabs, distinct};
use spdx3_rs::schema::is_reference;
use spdx3_rs::{Object, Text, TextId, Value};
use std::collections::HashSet;
use std::mem::{replace, take};
use std::rc::Rc;

/// The elements that one step reads.
const STEP: usize = 1 << 15;

/// propertyRefs of src/model/links.ts: the ids that properties name, also in objects inside the object. The library refuses more than 64 levels.
/// `Node::links` has more: what stands in an object at an end of a relationship, or in a property that is no reference.
pub fn references<'a>(object: Object<'a>, visit: &mut dyn FnMut(&'a str, Text<'a>)) {
    for (key, value) in object.iter() {
        if matches!(value, Value::Text(_) | Value::Object(_) | Value::Array(_))
            && is_reference(key)
            && !matches!(key, "from" | "to")
        {
            references_in(value, key, visit);
        }
    }
}

fn references_in<'a>(value: Value<'a>, key: &'a str, visit: &mut dyn FnMut(&'a str, Text<'a>)) {
    if let Value::Array(items) = value {
        items
            .iter()
            .for_each(|item| references_in(item, key, visit));
        return;
    }
    if let Some(id) = id_of(value) {
        visit(key, id);
    }
    if let Value::Object(object) = value {
        references(object, visit);
    }
}

/// countInline of src/model/index.ts: the objects inside an object that have a `spdxId` or are a CreationInfo.
fn inline_objects(object: Object) -> u32 {
    object.iter().map(|(_, value)| inline_in(value)).sum()
}

fn inline_in(value: Value) -> u32 {
    match value {
        Value::Array(items) => items.iter().map(inline_in).sum(),
        Value::Object(object) => {
            let is_inline = object.text("spdxId").is_some()
                || object
                    .text("type")
                    .is_some_and(|kind| kind == "CreationInfo");
            u32::from(is_inline) + inline_objects(object)
        }
        _ => 0,
    }
}

/// `graph` is there when all elements are read.
#[derive(Default)]
pub struct Whole {
    pub graph: Option<Graph>,
    /// The next element to read.
    next: usize,
    /// Of relationships.
    edges: Vec<Edge>,
    /// Of properties.
    links: Vec<Edge>,
    /// Between a node without an element and one with it, in the simplified graph.
    outside_edges: Vec<Edge>,
    outsides: Rc<Vec<Outside>>,
    /// The ids of `outsides` in the full graph.
    outside_ids: Names,
    documents: Vec<u32>,
    /// By element, the last round of `resolve` that met it: a table of hashes for each list is slow.
    met: Vec<u32>,
    round: u32,
    /// The number of edges in the graph that a filter chooses from: in the simplified one all but those of CreationInfo and `outside_edges`, in the full one those of relationships.
    own_edges: usize,
    /// The `inline_objects` of all elements. Only the simplified graph counts them, because each question makes it.
    pub inline_objects: u32,
}

impl Whole {
    /// Reads the next elements, and after the last ones makes the graph.
    pub fn read(&mut self, tabs: &Tabs, labels: &mut Labels, is_full: bool) {
        self.met.resize(tabs.node_end(), 0);
        let end = tabs.node_end().min(self.next + STEP);
        for number in replace(&mut self.next, end) as u32..end as u32 {
            if tabs.document.node(number.into()).is_none() {
                continue;
            }
            if is_full {
                self.read_full(tabs, labels, number);
            } else {
                self.read_simplified(tabs, labels, number);
            }
        }
        if self.next < tabs.node_end() {
            return;
        }
        self.met = Vec::new();
        let mut edges = take(&mut self.edges);
        self.own_edges = edges.len();
        edges.append(&mut self.links);
        self.graph = Some(if is_full {
            let keys = tabs.nodes_where(|_| true).collect();
            Graph::new(tabs, labels, keys, edges, self.outsides.clone())
        } else {
            self.own_edges = edges.len();
            let mut is_seen = vec![false; tabs.node_end()];
            tabs.nodes_where(|kind| !kind.is_relationship)
                .for_each(|node| is_seen[node as usize] = true);
            let outside_edges = take(&mut self.outside_edges);
            self.completed(tabs, labels, edges, is_seen, &outside_edges)
        });
    }

    // shortcut: m sources and n targets make m x n edges, so 50,000 to 50,000 do not fit in the memory. Then the kernel needs a limit.
    fn read_simplified(&mut self, tabs: &Tabs, labels: &mut Labels, number: u32) {
        let node = tabs.node(number);
        self.inline_objects += inline_objects(node.object());
        if !tabs.kind(number).is_relationship {
            for (property, label) in [
                (Property::RootElement, ROOT_ELEMENT),
                (Property::Subject, SUBJECT),
            ] {
                let (targets, _) = self.resolve(tabs, number, property);
                let targets = targets.into_iter().filter(|&to| to != number);
                self.links.extend(targets.map(|to| Edge {
                    from: number,
                    to,
                    label,
                    relationship: NONE,
                }));
            }
            if labels.class_and_order(tabs, number).1 == 0 {
                self.documents.push(number);
            }
            return;
        }
        let label = labels.relationship(tabs, node);
        let (sources, no_sources) = self.resolve(tabs, number, Property::From);
        let (targets, no_targets) = self.resolve(tabs, number, Property::To);
        let edge = |from, to| Edge {
            from,
            to,
            label,
            relationship: number,
        };
        for &from in &sources {
            self.edges.extend(targets.iter().map(|&to| edge(from, to)));
        }
        let outsides = Rc::make_mut(&mut self.outsides);
        for (is_to, nones, others) in [(true, no_targets, sources), (false, no_sources, targets)] {
            for id in nones {
                for &beside in &others {
                    let key = (tabs.node_end() + outsides.len()) as u32;
                    let (from, to) = if is_to { (beside, key) } else { (key, beside) };
                    self.outside_edges.push(edge(from, to));
                    outsides.push(Outside {
                        relationship: number,
                        beside,
                        is_to,
                        id,
                    });
                }
            }
        }
    }

    /// The elements that a property names, without relationships, and the first ids there that mean NONE and NOASSERTION.
    fn resolve(&mut self, tabs: &Tabs, node: u32, property: Property) -> (Vec<u32>, Vec<TextId>) {
        self.round += 1;
        let (mut found, mut nones, mut names) = (Vec::new(), Vec::new(), Vec::new());
        for id in tabs.ids(node, property) {
            let nodes = nodes_with(id);
            if nodes.is_empty()
                && let Some(name) = individual(&id.to_str())
                && !names.contains(&name)
            {
                names.push(name);
                nones.push(id.id());
            }
            for node in nodes {
                if !tabs.kind(node).is_relationship
                    && replace(&mut self.met[node as usize], self.round) != self.round
                {
                    found.push(node);
                }
            }
        }
        (found, nones)
    }

    fn read_full(&mut self, tabs: &Tabs, labels: &mut Labels, number: u32) {
        let node = tabs.node(number);
        if tabs.kind(number).is_relationship {
            let label = labels.relationship(tabs, node);
            for end in [Property::From, Property::To] {
                let ids = tabs.ids(number, end).into_iter();
                let keys = distinct(ids.flat_map(|id| self.keys_of(tabs, id)));
                for key in keys.into_iter().filter(|&key| key != number) {
                    let (from, to) = match end {
                        Property::From => (key, number),
                        _ => (number, key),
                    };
                    self.edges.push(Edge {
                        from,
                        to,
                        label,
                        relationship: number,
                    });
                }
            }
        }
        let mut found = Vec::new();
        references(node.object(), &mut |key, id| {
            let label = labels.edges.place(key);
            found.extend(self.keys_of(tabs, id).into_iter().map(|to| Edge {
                from: number,
                to,
                label,
                relationship: NONE,
            }));
        });
        let found = found.into_iter().filter(|edge| edge.to != number);
        self.links.append(&mut distinct(found));
    }

    /// The keys of what an id names in the full graph.
    fn keys_of(&mut self, tabs: &Tabs, id: Text) -> Vec<u32> {
        let nodes = nodes_with(id);
        if !nodes.is_empty() {
            return nodes;
        }
        let place = self.outside_ids.place_of(id, str::to_string);
        if place as usize == self.outsides.len() {
            Rc::make_mut(&mut self.outsides).push(Outside {
                relationship: NONE,
                beside: NONE,
                is_to: true,
                id: id.id(),
            });
        }
        vec![tabs.node_end() as u32 + place]
    }

    /// The simplified graph of the nodes that are seen, with the CreationInfo of each document among them and the nodes without an element beside them.
    fn completed(
        &self,
        tabs: &Tabs,
        labels: &mut Labels,
        mut edges: Vec<Edge>,
        mut is_seen: Vec<bool>,
        outside_edges: &[Edge],
    ) -> Graph {
        let mut keys = marked(&is_seen);
        let info_edge = |from, to| Edge {
            from,
            to,
            label: CREATION_INFO,
            relationship: NONE,
        };
        // A relationship can have the label too.
        let mut known: HashSet<Edge, Seeded> = edges
            .iter()
            .filter(|edge| edge.label == CREATION_INFO)
            .map(|edge| info_edge(edge.from, edge.to))
            .collect();
        let mut documents = self.documents.clone();
        documents.retain(|&node| is_seen[node as usize]);
        let mut next = 0;
        while let Some(&from) = documents.get(next) {
            next += 1;
            for to in tabs.named(from, Property::CreationInfo) {
                if to == from || tabs.kind(to).is_relationship {
                    continue;
                }
                if !replace(&mut is_seen[to as usize], true) {
                    keys.push(to);
                    if self.documents.binary_search(&to).is_ok() {
                        documents.push(to);
                    }
                }
                if known.insert(info_edge(from, to)) {
                    edges.push(info_edge(from, to));
                }
            }
        }
        let is_seen = |key: u32| is_seen.get(key as usize) == Some(&true);
        let beside_seen = |edge: &&Edge| is_seen(edge.from) || is_seen(edge.to);
        edges.extend(outside_edges.iter().filter(beside_seen));
        Graph::new(tabs, labels, keys, edges, self.outsides.clone())
    }

    /// The graph of the elements that match, and of what is joined to them.
    pub fn filtered(
        &self,
        tabs: &Tabs,
        labels: &mut Labels,
        matches: Vec<bool>,
        is_full: bool,
    ) -> Graph {
        let whole = self.graph.as_ref().expect("all elements are read");
        let (own, others) = whole.edges.split_at(self.own_edges);
        if is_full {
            return self.filtered_full(tabs, labels, matches, own, others);
        }
        let mut is_seen = matches.clone();
        tabs.nodes_where(|kind| kind.is_relationship)
            .for_each(|node| is_seen[node as usize] = false);
        let is_joined = |edge: &&Edge| {
            matches.get(edge.relationship as usize) == Some(&true)
                || is_seen[edge.from as usize]
                || is_seen[edge.to as usize]
        };
        let edges: Vec<Edge> = own.iter().filter(is_joined).copied().collect();
        for edge in &edges {
            is_seen[edge.from as usize] = true;
            is_seen[edge.to as usize] = true;
        }
        let outside_edges = &others[others.len() - self.outsides.len()..];
        self.completed(tabs, labels, edges, is_seen, outside_edges)
    }

    /// The elements are met in the order of src/model, because the edges of the properties have it: those that match, then what the relationships lead to.
    fn filtered_full(
        &self,
        tabs: &Tabs,
        labels: &mut Labels,
        matches: Vec<bool>,
        own: &[Edge],
        properties: &[Edge],
    ) -> Graph {
        let mut keys = marked(&matches);
        let mut is_seen = matches.clone();
        let mut see = |keys: &mut Vec<u32>, key: u32| {
            if let Some(is_seen) = is_seen.get_mut(key as usize)
                && !replace(is_seen, true)
            {
                keys.push(key);
            }
        };
        let mut edges = Vec::new();
        for of_one in own.chunk_by(|one, next| one.relationship == next.relationship) {
            let relationship = of_one[0].relationship;
            let is_match = |key: u32| matches.get(key as usize) == Some(&true);
            if is_match(relationship)
                || of_one
                    .iter()
                    .any(|edge| is_match(edge.from) || is_match(edge.to))
            {
                see(&mut keys, relationship);
                for edge in of_one {
                    see(&mut keys, edge.from);
                    see(&mut keys, edge.to);
                    edges.push(*edge);
                }
            }
        }
        for place in 0..keys.len() {
            let from = keys[place];
            let start = properties.partition_point(|edge| edge.from < from);
            for edge in &properties[start..] {
                if edge.from != from {
                    break;
                }
                see(&mut keys, edge.to);
                edges.push(*edge);
            }
        }
        keys.sort_unstable();
        Graph::new(tabs, labels, keys, edges, self.outsides.clone())
    }
}

fn marked(is_marked: &[bool]) -> Vec<u32> {
    let marked = (0..).zip(is_marked).filter(|&(_, &is_marked)| is_marked);
    marked.map(|(node, _)| node).collect()
}
