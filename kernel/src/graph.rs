//! The nodes and edges of a graph, and the simplified graph of the document, with the rules of src/model/presentation.ts, query.ts and scope.ts.
//! A node has a key: the number of an element, or one from `Tabs::node_end` on for what a relationship names without an element.

use crate::labels::{CREATION_INFO, Labels, ROOT_ELEMENT, SUBJECT};
use crate::scope::{ids, nodes_with};
use crate::state::Seeded;
use crate::tabs::{Property, Tabs};
use spdx3_rs::{NodeId, Text, TextId};
use std::collections::HashSet;
use std::mem::{replace, take};
use std::rc::Rc;

pub const NONE: u32 = u32::MAX;

/// The order of the first node without an element.
const OUTSIDE_ORDER: u32 = 1_000_000;

/// The elements that one step reads.
pub const STEP: usize = 1 << 16;

/// A node without an element. In the full graph it stands for all that name its id, and has no relationship.
#[derive(Clone, Copy)]
pub struct Outside {
    pub relationship: u32,
    /// The element at the other end.
    pub beside: u32,
    pub is_to: bool,
    pub id: TextId,
}

#[derive(Clone, Copy)]
pub struct Point {
    pub key: u32,
    pub order: u32,
    pub degree: u32,
}

#[derive(Clone, Copy)]
pub struct Edge {
    pub from: u32,
    pub to: u32,
    /// The place in `Labels::edges`.
    pub label: u32,
    /// Or NONE for a property.
    pub relationship: u32,
}

#[derive(Default)]
pub struct Graph {
    /// Those without an element come last.
    pub points: Vec<Point>,
    pub edges: Vec<Edge>,
    pub outsides: Rc<Vec<Outside>>,
}

/// Finds numbers that were met before in the same round.
pub struct Once {
    met: Vec<u32>,
    pub round: u32,
}

impl Once {
    pub fn new(count: usize) -> Once {
        Once {
            met: vec![0; count],
            round: 1,
        }
    }
    pub fn is_new(&mut self, number: u32) -> bool {
        replace(&mut self.met[number as usize], self.round) != self.round
    }
}

/// individualLabel of src/model/presentation.ts: false for NONE and true for NOASSERTION.
pub fn individual(id: &str) -> Option<bool> {
    let rest = id
        .strip_prefix("https://spdx.org/rdf/")
        .or_else(|| id.strip_prefix("http://spdx.org/rdf/"))?;
    let (version, rest) = rest.split_once('/')?;
    let (profile, name) = rest.strip_prefix("terms/")?.split_once('/')?;
    let is_profile = !profile.is_empty() && profile.bytes().all(|byte| byte.is_ascii_alphabetic());
    match name {
        _ if version.is_empty() || !is_profile => None,
        "NoneElement" | "NoneLicense" => Some(false),
        "NoAssertionElement" | "NoAssertionLicense" => Some(true),
        _ => None,
    }
}

impl Graph {
    pub fn new(
        tabs: &Tabs,
        labels: &mut Labels,
        keys: Vec<u32>,
        edges: Vec<Edge>,
        outsides: Rc<Vec<Outside>>,
    ) -> Graph {
        let mut degree = vec![0; tabs.node_end() + outsides.len()];
        for edge in &edges {
            degree[edge.from as usize] += 1;
            degree[edge.to as usize] += 1;
        }
        let mut outside_order = OUTSIDE_ORDER..;
        let points = keys.into_iter().map(|key| Point {
            key,
            order: if key as usize >= tabs.node_end() {
                outside_order.next().expect("a graph has fewer nodes")
            } else {
                labels.order(tabs, key)
            },
            degree: degree[key as usize],
        });
        Graph {
            points: points.collect(),
            edges,
            outsides,
        }
    }

    pub fn key_end(&self, tabs: &Tabs) -> usize {
        tabs.node_end() + self.outsides.len()
    }

