//! The columns and the rows of each tab.

use crate::tabs::*;
use spdx3_rs::Key;

#[derive(Clone, Copy)]
pub enum Reads {
    Name,
    /// The license expression, or else the name.
    Label,
    Id,
    Type,
    Text(Property),
    FirstLine(Property),
    References(Property),
    Joined(Fact),
    Hashes,
    PackageUrls,
    Identifiers(&'static [&'static str]),
    Notice,
    FileCount,
    DependencyCount,
    Dependencies,
    FileKind,
    Packages,
    /// The property that has the text of a license.
    LicenseText,
    UserCount,
    From,
    To,
    /// The title of the profile of the class.
    Profile,
    /// The first of SUMMARY that has a text.
    Summary,
    /// What a finding is about: a node, or a text from JS.
    Product,
    /// JS computes these cells and hands them in.
    Given,
    /// Any property, if an object of the document has it, and whether it holds references.
    Property(Option<Key>, bool),
    /// What changed since the older document. `set_changes` makes these cells.
    Change,
}

impl Reads {
    /// The property that a cell is made of. An edit of the cell sets it.
    pub fn property(self) -> Option<Property> {
        match self {
            Reads::Text(property) | Reads::FirstLine(property) | Reads::References(property) => {
                Some(property)
            }
            Reads::Hashes => Some(Property::Hashes),
            Reads::From => Some(Property::From),
            Reads::To => Some(Property::To),
            _ => None,
        }
    }

    pub fn is_property(&self) -> bool {
        matches!(self, Reads::Property(..))
    }

    /// Does a cell hold the text only if a string of its own node does? A text with a character that stands between two strings can lie across them.
    pub fn is_own(&self, tabs: &Tabs, text: &str) -> bool {
        match self {
            Reads::Name
            | Reads::Label
            | Reads::Id
            | Reads::Type
            | Reads::Text(_)
            | Reads::FirstLine(_)
            | Reads::Summary => true,
            Reads::Hashes => !tabs.has_values_apart && !text.contains([':', '\n']),
            Reads::PackageUrls | Reads::Identifiers(_) => {
                !tabs.has_values_apart && !text.contains([',', '\n'])
            }
            _ => false,
        }
    }
}

pub const SUMMARY: [Property; 4] = [
    Property::Summary,
    Property::Statement,
    Property::Description,
    Property::Comment,
];

/// The columns by tab, in the order of TAB_IDS, with the names that they have in src/model/tables.ts. The tab Document is no table.
pub const TABS: [&[(&str, Reads)]; TAB_COUNT] = [
    PACKAGE_COLUMNS,
    VULNERABILITY_COLUMNS,
    FILE_COLUMNS,
    LICENSE_COLUMNS,
    RELATIONSHIP_COLUMNS,
    &[],
    OTHER_COLUMNS,
];

const VULNERABILITY_COLUMNS: &[(&str, Reads)] = &[
    ("vulnerability", Reads::Given),
    ("status", Reads::Given),
    ("conflict", Reads::Given),
    ("product", Reads::Product),
    ("justification", Reads::Given),
    ("details", Reads::Given),
    ("comment", Reads::FirstLine(Property::Comment)),
    ("assessments", Reads::Given),
    ("source", Reads::Given),
    ("id", Reads::Id),
];

const LICENSE_COLUMNS: &[(&str, Reads)] = &[
    ("name", Reads::Label),
    ("kind", Reads::Type),
    ("text", Reads::LicenseText),
    ("comment", Reads::FirstLine(Property::Comment)),
    ("usedBy", Reads::UserCount),
    ("id", Reads::Id),
];

const RELATIONSHIP_COLUMNS: &[(&str, Reads)] = &[
    ("from", Reads::From),
    ("relationshipType", Reads::Text(Property::RelationshipType)),
    ("to", Reads::To),
    ("scope", Reads::Text(Property::Scope)),
    ("class", Reads::Type),
    ("comment", Reads::FirstLine(Property::Comment)),
    ("id", Reads::Id),
];

