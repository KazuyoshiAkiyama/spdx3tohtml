//! Elements that refer to each other in a ring. The comparison writes what such an element refers to in its place, so a ring has no content of its own.

use crate::ids::{id_of, is_blank, reference_of};
use crate::source::{NOT_COMPARED, has_class, one_root};
use crate::tabs::items_of;
use spdx3_rs::{Document, Node, NodeId, Object, Value, json_string};

/// How many ids of a long ring the message has, and how many characters of each.
const SHOWN: usize = 4;
const ID_SHOWN: usize = 200;

/// The nodes that one step looks at.
const STEP: usize = 1 << 14;

fn is_named(document: &Document, object: Object) -> bool {
    let has = |object: Object, name| object.text(name).is_some_and(|text| text != "");
    let identifies = |item: Value| {
        let item = match (reference_of(item), item) {
            (Some(id), _) => id.nodes().next().map(Node::object),
            (None, Value::Object(object)) => Some(object),
            _ => None,
        };
        item.is_some_and(|item| has(item, "identifier"))
    };
    let key = document.key("externalIdentifier");
    has(object, "simplelicensing_licenseExpression")
        || has(object, "name")
        || items_of(key.and_then(|key| object.value(key))).any(identifies)
}

/// Whether the comparison writes the content of the node where its id stands.
fn is_written_out(document: &Document, node: Node) -> bool {
    !node.is("SpdxDocument")
        && (node.relationship().is_some()
            || node.id().is_some_and(is_blank)
            || !is_named(document, node.object()))
}

fn targets(value: Value, found: &mut Vec<NodeId>) {
    match (reference_of(value), value) {
        (Some(id), _) => found.extend(id.nodes().next().map(Node::at)),
        (None, Value::Array(items)) => items.iter().for_each(|item| targets(item, found)),
        (None, Value::Object(object)) => object
            .iter()
            .filter(|(key, _)| !NOT_COMPARED.contains(key))
            .for_each(|(_, value)| targets(value, found)),
        _ => {}
    }
}

/// The nodes that the content of a node leads to. Of a relationship, only the ends are in the content.
fn next_of(document: &Document, node: Node) -> Vec<NodeId> {
    let mut found = Vec::new();
    if node.relationship().is_none() {
        targets(Value::Object(node.object()), &mut found);
        return found;
    }
    let [from, to] = ["from", "to"].map(|name| node.object().value(document.key(name)?));
    if let Some(from) = from {
        targets(from, &mut found);
    }
    let to = items_of(to).filter_map(id_of);
    found.extend(to.filter_map(|id| id.nodes().next().map(Node::at)));
    found
}

#[derive(Default)]
pub struct Walk {
    next_start: u32,
    /// Whether a node that was met is still on the way.
    is_open: Vec<Option<bool>>,
    /// The nodes on the way, each with those that it leads to and that are left.
    way: Vec<(NodeId, Vec<NodeId>)>,
}

impl Walk {
    fn next_node(&mut self, document: &Document) -> Option<NodeId> {
        while let Some((at, left)) = self.way.last_mut() {
            if let Some(next) = left.pop() {
                return Some(next);
            }
            self.is_open[u32::from(*at) as usize] = Some(false);
            self.way.pop();
        }
        let start = document.node(NodeId::from(self.next_start))?;
        self.next_start += 1;
        Some(start.at())
    }

    /// The first ring of two or more nodes. Empty if there is none, and None if nodes are left.
    pub fn step(&mut self, document: &Document) -> Option<Vec<NodeId>> {
        if self.is_open.is_empty() {
            self.is_open.resize(document.len(), None);
            // A comparison pairs the one root of each document first, so what leads to it does not change which elements match.
            let first = document
                .nodes()
                .find(|&node| has_class(node, "SpdxDocument"));
            if let Some(root) = first.and_then(|first| one_root(document, first)) {
                self.is_open[u32::from(root.at()) as usize] = Some(false);
            }
        }
        for _ in 0..STEP {
            let Some(at) = self.next_node(document) else {
                return Some(Vec::new());
            };
            match self.is_open[u32::from(at) as usize] {
                // The comparison has an answer for an element that refers to itself.
                Some(true) if self.way.last().is_some_and(|(last, _)| *last != at) => {
                    let way = self.way.iter().map(|(at, _)| *at);
                    return Some(way.skip_while(|&other| other != at).collect());
                }
                Some(_) => {}
                None => {
                    let node = document.node(at).expect("it is in the document");
                    let is_on_way = is_written_out(document, node);
                    self.is_open[u32::from(at) as usize] = Some(is_on_way);
                    if is_on_way {
                        self.way.push((at, next_of(document, node)));
                    }
                }
            }
        }
        None
    }
}

pub fn refusal(document: &Document, ring: &[NodeId]) -> String {
    let node = |at: &NodeId| document.node(*at).expect("it is in the ring");
    let id = |at: &NodeId| {
        let id = node(at).id().expect("a reference led to it").to_str();
        let shown: String = id.chars().take(ID_SHOWN).collect();
        let rest = if shown.len() < id.len() { "..." } else { "" };
        json_string(&(shown + rest))
    };
    let mut way: Vec<_> = ring.iter().take(SHOWN).map(id).collect();
    if ring.len() > SHOWN {
        way.push(format!("{} more", ring.len() - SHOWN));
    }
    way.push(id(&ring[0]));
    let can_have_name = |at: &NodeId| {
        let node = node(at);
        node.relationship().is_none() && !node.id().is_some_and(is_blank)
    };
    let advice = if ring.iter().any(can_have_name) {
        ", or give an element of the ring a name"
    } else {
        ""
    };
    format!(
        "The input is refused: relationships, or elements without a name, refer to each other in a ring: {}. Remove one of these references{advice}",
        way.join(" to ")
    )
}
