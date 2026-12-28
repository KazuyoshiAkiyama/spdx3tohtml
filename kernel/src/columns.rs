//! The columns of each tab and what a cell of them is, with the rules of cellsFor, relationshipRows and vulnerabilityRows in test/today/tables.ts.

use crate::cells::{
    ADDITION_TEXT, Between, Cell, Cells, DIRECTORY, FILE, Given, LICENSE_TEXT, SNIPPET, first_line,
};
use crate::packages::Seen;
use crate::scope::id_of;
use crate::tabs::*;
use spdx3_rs::{Key, Object, Text, Value};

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
pub fn rows_of(tabs: &Tabs, tab: u8, given: &Given) -> Vec<Row> {
    let nodes = tabs.nodes_where(|kind| kind.tab == tab);
    match tab {
        VULNERABILITIES => given
            .findings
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

/// What an id names, or the id if that is no element.
fn named_by(id: Text) -> Cell {
    match id.nodes().next() {
        Some(node) => Cell::Node(node.at().into()),
        None => Cell::Id(id.id()),
    }
}

impl Tabs {
    /// Visits the objects that the items of a property are, or that they name with an id: inlineOrReferencedNodes of src/model/index.ts.
    pub fn values<'a>(
        &'a self,
        object: Object<'a>,
        property: Property,
        mut visit: impl FnMut(Object<'a>),
    ) {
        for item in self.items(object, property) {
            let id = match item {
                Value::Text(id) => id,
                Value::Object(object) => match only_id(object) {
                    Some(id) => id,
                    None => {
                        visit(object);
                        continue;
                    }
                },
                _ => continue,
            };
            // A blank node, or one whose class is no Element, is a value.
            if let Some(node) = id.nodes().next().filter(|node| {
                !self.kind(u32::from(node.at())).is_element || id.to_str().starts_with("_:")
            }) {
                visit(node.object());
            }
        }
    }

    fn cell(&self, text: Option<Text>) -> Cell {
        text.map_or(Cell::Nothing, |text| Cell::Text(text.id()))
    }
    fn strings<'a>(
        &self,
        object: Object<'a>,
        property: Property,
    ) -> impl Iterator<Item = Text<'a>> + use<'a> {
        self.items(object, property).filter_map(Value::as_text)
    }
    pub fn purls<'a>(&'a self, object: Object<'a>) -> Vec<Text<'a>> {
        let own = self.strings(object, Property::PackageUrl);
        let others = self.identifiers(object, &["packageUrl", "purl"]);
        own.chain(others).collect()
    }
    /// An edit gives a text a number of its own, also if the document has the same string already.
    fn distinct_texts<'a>(&'a self, texts: impl Iterator<Item = Text<'a>>) -> Vec<Cell> {
        let once = distinct(texts.map(Text::id)).into_iter();
        let texts = distinct(once.filter_map(|id| self.document.text(id)));
        texts
            .into_iter()
            .map(|text| Cell::Text(text.id()))
            .collect()
    }
    fn identifiers<'a>(&'a self, object: Object<'a>, types: &[&str]) -> Vec<Text<'a>> {
        let mut found = Vec::new();
        self.values(object, Property::Identifiers, |identifier| {
            let is_wanted = self
                .text(identifier, Property::IdentifierType)
                .is_some_and(|of| types.iter().any(|wanted| of == *wanted));
            let value = self.text(identifier, Property::Identifier);
            found.extend(value.filter(|_| is_wanted));
        });
        found
    }
}

