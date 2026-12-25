//! The part of the document that the findings about vulnerabilities come from.

use crate::tabs::{Property, Tabs};
use spdx3_rs::{Target, json_string};
use std::fmt::Write;

/// The properties that vexFindings of src/model/vex.ts reads for the cells of trial/rows.ts, beside the identifiers of a vulnerability.
const READ: [&str; 10] = ["type", "spdxId", "@id", "name", "from", "to", "relationshipType", "security_withdrawnTime", "externalIdentifierType", "identifier"];

impl Tabs {
    /// The vulnerabilities, the relationships about them, and what these name, in document order, and the JSON of the graph of what the findings need of each.
    pub fn security(&self) -> (Vec<u32>, String) {
        let mut about: Vec<u32> = self.nodes_where(|kind| kind.is("security_Vulnerability") || kind.is("security_VulnAssessmentRelationship")).collect();
        about.extend(self.nodes_where(|kind| kind.is_relationship).filter(|&node| self.node(node).object().text("relationshipType").is_some_and(|kind| kind == "hasAssociatedVulnerability")));
        about.sort_unstable();
        about.dedup();
        let mut found = about.clone();
        for node in about.iter().map(|&node| self.node(node)) {
            let ends = node.relationship().into_iter().flat_map(|relationship| relationship.from().chain(relationship.to()));
            for end in ends {
                if let Target::Node(node) = end
                    && let Some(id) = node.id()
                {
                    found.extend(self.document.with_id(id.id()).map(|node| u32::from(node.at())));
                }
            }
            found.extend(self.items(node.object(), Property::Identifiers).filter_map(|item| self.owner(item.as_text()?)).map(|node| u32::from(node.at())));
        }
        found.sort_unstable();
        found.dedup();
        let mut graph = String::new();
        for &node in &found {
            graph.push_str(if graph.is_empty() { "[" } else { "," });
            let is_read = |key: &str| READ.contains(&key) || key == "externalIdentifier" && about.binary_search(&node).is_ok();
            let mut before = '{';
            for (key, value) in self.node(node).object().iter().filter(|(key, _)| is_read(key)) {
                write!(graph, "{before}{}:{value}", json_string(key)).expect("a String takes all");
                before = ',';
            }
            graph.push_str(if before == '{' { "{}" } else { "}" });
        }
        graph.push_str(if graph.is_empty() { "[]" } else { "]" });
        (found, graph)
    }
}
