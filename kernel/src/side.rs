//! One of the two documents of a comparison: the texts by which its elements are compared, and the keys that a partner has too. Two texts are equal here if they are equal in test/today/diff-match.ts, because they are made in the same way. Only their hashes are kept.

use crate::groups::Groups;
use crate::ids::{is_blank, reference_of};
use crate::json_text::{members, utf16_order, write_json, write_sorted, write_string};
use crate::labels::Names;
use crate::pace::Pace;
use crate::purl::PurlParts;
use crate::seeded::Seeded;
use crate::source::{NOT_COMPARED, Source};
use crate::tabs::{Property, Tabs, distinct};
use spdx3_rs::{Object, Text, TextId, Value, json_string};
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::fmt::Write;
use std::hash::{BuildHasher, Hasher};
use std::rc::Rc;

/// Blank nodes and relationships can name each other, so without a limit a text has no end.
pub const MAX_NESTING: usize = 6;
/// The bytes of an object in a text. The hash of a longer one stands for it, or the texts of a small document fill the memory.
const MAX_OBJECT: usize = 1 << 8;

fn write_hash(out: &mut String, hash: u128) {
    write!(out, "{{{hash:x}}}").expect("a String takes all");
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
    pub unpaired: usize,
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
pub type Known = (Option<u128>, Vec<u32>);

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
pub enum Fingerprint {
    Whole,
    Properties,
    Incoming,
}

impl Side {
    pub async fn new(source: Source, newer: Option<Rc<Tabs>>, pace: Pace) -> Side {
        let end = source.tabs.node_end();
        let mut side = Side {
            edges: Vec::new(),
            repeated: Vec::new(),
            starts: Vec::new(),
            references: Vec::new(),
            names: Names::default(),
            is_unpaired: vec![false; end],
            unpaired: 0,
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

    /// Notes that an element got the partner with the id.
    pub fn close(&mut self, node: u32, partner: Option<TextId>) {
        let was_unpaired = std::mem::take(&mut self.is_unpaired[node as usize]);
        self.unpaired -= was_unpaired as usize;
        let id = self.source.tabs.node(node).id();
        let Some(first) = id.and_then(|id| id.nodes().next()) else {
            return;
        };
        let first = u32::from(first.at());
        if self.contents.get_mut().named.contains(&first) {
            self.contents.take();
        }
        if let (Some((_, ids)), Some(partner)) = (&mut self.newer, partner) {
            ids[first as usize] = Some(partner);
        }
    }

    /// What only the matching needs.
    pub fn forget_references(&mut self) {
        self.references = Vec::new();
        self.is_matched = true;
        self.contents.take();
    }

    /// What only the comparison of the edges needs.
    pub fn forget_edges(&mut self) {
        self.edges = Vec::new();
        self.repeated = Vec::new();
    }

    pub fn unpaired(&self) -> Vec<u32> {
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
    pub fn whole(&self, node: u32) -> Option<u128> {
        self.fingerprint(node, Fingerprint::Whole)
    }
    /// Each of many elements that look alike is compared with each of the others, and the text of most stays the same from one time to the next.
    pub fn known_whole(&self, node: u32, known: &mut HashMap<u32, Known, Seeded>) -> Option<u128> {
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

    pub async fn alike(&self, nodes: &[u32], of: Fingerprint) -> Groups {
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
    pub fn neighbors(&self, node: u32) -> Vec<u32> {
        let others = self.references(node).iter();
        let nodes = others.filter_map(|reference| self.source.first(reference.other));
        distinct(nodes.filter(|&node| self.is_unpaired[node as usize]))
    }

    /// The type and the name, or None without a name.
    pub fn type_and_name(&self, node: u32) -> Option<String> {
        let name = self.source.name_of(self.source.object(node))?;
        Some(format!("{}\n{name}", self.source.class(node)))
    }

    /// The hashes of the texts that a partner of the element has too.
    pub fn keys_of(&self, node: u32, keys: Keys) -> Vec<u128> {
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

    pub async fn grouped(&self, nodes: &[u32], keys: Keys) -> Groups {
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
pub enum Keys {
    NameWithoutPurl,
    Name,
    NameAndPurpose,
    NamePurposeAndVersion,
    Purl(fn(&PurlParts) -> String),
    Class,
}
