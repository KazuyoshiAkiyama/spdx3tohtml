//! Which element of the older document is which one of the document that is shown, with the rules of test/today/diff-match.ts. Two texts are equal here if they are equal there, because they are made in the same way. Only their hashes are kept.

use crate::ids::id_of;
use crate::labels::Names;
use crate::purl::PurlParts;
use crate::seeded::Seeded;
use crate::tabs::{Property, Tabs, distinct, items_of};
use spdx3_rs::schema::is_subclass;
use spdx3_rs::{Document, Node, Object, Text, TextId, Value, json_string};
use std::cell::{Cell, RefCell};
use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};
use std::fmt::Write;
use std::future::poll_fn;
use std::hash::{BuildHasher, Hasher};
use std::rc::Rc;
use std::task::Poll;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Basis {
    SpdxId,
    PackageUrl,
    Name,
    Content,
    Root,
}

pub const NOT_COMPARED: [&str; 3] = ["spdxId", "@id", "creationInfo"];
/// Blank nodes and relationships can name each other, so without a limit a text has no end.
pub const MAX_NESTING: usize = 6;
/// The bytes of an object in a text. The hash of a longer one stands for it, or the texts of a small document fill the memory.
const MAX_OBJECT: usize = 1 << 8;

/// The work of a step, about in bytes of text.
const STEP: usize = 1 << 21;

/// The work since the last step ended.
#[derive(Clone, Default)]
pub struct Pace(Rc<Cell<usize>>);

impl Pace {
    pub fn add(&self, work: usize) {
        self.0.set(self.0.get() + work);
    }
    /// Ends the step if it did enough.
    pub async fn rest(&self) {
        // An item without a text costs time too.
        self.add(64);
        if self.0.get() < STEP {
            return;
        }
        self.0.set(0);
        let mut is_over = false;
        poll_fn(|_| match std::mem::replace(&mut is_over, true) {
            true => Poll::Ready(()),
            false => Poll::Pending,
        })
        .await;
    }
}

/// The order of JavaScript, which compares UTF-16 units: a character with two of them comes before U+E000.
pub fn utf16_order(a: &str, b: &str) -> Ordering {
    let differ = a.bytes().zip(b.bytes()).find(|(a, b)| a != b);
    let place = |byte: u8| match byte {
        0xee | 0xef => byte + 0x10,
        _ => byte,
    };
    differ.map_or(a.len().cmp(&b.len()), |(a, b)| place(a).cmp(&place(b)))
}

/// The properties of an object in the order of JavaScript, where those that are array indexes come first.
pub fn members<'a>(object: Object<'a>) -> Vec<(&'a str, Value<'a>)> {
    let index = |key: &str| {
        let index = key.parse::<u32>().ok()?;
        (index != u32::MAX && index.to_string() == key).then_some(index)
    };
    let mut members: Vec<_> = object.iter().collect();
    if members.iter().any(|(key, _)| index(key).is_some()) {
        members.sort_by_key(|(key, _)| index(key).unwrap_or(u32::MAX));
    }
    members
}

/// Appends the two texts as one string of JSON.
fn write_string(out: &mut String, start: &str, text: Text) {
    let (first, second) = text.as_parts();
    let parts = [start, first, second];
    let is_plain = |part: &str| {
        part.bytes()
            .all(|byte| byte >= b' ' && byte != b'"' && byte != b'\\')
    };
    if parts.into_iter().all(is_plain) {
        out.push('"');
        out.extend(parts);
        out.push('"');
    } else {
        out.push_str(&json_string(&parts.concat()));
    }
}

/// Appends the JSON of a value as JSON.stringify writes it.
pub fn write_json(out: &mut String, value: Value) {
    match value {
        Value::Text(text) => write_string(out, "", text),
        Value::Array(list) => {
            out.push('[');
            for (at, item) in list.iter().enumerate() {
                out.push_str(if at > 0 { "," } else { "" });
                write_json(out, item);
            }
            out.push(']');
        }
        Value::Object(object) => {
            out.push('{');
            for (at, (key, value)) in members(object).into_iter().enumerate() {
                out.push_str(if at > 0 { "," } else { "" });
                out.push_str(&json_string(key));
                out.push(':');
                write_json(out, value);
            }
            out.push('}');
        }
        other => write!(out, "{other}").expect("a String takes all"),
    }
}

fn write_hash(out: &mut String, hash: u128) {
    write!(out, "{{{hash:x}}}").expect("a String takes all");
}

