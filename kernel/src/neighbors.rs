//! An element with all that is next to it: neighborGraph of src/model/neighbor-graph.ts.

use crate::graph::{Edge, NONE};
use crate::labels::{CREATION_INFO, Labels};
use crate::scope::nodes_with;
use crate::tabs::{Property, Tabs, distinct};
use crate::whole::references;
use spdx3_rs::LinkKey;
use std::mem::replace;

/// NEIGHBOR_SIDE_LIMIT.
const MOST: usize = 50;

// The sides of a node.
const IN: u32 = 1;
const OUT: u32 = 2;
const CENTER: u32 = 3;

#[derive(Default)]
pub struct Neighbors {
    /// Nodes and their sides, ascending.
    pub nodes: Vec<(u32, u32)>,
    /// In no order, and with repeats.
    pub edges: Vec<Edge>,
    /// The numbers of nodes at the two sides that are left out.
    pub left_out: [u32; 2],
}

struct Found {
    center: u32,
    /// By node, or 0.
    sides: Vec<u32>,
    edges: Vec<Edge>,
}

impl Found {
    fn add(&mut self, from: u32, to: u32, label: u32, relationship: u32) {
        if from != to {
            self.edges.push(Edge {
                from,
                to,
                label,
                relationship,
            });
        }
    }
    fn place(&mut self, node: u32, side: u32) {
        let known = &mut self.sides[node as usize];
        *known = side.max(*known);
    }
    fn join_from(&mut self, from: u32, label: u32, relationship: u32) {
        self.place(from, IN);
        self.add(from, self.center, label, relationship);
    }
    fn join_to(&mut self, to: u32, label: u32, relationship: u32) {
        self.place(to, OUT);
        self.add(self.center, to, label, relationship);
    }
}

impl Tabs {
    /// The relationships that name the id of a node, with repeats.
    fn relationships(&self, node: u32) -> impl Iterator<Item = u32> {
        let id = self.node(node).id();
        id.and_then(|id| id.nodes().next())
            .into_iter()
            .flat_map(|first| first.referrers())
            .filter(|link| matches!(link.key, LinkKey::From | LinkKey::To))
            .map(|link| link.from.at().into())
    }
    fn ends(&self, relationship: u32) -> [Vec<u32>; 2] {
        [Property::From, Property::To].map(|end| self.named(relationship, end))
    }
}

impl Neighbors {
    /// Nothing if the center is not there. Reads each reference in the document a fixed number of times.
    pub fn new(tabs: &Tabs, labels: &mut Labels, center: u32) -> Neighbors {
        let Some(node) = tabs.document.node(center.into()) else {
            return Neighbors::default();
        };
        let id = node.id();
        let mut found = Found {
            center,
            sides: vec![0; tabs.node_end()],
            edges: Vec::new(),
        };
        found.sides[center as usize] = CENTER;

        let mut is_read = vec![false; tabs.node_end()];
        if tabs.kind(center).is_relationship {
            is_read[center as usize] = true;
            let label = labels.relationship(tabs, node);
            let [from, to] = tabs.ends(center);
            for source in from {
                found.join_from(source, label, center);
            }
            for target in to {
                found.join_to(target, label, center);
            }
        }
        for relationship in tabs.relationships(center) {
            if replace(&mut is_read[relationship as usize], true) {
                continue;
            }
            let [from, to] = tabs.ends(relationship);
            let [is_from, is_to] = [&from, &to].map(|end| end.contains(&center));
            let label = labels.relationship(tabs, tabs.node(relationship));
            for target in to.into_iter().filter(|_| is_from) {
                found.join_to(target, label, relationship);
            }
            for source in from.into_iter().filter(|_| is_to) {
                found.join_from(source, label, relationship);
            }
        }

        references(node.object(), &mut |key, id| {
            let label = labels.edges.place(key);
            for target in nodes_with(id) {
                found.join_to(target, label, NONE);
            }
        });
        let mut last = None;
        for link in id
            .and_then(|id| id.nodes().next())
            .into_iter()
            .flat_map(|first| first.referrers())
        {
            let source = u32::from(link.from.at());
            if matches!(link.key, LinkKey::Property(_))
                && source != center
                && !tabs.kind(source).is_relationship
                && last.replace(source) != Some(source)
            {
                references(link.from.object(), &mut |key, named| {
                    if Some(named) == id {
                        found.join_from(source, labels.edges.place(key), NONE);
                    }
                });
            }
        }

        let infos = found
            .edges
            .iter()
            .filter(|edge| edge.from == center && edge.label == CREATION_INFO)
            .map(|edge| edge.to);
        for info in distinct(infos) {
            for property in [Property::CreatedBy, Property::CreatedUsing] {
                let label = labels.edges.place(property.name());
                for agent in tabs.named(info, property) {
                    found.place(agent, OUT);
                    found.add(info, agent, label, NONE);
                }
            }
        }

        let Found {
            mut sides,
            mut edges,
            ..
        } = found;
        let mut counts = [0; 4];
        let mut nodes = Vec::new();
        for (node, side) in (0..).zip(&mut sides).filter(|(_, side)| **side != 0) {
            counts[*side as usize] += 1;
            if counts[*side as usize] > MOST {
                *side = 0;
            } else {
                nodes.push((node, *side));
            }
        }
        let is_kept = |node: &u32| sides[*node as usize] != 0;
        edges.retain(|edge| is_kept(&edge.from) && is_kept(&edge.to));
        for &(node, _) in nodes.iter().filter(|&&(node, _)| node != center) {
            for relationship in tabs.relationships(node) {
                if replace(&mut is_read[relationship as usize], true) {
                    continue;
                }
                let label = labels.relationship(tabs, tabs.node(relationship));
                let [from, to] = tabs
                    .ends(relationship)
                    .map(|end| distinct(end.into_iter().filter(is_kept)));
                for from in from {
                    for &to in to.iter().filter(|&&to| to != from) {
                        edges.push(Edge {
                            from,
                            to,
                            label,
                            relationship,
                        });
                    }
                }
            }
        }
        Neighbors {
            nodes,
            edges,
            left_out: [IN, OUT].map(|side| counts[side as usize].saturating_sub(MOST) as u32),
        }
    }
}
