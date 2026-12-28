//! The nodes and edges of a graph, with the rules of presentation.ts and scope.ts in the TypeScript that the tests compare it with.
//! A node has a key: the number of an element, or one from `Tabs::node_end` on for an `Outside`.

use crate::labels::Labels;
use crate::tabs::{End, Tabs};
use spdx3_rs::{LinkKey, TextId};
use std::rc::Rc;

pub const NONE: u32 = u32::MAX;

/// The order of the first node without an element.
pub const OUTSIDE_ORDER: u32 = 1_000_000;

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
    /// The place in `Labels::classes`, or NONE without an element.
    pub class: u32,
}

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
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

/// individualLabel of src/model/presentation.ts.
pub fn individual(id: &str) -> Option<&'static str> {
    let rest = id
        .strip_prefix("https://spdx.org/rdf/")
        .or_else(|| id.strip_prefix("http://spdx.org/rdf/"))?;
    let parts: Vec<&str> = rest.split('/').collect();
    let [version, "terms", profile, name] = parts[..] else {
        return None;
    };
    let label = match name {
        "NoneElement" | "NoneLicense" => "NONE",
        "NoAssertionElement" | "NoAssertionLicense" => "NOASSERTION",
        _ => return None,
    };
    let is_profile = !version.is_empty()
        && !profile.is_empty()
        && profile.bytes().all(|byte| byte.is_ascii_alphabetic());
    is_profile.then_some(label)
}

impl Graph {
    /// `keys` are the elements. The nodes without one follow, in the order of the edges.
    pub fn new(
        tabs: &Tabs,
        labels: &mut Labels,
        mut keys: Vec<u32>,
        edges: Vec<Edge>,
        outsides: Rc<Vec<Outside>>,
    ) -> Graph {
        let first_outside = tabs.node_end() as u32;
        let element_count = keys.len();
        let mut degree = vec![0; tabs.node_end() + outsides.len()];
        for key in edges.iter().flat_map(|edge| [edge.from, edge.to]) {
            if key >= first_outside && degree[key as usize] == 0 {
                keys.push(key);
            }
            degree[key as usize] += 1;
        }
        let points = keys.into_iter().enumerate().map(|(place, key)| {
            let (class, order) = match place.checked_sub(element_count) {
                Some(place) => (NONE, OUTSIDE_ORDER + place as u32),
                None => labels.class_and_order(tabs, key),
            };
            Point {
                key,
                order,
                degree: degree[key as usize],
                class,
            }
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

    /// scopeElements of test/today/scope.ts.
    pub fn within(&self, tabs: &Tabs, scope: u32) -> Graph {
        let mut is_inside = tabs.scope_members(scope);
        let joins = |key: u32| {
            let (mut from, mut to) = (None, false);
            for link in tabs.node(key).links() {
                let is_member =
                    matches!(link.to.into(), End::Node(node) if is_inside[node as usize]);
                match link.key {
                    LinkKey::From => from = Some(from.unwrap_or(true) && is_member),
                    LinkKey::To => to |= is_member,
                    _ => {}
                }
            }
            from == Some(true) && to
        };
        let joining: Vec<u32> = self
            .elements(tabs)
            .filter(|&key| tabs.kind(key).is_relationship && joins(key))
            .collect();
        for key in joining {
            is_inside[key as usize] = true;
        }
        is_inside.resize(self.key_end(tabs), false);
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

    /// The numbers of nodes by class.
    pub fn totals(&self) -> Vec<u32> {
        let mut totals = Vec::new();
        for point in self.points.iter().filter(|point| point.class != NONE) {
            let class = point.class as usize;
            if totals.len() <= class {
                totals.resize(class + 1, 0);
            }
            totals[class] += 1;
        }
        totals
    }
}
