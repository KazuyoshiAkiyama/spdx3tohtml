//! An element and up to 50 nodes at each side of it: neighborGraph of src/model/neighbor-graph.ts.

use crate::graph::{Edge, Graph, NONE};
use crate::labels::{CREATION_INFO, Labels};
use crate::scope::{nodes_with, referrers};
use crate::tabs::{Property, Tabs, distinct};
use crate::whole::references;
use spdx3_rs::LinkKey;
use std::mem::replace;
use std::rc::Rc;

const NEIGHBOR_SIDE_LIMIT: usize = 50;

// The sides of a node, as states of `Limited`: each one says that the node is drawn.
const IN: u8 = 1;
const OUT: u8 = 3;
const CENTER: u8 = 5;

struct Found {
    center: u32,
    /// The side of each node, or 0.
    sides: Vec<u8>,
    edges: Vec<Edge>,
}

impl Found {
    fn place(&mut self, node: u32, side: u8) {
        let known = &mut self.sides[node as usize];
        *known = side.max(*known);
    }
    /// Joins nodes at one side to the center.
    fn join(&mut self, side: u8, nodes: Vec<u32>, label: u32, relationship: u32) {
        for node in nodes {
            self.place(node, side);
            let (from, to) = match side {
                IN => (node, self.center),
                _ => (self.center, node),
            };
            self.edges.push(Edge {
                from,
                to,
                label,
                relationship,
            });
        }
    }
}

impl Tabs {
    /// The relationships that name the id of a node, with repeats.
    fn relationships(&self, node: u32) -> Vec<u32> {
        let mut found = Vec::new();
        referrers(self.node(node), &mut |link| {
            if !matches!(link.key, LinkKey::Property(_)) {
                found.push(link.from.at().into());
            }
        });
        found
    }
    fn ends(&self, relationship: u32) -> [Vec<u32>; 2] {
        [Property::From, Property::To].map(|end| self.named(relationship, end))
    }
}

/// The graph, the sides, and the numbers of nodes that are left out at the two sides. Nothing if the center is not there. Reads each reference in the document a fixed number of times.
pub fn neighbors_of(tabs: &Tabs, labels: &mut Labels, center: u32) -> (Graph, Vec<u8>, [u32; 2]) {
    let Some(node) = tabs.document.node(center.into()) else {
        return Default::default();
    };
    let mut found = Found {
        center,
        sides: vec![0; tabs.node_end()],
        edges: Vec::new(),
    };
    found.sides[center as usize] = CENTER;

    let mut is_read = vec![false; tabs.node_end()];
    let own = tabs.kind(center).is_relationship.then_some(center);
    for relationship in own.into_iter().chain(tabs.relationships(center)) {
        if replace(&mut is_read[relationship as usize], true) {
            continue;
        }
        let [from, to] = tabs.ends(relationship);
        let [is_from, is_to] =
            [&from, &to].map(|end| relationship == center || end.contains(&center));
        let label = labels.relationship(tabs, tabs.node(relationship));
        if is_from {
            found.join(OUT, to, label, relationship);
        }
        if is_to {
            found.join(IN, from, label, relationship);
        }
    }

    references(node.object(), &mut |key, id| {
        found.join(OUT, nodes_with(id), labels.edges.place(key), NONE);
    });
    let mut sources = Vec::new();
    referrers(node, &mut |link| {
        let source = u32::from(link.from.at());
        if matches!(link.key, LinkKey::Property(_))
            && source != center
            && !tabs.kind(source).is_relationship
        {
            sources.push(source);
        }
    });
    for source in distinct(sources.into_iter()) {
        references(tabs.node(source).object(), &mut |key, id| {
            if Some(id) == node.id() {
                found.join(IN, vec![source], labels.edges.place(key), NONE);
            }
        });
    }

    let infos = found
        .edges
        .iter()
        .filter(|edge| edge.from == center && edge.label == CREATION_INFO)
        .map(|edge| edge.to)
        .filter(|&info| info != center);
    for info in distinct(infos) {
        for property in [Property::CreatedBy, Property::CreatedUsing] {
            let label = labels.edges.place(property.name());
            for agent in tabs.named(info, property) {
                found.place(agent, OUT);
                found.edges.push(Edge {
                    from: info,
                    to: agent,
                    label,
                    relationship: NONE,
                });
            }
        }
    }

    let Found {
        mut sides,
        mut edges,
        ..
    } = found;
    let mut keys = Vec::new();
    // Of the two sides.
    let mut counts = [0; 2];
    for (key, side) in (0..).zip(&mut sides).filter(|(_, side)| **side != 0) {
        if *side != CENTER {
            let at = usize::from(*side == OUT);
            counts[at] += 1;
            if counts[at] > NEIGHBOR_SIDE_LIMIT {
                *side = 0;
                continue;
            }
        }
        keys.push(key);
    }
    let is_kept = |node: &u32| sides[*node as usize] != 0;
    for &key in keys.iter().filter(|&&key| key != center) {
        for relationship in tabs.relationships(key) {
            if replace(&mut is_read[relationship as usize], true) {
                continue;
            }
            let label = labels.relationship(tabs, tabs.node(relationship));
            let [from, to] = tabs
                .ends(relationship)
                .map(|end| distinct(end.into_iter().filter(is_kept)));
            for from in from {
                edges.extend(to.iter().map(|&to| Edge {
                    from,
                    to,
                    label,
                    relationship,
                }));
            }
        }
    }
    let kept = |edge: &Edge| edge.from != edge.to && is_kept(&edge.from) && is_kept(&edge.to);
    let edges = distinct(edges.into_iter().filter(kept));
    let graph = Graph::new(tabs, labels, keys, edges, Rc::default());
    let left_out = counts.map(|count| count.saturating_sub(NEIGHBOR_SIDE_LIMIT) as u32);
    (graph, sides, left_out)
}