const OTHER_COLUMNS: &[(&str, Reads)] = &[
    ("name", Reads::Name),
    ("type", Reads::Type),
    ("purpose", Reads::Text(Property::Purpose)),
    ("profile", Reads::Profile),
    ("summary", Reads::Summary),
    ("comment", Reads::FirstLine(Property::Comment)),
    ("id", Reads::Id),
];

const PACKAGE_COLUMNS: &[(&str, Reads)] = &[
    ("name", Reads::Name),
    ("id", Reads::Id),
    ("type", Reads::Type),
    ("version", Reads::Text(Property::Version)),
    ("supplier", Reads::References(Property::Supplier)),
    ("originator", Reads::References(Property::Originator)),
    ("download", Reads::Text(Property::Download)),
    ("hashes", Reads::Hashes),
    ("homePage", Reads::Text(Property::HomePage)),
    ("concluded", Reads::Joined(Fact::ConcludedLicense)),
    ("declared", Reads::Joined(Fact::DeclaredLicense)),
    ("copyright", Reads::FirstLine(Property::Copyright)),
    ("purl", Reads::PackageUrls),
    ("cpe", Reads::Identifiers(&["cpe22", "cpe23"])),
    ("notice", Reads::Notice),
    ("comment", Reads::FirstLine(Property::Comment)),
    ("purpose", Reads::Text(Property::Purpose)),
    ("files", Reads::FileCount),
    ("dependencyCount", Reads::DependencyCount),
    ("dependencies", Reads::Dependencies),
    ("vex", Reads::Given),
    ("vulnerabilities", Reads::Given),
];

const FILE_COLUMNS: &[(&str, Reads)] = &[
    ("name", Reads::Name),
    ("id", Reads::Id),
    ("hashes", Reads::Hashes),
    ("concluded", Reads::Joined(Fact::ConcludedLicense)),
    ("declared", Reads::Joined(Fact::DeclaredLicense)),
    ("copyright", Reads::FirstLine(Property::Copyright)),
    ("comment", Reads::FirstLine(Property::Comment)),
    ("purpose", Reads::Text(Property::Purpose)),
    ("kind", Reads::FileKind),
    ("package", Reads::Packages),
    ("fromFile", Reads::References(Property::SnippetFrom)),
    ("contentType", Reads::Text(Property::ContentType)),
];

/// The node of a finding about a vulnerability that no node has.
pub const NO_NODE: u32 = u32::MAX;

#[derive(Clone, Copy)]
pub struct Row {
    pub node: u32,
    /// Of a relationship, the places of its two ends. Of a finding, its number.
    pub at: [u32; 2],
}

/// The rows of a tab in the order that they have without a sort.
pub fn rows_of(tabs: &Tabs, tab: u8, findings: &[[u32; 2]]) -> Vec<Row> {
    let nodes = tabs.nodes_where(|kind| kind.tab == tab);
    match tab {
        VULNERABILITIES => findings
            .iter()
            .zip(0..)
            .map(|(&[node, _], at)| Row { node, at: [at, 0] })
            .collect(),
        RELATIONSHIPS => {
            // At its full size, because a list that grows copies itself many times.
            let mut rows = Vec::with_capacity(tabs.counts[tab as usize] as usize);
            for (node, &[from, to]) in nodes.zip(&tabs.end_counts) {
                for from in 0..from.max(1) {
                    rows.extend((0..to.max(1)).map(|to| Row {
                        node,
                        at: [from, to],
                    }));
                }
            }
            rows
        }
        _ => {
            let order_of = |node| match tab {
                OTHER => tabs.order(tabs.kind_at(node)),
                _ => 0,
            };
            let mut ordered: Vec<(u32, u32)> = nodes
                .filter(|&node| Some(node) != tabs.first_spdx_document)
                .map(|node| (order_of(node), node))
                .collect();
            ordered.sort_unstable();
            let rows = ordered
                .into_iter()
                .map(|(_, node)| Row { node, at: [0, 0] });
            rows.collect()
        }
    }
}
