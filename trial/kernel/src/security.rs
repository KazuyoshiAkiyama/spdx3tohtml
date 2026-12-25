//! The part of the document that the findings about vulnerabilities come from.

use crate::tabs::{IDENTIFIERS, Tabs};
use spdx3_rs::class::is_kind_of;

impl Tabs {
    /// The vulnerabilities, the relationships about them, and what these name, in document order. Nothing without a vulnerability or such a relationship.
    pub fn security(&self) -> Vec<u32> {
        let mut found = self.elements_where(|plan| plan.is_security);
        for at in 0..found.len() {
            let element = found[at];
            found.extend(self.holders(self.sources(element).chain(self.targets(element))));
            self.nodes(element, IDENTIFIERS, |holder, _| found.push(holder));
        }
        found.sort_unstable();
        found.dedup();
        found
    }
}

/// `relationship_type` is empty for an element that is no relationship.
pub fn is_security(class: &str, relationship_type: &[u8]) -> bool {
    relationship_type == b"hasAssociatedVulnerability" || is_kind_of(class, "security_Vulnerability") || is_kind_of(class, "security_VulnAssessmentRelationship")
}
