//! One state of the document: which nodes are in which tab, how relationships join them, and which packages hold which files. Nodes are numbers of `NodeId`, which ascend in the order of the document.

use crate::argument::Argument;
use crate::contents::Contents;
use crate::ids::{id_of, nodes_with, references};
use crate::pairs::{Pairs, seconds};
use crate::seeded::Seeded;
use spdx3_rs::schema::is_subclass;
use spdx3_rs::{Document, Key, LinkKey, Node, NodeId, Object, Target, Text, TextId, Value};
use std::borrow::Cow;
use std::cell::OnceCell;
use std::collections::{HashMap, HashSet};
use std::hash::Hash;

// The places in TAB_IDS of src/model/tabs.ts.
pub const PACKAGES: u8 = 0;
pub const VULNERABILITIES: u8 = 1;
pub const FILES: u8 = 2;
pub const LICENSES: u8 = 3;
pub const RELATIONSHIPS: u8 = 4;
const DOCUMENT: u8 = 5;
pub const OTHER: u8 = 6;
pub const TAB_COUNT: usize = 7;

macro_rules! properties {
    ($($property:ident $name:literal)*) => {
        #[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
        pub enum Property { $($property),* }
        const NAMES: &[&str] = &[$($name),*];
        impl Property {
            pub fn name(self) -> &'static str {
                NAMES[self as usize]
            }
        }
    };
}
properties! {
    Type "type"
    Name "name"
    SpdxId "spdxId"
    AtId "@id"
    Expression "simplelicensing_licenseExpression"
    SnippetFrom "software_snippetFromFile"
    Hashes "verifiedUsing"
    From "from"
    To "to"
    RelationshipType "relationshipType"
    Element "element"
    RootElement "rootElement"
    FileKind "software_fileKind"
    Algorithm "algorithm"
    HashValue "hashValue"
    Version "software_packageVersion"
    Supplier "suppliedBy"
    Originator "originatedBy"
    Download "software_downloadLocation"
    HomePage "software_homePage"
    Copyright "software_copyrightText"
    Attribution "software_attributionText"
    PackageUrl "software_packageUrl"
    Identifiers "externalIdentifier"
    IdentifierType "externalIdentifierType"
    Identifier "identifier"
    Comment "comment"
    Purpose "software_primaryPurpose"
    ContentType "contentType"
    Scope "scope"
    Summary "summary"
    Statement "statement"
    Description "description"
    LicenseText "simplelicensing_licenseText"
    AdditionText "expandedlicensing_additionText"
    Subject "subject"
    CreationInfo "creationInfo"
    CreatedBy "createdBy"
    CreatedUsing "createdUsing"
    Completeness "completeness"
}

/// The relationship types that cells and the contents of packages are made of.
#[derive(Clone, Copy)]
pub enum Fact {
    Contains,
    DeclaredLicense,
    ConcludedLicense,
    Generates,
}
const FACTS: [&str; 4] = [
    "contains",
    "hasDeclaredLicense",
    "hasConcludedLicense",
    "generates",
];

/// The relationships of one type: what they join.
#[derive(Default)]
struct Joined {
    /// Pairs of a node that `from` names and the place of the relationship in `starts`, sorted.
    from: Vec<(u32, u32)>,
    starts: Vec<u32>,
    to: Vec<End>,
}

/// What the cards depend on, without their names and their order.
pub struct CardNeeds {
    /// On how many other cards each package depends, also through its recipe and its Builds, by node.
    pub counts: Vec<u32>,
    /// The card of each node, or NONE. The numbers are not those of `Cards`.
    pub card_of: Vec<u32>,
    /// What the tree has below each place of `card_or_node`, sorted.
    pub steps: Vec<(u32, CardStep)>,
    /// As `Links::files`.
    pub files: Pairs,
    /// The place of a root, the root, and a Build that made it from products.
    pub made: Vec<(u32, u32, u32)>,
    /// Each Build with the products among its inputs. Many roots can come from one Build.
    pub products: Pairs,
}

/// A package, and one that it needs, with the relationship that says so, or one that it contains, with None.
pub type CardStep = (u32, u32, Option<u32>);

/// What a reference names: a node, or an id that no node has.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum End {
    Node(u32),
    Unknown(TextId),
}

pub fn nodes_of(ends: impl IntoIterator<Item = End>) -> impl Iterator<Item = u32> {
    ends.into_iter().filter_map(|end| match end {
        End::Node(node) => Some(node),
        End::Unknown(_) => None,
    })
}