/// Appends the text of each item, in the order of the texts and with `between` between them.
fn write_sorted<T>(
    out: &mut String,
    between: &str,
    items: impl Iterator<Item = T>,
    mut write: impl FnMut(&mut String, T),
) {
    let start = out.len();
    let mut ends = Vec::new();
    for item in items {
        write(out, item);
        ends.push(out.len() - start);
    }
    if ends.len() < 2 {
        return;
    }
    let all = out.split_off(start);
    let mut from = 0;
    let mut texts: Vec<&str> = ends
        .into_iter()
        .map(|end| &all[std::mem::replace(&mut from, end)..end])
        .collect();
    texts.sort_unstable_by(|a, b| utf16_order(a, b));
    for (at, text) in texts.into_iter().enumerate() {
        out.push_str(if at > 0 { between } else { "" });
        out.push_str(text);
    }
}

/// referenceOf of src/model/index.ts.
pub fn reference_of(value: Value<'_>) -> Option<Text<'_>> {
    match value {
        Value::Text(id) => Some(id),
        Value::Object(object) if object.iter().len() == 1 => object.text("@id"),
        _ => None,
    }
}

pub fn is_blank(id: Text) -> bool {
    let (start, end) = id.as_parts();
    start.chars().chain(end.chars()).take(2).eq("_:".chars())
}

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

/// Items by the hash of a text, in the order in which the texts first came.
#[derive(Default)]
pub struct Groups {
    places: HashMap<u128, u32, Seeded>,
    /// The hash, the place of the next item that is left, and the items.
    lists: Vec<(u128, usize, Vec<u32>)>,
}

impl Groups {
    pub fn add(&mut self, key: u128, item: u32) {
        let place = *self.places.entry(key).or_insert(self.lists.len() as u32) as usize;
        if place == self.lists.len() {
            self.lists.push((key, 0, Vec::new()));
        }
        self.lists[place].2.push(item);
    }
    pub fn of(&self, key: u128) -> &[u32] {
        self.places.get(&key).map_or(&[], |&place| {
            let (_, next, items) = &self.lists[place as usize];
            &items[*next..]
        })
    }
    /// Takes the items at the start of a group away for which the test holds.
    fn skip(&mut self, key: u128, test: impl Fn(u32) -> bool) {
        if let Some(&place) = self.places.get(&key) {
            let (_, next, items) = &mut self.lists[place as usize];
            while items.get(*next).is_some_and(|&item| test(item)) {
                *next += 1;
            }
        }
    }
    pub fn take(&mut self, key: u128) -> Option<u32> {
        let (_, next, items) = &mut self.lists[*self.places.get(&key)? as usize];
        let item = items.get(*next).copied()?;
        *next += 1;
        Some(item)
    }
    pub fn into_left(self) -> impl Iterator<Item = u32> {
        self.lists
            .into_iter()
            .flat_map(|(_, next, items)| items.into_iter().skip(next))
    }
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
    fn new(tabs: Rc<Tabs>, value_classes: Rc<HashSet<String, Seeded>>) -> Source {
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
    fn is_element(&self, node: u32) -> bool {
        self.is_element[self.tabs.kind_at(node) as usize]
    }
    fn is_document(&self, node: u32) -> bool {
        self.is_document[self.tabs.kind_at(node) as usize]
    }

    /// Whether the primaryType of src/model/classify.ts is an Element or none of the schema, for an object that can stand inside of a node.
    fn has_element_type(&self, object: Object) -> bool {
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

    fn purls<'a>(&'a self, object: Object<'a>) -> Vec<Text<'a>> {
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
    fn is_compared(&self, node: u32) -> bool {
        let is_identified = || match self.tabs.node(node).id() {
            Some(id) => !is_blank(id),
            None => self.name_of(self.object(node)).is_some(),
        };
        !self.tabs.kind(node).is_relationship
            && self.is_element(node)
            && !self.is_document(node)
            && is_identified()
    }

    fn root(&self) -> Option<u32> {
        let mut documents = self.tabs.nodes_where(|kind| kind.is("SpdxDocument"));
        let root = one_root(&self.tabs.document, self.tabs.node(documents.next()?))?;
        Some(root.at().into())
    }
}

/// One `from` and one `to` of a relationship. None is the empty id, which stands for an end that is not there.
pub struct Edge {
    pub node: u32,
    /// The places of the two ends.
    pub at: [u32; 2],
    pub from: Option<TextId>,
    pub to: Option<TextId>,
}

/// A reference to a node or from it.
struct Reference {
    is_incoming: bool,
    /// The type of the relationship or the name of the property, in `Side::names`.
    name: u32,
    other: Option<TextId>,
}

/// One of the two documents while its elements are matched, and after that.
pub struct Side {
    pub source: Source,
    pub pace: Pace,
    pub edges: Vec<Edge>,
    /// The edges with the same ends as one before them in the same relationship, as the place of that one.
    pub repeated: Vec<(u32, [u32; 2])>,
    /// The references of a node are at `starts[node]..starts[node + 1]`.
    starts: Vec<u32>,
    references: Vec<Reference>,
    names: Names,
    /// The compared nodes without a partner.
    pub is_unpaired: Vec<bool>,
    unpaired: usize,
    pub root: Option<u32>,
    /// Of the older document: the shown one, and the id of the partner of the first node with each id.
    newer: Option<(Rc<Tabs>, Vec<Option<TextId>>)>,
    /// No more elements are matched.
    is_matched: bool,
    /// The elements without a partner that the text of `known_whole` names. None while no such text is made.
    named: RefCell<Option<Vec<u32>>>,
    contents: RefCell<Contents>,
}

/// The hashes of the long contents of nodes, by the levels that they can nest. They hold until an element that they name gets a partner.
#[derive(Default)]
struct Contents {
    hashes: HashMap<(u32, usize), u128, Seeded>,
    named: HashSet<u32, Seeded>,
}

/// The hash of an element that looks like others, and the elements that its text names. It holds until one of these gets a partner.
type Known = (Option<u128>, Vec<u32>);

#[derive(Clone, Copy)]
struct Place {
    /// How deep contents can still nest.
    levels: usize,
    /// The node whose content is being written.
    node: Option<u32>,
}

const TOP: Place = Place {
    levels: MAX_NESTING,
    node: None,
};

#[derive(Clone, Copy)]
enum Fingerprint {
    Whole,
    Properties,
    Incoming,
}

impl Side {
    async fn new(source: Source, newer: Option<Rc<Tabs>>, pace: Pace) -> Side {
        let end = source.tabs.node_end();
        let mut side = Side {
            edges: Vec::new(),
            repeated: Vec::new(),
            starts: Vec::new(),
            references: Vec::new(),
            names: Names::default(),
            is_unpaired: vec![false; end],
            unpaired: 0,
            root: source.root(),
            newer: newer.map(|tabs| (tabs, vec![None; end])),
            is_matched: false,
            named: RefCell::default(),
            contents: RefCell::default(),
            source,
            pace,
        };
        let tabs = side.source.tabs.clone();
        for node in tabs.nodes_where(|kind| !kind.is_relationship) {
            side.pace.rest().await;
            let is_compared = side.source.is_compared(node);
            side.is_unpaired[node as usize] = is_compared;
            side.unpaired += is_compared as usize;
        }
        side.read_edges().await;
        side.read_references().await;
        side
    }

    async fn read_edges(&mut self) {
        let tabs = self.source.tabs.clone();
        for node in tabs.nodes_where(|kind| kind.is_relationship) {
            let [from, to] = [Property::From, Property::To].map(|end| {
                let ids = tabs.ids(node, end);
                match ids.is_empty() {
                    true => vec![None],
                    false => ids.into_iter().map(Some).collect(),
                }
            });
            let mut known: HashMap<String, u32, Seeded> = HashMap::default();
            let is_alone = from.len() * to.len() == 1;
            for (from_at, from) in (0..).zip(from) {
                for (to_at, to) in (0..).zip(&to) {
                    self.pace.rest().await;
                    let (at, next) = ([from_at, to_at], self.edges.len() as u32);
                    if !is_alone {
                        let ends = [from, *to].map(|id| id.map_or("".into(), Text::to_str));
                        let first = *known.entry(ends.join("\n")).or_insert(next);
                        if first != next {
                            self.repeated.push((first, at));
                            continue;
                        }
                    }
                    self.edges.push(Edge {
                        node,
                        at,
                        from: from.map(Text::id),
                        to: to.map(Text::id),
                    });
                }
            }
        }
    }

    async fn read_references(&mut self) {
        let Side {
            source,
            names,
            pace,
            ..
        } = self;
        let mut found = Vec::new();
        for edge in &self.edges {
            pace.rest().await;
            let kind = source
                .tabs
                .string(source.object(edge.node), Property::RelationshipType);
            let name = match kind {
                Some(kind) => names.place_of(kind, str::to_string),
                None => names.place(""),
            };
            for (id, other, is_incoming) in
                [(edge.from, edge.to, false), (edge.to, edge.from, true)]
            {
                if let Some(node) = source.first(id) {
                    let reference = Reference {
                        is_incoming,
                        name,
                        other,
                    };
                    found.push((node, reference));
                }
            }
        }
        for node in source.tabs.nodes_where(|kind| !kind.is_relationship) {
            if !self.is_unpaired[node as usize] {
                continue;
            }
            let other = source.tabs.node(node).id().map(Text::id);
            for (key, value) in members(source.object(node)) {
                pace.rest().await;
                if !NOT_COMPARED.contains(&key) && key != "element" {
                    let name = names.place(key);
                    each_text(value, &mut |text| {
                        if let Some(node) = text.nodes().next() {
                            let reference = Reference {
                                is_incoming: true,
                                name,
                                other,
                            };
                            found.push((node.at().into(), reference));
                        }
                    });
                }
            }
        }
        found.sort_by_key(|&(node, _)| node);
        let mut starts = vec![0; source.tabs.node_end() + 1];
        found
            .iter()
            .for_each(|&(node, _)| starts[node as usize + 1] += 1);
        let mut sum = 0;
        for start in &mut starts {
            sum += *start;
            *start = sum;
        }
        self.starts = starts;
        self.references = found.into_iter().map(|(_, reference)| reference).collect();
    }

    /// What only the matching needs.
    fn forget_references(&mut self) {
        self.references = Vec::new();
        self.is_matched = true;
        self.contents.take();
    }

    fn unpaired(&self) -> Vec<u32> {
        let nodes = (0..).zip(&self.is_unpaired);
        nodes
            .filter(|&(_, &is_unpaired)| is_unpaired)
            .map(|(node, _)| node)
            .collect()
    }

    pub fn hash(&self, text: &str) -> u128 {
        self.pace.add(text.len());
        let half = |salt| {
            let mut hasher = Seeded.build_hasher();
            hasher.write_u8(salt);
            hasher.write(text.as_bytes());
            u128::from(hasher.finish())
        };
        half(0) << 64 | half(1)
    }

    /// Appends what stands for an element in the text of another one. False if its content does, because it has no partner and no name.
    fn write_element(&self, out: &mut String, id: Text, node: u32) -> bool {
        self.contents.borrow_mut().named.insert(node);
        let is_unpaired = self.is_unpaired[node as usize];
        if is_unpaired && !self.is_matched {
            if let Some(named) = &mut *self.named.borrow_mut() {
                named.push(node);
            }
            let name = self.source.name_of(self.source.object(node));
            if let Some(name) = name {
                write_string(out, &format!("{} ", self.source.class(node)), name);
            }
            return name.is_some();
        }
        let Some((newer, ids)) = &self.newer else {
            write_string(out, "", id);
            return true;
        };
        // The new document can give the id of a removed element to another element.
        if is_unpaired && newer.document.get(&id.to_str()).is_some() {
            write_string(out, "removed ", id);
        } else {
            let renamed = ids[node as usize].and_then(|id| newer.document.text(id));
            write_string(out, "", renamed.unwrap_or(id));
        }
        true
    }

    fn shorten(&self, out: &mut String, start: usize) -> Option<u128> {
        let object = &out[start..];
        let hash = (object.len() > MAX_OBJECT).then(|| self.hash(object))?;
        out.truncate(start);
        write_hash(out, hash);
        Some(hash)
    }

    /// Appends canonicalText of an id.
    fn write_id(&self, out: &mut String, id: Text, place: Place) {
        let source = &self.source;
        let Some(node) = id.nodes().next().map(|node| u32::from(node.at())) else {
            return write_string(out, "", id);
        };
        if source.is_document(node) {
            return out.push_str("\"document\"");
        }
        let is_relationship = source.tabs.kind(node).is_relationship;
        let is_value = is_relationship || is_blank(id) || !source.is_element(node);
        if !is_value && self.write_element(out, id, node) {
            return;
        }
        if place.levels == 0 || place.node == Some(node) {
            return out.push_str("\"_:\"");
        }
        let key = (node, place.levels);
        let known = self.contents.borrow().hashes.get(&key).copied();
        if let Some(hash) = known {
            return write_hash(out, hash);
        }
        let inner = Place {
            levels: place.levels - 1,
            node: Some(node),
        };
        let start = out.len();
        let object = source.object(node);
        if is_relationship {
            let write = |out: &mut String, name: &str, property| {
                out.push_str(name);
                match source.tabs.value(object, property) {
                    Some(value) => self.write_canonical(out, value, inner),
                    None => out.push_str("null"),
                }
            };
            write(out, "{\"from\":", Property::From);
            write(out, ",\"relationshipType\":", Property::RelationshipType);
            out.push_str(",\"to\":");
            let to = source.tabs.ids(node, Property::To);
            self.write_list(out, to.into_iter().map(Value::Text), inner);
            out.push('}');
        } else {
            self.write_object(out, object, inner);
        }
        if let Some(hash) = self.shorten(out, start) {
            self.contents.borrow_mut().hashes.insert(key, hash);
        }
    }

    /// JSON-LD arrays have no order.
    fn write_list<'a>(
        &self,
        out: &mut String,
        items: impl ExactSizeIterator<Item = Value<'a>>,
        place: Place,
    ) {
        let is_one = items.len() == 1;
        out.push_str(if is_one { "" } else { "[" });
        write_sorted(out, ",", items, |out, item| {
            self.write_canonical(out, item, place);
        });
        out.push_str(if is_one { "" } else { "]" });
    }

    fn write_canonical(&self, out: &mut String, value: Value, place: Place) {
        match (reference_of(value), value) {
            (Some(id), _) => self.write_id(out, id, place),
            (None, Value::Object(object)) => {
                let start = out.len();
                self.write_object(out, object, place);
                self.shorten(out, start);
            }
            (None, Value::Array(list)) => self.write_list(out, list.iter(), place),
            (None, other) => write_json(out, other),
        }
    }

    fn write_object(&self, out: &mut String, object: Object, place: Place) {
        let is_element = self.source.has_element_type(object);
        let mut members: Vec<_> = object.iter().collect();
        members.retain(|(key, value)| {
            !NOT_COMPARED.contains(key)
                || is_element && *key != "creationInfo" && !value.as_text().is_some_and(is_blank)
        });
        members.sort_unstable_by(|(a, _), (b, _)| utf16_order(a, b));
        out.push('{');
        for (at, (key, value)) in members.into_iter().enumerate() {
            out.push_str(if at > 0 { "," } else { "" });
            out.push_str(&json_string(key));
            out.push(':');
            self.write_canonical(out, value, place);
        }
        out.push('}');
    }

    pub fn canonical_hash(&self, value: Value) -> u128 {
        let mut text = String::new();
        self.write_canonical(&mut text, value, TOP);
        self.hash(&text)
    }

    /// Appends canonicalText of an end of an edge.
    pub fn write_end(&self, out: &mut String, id: Option<TextId>) {
        let text = self.source.text(id);
        let text = text.or_else(|| self.source.tabs.document.get("")?.id());
        match text {
            Some(id) => self.write_id(out, id, TOP),
            None => out.push_str("\"\""),
        }
    }

    /// Appends propertiesText.
    pub fn write_properties(&self, out: &mut String, object: Object, skip: &[&str]) {
        let mut members: Vec<_> = object.iter().collect();
        members.retain(|(key, _)| !NOT_COMPARED.contains(key) && !skip.contains(key));
        members.sort_unstable_by(|(a, _), (b, _)| utf16_order(a, b));
        for (at, (key, value)) in members.into_iter().enumerate() {
            out.push_str(if at > 0 { "\n" } else { "" });
            out.push_str(key);
            out.push(':');
            self.write_canonical(out, value, TOP);
        }
    }

    fn references(&self, node: u32) -> &[Reference] {
        let [start, end] = [node, node + 1].map(|node| self.starts[node as usize] as usize);
        &self.references[start..end]
    }

    /// None if the element has nothing that could be compared.
    fn fingerprint(&self, node: u32, of: Fingerprint) -> Option<u128> {
        let mut text = String::new();
        if !matches!(of, Fingerprint::Incoming) {
            self.write_properties(&mut text, self.source.object(node), &[]);
        }
        if matches!(of, Fingerprint::Whole) {
            text.push('\n');
        }
        if !matches!(of, Fingerprint::Properties) {
            let is_whole = matches!(of, Fingerprint::Whole);
            let references = self.references(node).iter();
            let asked = references.filter(|reference| is_whole || reference.is_incoming);
            write_sorted(&mut text, "\n", asked, |out, reference| {
                out.push(if reference.is_incoming { '<' } else { '>' });
                out.push_str(&self.names.all[reference.name as usize]);
                out.push(' ');
                self.write_end(out, reference.other);
            });
        }
        (!text.is_empty()).then(|| self.hash(&text))
    }
    fn whole(&self, node: u32) -> Option<u128> {
        self.fingerprint(node, Fingerprint::Whole)
    }
    /// Each of many elements that look alike is compared with each of the others, and the text of most stays the same from one time to the next.
    fn known_whole(&self, node: u32, known: &mut HashMap<u32, Known, Seeded>) -> Option<u128> {
        if let Some((hash, named)) = known.get(&node)
            && named.iter().all(|&node| self.is_unpaired[node as usize])
        {
            return *hash;
        }
        // A known content does not tell the elements that it names.
        self.contents.take();
        self.named.replace(Some(Vec::new()));
        let hash = self.whole(node);
        let named = self.named.take().unwrap_or_default();
        known.insert(node, (hash, named));
        hash
    }

    async fn alike(&self, nodes: &[u32], of: Fingerprint) -> Groups {
        let mut groups = Groups::default();
        for &node in nodes {
            self.pace.rest().await;
            if let Some(fingerprint) = self.fingerprint(node, of) {
                groups.add(fingerprint, node);
            }
        }
        groups
    }

    /// The elements without a partner that a reference joins to the node.
    fn neighbors(&self, node: u32) -> Vec<u32> {
        let others = self.references(node).iter();
        let nodes = others.filter_map(|reference| self.source.first(reference.other));
        distinct(nodes.filter(|&node| self.is_unpaired[node as usize]))
    }

    /// The type and the name, or None without a name.
    fn type_and_name(&self, node: u32) -> Option<String> {
        let name = self.source.name_of(self.source.object(node))?;
        Some(format!("{}\n{name}", self.source.class(node)))
    }

    /// The hashes of the texts that a partner of the element has too.
    fn keys_of(&self, node: u32, keys: Keys) -> Vec<u128> {
        let source = &self.source;
        let object = source.object(node);
        let named = |more: &[Property]| {
            let text = self.type_and_name(node).map(|name| {
                let more = more.iter().map(|&property| {
                    let text = source.tabs.text(object, property);
                    text.map_or("".into(), Text::to_str)
                });
                format!("{name}\n{}", more.collect::<Vec<_>>().join("\n"))
            });
            text.into_iter().map(|text| self.hash(&text)).collect()
        };
        match keys {
            Keys::NameWithoutPurl if !source.purls(object).is_empty() => Vec::new(),
            Keys::NameWithoutPurl | Keys::Name => named(&[]),
            Keys::NameAndPurpose => named(&[Property::Purpose]),
            Keys::NamePurposeAndVersion => named(&[Property::Purpose, Property::Version]),
            Keys::Class => match source.name_of(object) {
                Some(_) => Vec::new(),
                None => vec![self.hash(source.class(node))],
            },
            Keys::Purl(of) if source.tabs.kind(node).is("software_Package") => {
                let purls = source.purls(object).into_iter();
                let parts = purls.filter_map(|purl| PurlParts::new(&purl.to_str()));
                distinct(parts.map(|parts| self.hash(&of(&parts))))
            }
            Keys::Purl(_) => Vec::new(),
        }
    }

    async fn grouped(&self, nodes: &[u32], keys: Keys) -> Groups {
        let mut groups = Groups::default();
        for &node in nodes {
            self.pace.rest().await;
            for key in self.keys_of(node, keys) {
                groups.add(key, node);
            }
        }
        groups
    }
}

/// Visits each string in a value.
fn each_text<'a>(value: Value<'a>, visit: &mut impl FnMut(Text<'a>)) {
    match value {
        Value::Text(text) => visit(text),
        Value::Array(list) => list.iter().for_each(|item| each_text(item, visit)),
        Value::Object(object) => {
            for (_, value) in members(object) {
                each_text(value, visit);
            }
        }
        _ => {}
    }
}

#[derive(Clone, Copy)]
enum Keys {
    NameWithoutPurl,
    Name,
    NameAndPurpose,
    NamePurposeAndVersion,
    Purl(fn(&PurlParts) -> String),
    Class,
}

/// How `Matching::pair_groups` finds pairs in a group.
#[derive(Clone, Copy)]
enum Way {
    /// The one element that is left on each side.
    Last,
    /// The elements whose fingerprint no other one has.
    Unique(Fingerprint),
    /// Any of those that look alike.
    Interchangeable,
}

/// The elements of both sides with the same key.
type Group = [Vec<u32>; 2];

pub struct Matching {
    pub old: Side,
    pub now: Side,
    /// Node of the older document -> its partner.
    pub partners: Vec<Option<u32>>,
    /// Node of the shown document -> how its partner was found.
    pub bases: Vec<Option<Basis>>,
}

impl Matching {
    pub async fn new(
        older: Rc<Tabs>,
        shown: Rc<Tabs>,
        value_classes: Rc<HashSet<String, Seeded>>,
    ) -> Matching {
        let pace = Pace::default();
        let old = Source::new(older, value_classes.clone());
        let now = Source::new(shown.clone(), value_classes);
        let mut matching = Matching {
            partners: vec![None; old.tabs.node_end()],
            bases: vec![None; now.tabs.node_end()],
            old: Side::new(old, Some(shown), pace.clone()).await,
            now: Side::new(now, None, pace).await,
        };
        matching.pair_all().await;
        matching.old.forget_references();
        matching.now.forget_references();
        matching
    }

    fn pair(&mut self, was: u32, is: u32, by: Basis) {
        self.partners[was as usize] = Some(is);
        self.bases[is as usize] = Some(by);
        for (side, node) in [(&mut self.old, was), (&mut self.now, is)] {
            let was_unpaired = std::mem::take(&mut side.is_unpaired[node as usize]);
            side.unpaired -= was_unpaired as usize;
            let id = side.source.tabs.node(node).id();
            let first = id.and_then(|id| id.nodes().next());
            if first.is_some_and(|first| {
                let named = &side.contents.get_mut().named;
                named.contains(&u32::from(first.at()))
            }) {
                side.contents.take();
            }
        }
        let old_id = self.old.source.tabs.node(was).id();
        let new_id = self.now.source.tabs.node(is).id();
        if let (Some(old_id), Some(new_id)) = (old_id, new_id)
            && let Some(first) = old_id.nodes().next()
            && let Some((_, ids)) = &mut self.old.newer
        {
            ids[u32::from(first.at()) as usize] = Some(new_id.id());
        }
    }

    async fn pair_all(&mut self) {
        if let (Some(was), Some(is)) = (self.old.root, self.now.root) {
            let is_same = {
                let [old, now] = [(&self.old, was), (&self.now, is)]
                    .map(|(side, node)| side.source.tabs.node(node).id());
                old == now
            };
            self.pair(was, is, if is_same { Basis::SpdxId } else { Basis::Root });
        }
        self.pair_by_id(|old, was, now, is| {
            let name = old.type_and_name(was);
            name.is_some() && name == now.type_and_name(is)
        })
        .await;
        self.pair_by(Basis::Name, Keys::NameWithoutPurl, true).await;
        let purls: [fn(&PurlParts) -> String; 3] = [
            |purl| format!("{}@{}{}", purl.path, purl.version, purl.rest),
            |purl| format!("{}{}", purl.path, purl.rest),
            |purl| purl.path.clone(),
        ];
        for of in purls {
            self.pair_by(Basis::PackageUrl, Keys::Purl(of), false).await;
        }
        for keys in [
            Keys::NamePurposeAndVersion,
            Keys::NameAndPurpose,
            Keys::Name,
        ] {
            self.pair_by(Basis::Name, keys, false).await;
        }
        let suffices = |old: &Side, was: u32, now: &Side, is: u32| {
            [(old, was), (now, is)].iter().all(|(side, node)| {
                let kind = side.source.tabs.kind(*node);
                !kind.is("simplelicensing_LicenseExpression")
            })
        };
        self.pair_by_id(|old, was, now, is| {
            let has_name = |side: &Side, node| side.type_and_name(node).is_some();
            has_name(old, was) && has_name(now, is) && suffices(old, was, now, is)
        })
        .await;
        self.pair_by(Basis::Content, Keys::Class, true).await;
        self.pair_by_id(suffices).await;
    }

    async fn pair_by_id(&mut self, agree: impl Fn(&Side, u32, &Side, u32) -> bool) {
        let id_hash = |side: &Side, node| {
            let id = side.source.tabs.node(node).id();
            side.hash(&id.map_or("".into(), Text::to_str))
        };
        let mut waiting = Groups::default();
        for is in self.now.unpaired() {
            self.now.pace.rest().await;
            // An element without an id is not found by the empty one.
            if self.now.source.tabs.node(is).id().is_some() {
                waiting.add(id_hash(&self.now, is), is);
            }
        }
        for was in self.old.unpaired() {
            self.old.pace.rest().await;
            let Matching { old, now, .. } = &*self;
            let key = id_hash(old, was);
            waiting.skip(key, |node| !now.is_unpaired[node as usize]);
            let is = waiting.of(key).first().copied();
            let is = is.filter(|&is| agree(old, was, now, is));
            if let Some(is) = is {
                self.pair(was, is, Basis::SpdxId);
            }
        }
    }

    /// Pairs the elements that have a key in common. With `is_identical`, only those that look alike.
    async fn pair_by(&mut self, by: Basis, keys: Keys, is_identical: bool) {
        let olds = self.old.grouped(&self.old.unpaired(), keys).await;
        let news = self.now.grouped(&self.now.unpaired(), keys).await;
        let mut groups: Vec<Group> = Vec::new();
        for (key, _, held) in olds.lists {
            let found = news.of(key);
            if !found.is_empty() {
                groups.push([held, found.to_vec()]);
            }
        }
        drop(news);
        let ways = [
            Way::Unique(Fingerprint::Whole),
            Way::Unique(Fingerprint::Properties),
            Way::Unique(Fingerprint::Incoming),
            Way::Interchangeable,
            Way::Last,
        ];
        let ways = match (is_identical, by) {
            (false, _) => &ways[..],
            (true, Basis::Content) => &[ways[0], ways[3]],
            (true, _) => &ways[..1],
        };
        if !is_identical {
            self.pair_groups(&mut groups, Way::Last, by, keys).await;
        }
        'again: while !groups.is_empty() {
            for &way in ways {
                if self.pair_groups(&mut groups, way, by, keys).await {
                    continue 'again;
                }
            }
            break;
        }
    }

    /// Whether the way found a pair.
    async fn pair_groups(
        &mut self,
        groups: &mut Vec<Group>,
        way: Way,
        by: Basis,
        keys: Keys,
    ) -> bool {
        let waiting = self.old.unpaired;
        for group in groups.iter_mut() {
            self.old.pace.rest().await;
            if self.open(group) {
                match way {
                    Way::Last => {
                        if let [&[was], &[is]] = [&group[0][..], &group[1][..]] {
                            self.pair(was, is, by);
                        }
                    }
                    Way::Unique(of) => self.pair_unique(group, of, by).await,
                    Way::Interchangeable => self.pair_interchangeable(group, by, keys).await,
                }
            }
        }
        groups.retain_mut(|group| self.open(group));
        self.old.unpaired < waiting
    }

    /// Takes the elements with a partner out of a group. False if a side has none left.
    fn open(&self, [held, found]: &mut Group) -> bool {
        held.retain(|&node| self.old.is_unpaired[node as usize]);
        found.retain(|&node| self.now.is_unpaired[node as usize]);
        !held.is_empty() && !found.is_empty()
    }

    async fn pair_unique(&mut self, [held, found]: &Group, of: Fingerprint, by: Basis) {
        let news = self.now.alike(found, of).await;
        let olds = self.old.alike(held, of).await;
        for (fingerprint, _, olds) in olds.lists {
            if let (&[was], &[is]) = (&olds[..], news.of(fingerprint)) {
                self.pair(was, is, by);
            }
        }
    }

    async fn pair_interchangeable(&mut self, [held, found]: &Group, by: Basis, keys: Keys) {
        let news = self.now.alike(found, Fingerprint::Whole).await;
        let olds = self.old.alike(held, Fingerprint::Whole).await;
        for (fingerprint, _, olds) in olds.lists {
            let mut partners = news.of(fingerprint).iter().copied().peekable();
            for was in olds {
                self.old.pace.rest().await;
                if !self.old.is_unpaired[was as usize] {
                    continue;
                }
                while partners
                    .next_if(|&is| !self.now.is_unpaired[is as usize])
                    .is_some()
                {}
                let Some(&is) = partners.peek() else { break };
                if self.old.whole(was) == self.now.whole(is) {
                    self.pair_together(was, is, by, keys).await;
                }
            }
        }
    }

    /// Elements that look alike are interchangeable only together with their neighbors, so each pair brings its neighbors along.
    async fn pair_together(&mut self, first: u32, partner: u32, by: Basis, keys: Keys) {
        let mut path = Vec::new();
        let mut entered = Some((first, partner));
        loop {
            self.old.pace.rest().await;
            if let Some((was, is)) = entered.take() {
                self.pair(was, is, by);
                let found = self.now.neighbors(is);
                path.push((
                    self.old.neighbors(was),
                    self.now.grouped(&found, keys).await,
                    HashMap::default(),
                ));
            }
            let Some((waiting, found, known)) = path.last_mut() else {
                break;
            };
            let Some(was) = waiting.pop() else {
                path.pop();
                continue;
            };
            if !self.old.is_unpaired[was as usize] {
                continue;
            }
            let fingerprint = self.old.whole(was);
            'keys: for key in self.old.keys_of(was, keys) {
                found.skip(key, |node| !self.now.is_unpaired[node as usize]);
                for &is in found.of(key) {
                    self.now.pace.rest().await;
                    if self.now.is_unpaired[is as usize]
                        && self.now.known_whole(is, known) == fingerprint
                    {
                        entered = Some((was, is));
                        break 'keys;
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn texts_have_the_order_of_their_utf16_units() {
        let texts = [
            "",
            "a",
            "a\u{ff}",
            "a\u{d7ff}",
            "a\u{1f600}",
            "a\u{e000}",
            "b",
        ];
        for (at, a) in texts.iter().enumerate() {
            for (other, b) in texts.iter().enumerate() {
                assert_eq!(utf16_order(a, b), at.cmp(&other), "{a:?} {b:?}");
                assert_eq!(utf16_order(a, b), a.encode_utf16().cmp(b.encode_utf16()));
            }
        }
    }
}