    /// scopeElements of src/model/scope.ts.
    pub fn within(&self, tabs: &Tabs, scope: u32) -> Graph {
        let mut is_inside = vec![false; self.key_end(tabs)];
        for member in tabs.scope_members(scope) {
            is_inside[member as usize] = true;
        }
        let holds = |id: Text| {
            nodes_with(id)
                .next()
                .is_some_and(|node| is_inside[node as usize])
        };
        let joining: Vec<u32> = self
            .elements(tabs)
            .filter(|&key| tabs.kind(key).is_relationship)
            .filter(|&key| {
                let object = tabs.node(key).object();
                let mut from = ids(tabs, object, Property::From).map(holds).peekable();
                from.peek().is_some()
                    && from.all(|is_held| is_held)
                    && ids(tabs, object, Property::To).any(holds)
            })
            .collect();
        for key in joining {
            is_inside[key as usize] = true;
        }
        let first_outside = tabs.node_end() as u32;
        let mut is_kept = is_inside.clone();
        for &Edge { from, to, .. } in &self.edges {
            is_kept[to as usize] |= to >= first_outside && is_inside[from as usize];
            is_kept[from as usize] |= from >= first_outside && is_inside[to as usize];
        }
        let points = self
            .points
            .iter()
            .filter(|point| is_kept[point.key as usize])
            .map(|&point| Point {
                order: match point.order {
                    _ if point.key == scope => 0,
                    0 => point.key + 1,
                    order => order,
                },
                ..point
            });
        let edges = self
            .edges
            .iter()
            .filter(|edge| is_kept[edge.from as usize] && is_kept[edge.to as usize]);
        Graph {
            points: points.collect(),
            edges: edges.copied().collect(),
            outsides: self.outsides.clone(),
        }
    }

    pub fn elements(&self, tabs: &Tabs) -> impl Iterator<Item = u32> {
        let end = tabs.node_end();
        self.points
            .iter()
            .map(|point| point.key)
            .take_while(move |&key| (key as usize) < end)
    }

    /// Pairs of a class and the number of its nodes.
    pub fn totals(&self, tabs: &Tabs, labels: &mut Labels) -> Vec<u32> {
        let mut totals = Vec::new();
        for key in self.elements(tabs) {
            let class = labels.class(tabs, tabs.node(key)) as usize;
            totals.resize(totals.len().max(class + 1), 0);
            totals[class] += 1;
        }
        (0..)
            .zip(totals)
            .filter(|&(_, total)| total > 0)
            .flat_map(|(class, total)| [class, total])
            .collect()
    }
}

/// The simplified graph without a limit: relationships are its edges. `graph` is there when all elements are read.
pub struct Whole {
    pub graph: Option<Graph>,
    /// The next element to read.
    next: usize,
    edges: Vec<Edge>,
    links: Vec<Edge>,
    outsides: Vec<Outside>,
    documents: Vec<u32>,
    /// The number of edges of relationships, rootElement and subject between elements, which come first in the graph.
    own_edges: usize,
    once: Once,
}

impl Whole {
    pub fn new(tabs: &Tabs) -> Whole {
        Whole {
            graph: None,
            next: 0,
            edges: Vec::new(),
            links: Vec::new(),
            outsides: Vec::new(),
            documents: Vec::new(),
            own_edges: 0,
            once: Once::new(tabs.node_end()),
        }
    }

    /// Reads the next elements, and after the last ones makes the graph.
    pub fn read(&mut self, tabs: &Tabs, labels: &mut Labels) {
        let end = tabs.node_end().min(self.next + STEP);
        for number in replace(&mut self.next, end)..end {
            let number = number as u32;
            let Some(node) = tabs.document.node(NodeId::from(number)) else {
                continue;
            };
            if tabs.kind(number).is_relationship {
                let label = labels.relationship(tabs, node);
                self.read_relationship(tabs, number, label);
                continue;
            }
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
            if labels.is_document(tabs, node) {
                self.documents.push(number);
            }
        }
        if self.next == tabs.node_end() {
            let mut edges = take(&mut self.edges);
            edges.append(&mut self.links);
            self.own_edges = edges.len();
            self.once = Once::new(0);
            let mut is_seen = vec![false; tabs.node_end()];
            tabs.nodes_where(|kind| !kind.is_relationship)
                .for_each(|node| is_seen[node as usize] = true);
            let outsides = Rc::new(take(&mut self.outsides));
            self.graph = Some(self.completed(tabs, labels, edges, is_seen, outsides));
        }
    }

