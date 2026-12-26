//! The columns of each tab and what a cell of them is, with the rules of packageCells and fileCells in src/model/tables.ts.

use crate::cells::{Between, Cell, Cells, DIRECTORY, FILE, SNIPPET, first_line};
use crate::packages::Seen;
use crate::tabs::*;
use spdx3_rs::{Object, Text, Value};

pub enum Reads {
    Name,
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
    /// JS computes these cells and hands them in.
    Given,
}

impl Reads {
    /// The property that a cell is made of. An edit of the cell sets it.
    pub fn property(&self) -> Option<Property> {
        match self {
            Reads::Text(property) | Reads::FirstLine(property) | Reads::References(property) => {
                Some(*property)
            }
            Reads::Hashes => Some(Property::Hashes),
            _ => None,
        }
    }

    /// Does a cell hold the text only if a string of its own node does? A text with a character that stands between two strings can lie across them.
    pub fn is_own(&self, tabs: &Tabs, text: &str) -> bool {
        match self {
            Reads::Name | Reads::Id | Reads::Type | Reads::Text(_) | Reads::FirstLine(_) => true,
            Reads::Hashes => !tabs.has_values_apart && !text.contains([':', '\n']),
            Reads::PackageUrls | Reads::Identifiers(_) => {
                !tabs.has_values_apart && !text.contains([',', '\n'])
            }
            _ => false,
        }
    }
}

/// The columns by tab, in the order of TAB_IDS, with the names that they have in src/model/tables.ts. A tab without columns is not here yet.
pub const TABS: [&[(&str, Reads)]; TAB_COUNT] =
    [PACKAGE_COLUMNS, &[], FILE_COLUMNS, &[], &[], &[], &[]];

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

/// A row of a tab: a node, and for a relationship the places in `from` and `to`, or 0.
#[derive(Clone, Copy)]
pub struct Row {
    pub node: u32,
    pub from: u32,
    pub to: u32,
}

/// The rows of a tab in document order.
pub fn rows_of(tabs: &Tabs, tab: u8) -> Vec<Row> {
    tabs.nodes_where(|kind| kind.tab == tab)
        .map(|node| Row {
            node,
            from: 0,
            to: 0,
        })
        .collect()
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

/// Is it one of NO_TEXT in src/model/tables.ts, with white space of JavaScript around it?
fn says_nothing(text: &str) -> bool {
    let is_space = |character: char| {
        character == '\u{feff}' || character != '\u{85}' && character.is_whitespace()
    };
    matches!(text.trim_matches(is_space), "" | "NONE" | "NOASSERTION")
}

impl Cells {
    /// The cell of a row, whose node has this object.
    pub fn cell<'a>(
        &mut self,
        tabs: &'a Tabs,
        tab: u8,
        column: usize,
        row: Row,
        object: Object<'a>,
        seen: &mut Seen,
    ) -> Cell {
        let id = || {
            tabs.string(object, Property::SpdxId)
                .or_else(|| tabs.string(object, Property::AtId))
        };
        let nodes = |nodes: Vec<u32>| nodes.into_iter().map(Cell::Node).collect();
        let texts = |texts: Vec<Text>| {
            texts
                .into_iter()
                .map(|text| Cell::Text(text.id()))
                .collect()
        };
        let chips = |ends: Vec<End>| ends.into_iter().map(Cell::from).collect();
        let list = match TABS[tab as usize][column].1 {
            Reads::Name => {
                let (name, id) = (tabs.text(object, Property::Name), id());
                return match (name, id) {
                    (Some(name), id) if id != Some(name) => Cell::Text(name.id()),
                    (_, Some(id)) => Cell::Id(id.id()),
                    (_, None) => tabs
                        .kind(row.node)
                        .class_text
                        .map_or(Cell::Nothing, Cell::Text),
                };
            }
            Reads::Id => return id().map_or(Cell::Nothing, |id| Cell::Id(id.id())),
            Reads::Type => {
                return tabs
                    .kind(row.node)
                    .class_text
                    .map_or(Cell::Nothing, Cell::Text);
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
                return Cell::Given(if tabs.kind(row.node).is_snippet {
                    SNIPPET
                } else if is_directory() {
                    DIRECTORY
                } else {
                    FILE
                });
            }
            Reads::FileCount => {
                return Cell::Number(
                    tabs.contents(row.node, seen)
                        .iter()
                        .filter(|&&member| tabs.kind(member).tab == FILES)
                        .count() as u32,
                );
            }
            Reads::DependencyCount => return Cell::Number(tabs.dependencies(row.node).len() as u32),
            Reads::Given => self
                .given
                .cell([tab as u32, column as u32, row.node])
                .collect(),
            Reads::References(property) => chips(distinct(
                tabs.references(tabs.node(row.node), property).into_iter(),
            )),
            Reads::Joined(fact) => chips(distinct(tabs.joined(row.node, fact))),
            Reads::Dependencies => nodes(tabs.dependencies(row.node)),
            Reads::Packages => nodes(tabs.contents.owners(row.node).collect()),
            Reads::PackageUrls => {
                let own = tabs.strings(object, Property::PackageUrl);
                texts(distinct(
                    own.chain(tabs.identifiers(object, &["packageUrl", "purl"])),
                ))
            }
            Reads::Identifiers(types) => texts(tabs.identifiers(object, types)),
            Reads::Notice => {
                let holders = [row.node]
                    .into_iter()
                    .chain(tabs.contents(row.node, seen))
                    .map(|holder| tabs.node(holder).object());
                let said = holders.flat_map(|holder| {
                    [Property::Copyright, Property::Attribution]
                        .into_iter()
                        .flat_map(move |property| tabs.strings(holder, property))
                });
                return self.list(
                    Between::Lines,
                    texts(distinct(said.filter(|text| !says_nothing(&text.to_str())))),
                );
            }
        };
        self.list(Between::Commas, list)
    }
}
