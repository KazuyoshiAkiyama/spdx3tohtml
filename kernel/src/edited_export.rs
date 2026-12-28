//! What the export of an edited document needs of it, with the rules of test/today/edited-export.ts. src/kernel/export.ts makes the operations.

use crate::state::{Renames, State, Version, ids_in, with};
use crate::tabs::{Property, Tabs};
use crate::whole::references;
use spdx3_rs::{Node, NodeId, json_string};
use std::collections::BTreeSet;

impl State {
    /// sameDocument of test/today/edited-export.ts.
    fn is_as_read(&self) -> bool {
        let (first, now) = (&self.first, &self.document);
        let is_same = |(before, after): (Node, Node)| {
            let is_untouched = before.at() == after.at() && !self.edited.contains(&before.at());
            is_untouched || before.object().to_string() == after.object().to_string()
        };
        first.len() == now.len() && first.nodes().zip(now.nodes()).all(is_same)
    }

    /// The elements that were made in the page: the first `spdxId` is none of the document that was read.
    fn made_nodes(&self, renames: &Renames) -> Vec<u32> {
        let is_made = |&&node: &&NodeId| {
            let [id, _] = ids_in(&self.document, node);
            id.is_some_and(|id| self.first.get(renames.get(&id).unwrap_or(&id)).is_none())
        };
        let made = self.edited.iter().filter(is_made);
        made.map(|&node| node.into()).collect()
    }
}

/// referencesTo of test/today/edited-export.ts.
fn references_to(tabs: &Tabs, renames: &Renames) -> usize {
    if renames.is_empty() {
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
        found.retain(|(_, id)| renames.contains_key(&*id.to_str()));
        found.len()
    };
    tabs.nodes_where(|_| true).map(count).sum()
}

/// 0 if the document has the content that was read. Else the answer is two lists of nodes, the SpdxDocument with each Sbom and the elements that were made in the page, and JSON: the node of the SpdxDocument and its first id, the first node with a creationInfo, whether a node has hashes, and the number of references to the ids that edits gave in place of others.
#[unsafe(no_mangle)]
extern "C" fn edited() -> u32 {
    with(|state| {
        if state.is_as_read() {
            return 0;
        }
        let Version { made, renames, .. } = &state.versions[state.now];
        let made = made.as_ref();
        let tabs = &made.expect("`show` made it").tabs;
        let having = |property| {
            let mut nodes = tabs.nodes_where(|_| true);
            nodes.find(|&node| tabs.value(tabs.node(node).object(), property).is_some())
        };
        let document = tabs.nodes_where(|kind| kind.is("SpdxDocument")).next();
        let is_named = |node: &u32| Some(*node) == document || tabs.kind(*node).is("software_Sbom");
        let named = tabs.nodes_where(|_| true).filter(is_named).collect();
        let first_id = document.and_then(|node| {
            let [id, at_id] = ids_in(&tabs.document, node.into());
            let id = id.or(at_id)?;
            Some(renames.get(&id).cloned().unwrap_or(id))
        });
        let or_null = |node: Option<u32>| node.map_or("null".into(), |node| node.to_string());
        let facts = format!(
            r#"{{"document":{},"firstId":{},"info":{},"verified":{},"references":{}}}"#,
            or_null(document),
            first_id.map_or("null".into(), |id| json_string(&id)),
            or_null(having(Property::CreationInfo)),
            having(Property::Hashes).is_some(),
            references_to(tabs, renames),
        );
        let made = state.made_nodes(renames);
        state.answer([named, made], facts);
        1
    })
}
