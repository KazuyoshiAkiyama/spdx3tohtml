//! The files of a package, for `rehash`.

use crate::seeded::Seeded;
use crate::source::has_class;
use crate::state::with;
use spdx3_rs::{LinkKey, Node, NodeId, Target};
use std::collections::HashSet;

/// The files that a package contains, itself or through directories, but not through other files, packages or collections.
fn files(package: Node) -> Vec<u32> {
    let mut seen: HashSet<NodeId, Seeded> = HashSet::default();
    let mut walked = seen.clone();
    let mut files = Vec::new();
    // Of nodes with one id, the first one gets the references.
    let mut holders: Vec<_> = package
        .id()
        .and_then(|id| id.nodes().next())
        .into_iter()
        .collect();
    let mut next = 0;
    while let Some(&holder) = holders.get(next) {
        next += 1;
        let relationships = holder
            .referrers()
            .filter(|link| link.key == LinkKey::From && walked.insert(link.from.at()))
            .filter_map(|link| link.from.relationship())
            .filter(|relationship| relationship.kind().is_some_and(|kind| kind == "contains"));
        for target in relationships.flat_map(|relationship| relationship.to()) {
            if let Target::Node(file) = target
                && has_class(file, "software_File")
                && seen.insert(file.at())
            {
                let kind = file.object().text("software_fileKind");
                if kind.is_some_and(|kind| kind == "directory") {
                    holders.push(file);
                } else {
                    files.push(file.at().into());
                }
            }
        }
    }
    files
}

/// The answer is the files of a package, as `files` finds them.
#[unsafe(no_mangle)]
extern "C" fn files_of(node: u32) {
    with(|state| {
        let package = state.read.node(NodeId::from(node));
        let files = files(package.expect("`elements_of_next` gave it"));
        state.answer([files], []);
    })
}
