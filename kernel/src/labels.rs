//! The strings that many nodes and edges of a graph share, by their places.

use crate::state::Seeded;
use crate::tabs::{Property, Tabs};
use spdx3_rs::{Node, Text, TextId, Value, json_string};
use std::collections::HashMap;

/// The places in `Labels::edges` of the properties that are edges.
pub const ROOT_ELEMENT: u32 = 0;
pub const SUBJECT: u32 = 1;
pub const CREATION_INFO: u32 = 2;

#[derive(Default)]
pub struct Names {
    pub all: Vec<String>,
    places: HashMap<String, u32, Seeded>,
    known: HashMap<TextId, u32, Seeded>,
    last: Option<(TextId, u32)>,
}

impl Names {
    pub fn place(&mut self, name: &str) -> u32 {
        if let Some(place) = self.find(name) {
            return place;
        }
        let place = self.all.len() as u32;
        self.all.push(name.into());
        self.places.insert(name.into(), place);
        place
    }
    pub fn find(&self, name: &str) -> Option<u32> {
        self.places.get(name).copied()
    }
    /// The place of what is made of a text.
    fn place_of(&mut self, text: Text, make: impl Fn(&str) -> String) -> u32 {
        let id = text.id();
        let known = self.last.filter(|last| last.0 == id).map(|last| last.1);
        let place = known
            .or_else(|| self.known.get(&id).copied())
            .unwrap_or_else(|| {
                let place = self.place(&make(&text.to_str()));
                self.known.insert(id, place);
                place
            });
        self.last = Some((id, place));
        place
    }
}

/// For one state of the document.
pub struct Labels {
    /// The types of relationships, and the names of the properties that are edges.
    pub edges: Names,
    /// The JSON of each `type`.
    pub classes: Names,
    /// By class.
    is_document: Vec<bool>,
}

impl Default for Labels {
    fn default() -> Labels {
        let mut edges = Names::default();
        for property in [
            Property::RootElement,
            Property::Subject,
            Property::CreationInfo,
        ] {
            edges.place(property.name());
        }
        Labels {
            edges,
            classes: Names::default(),
            is_document: Vec::new(),
        }
    }
}

impl Labels {
    pub fn relationship(&mut self, tabs: &Tabs, node: Node) -> u32 {
        match tabs.string(node.object(), Property::RelationshipType) {
            Some(kind) => self.edges.place_of(kind, str::to_string),
            None => self.edges.place(""),
        }
    }
    pub fn class(&mut self, tabs: &Tabs, node: Node) -> u32 {
        let class = match tabs.value(node.object(), Property::Type) {
            Some(Value::Text(class)) => self.classes.place_of(class, json_string),
            Some(classes) => self.classes.place(&classes.to_string()),
            None => self.classes.place("null"),
        };
        if class as usize == self.is_document.len() {
            self.is_document.push(tabs.lists(node, "SpdxDocument"));
        }
        class
    }
    pub fn is_document(&mut self, tabs: &Tabs, node: Node) -> bool {
        let class = self.class(tabs, node);
        self.is_document[class as usize]
    }
    /// nodeOrder of src/model/presentation.ts.
    pub fn order(&mut self, tabs: &Tabs, node: u32) -> u32 {
        if self.is_document(tabs, tabs.node(node)) {
            0
        } else {
            node + 1
        }
    }
}

impl Tabs {
    /// Is the class one of the types of the node itself?
    pub fn lists(&self, node: Node, class: &str) -> bool {
        self.items(node.object(), Property::Type)
            .filter_map(Value::as_text)
            .any(|listed| listed == class)
    }
}
