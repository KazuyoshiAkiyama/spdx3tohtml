//! What the export of an edited document needs of it, with the rules of src/model/edited-export.ts. src/kernel/export.ts makes the operations.

use crate::state::{EditedIds, State, ids_in, with};
use crate::tabs::{Property, Tabs};
use crate::whole::references;
use spdx3_rs::{Node, json_string};
use std::collections::BTreeSet;

impl State {
    /// sameDocument of src/model/edited-export.ts.
    fn is_as_read(&self) -> bool {
        let (first, now) = (&self.first, &self.document);
        let is_same = |before: Option<Node>, after: Option<Node>| {
            let [before, after] = [before, after].map(|node| Some(node?.object().to_string()));
            before == after
        };
        if first.len() != now.len() {
            return false;
        }
        let last = now.len().saturating_sub(1);
        // The numbers ascend, so each node is there if the last one has the number of its place.
        if now
            .nth(last)
            .is_none_or(|node| u32::from(node.at()) as usize == last)
        {
            let mut edited = self.edited.keys();
            return edited.all(|&node| is_same(first.node(node), now.node(node)));
        }
        // The new nodes are at the end.
        (0..now.len())
            .rev()
            .all(|at| is_same(first.nth(at), now.nth(at)))
    }

    /// The ids that edits gave to nodes in place of the first ones. References to that of a removed node can be left.
    fn new_ids(&self) -> BTreeSet<String> {
        let ids = self
            .edited
            .iter()
            .flat_map(|(&node, EditedIds { first, last })| {
                let now = match self.document.node(node) {
                    Some(_) => ids_in(&self.document, node),
                    None => last.clone(),
                };
                let changed = now
                    .into_iter()
                    .zip(first)
                    .filter(|(now, first)| now != *first);
                changed.filter_map(|(now, _)| now)
            });
        ids.collect()
    }

    /// The elements that were made in the page: the first `spdxId` is none of the document that was read.
    fn made_nodes(&self) -> Vec<u32> {
        let made = self.edited.iter().filter(|&(&node, ids)| {
            let is_made = |id: &String| self.first.get(id).is_none();
            ids_in(&self.document, node)[0].is_some() && ids.first[0].as_ref().is_some_and(is_made)
        });
        made.map(|(&node, _)| node.into()).collect()
    }
}

/// referencesTo of src/model/edited-export.ts.
fn references_to(tabs: &Tabs, ids: &BTreeSet<String>) -> usize {
    if ids.is_empty() {
        return 0;
    }
    let count = |node| {
        let mut found = BTreeSet::new();
        if tabs.kind(node).is_relationship {
            let ends = [Property::From, Property::To].map(|end| tabs.ids(node, end));
            found.extend(ends.into_iter().flatten().map(|id| ("from or to", id)));
        }
        references(tabs.node(node).object(), &mut |key, id| {
            found.insert((key, id));
        });
        found.retain(|(_, id)| ids.contains(&*id.to_str()));
        found.len()
    };
    tabs.nodes_where(|_| true).map(count).sum()
}

/// 0 if the document has the content that was read. Else the answer is two lists of nodes, the SpdxDocument with each Sbom and the elements that were made in the page, and JSON: the node of the SpdxDocument and its first id if an edit was for it, the first node with a creationInfo, whether a node has hashes, and the number of references to `State::new_ids`.
#[unsafe(no_mangle)]
extern "C" fn edited() -> u32 {
    with(|state| {
        if state.is_as_read() {
            return 0;
        }
        let new_ids = state.new_ids();
        let made = state.versions[state.now].made.as_ref();
        let tabs = &made.expect("`show` made it").tabs;
        let having = |property| {
            let mut nodes = tabs.nodes_where(|_| true);
            nodes.find(|&node| tabs.value(tabs.node(node).object(), property).is_some())
        };
        let document = tabs.nodes_where(|kind| kind.is("SpdxDocument")).next();
        let boms = tabs.nodes_where(|kind| kind.is("software_Sbom"));
        let mut named: Vec<u32> = document.into_iter().chain(boms).collect();
        named.sort_unstable();
        named.dedup();
        let first_id = document.and_then(|node| {
            let at = ids_in(&tabs.document, node.into())
                .iter()
                .position(Option::is_some)?;
            state.edited.get(&node.into())?.first[at].clone()
        });
        let or_null = |node: Option<u32>| node.map_or("null".into(), |node| node.to_string());
        let facts = format!(
            r#"{{"document":{},"firstId":{},"info":{},"verified":{},"references":{}}}"#,
            or_null(document),
            first_id.map_or("null".into(), |id| json_string(&id)),
            or_null(having(Property::CreationInfo)),
            having(Property::Hashes).is_some(),
            references_to(tabs, &new_ids),
        );
        state.answer([named, state.made_nodes()], facts);
        1
    })
}