/// The id of an object that has nothing else.
fn only_id(object: Object<'_>) -> Option<Text<'_>> {
    let mut members = object.iter();
    match members.len() {
        1 => members.next().filter(|&(key, _)| key == "@id")?.1.as_text(),
        _ => None,
    }
}

/// Is it one of NO_TEXT in test/today/tables.ts, with white space of JavaScript around it?
fn says_nothing(text: &str) -> bool {
    let is_space = |character: char| {
        character == '\u{feff}' || character != '\u{85}' && character.is_whitespace()
    };
    matches!(text.trim_matches(is_space), "" | "NONE" | "NOASSERTION")
}

impl Cells {
    /// The cell of a row, whose node has this object. The place is the tab and the column.
    pub fn cell<'a>(
        &mut self,
        tabs: &'a Tabs,
        place: [u32; 2],
        reads: Reads,
        Row { node: row, at }: Row,
        object: Option<Object<'a>>,
        seen: &mut Seen,
    ) -> Cell {
        if let Reads::Given | Reads::Product = reads {
            let [tab, column] = place;
            let key = if tab == VULNERABILITIES as u32 {
                at[0]
            } else {
                row
            };
            return match (reads, self.given.findings.get(at[0] as usize)) {
                (Reads::Product, Some(&[_, product])) if product != NO_NODE => Cell::Node(product),
                _ => {
                    let items = self.given.cell([tab, column, key]).collect();
                    self.list(Between::Commas, items)
                }
            };
        }
        let Some(object) = object.filter(|_| !matches!(reads, Reads::Change)) else {
            return Cell::Nothing;
        };
        let id = || {
            tabs.string(object, Property::SpdxId)
                .or_else(|| tabs.string(object, Property::AtId))
        };
        let nodes = |nodes: Vec<u32>| nodes.into_iter().map(Cell::Node).collect();
        let text = |text: Text| Cell::Text(text.id());
        let list = match reads {
            Reads::Name | Reads::Label => {
                let expression = match reads {
                    Reads::Label => tabs.text(object, Property::Expression),
                    _ => None,
                };
                let name = expression.or_else(|| tabs.text(object, Property::Name));
                let id = id();
                return match (name, id) {
                    (Some(name), id) if id != Some(name) => Cell::Text(name.id()),
                    (_, Some(id)) => Cell::Id(id.id()),
                    (_, None) => tabs.kind(row).class_text.map_or(Cell::Nothing, Cell::Text),
                };
            }
            Reads::Id => return id().map_or(Cell::Nothing, |id| Cell::Id(id.id())),
            Reads::Type => {
                return tabs.kind(row).class_text.map_or(Cell::Nothing, Cell::Text);
            }
            Reads::Text(property) => return tabs.cell(tabs.text(object, property)),
            Reads::FirstLine(property) => {
                let Some(text) = tabs.text(object, property) else {
                    return Cell::Nothing;
                };
                let whole = text.to_str();
                return if first_line(&whole).len() < whole.len() {
                    Cell::FirstLine(text.id())
                } else {
                    Cell::Text(text.id())
                };
            }
            Reads::Hashes => {
                let mut found = Vec::new();
                tabs.values(object, Property::Hashes, |hash| {
                    if let Some(value) = tabs.text(hash, Property::HashValue) {
                        found.extend([
                            tabs.cell(tabs.text(hash, Property::Algorithm)),
                            Cell::Text(value.id()),
                        ]);
                    }
                });
                return match found[..] {
                    [Cell::Text(algorithm), Cell::Text(value)] => Cell::Hash(algorithm, value),
                    _ => self.list(Between::Hashes, found),
                };
            }
            Reads::FileKind => {
                let is_directory = || {
                    tabs.text(object, Property::FileKind)
                        .is_some_and(|kind| kind == "directory")
                };
                return Cell::Given(if tabs.kind(row).is_snippet {
                    SNIPPET
                } else if is_directory() {
                    DIRECTORY
                } else {
                    FILE
                });
            }
            Reads::FileCount => {
                return Cell::Number(
                    tabs.contents(row, seen)
                        .iter()
                        .filter(|&&member| tabs.kind(member).tab == FILES)
                        .count() as u32,
                );
            }
            Reads::DependencyCount => return Cell::Number(tabs.dependencies(row).len() as u32),
            Reads::Given | Reads::Product | Reads::Change => {
                unreachable!("these cells need no object")
            }
            Reads::LicenseText => {
                let texts = [
                    (Property::LicenseText, LICENSE_TEXT),
                    (Property::AdditionText, ADDITION_TEXT),
                ];
                return texts
                    .into_iter()
                    .find(|&(property, _)| tabs.string(object, property).is_some())
                    .map_or(Cell::Nothing, |(_, text)| Cell::Given(text));
            }
            Reads::UserCount => return Cell::Number(tabs.user_count(row)),
            Reads::From => return self.end(tabs, row, 0, at[0]),
            Reads::To => return self.end(tabs, row, 1, at[1]),
            Reads::Profile => return Cell::Profile(tabs.kind_at(row)),
            Reads::Summary => {
                let text = SUMMARY
                    .into_iter()
                    .find_map(|property| tabs.text(object, property));
                return tabs.cell(text);
            }
            Reads::Property(key, has_references) => {
                let value = key.and_then(|key| object.value(key));
                let named = items_of(value.filter(|_| has_references)).filter_map(id_of);
                let named = distinct(named.map(named_by));
                if named.is_empty() {
                    return match value {
                        None | Some(Value::Null) => Cell::Nothing,
                        Some(Value::Text(text)) if text == "" => Cell::Nothing,
                        Some(Value::Text(text)) => Cell::Text(text.id()),
                        Some(_) => Cell::Unread,
                    };
                }
                named
            }
            Reads::References(property) => {
                distinct(tabs.ids(row, property).into_iter().map(named_by))
            }
            Reads::Joined(fact) => distinct(tabs.joined(row, fact).map(Cell::from)),
            Reads::Dependencies => nodes(tabs.dependencies(row)),
            Reads::Packages => nodes(tabs.contents.owners(row).collect()),
            Reads::PackageUrls => tabs.distinct_texts(tabs.purls(object).into_iter()),
            Reads::Identifiers(types) => {
                let found = tabs.identifiers(object, types);
                found.into_iter().map(text).collect()
            }
            Reads::Notice => {
                let holders = [row]
                    .into_iter()
                    .chain(tabs.contents(row, seen))
                    .map(|holder| tabs.node(holder).object());
                let said = holders.flat_map(|holder| {
                    [Property::Copyright, Property::Attribution]
                        .into_iter()
                        .flat_map(move |property| tabs.strings(holder, property))
                });
                return self.list(
                    Between::Lines,
                    tabs.distinct_texts(said.filter(|text| !says_nothing(&text.to_str()))),
                );
            }
        };
        self.list(Between::Commas, list)
    }
}
