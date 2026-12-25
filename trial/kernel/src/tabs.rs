//! The tabs of the page over one document: which elements are in which tab, and what the cells and the owners of files are read from.

use crate::security::is_security;
use core::ops::Deref;
use spdx3_rs::class::is_kind_of;
use spdx3_rs::column::{Bits, Column};
use spdx3_rs::image::*;
use spdx3_rs::index::Document;
use spdx3_rs::store::Store;

// The order of TAB_IDS in src/model/tabs.ts.
pub const PACKAGES: u8 = 0;
pub const FILES: u8 = 2;
const DOCUMENT_TAB: usize = 5;

/// The properties that the tabs read. A constant below is the place of a name here.
const NAMES: [&str; 23] = [
    "name",
    "simplelicensing_licenseExpression",
    "software_snippetFromFile",
    "verifiedUsing",
    "element",
    "rootElement",
    "software_fileKind",
    "algorithm",
    "hashValue",
    "software_packageVersion",
    "suppliedBy",
    "originatedBy",
    "software_downloadLocation",
    "software_homePage",
    "software_copyrightText",
    "software_attributionText",
    "software_packageUrl",
    "externalIdentifier",
    "externalIdentifierType",
    "identifier",
    "comment",
    "software_primaryPurpose",
    "contentType",
];
pub const NAME: usize = 0;
pub const EXPRESSION: usize = 1;
pub const SNIPPET_FROM: usize = 2;
pub const HASHES: usize = 3;
pub const ELEMENT: usize = 4;
pub const ROOT_ELEMENT: usize = 5;
pub const FILE_KIND: usize = 6;
pub const ALGORITHM: usize = 7;
pub const HASH_VALUE: usize = 8;
pub const VERSION: usize = 9;
pub const SUPPLIER: usize = 10;
pub const ORIGINATOR: usize = 11;
pub const DOWNLOAD: usize = 12;
pub const HOME_PAGE: usize = 13;
pub const COPYRIGHT: usize = 14;
pub const ATTRIBUTION: usize = 15;
pub const PACKAGE_URL: usize = 16;
pub const IDENTIFIERS: usize = 17;
pub const IDENTIFIER_TYPE: usize = 18;
pub const IDENTIFIER: usize = 19;
pub const COMMENT: usize = 20;
pub const PURPOSE: usize = 21;
pub const CONTENT_TYPE: usize = 22;

/// Slots of the values of the properties, or NONE.
pub type Fields = [u32; NAMES.len()];

/// Facts that all elements of a group share.
pub struct Plan {
    pub tab: u8,
    pub fields: Fields,
    pub is_snippet: bool,
    /// A collection that is not the SpdxDocument.
    pub is_collection: bool,
    /// Its class is no Element.
    pub is_value: bool,
    pub is_security: bool,
}

#[derive(Default)]
pub struct Tabs {
    pub document: Document,
    /// Key -> place in NAMES, or NAMES.len().
    name_of: Vec<u8>,
    /// One for each group.
    pub plans: Vec<Plan>,
    /// The first SpdxDocument, or NONE.
    pub first_document: u32,
    pub counts: [u32; 7],
    /// Elements of the Files tab.
    pub files: Bits,
    /// Elements that contain others.
    pub holders: Bits,
    /// Element -> the first owner of the file + 1, or 0.
    pub first_owner: Column,
    /// Pairs of a file and a further owner, sorted.
    pub more_owners: Vec<u64>,
    /// Snippets in the contents of the packages of their files, as pairs of package and snippet, sorted.
    pub extra_contents: Vec<u64>,
}

impl Deref for Tabs {
    type Target = Document;
    fn deref(&self) -> &Document {
        &self.document
    }
}

impl Tabs {
    /// `tab_of_kind` gives the tab of each kind of the document.
    pub async fn new(store: Store, tab_of_kind: Vec<u8>) -> Tabs {
        let document = Document::new(store).await;
        let keys = &document.store.keys;
        let name_of = (0..keys.len()).map(|key| NAMES.iter().position(|name| name.as_bytes() == keys.get(key)).unwrap_or(NAMES.len()) as u8).collect();
        let mut tabs = Tabs { document, name_of, first_document: NONE, ..Default::default() };
        tabs.plans = tabs.index.groups.iter().enumerate().map(|(at, group)| {
            let kind = &tabs.index.kinds[group.kind as usize];
            let class = &kind.class;
            Plan {
                tab: tab_of_kind[group.kind as usize],
                fields: tabs.fields(tabs.store.groups[at * 2] as usize),
                is_snippet: is_kind_of(class, "software_Snippet"),
                is_collection: is_kind_of(class, "ElementCollection") && !is_kind_of(class, "SpdxDocument"),
                is_value: !is_kind_of(class, "Element"),
                is_security: is_security(class, &kind.relationship_type),
            }
        }).collect();
        tabs.count();
        tabs.place_files().await;
        tabs
    }

    pub fn plan(&self, element: u32) -> &Plan {
        &self.plans[self.store.places.group(element)]
    }
    pub fn fields_of(&self, element: u32) -> &Fields {
        &self.plan(element).fields
    }
    /// The properties of the object at `slot`.
    pub fn fields(&self, slot: usize) -> Fields {
        let mut found = [NONE; NAMES.len()];
        let mut at = slot + 1;
        for &key in self.store.shape(self.store.pattern[slot]) {
            if let Some(field) = found.get_mut(self.name_of[key as usize] as usize) {
                *field = at as u32;
            }
            at = self.store.skip(at);
        }
        found
    }
    pub fn tab(&self, element: u32) -> u8 {
        self.plan(element).tab
    }
    pub fn elements_where(&self, test: impl Fn(&Plan) -> bool) -> Vec<u32> {
        let mut found = Vec::new();
        for (group, _) in self.plans.iter().enumerate().filter(|(_, plan)| test(plan)) {
            found.extend(self.store.places.rows(group));
        }
        found.sort_unstable();
        found
    }

    /// The string of displayName of the source.
    pub fn label(&self, element: u32) -> u32 {
        let fields = self.fields_of(element);
        for slot in [fields[EXPRESSION], fields[NAME]] {
            if self.has_text(slot, element) {
                return self.at(slot, element);
            }
        }
        match self.own_id(element) {
            NONE => self.kind(element).class_cell,
            id => cell(ID, id),
        }
    }

    fn count(&mut self) {
        let (mut counts, mut first) = ([0; 7], NONE);
        for (at, (group, plan)) in self.index.groups.iter().zip(&self.plans).enumerate() {
            let kind = &self.index.kinds[group.kind as usize];
            let range = self.store.places.range(at);
            let shown = if kind.is_relationship { group.from.max(1) * (group.ends - group.from).max(1) } else { 1 };
            counts[plan.tab as usize] += range.len() as u32 * shown;
            if !kind.is_relationship && is_kind_of(&kind.class, "SpdxDocument") {
                first = first.min(self.store.places.members.get(range.start));
            }
        }
        if first != NONE {
            counts[DOCUMENT_TAB] += 1;
            counts[self.tab(first) as usize] -= 1;
        }
        (self.counts, self.first_document) = (counts, first);
    }
}