    // shortcut: a relationship of m to n elements is m x n edges, as today, so one of 50,000 to 50,000 does not fit in the memory. Needs a limit that the owner decides.
    fn read_relationship(&mut self, tabs: &Tabs, relationship: u32, label: u32) {
        let (sources, no_sources) = self.resolve(tabs, relationship, Property::From);
        let (targets, no_targets) = self.resolve(tabs, relationship, Property::To);
        for &from in &sources {
            self.edges.extend(targets.iter().map(|&to| Edge {
                from,
                to,
                label,
                relationship,
            }));
        }
        for (is_to, nones, others) in [(true, no_targets, sources), (false, no_sources, targets)] {
            for id in nones {
                self.outsides.extend(others.iter().map(|&beside| Outside {
                    relationship,
                    beside,
                    is_to,
                    id,
                }));
            }
        }
    }

    /// The elements that a property names, without relationships, and the first ids there that mean NONE and NOASSERTION.
    fn resolve(&mut self, tabs: &Tabs, node: u32, property: Property) -> (Vec<u32>, Vec<TextId>) {
        self.once.round += 1;
        let (mut found, mut nones, mut has) = (Vec::new(), Vec::new(), [false; 2]);
        for id in ids(tabs, tabs.node(node).object(), property) {
            let mut nodes = nodes_with(id).peekable();
            if nodes.peek().is_none()
                && let Some(asserts) = individual(&id.to_str())
                && !replace(&mut has[usize::from(asserts)], true)
            {
                nones.push(id.id());
            }
            found.extend(
                nodes.filter(|&node| !tabs.kind(node).is_relationship && self.once.is_new(node)),
            );
        }
        (found, nones)
    }

    /// Adds to the nodes that are seen the CreationInfo of each document among them, and what relationships name without an element.
    fn completed(
        &self,
        tabs: &Tabs,
        labels: &mut Labels,
        mut edges: Vec<Edge>,
        mut is_seen: Vec<bool>,
        outsides: Rc<Vec<Outside>>,
    ) -> Graph {
        let seen = (0..).zip(&is_seen).filter(|&(_, &is_seen)| is_seen);
        let mut keys: Vec<u32> = seen.map(|(node, _)| node).collect();
        let mut known: HashSet<(u32, u32), Seeded> = edges
            .iter()
            .filter(|edge| edge.label == CREATION_INFO)
            .map(|edge| (edge.from, edge.to))
            .collect();
        let mut documents = self.documents.clone();
        documents.retain(|&node| is_seen[node as usize]);
        let mut next = 0;
        while let Some(&from) = documents.get(next) {
            next += 1;
            for to in ids(tabs, tabs.node(from).object(), Property::CreationInfo)
                .flat_map(nodes_with)
                .filter(|&to| to != from && !tabs.kind(to).is_relationship)
            {
                if !replace(&mut is_seen[to as usize], true) {
                    keys.push(to);
                    if labels.is_document(tabs, tabs.node(to)) {
                        documents.push(to);
                    }
                }
                if known.insert((from, to)) {
                    edges.push(Edge {
                        from,
                        to,
                        label: CREATION_INFO,
                        relationship: NONE,
                    });
                }
            }
        }
        for (key, outside) in (tabs.node_end() as u32..).zip(outsides.iter()) {
            let &Outside {
                relationship,
                beside,
                is_to,
                ..
            } = outside;
            if is_seen[beside as usize] {
                keys.push(key);
                let (from, to) = if is_to { (beside, key) } else { (key, beside) };
                edges.push(Edge {
                    from,
                    to,
                    label: labels.relationship(tabs, tabs.node(relationship)),
                    relationship,
                });
            }
        }
        Graph::new(tabs, labels, keys, edges, outsides)
    }

    /// The graph of the elements that match, and of what is joined to them.
    pub fn filtered(&self, tabs: &Tabs, labels: &mut Labels, matches: &[bool]) -> Graph {
        let mut is_seen = matches.to_vec();
        tabs.nodes_where(|kind| kind.is_relationship)
            .for_each(|node| is_seen[node as usize] = false);
        let is_seed = is_seen.clone();
        let is_joined = |edge: &&Edge| {
            edge.relationship != NONE && matches[edge.relationship as usize]
                || is_seed[edge.from as usize]
                || is_seed[edge.to as usize]
        };
        let whole = self.graph.as_ref().expect("all elements are read");
        let own = &whole.edges[..self.own_edges];
        let edges: Vec<Edge> = own.iter().filter(is_joined).copied().collect();
        for edge in &edges {
            is_seen[edge.from as usize] = true;
            is_seen[edge.to as usize] = true;
        }
        self.completed(tabs, labels, edges, is_seen, whole.outsides.clone())
    }
}
