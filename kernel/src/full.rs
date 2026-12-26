//! The graph in which each relationship is a node and each reference an edge: fullElements of src/model/presentation.ts.

use crate::graph::{Edge, Graph, NONE, Outside, STEP};
use crate::labels::Labels;
use crate::scope::{id_of, ids, nodes_with};
use crate::state::Seeded;
use crate::tabs::{Property, Tabs, distinct};
use spdx3_rs::schema::is_reference;
use spdx3_rs::{NodeId, Object, Text, Value};
use std::collections::HashMap;
use std::mem::replace;

/// propertyRefs of src/model/links.ts: the ids that properties name, also in objects inside the object. The library refuses more than 64 levels.
pub fn references<'a>(object: Object<'a>, visit: &mut impl FnMut(&'a str, Text<'a>)) {
    for (key, value) in object.iter() {
        if matches!(value, Value::Text(_) | Value::Object(_) | Value::Array(_))
            && is_reference(key)
            && !matches!(key, "from" | "to")
        {
            references_in(value, key, visit);
        }
    }
}

fn references_in<'a>(value: Value<'a>, key: &'a str, visit: &mut impl FnMut(&'a str, Text<'a>)) {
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

/// A full graph that is being made.
pub struct Building {
    /// The elements that match. The graph also has what is joined to them.
    matches: Vec<bool>,
    /// In the order in which they were met.
    keys: Vec<u32>,
    is_seen: Vec<bool>,
    edges: Vec<Edge>,
    outsides: Vec<Outside>,
    outside_of: HashMap<String, u32, Seeded>,
    /// The next element to read as a relationship.
    next: usize,
    /// The place in `keys` of the next element whose properties are read, and the end of those that the relationships led to.
    properties: std::ops::Range<usize>,
}

impl Building {
    pub fn new(matches: Vec<bool>) -> Building {
        let matching = (0..).zip(&matches).filter(|&(_, &matches)| matches);
        Building {
            keys: matching.map(|(node, _)| node).collect(),
            is_seen: matches.clone(),
            edges: Vec::new(),
            outsides: Vec::new(),
            outside_of: HashMap::default(),
            next: 0,
            properties: 0..0,
            matches,
        }
    }

    fn see(&mut self, node: u32) {
        if !replace(&mut self.is_seen[node as usize], true) {
            self.keys.push(node);
        }
    }

    /// The keys of what an id names.
    fn resolve(&mut self, id: Text, keys: &mut Vec<u32>) {
        let before = keys.len();
        keys.extend(nodes_with(id));
        if keys.len() > before {
            keys[before..].iter().for_each(|&node| self.see(node));
            return;
        }
        let place = self.outsides.len() as u32;
        let place = *self.outside_of.entry(id.to_string()).or_insert(place);
        if place as usize == self.outsides.len() {
            self.outsides.push(Outside {
                relationship: NONE,
                beside: NONE,
                is_to: true,
                id: id.id(),
            });
        }
        keys.push(self.matches.len() as u32 + place);
    }

    /// Reads the next elements. False if none was left.
    pub fn read(&mut self, tabs: &Tabs, labels: &mut Labels) -> bool {
        if self.next < tabs.node_end() {
            let end = tabs.node_end().min(self.next + STEP);
            for number in replace(&mut self.next, end)..end {
                self.read_relationship(tabs, labels, number as u32);
            }
            self.properties.end = self.keys.len();
            return true;
        }
        let next = self.properties.start..self.properties.end.min(self.properties.start + STEP);
        self.properties.start = next.end;
        for place in next.clone() {
            self.read_properties(tabs, labels, self.keys[place]);
        }
        !next.is_empty()
    }

    fn read_relationship(&mut self, tabs: &Tabs, labels: &mut Labels, relationship: u32) {
        let Some(node) = tabs.document.node(NodeId::from(relationship)) else {
            return;
        };
        let object = node.object();
        let ends = || {
            [Property::From, Property::To]
                .into_iter()
                .flat_map(|end| ids(tabs, object, end))
        };
        if !tabs.kind(relationship).is_relationship
            || !self.matches[relationship as usize]
                && !ends()
                    .flat_map(nodes_with)
                    .any(|node| self.matches[node as usize])
        {
            return;
        }
        self.see(relationship);
        let label = labels.relationship(tabs, node);
        for end in [Property::From, Property::To] {
            let mut keys = Vec::new();
            ids(tabs, object, end).for_each(|id| self.resolve(id, &mut keys));
            self.edges.extend(
                distinct(keys.into_iter())
                    .into_iter()
                    .filter(|&key| key != relationship)
                    .map(|key| match end {
                        Property::From => (key, relationship),
                        _ => (relationship, key),
                    })
                    .map(|(from, to)| Edge {
                        from,
                        to,
                        label,
                        relationship,
                    }),
            );
        }
    }

    fn read_properties(&mut self, tabs: &Tabs, labels: &mut Labels, from: u32) {
        let mut found = Vec::new();
        let mut keys = Vec::new();
        references(tabs.node(from).object(), &mut |key, id| {
            keys.clear();
            self.resolve(id, &mut keys);
            let label = labels.edges.place(key);
            found.extend(keys.iter().map(|&to| (to, label)));
        });
        self.edges.extend(
            distinct(found.into_iter())
                .into_iter()
                .filter(|&(to, _)| to != from)
                .map(|(to, label)| Edge {
                    from,
                    to,
                    label,
                    relationship: NONE,
                }),
        );
    }

    pub fn graph(self, tabs: &Tabs, labels: &mut Labels) -> Graph {
        let first_outside = tabs.node_end() as u32;
        let mut keys = self.keys;
        keys.sort_unstable();
        keys.extend(first_outside..first_outside + self.outsides.len() as u32);
        Graph::new(tabs, labels, keys, self.edges, self.outsides.into())
    }
}