impl From<Target<'_>> for End {
    fn from(target: Target) -> End {
        match target {
            Target::Node(node) => End::Node(node.at().into()),
            Target::Unknown(id) => End::Unknown(id.id()),
            _ => unreachable!("a reference names a node or an id"),
        }
    }
}

/// What all nodes of a class share.
pub struct Kind {
    class: String,
    pub class_text: Option<TextId>,
    pub is_relationship: bool,
    pub is_element: bool,
    pub is_snippet: bool,
    /// Does a node of the kind contain another one?
    pub is_holder: bool,
    pub tab: u8,
}

impl Kind {
    pub fn is(&self, class: &str) -> bool {
        is_subclass(&self.class, class)
    }
}

/// The kind of a node that was removed.
pub const REMOVED: u32 = u32::MAX;

/// The nodes that one step reads.
const STEP: usize = 1 << 17;

pub struct Tabs {
    pub document: Document,
    keys: Vec<Option<Key>>,
    kinds: Vec<Kind>,
    /// The kinds by the string of the type. A list of types is looked up in `kinds`.
    known: HashMap<TextId, u32, Seeded>,
    /// The types in lists of types.
    listed: HashSet<TextId, Seeded>,
    /// Node -> its place in `kinds`.
    kind_of: Vec<u32>,
    /// The place in the document of the next node to read.
    next: usize,
    joined: [Joined; FACTS.len()],
    /// How many `from` and `to` each relationship has, in document order.
    pub end_counts: Vec<[u32; 2]>,
    /// The relationships from what has a vulnerability to it.
    pub vulnerability_links: Vec<u32>,
    pub first_spdx_document: Option<u32>,
    pub counts: [u32; TAB_COUNT],
    /// Values such as a hash can stand in nodes of their own.
    pub has_values_apart: bool,
    pub contents: Contents,
    /// How many users each license has, by node.
    users: OnceCell<Vec<u32>>,
    pub card_needs: OnceCell<CardNeeds>,
    /// The place of each class in the tab Other and the title of its profile, which JS gives.
    arranged: OnceCell<Vec<(u32, String)>>,
}

/// tabOfClass of src/model/tabs.ts.
fn tab_of(class: &str, is_relationship: bool) -> u8 {
    let is = |of| is_subclass(class, of);
    let has_profile = |profile| class.starts_with(profile) && is("Element");
    if is_relationship {
        RELATIONSHIPS
    } else if is("software_Package") {
        if is("dataset_DatasetPackage") {
            OTHER
        } else {
            PACKAGES
        }
    } else if is("software_File") || is("software_Snippet") {
        FILES
    } else if is("security_Vulnerability") {
        VULNERABILITIES
    } else if has_profile("simplelicensing_") || has_profile("expandedlicensing_") {
        LICENSES
    } else {
        OTHER
    }
}

/// Adds what the relationship joins, and gives the numbers of its `from` and `to`.
fn read_relationship(
    node: Node,
    kind: Option<Text>,
    joined: &mut [Joined; FACTS.len()],
) -> [u32; 2] {
    let mut joined = kind
        .and_then(|kind| FACTS.iter().position(|fact| kind == *fact))
        .map(|fact| &mut joined[fact]);
    if let Some(Joined { starts, to, .. }) = &mut joined {
        starts.push(to.len() as u32);
    }
    let (mut sources, mut targets) = (0, 0);
    for link in node.links() {
        match link.key {
            LinkKey::From => {
                sources += 1;
                if let (Some(Joined { from, starts, .. }), End::Node(source)) =
                    (&mut joined, link.to.into())
                {
                    from.push((source, starts.len() as u32 - 1));
                }
            }
            LinkKey::To => {
                targets += 1;
                if let Some(Joined { to, .. }) = &mut joined {
                    to.push(link.to.into());
                }
            }
            _ => {}
        }
    }
    [sources, targets]
}

impl Tabs {
    /// Has read nothing yet.
    pub fn new(document: Document) -> Tabs {
        let keys = NAMES.iter().map(|name| document.key(name)).collect();
        let kind_of = Vec::with_capacity(document.len());
        Tabs {
            document,
            keys,
            kinds: Vec::new(),
            known: HashMap::default(),
            listed: HashSet::default(),
            next: 0,
            kind_of,
            joined: Default::default(),
            end_counts: Vec::new(),
            vulnerability_links: Vec::new(),
            first_spdx_document: None,
            counts: [0; TAB_COUNT],
            has_values_apart: false,
            contents: Contents::default(),
            users: OnceCell::new(),
            card_needs: OnceCell::new(),
            arranged: OnceCell::new(),
        }
    }

