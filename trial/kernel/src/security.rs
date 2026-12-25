//! The part of the document that the findings about vulnerabilities come from.

use crate::tabs::{IDENTIFIERS, Tabs};
use spdx3_rs::class::is_kind_of;

/// The properties that vexFindings of src/model/vex.ts reads for the cells of trial/rows.ts, beside the identifiers of a vulnerability.
const READ: [&[u8]; 10] = [b"type", b"spdxId", b"@id", b"name", b"from", b"to", b"relationshipType", b"security_withdrawnTime", b"externalIdentifierType", b"identifier"];

impl Tabs {
    pub fn write_security(&self, elements: &[u32]) -> Vec<u8> {
        self.write_elements(elements, |group, key| READ.contains(&key) || key == b"externalIdentifier" && self.plans[group].is_security)
    }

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
