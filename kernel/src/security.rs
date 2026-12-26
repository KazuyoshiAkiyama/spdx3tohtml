//! The parts of the document that TypeScript reads: that of the findings about vulnerabilities, and that of the tab Document.

use crate::packages::nodes_of;
use crate::state::with;
use crate::tabs::{Property, Tabs};
use spdx3_rs::{Target, json_string};
use std::fmt::Write;

/// The properties that vexFindings of src/model/vex.ts reads for the cells of src/kernel/rows.ts, beside the identifiers of a vulnerability.
const READ: [&str; 21] = [
    "type",
    "spdxId",
    "@id",
    "name",
    "from",
    "to",
    "relationshipType",
    "security_withdrawnTime",
    "externalIdentifierType",
    "identifier",
    "security_justificationType",
    "security_statusNotes",
    "security_impactStatement",
    "security_actionStatement",
    "security_score",
    "security_severity",
    "security_probability",
    "security_percentile",
    "security_decisionType",
    "security_catalogType",
    "security_exploited",
];

impl Tabs {
    /// The JSON of a graph of the nodes with the properties that pass.
    fn graph_of(&self, nodes: &[u32], is_read: impl Fn(u32, &str) -> bool) -> String {
        let mut graph = String::from("[");
        for &node in nodes {
            if graph.len() > 1 {
                graph.push(',');
            }
            let mut before = '{';
            for (key, value) in self.node(node).object().iter() {
                if is_read(node, key) {
                    write!(graph, "{before}{}:{value}", json_string(key))
                        .expect("a String takes all");
                    before = ',';
                }
            }
            graph.push_str(if before == '{' { "{}" } else { "}" });
        }
        graph.push(']');
        graph
    }

    /// The first SpdxDocument, its CreationInfo and what these name, as nodes in document order and as the JSON of a graph.
    fn document_part(&self) -> (Vec<u32>, String) {
        let named = |node: u32, key: &str| {
            nodes_of(self.references_of(self.node(node), self.document.key(key)))
        };
        let mut found = Vec::new();
        if let Some(document) = self.first_spdx_document {
            let infos: Vec<u32> = named(document, "creationInfo").collect();
            found.extend(
                ["dataLicense", "rootElement"]
                    .map(|key| named(document, key))
                    .into_iter()
                    .flatten(),
            );
            // The CreationInfo can also stand inside the document.
            for holder in [document].into_iter().chain(infos) {
                found.push(holder);
                found.extend(
                    ["createdBy", "createdUsing"]
                        .map(|key| named(holder, key))
                        .into_iter()
                        .flatten(),
                );
            }
        }
        found.sort_unstable();
        found.dedup();
        // The members of a collection are many, and the tab does not show them.
        let graph = self.graph_of(&found, |_, key| key != Property::Element.name());
        (found, graph)
    }

    /// The vulnerabilities, the relationships about them, and what these name, in document order, and the JSON of the graph of what the findings need of each.
    pub fn security(&self) -> (Vec<u32>, String) {
        let mut about: Vec<u32> = self
            .nodes_where(|kind| {
                kind.is("security_Vulnerability") || kind.is("security_VulnAssessmentRelationship")
            })
            .collect();
        about.extend(&self.vulnerability_links);
        about.sort_unstable();
        about.dedup();
        let mut found = about.clone();
        for node in about.iter().map(|&node| self.node(node)) {
            let ends = node
                .relationship()
                .into_iter()
                .flat_map(|relationship| relationship.from().chain(relationship.to()));
            for end in ends {
                if let Target::Node(node) = end
                    && let Some(id) = node.id()
                {
                    found.extend(id.nodes().map(|node| u32::from(node.at())));
                }
            }
            found.extend(
                self.items(node.object(), Property::Identifiers)
                    .filter_map(|item| item.as_text()?.nodes().next())
                    .map(|node| u32::from(node.at())),
            );
        }
        found.sort_unstable();
        found.dedup();
        let graph = self.graph_of(&found, |node, key| {
            READ.contains(&key) || key == "externalIdentifier" && about.binary_search(&node).is_ok()
        });
        (found, graph)
    }
}

/// The answer is that of `Tabs::security`.
#[unsafe(no_mangle)]
extern "C" fn security() {
    with(|state| {
        let (nodes, json) = state.made().tabs.security();
        state.answer([nodes], json);
    })
}

/// The answer is the nodes of `Tabs::document_part`, and JSON of their graph, of the root without its graph, and of its context.
#[unsafe(no_mangle)]
extern "C" fn document() {
    with(|state| {
        let tabs = &state.made().tabs;
        let (nodes, graph) = tabs.document_part();
        let root = tabs.document.root_json().unwrap_or("null");
        let context = tabs.document.context_json();
        let context = context.as_deref().unwrap_or("null");
        let json = format!(r#"{{"graph":{graph},"root":{root},"context":{context}}}"#);
        state.answer([nodes], json);
    })
}