    /// Reads the next nodes. False if none was left.
    pub fn read(&mut self) -> bool {
        let Tabs {
            document,
            keys,
            kinds,
            known,
            listed,
            next,
            kind_of,
            joined,
            end_counts,
            vulnerability_links,
            first_spdx_document,
            counts,
            ..
        } = self;
        let nodes = *next..document.len().min(*next + STEP);
        if nodes.is_empty() {
            return false;
        }
        *next = nodes.end;
        let mut last = None;
        for node in nodes.filter_map(|position| document.nth(position)) {
            let object = node.object();
            let one = keys[Property::Type as usize]
                .and_then(|key| object.value(key)?.as_text())
                .map(Text::id);
            if one.is_none()
                && let Some(Value::Array(types)) =
                    keys[Property::Type as usize].and_then(|key| object.value(key))
            {
                listed.extend(types.iter().filter_map(Value::as_text).map(Text::id));
            }
            let known_kind = one.and_then(|id| match last {
                Some((last, kind)) if last == id => Some(kind),
                _ => known.get(&id).copied(),
            });
            let kind_at = known_kind.unwrap_or_else(|| {
                let (class, is_relationship) = (node.class(), node.relationship().is_some());
                let name = class.map_or_else(String::new, |class| class.to_string());
                let at = kinds
                    .iter()
                    .position(|kind| kind.class == name && kind.is_relationship == is_relationship)
                    .unwrap_or(kinds.len());
                if at == kinds.len() {
                    kinds.push(Kind {
                        tab: tab_of(&name, is_relationship),
                        is_element: is_subclass(&name, "Element"),
                        is_snippet: is_subclass(&name, "software_Snippet"),
                        is_holder: false,
                        class: name,
                        class_text: class.map(Text::id),
                        is_relationship,
                    });
                }
                one.map(|id| known.insert(id, at as u32));
                at as u32
            });
            last = one.map(|id| (id, kind_at));
            let number: u32 = node.at().into();
            kind_of.resize(number as usize, REMOVED);
            kind_of.push(kind_at);
            let kind = &kinds[kind_at as usize];
            counts[kind.tab as usize] += if kind.is_relationship {
                let kind = keys[Property::RelationshipType as usize]
                    .and_then(|key| object.value(key)?.as_text());
                if kind.is_some_and(|kind| kind == "hasAssociatedVulnerability") {
                    vulnerability_links.push(number);
                }
                let [from, to] = read_relationship(node, kind, joined);
                end_counts.push([from, to]);
                from.max(1) * to.max(1)
            } else {
                1
            };
            if first_spdx_document.is_none() && !kind.is_relationship && kind.is("SpdxDocument") {
                *first_spdx_document = Some(number);
                counts[DOCUMENT as usize] += 1;
                counts[kind.tab as usize] -= 1;
            }
        }
        true
    }

    /// Reads what is left. `Tabs::finished` calls it.
    pub fn read_all(&mut self) {
        while self.read() {}
        for Joined { from, starts, to } in &mut self.joined {
            from.sort_unstable();
            from.dedup();
            starts.push(to.len() as u32);
        }
        for &(node, _) in &self.joined[Fact::Contains as usize].from {
            self.kinds[self.kind_of[node as usize] as usize].is_holder = true;
        }
        self.has_values_apart = self
            .kinds
            .iter()
            .any(|kind| !kind.is_element && kind.class != "CreationInfo");
    }

    /// The ends of the names of the classes and then of the types in lists, the number of nodes of each kind, and the names.
    pub fn classes(&self) -> ([Vec<u32>; 2], String) {
        let mut counts = vec![0; self.kinds.len()];
        self.kind_of
            .iter()
            .filter(|&&kind| kind != REMOVED)
            .for_each(|&kind| counts[kind as usize] += 1);
        let classes = self.kinds.iter().map(|kind| Cow::from(&kind.class));
        let listed = self
            .listed
            .iter()
            .filter_map(|&text| self.document.text(text).map(Text::to_str));
        let mut names = String::new();
        let ends = join(&mut names, classes.chain(listed));
        ([ends, counts], names)
    }
    /// Takes the order and the title of each class. Only the first call counts.
    pub fn arrange(&self, argument: &mut Argument) {
        self.arranged.get_or_init(|| {
            let classes = self.kinds.iter();
            classes
                .map(|_| (argument.word(), argument.text().into()))
                .collect()
        });
    }

