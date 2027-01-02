//! What a comparison reads of a document, and what it leaves out.

use crate::ids::{id_of, is_blank, reference_of};
use crate::seeded::Seeded;
use crate::tabs::{Property, Tabs, items_of};
use spdx3_rs::schema::is_subclass;
use spdx3_rs::{Document, Node, Object, Text, TextId, Value};
use std::collections::HashSet;
use std::rc::Rc;

pub const NOT_COMPARED: [&str; 3] = ["spdxId", "@id", "creationInfo"];

/// Whether the one class of the node, which can have several types, is `class` or inherits from it.
pub fn has_class(node: Node, class: &str) -> bool {
    node.class()
        .is_some_and(|own| is_subclass(&own.to_str(), class))
}

/// The collection that is the one root of an SpdxDocument.
pub fn one_root<'a>(document: &'a Document, of: Node<'a>) -> Option<Node<'a>> {
    let roots = items_of(of.object().value(document.key("rootElement")?));
    let mut roots = roots.filter_map(|root| id_of(root)?.nodes().next());
    let root = roots.next()?;
    (roots.next().is_none() && has_class(root, "ElementCollection")).then_some(root)
}

/// What the rules read of one of the two documents.
pub struct Source {
    pub tabs: Rc<Tabs>,
    /// The classes of the schema that are no Element.
    value_classes: Rc<HashSet<String, Seeded>>,
    /// By kind.
    is_element: Vec<bool>,
    is_document: Vec<bool>,
}

impl Source {
    pub fn new(tabs: Rc<Tabs>, value_classes: Rc<HashSet<String, Seeded>>) -> Source {
        let kinds = tabs.kinds();
        let is_document = kinds.iter().map(|kind| kind.is("SpdxDocument")).collect();
        let class = |kind| tabs.class(kind);
        let is_element = (0..kinds.len() as u32)
            .map(|kind| !value_classes.contains(class(kind)))
            .collect();
        Source {
            is_element,
            is_document,
            tabs,
            value_classes,
        }
    }

    pub fn class(&self, node: u32) -> &str {
        self.tabs.class(self.tabs.kind_at(node))
    }
    pub fn object(&self, node: u32) -> Object<'_> {
        self.tabs.node(node).object()
    }
    pub fn is_element(&self, node: u32) -> bool {
        self.is_element[self.tabs.kind_at(node) as usize]
    }
    pub fn is_document(&self, node: u32) -> bool {
        self.is_document[self.tabs.kind_at(node) as usize]
    }

    /// Whether the primaryType of src/model/classify.ts is an Element or none of the schema, for an object that can stand inside of a node.
    pub fn has_element_type(&self, object: Object) -> bool {
        let types = match self.tabs.value(object, Property::Type) {
            Some(Value::Text(class)) => return !self.value_classes.contains(&*class.to_str()),
            Some(Value::Array(types)) => types,
            _ => return true,
        };
        let known: Vec<_> = types
            .iter()
            .filter_map(Value::as_text)
            .map(Text::to_str)
            .filter(|name| is_subclass(name, "Element") || self.value_classes.contains(&**name))
            .collect();
        let is_lowest = |name: &&std::borrow::Cow<str>| {
            !known
                .iter()
                .any(|other| other != *name && is_subclass(other, name))
        };
        // PROFILE_RANK of src/model/classify.ts, and the order of localeCompare for the names of the schema.
        const PROFILES: [&str; 8] = [
            "ai",
            "dataset",
            "build",
            "security",
            "expandedlicensing",
            "simplelicensing",
            "software",
            "extension",
        ];
        let rank = |name: &&std::borrow::Cow<str>| {
            let profile = name.split_once('_').map_or("", |(profile, _)| profile);
            let place = PROFILES.iter().position(|&other| other == profile);
            (
                place.unwrap_or(PROFILES.len()),
                name.to_lowercase().replace('_', "!"),
            )
        };
        let first = known.iter().filter(is_lowest).min_by_key(rank);
        first.is_none_or(|name| !self.value_classes.contains(&**name))
    }

    /// The first node with an id. None is the empty id.
    pub fn first(&self, id: Option<TextId>) -> Option<u32> {
        let node = match self.text(id) {
            Some(id) => id.nodes().next(),
            None => self.tabs.document.get(""),
        };
        node.map(|node| node.at().into())
    }
    pub fn text(&self, id: Option<TextId>) -> Option<Text<'_>> {
        id.map(|id| {
            let text = self.tabs.document.text(id);
            text.expect("the document has the text")
        })
    }

    /// valueNode of src/model/index.ts.
    pub fn value_node(&self, id: Text) -> Option<u32> {
        let node = id.nodes().next()?.at().into();
        (is_blank(id) || !self.is_element(node)).then_some(node)
    }

    /// inlineOrReferencedNodes of src/model/index.ts, for the external identifiers.
    fn identifiers<'a>(&'a self, object: Object<'a>) -> impl Iterator<Item = Object<'a>> {
        let items = self.tabs.items(object, Property::Identifiers);
        items.filter_map(|item| match (reference_of(item), item) {
            (Some(id), _) => Some(self.object(self.value_node(id)?)),
            (None, Value::Object(object)) => Some(object),
            _ => None,
        })
    }

    pub fn name_of<'a>(&'a self, object: Object<'a>) -> Option<Text<'a>> {
        let tabs = &self.tabs;
        tabs.text(object, Property::Expression)
            .or_else(|| tabs.text(object, Property::Name))
            .or_else(|| {
                self.identifiers(object)
                    .find_map(|item| tabs.text(item, Property::Identifier))
            })
    }

    pub fn purls<'a>(&'a self, object: Object<'a>) -> Vec<Text<'a>> {
        let tabs = &self.tabs;
        let of_identifier = |item| {
            tabs.string(item, Property::IdentifierType)
                .filter(|kind| *kind == "packageUrl" || *kind == "purl")?;
            tabs.text(item, Property::Identifier)
        };
        let own = tabs.text(object, Property::PackageUrl);
        let others = self.identifiers(object).filter_map(of_identifier);
        own.into_iter().chain(others).collect()
    }

    /// Whether the node is an element that is compared with others.
    pub fn is_compared(&self, node: u32) -> bool {
        let is_identified = || match self.tabs.node(node).id() {
            Some(id) => !is_blank(id),
            None => self.name_of(self.object(node)).is_some(),
        };
        !self.tabs.kind(node).is_relationship
            && self.is_element(node)
            && !self.is_document(node)
            && is_identified()
    }

    pub fn root(&self) -> Option<u32> {
        let mut documents = self.tabs.nodes_where(|kind| kind.is("SpdxDocument"));
        let root = one_root(&self.tabs.document, self.tabs.node(documents.next()?))?;
        Some(root.at().into())
    }
}
