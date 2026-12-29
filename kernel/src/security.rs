//! The parts of the document that TypeScript reads: that of the findings about vulnerabilities, and that of the tab Document.

use crate::packages::nodes_of;
use crate::scope::{id_of, nodes_with};
use crate::state::with;
use crate::tabs::{PACKAGES, Property, Tabs};
use spdx3_rs::{Target, json_string};
use std::fmt::Write;

/// The properties that vexFindings of src/model/vex.ts reads for the cells of src/kernel/rows.ts. `Tabs::security` leaves some of them out.
const READ: [&str; 24] = [
    "type",
    "spdxId",
    "@id",
    "name",
    "from",
    "to",
    "relationshipType",
    "security_withdrawnTime",
    "security_modifiedTime",
    "externalIdentifierType",
    "identifier",
    "externalIdentifier",
    "software_packageUrl",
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
        let named = |node: u32, keys: &[&str]| -> Vec<u32> {
            let ends = keys
                .iter()
                .flat_map(|key| self.references_of(self.node(node), self.document.key(key)));
            nodes_of(ends).collect()
        };
        let mut found = Vec::new();
        if let Some(document) = self.first_spdx_document {
            found.extend(named(document, &["dataLicense", "rootElement"]));
            // The CreationInfo can also stand inside the document.
            let mut holders = named(document, &["creationInfo"]);
            holders.push(document);
            for &holder in &holders {
                found.extend(named(holder, &["createdBy", "createdUsing"]));
            }
            found.extend(holders);
        }
        found.sort_unstable();
        found.dedup();
        // The members of a collection are many, and the tab does not show them.
        let graph = self.graph_of(&found, |_, key| key != Property::Element.name());
        (found, graph)
    }

    /// The vulnerabilities, the relationships about them, the packages if statements can name them, and what these name, in document order, and the JSON of the graph of what the findings need of each.
    pub fn security(&self, with_packages: bool) -> (Vec<u32>, String) {
        let mut about: Vec<u32> = self
            .nodes_where(|kind| {
                kind.is("security_Vulnerability")
                    || kind.is("security_VulnAssessmentRelationship")
                    || with_packages && kind.is("software_Package")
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
                    found.extend(nodes_with(id));
                }
            }
            found.extend(
                self.items(node.object(), Property::Identifiers)
                    .filter_map(|item| id_of(item)?.nodes().next())
                    .map(|node| u32::from(node.at())),
            );
        }
        // Their comments say which assessments this tool edited.
        let is_assessment = |node: u32| self.kind(node).is("security_VulnAssessmentRelationship");
        for &node in about.iter().filter(|&&node| is_assessment(node)) {
            found.extend(self.named(node, Property::CreationInfo));
        }
        found.sort_unstable();
        found.dedup();
        let graph = self.graph_of(&found, |node, key| match key {
            "externalIdentifier" => about.binary_search(&node).is_ok(),
            // The cell of a product in this tab comes from the kernel, so an edit of the name leaves the graph as it is.
            "name" => self.kind(node).tab != PACKAGES,
            "creationInfo" => is_assessment(node),
            "comment" => self.kind(node).is("CreationInfo"),
            _ => READ.contains(&key),
        });
        (found, graph)
    }
}

/// The answer is that of `Tabs::security`, of the older document with `is_older` 1.
#[unsafe(no_mangle)]
extern "C" fn security(with_packages: u32, is_older: u32) {
    with(|state| {
        let (nodes, json) = state.side(is_older).security(with_packages == 1);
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