    pub fn node(&self, node: u32) -> Node<'_> {
        self.document
            .node(NodeId::from(node))
            .expect("a row is of a node that is there")
    }
    /// Not for one of `Links::external`.
    pub fn has_node(&self, node: u32) -> bool {
        (node as usize) < self.node_end()
    }
    pub fn kind(&self, node: u32) -> &Kind {
        &self.kinds[self.kind_of[node as usize] as usize]
    }
    pub fn kind_at(&self, node: u32) -> u32 {
        self.kind_of[node as usize]
    }
    pub fn class(&self, kind: u32) -> &str {
        &self.kinds[kind as usize].class
    }
    /// 0 before JS gave the order.
    pub fn order(&self, kind: u32) -> u32 {
        self.arranged
            .get()
            .map_or(0, |classes| classes[kind as usize].0)
    }
    /// Empty before JS gave the title.
    pub fn title(&self, kind: u32) -> &str {
        self.arranged
            .get()
            .map_or("", |classes| &classes[kind as usize].1)
    }
    pub fn kinds(&self) -> &[Kind] {
        &self.kinds
    }
    /// One more than the highest number of a node.
    pub fn node_end(&self) -> usize {
        self.kind_of.len()
    }
    pub fn nodes_where(&self, test: impl Fn(&Kind) -> bool) -> impl Iterator<Item = u32> {
        let passes: Vec<bool> = self.kinds.iter().map(test).collect();
        (0..)
            .zip(&self.kind_of)
            .filter(move |&(_, &kind)| kind != REMOVED && passes[kind as usize])
            .map(|(node, _)| node)
    }

    pub fn key(&self, property: Property) -> Option<Key> {
        self.keys[property as usize]
    }

    /// False only if no object of the document has the property.
    pub fn has(&self, property: Property) -> bool {
        self.keys[property as usize].is_some()
    }
    pub fn value<'a>(&self, object: Object<'a>, property: Property) -> Option<Value<'a>> {
        object.value(self.keys[property as usize]?)
    }
    /// The value of a property that is a string and not empty.
    pub fn text<'a>(&self, object: Object<'a>, property: Property) -> Option<Text<'a>> {
        self.string(object, property).filter(|text| *text != "")
    }
    pub fn string<'a>(&self, object: Object<'a>, property: Property) -> Option<Text<'a>> {
        self.value(object, property)?.as_text()
    }
    pub fn items<'a>(
        &self,
        object: Object<'a>,
        property: Property,
    ) -> std::vec::IntoIter<Value<'a>> {
        items_of(self.value(object, property))
    }

    /// refIds of src/model/document.ts: the ids that a property names.
    pub fn ids(&self, node: u32, property: Property) -> Vec<Text<'_>> {
        let items = self.items(self.node(node).object(), property);
        items.filter_map(id_of).collect()
    }
    /// The first node with each id that a property names, but not what an object inside the node names.
    pub fn first_named(&self, node: u32, property: Property) -> impl Iterator<Item = u32> {
        let ids = self.ids(node, property).into_iter();
        ids.filter_map(|id| id.nodes().next().map(|node| node.at().into()))
    }
    /// The nodes that a property names, with repeats.
    pub fn named(&self, node: u32, property: Property) -> Vec<u32> {
        let ids = self.ids(node, property);
        ids.into_iter().flat_map(nodes_with).collect()
    }

    /// What the values of a property for references name, in their order, also in objects inside the node.
    pub fn references_of(&self, node: Node, key: Option<Key>) -> Vec<End> {
        match key {
            Some(key) => node
                .links()
                .filter(|link| link.key == LinkKey::Property(key))
                .map(|link| link.to.into())
                .collect(),
            None => Vec::new(),
        }
    }
    /// What the relationships of one type join to the node, with repeats.
    pub fn joined(&self, node: u32, fact: Fact) -> impl Iterator<Item = End> {
        let Joined { from, starts, to } = &self.joined[fact as usize];
        seconds(from, node)
            .flat_map(|place| {
                &to[starts[place as usize] as usize..starts[place as usize + 1] as usize]
            })
            .copied()
    }

    /// The first node with the id of the node, which gets the references to it.
    pub fn first(&self, node: Node) -> u32 {
        let named = node.id().and_then(|id| id.nodes().next());
        named.unwrap_or(node).at().into()
    }

    /// The number of elements that use a license.
    pub fn user_count(&self, license: u32) -> u32 {
        self.users()[license as usize]
    }

    pub fn users(&self) -> &[u32] {
        self.users.get_or_init(|| self.count_users())
    }

    /// As licenseUsers of test/today/table-index.ts.
    fn count_users(&self) -> Vec<u32> {
        let mut counts = vec![0; self.node_end()];
        let mut pairs: HashSet<(u32, End), Seeded> = HashSet::default();
        // Only those of a relationship are references, and they have keys of their own.
        let ends = [Property::From, Property::To]
            .map(|end| self.keys[end as usize].map(LinkKey::Property));
        let licenses = self.nodes_where(|kind| kind.tab == LICENSES);
        let asked = licenses.map(|license| self.first(self.node(license)).into());
        let mut walked = None;
        for link in self.document.links_to(asked) {
            let (named, node) = (End::from(link.to), link.from);
            let End::Node(license) = named else { continue };
            let (licenses, using) = match (link.key, node.relationship()) {
                (key, _) if ends.contains(&Some(key)) => continue,
                (LinkKey::Property(_), _) => {
                    let mut ids = Vec::new();
                    if !link.is_inside {
                        ids.extend(self.node(license).id());
                    } else if walked.replace(node.at()) != Some(node.at()) {
                        // `Document::links_to` gives more of those in an object inside of a node.
                        references(node.object(), &mut |_, id| ids.push(id));
                    }
                    // Several licenses can have the id that a property names.
                    let licenses = ids.into_iter().flat_map(nodes_with).collect();
                    (licenses, vec![End::Node(self.first(node))])
                }
                (LinkKey::To, Some(relationship)) => {
                    (vec![license], relationship.from().map(End::from).collect())
                }
                _ => continue,
            };
            for license in licenses {
                let own = End::Node(self.first(self.node(license)));
                for &user in using.iter().filter(|&&user| user != own) {
                    counts[license as usize] += pairs.insert((license, user)) as u32;
                }
            }
        }
        counts
    }

    /// The string of displayName of src/model/tabs.ts.
    pub fn label(&self, node: u32) -> Option<Text<'_>> {
        self.text(self.node(node).object(), Property::Expression)
            .or_else(|| self.node_label(node))
    }

    /// The string of nodeLabel of src/model/tabs.ts.
    pub fn node_label(&self, node: u32) -> Option<Text<'_>> {
        self.text(self.node(node).object(), Property::Name)
            .or_else(|| self.node(node).id())
            .or_else(|| self.document.text(self.kind(node).class_text?))
    }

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

    pub fn strings<'a>(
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

    pub fn identifiers<'a>(&'a self, object: Object<'a>, types: &[&str]) -> Vec<Text<'a>> {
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

    /// The string of nodeLabel, or an empty one.
    pub fn name_of(&self, node: u32) -> String {
        self.node_label(node)
            .map_or(String::new(), |label| label.to_string())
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

/// The items of a value that can be a list, or the value.
pub fn items_of(value: Option<Value<'_>>) -> std::vec::IntoIter<Value<'_>> {
    // A list and not a chain of iterators: 7.8 kB less in the module.
    let items: Vec<Value> = match value {
        Some(Value::Array(list)) => list.iter().collect(),
        one => one.into_iter().collect(),
    };
    items.into_iter()
}

/// The items without repeats, in the order of their first places.
pub fn distinct<T: Copy + Eq + Hash>(items: impl Iterator<Item = T>) -> Vec<T> {
    let mut found: Vec<T> = items.collect();
    // To compare a few items takes less time than to hash them.
    if found.len() < 16 {
        let mut kept = 0;
        for at in 0..found.len() {
            if !found[..kept].contains(&found[at]) {
                found[kept] = found[at];
                kept += 1;
            }
        }
        found.truncate(kept);
    } else {
        let mut seen: HashSet<T, Seeded> = HashSet::default();
        found.retain(|&item| seen.insert(item));
    }
    found
}

/// Puts texts into one. Their ends count UTF-16 units, by which JS cuts them.
pub fn join(all: &mut String, texts: impl Iterator<Item = impl AsRef<str>>) -> Vec<u32> {
    let mut end = 0;
    let ends = texts.map(|text| {
        let text = text.as_ref();
        all.push_str(text);
        end += match text.is_ascii() {
            true => text.len(),
            false => text.encode_utf16().count(),
        };
        end as u32
    });
    ends.collect()
}
