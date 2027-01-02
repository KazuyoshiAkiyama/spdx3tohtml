//! Elements that refer to each other in a ring. The comparison writes what such an element refers to in its place, so a ring has no content of its own.

use crate::matching::{NOT_COMPARED, is_blank, reference_of};
use crate::state::with;
use crate::tabs::items_of;
use spdx3_rs::{Document, Node, NodeId, Value};

/// How many ids of a long ring the message has.
const SHOWN: usize = 4;

fn is_named(document: &Document, node: Node) -> bool {
    let object = node.object();
    let identifies = |item: Value| {
        let item = match (reference_of(item), item) {
            (Some(id), _) => id.nodes().next().map(Node::object),
            (None, Value::Object(object)) => Some(object),
            _ => None,
        };
        item.is_some_and(|item| item.text("identifier").is_some())
    };
    let identifiers = document
        .key("externalIdentifier")
        .and_then(|key| object.value(key));
    object.text("simplelicensing_licenseExpression").is_some()
        || object.text("name").is_some()
        || items_of(identifiers).any(identifies)
}

/// Whether the comparison writes the content of the node where its id stands.
fn is_written_out(document: &Document, node: Node) -> bool {
    node.relationship().is_some()
        || node.id().is_some_and(is_blank)
        || !node.is("SpdxDocument") && !is_named(document, node)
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

/// The first ring of two or more nodes, by a walk in depth.
fn ring(document: &Document) -> Option<Vec<NodeId>> {
    let ends = ["from", "to"].map(|name| document.key(name));
    // The nodes that the content of a node leads to. Of a relationship, only the ends are in the content.
    let next_of = |node: Node| {
        let mut found = Vec::new();
        if node.relationship().is_none() {
            targets(Value::Object(node.object()), &mut found);
        } else {
            let ends = ends.into_iter().flatten();
            ends.filter_map(|key| node.object().value(key))
                .for_each(|value| targets(value, &mut found));
        }
        found
    };
    // Whether a node that was met is still on the way.
    let mut is_open: Vec<Option<bool>> = vec![None; document.len()];
    let mut way: Vec<(NodeId, Vec<NodeId>)> = Vec::new();
    for start in document.nodes() {
        let mut next = Some(start.at());
        while let Some(at) = next {
            let met = &mut is_open[u32::from(at) as usize];
            match *met {
                // The comparison has an answer for an element that refers to itself.
                Some(true) if way.last().is_some_and(|(last, _)| *last != at) => {
                    let ring = way.iter().map(|(at, _)| *at);
                    return Some(ring.skip_while(|&other| other != at).collect());
                }
                Some(_) => {}
                None => {
                    let node = document.node(at).expect("a reference led to it");
                    let is_on_way = is_written_out(document, node);
                    *met = Some(is_on_way);
                    if is_on_way {
                        way.push((at, next_of(node)));
                    }
                }
            }
            next = loop {
                let Some((at, left)) = way.last_mut() else {
                    break None;
                };
                if let Some(next) = left.pop() {
                    break Some(next);
                }
                is_open[u32::from(*at) as usize] = Some(false);
                way.pop();
            };
        }
    }
    None
}

/// Looks for a ring in the document that was read. 1 if there is one, and the answer is what to tell the user.
#[unsafe(no_mangle)]
extern "C" fn refuse_ring() -> u32 {
    with(|state| {
        let document = &state.read;
        let Some(ring) = ring(document) else { return 0 };
        let id = |at: &NodeId| {
            let id = document.node(*at).and_then(Node::id);
            format!("{}", Value::Text(id.expect("a reference led to it")))
        };
        let can_have_name = |at: &NodeId| {
            let node = document.node(*at).expect("it is in the ring");
            node.relationship().is_none() && !node.id().is_some_and(is_blank)
        };
        let mut way: Vec<_> = ring.iter().take(SHOWN).map(id).collect();
        if ring.len() > SHOWN {
            way.push(format!("{} more", ring.len() - SHOWN));
        }
        way.push(id(&ring[0]));
        let message = format!(
            "The input is refused: relationships, or elements without a name, refer to each other in a ring: {}. Remove one of these references{}",
            way.join(" to "),
            if ring.iter().any(can_have_name) {
                ", or give an element of the ring a name"
            } else {
                ""
            }
        );
        state.answer([], message);
        1
    })
}
