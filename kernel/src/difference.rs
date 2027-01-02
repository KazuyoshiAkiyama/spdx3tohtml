//! What changed from the older document to the one that is shown, with the rules of test/today/diff.ts. The findings about vulnerabilities are compared in TypeScript, which gives the changes of their statuses back.

use crate::groups::Groups;
use crate::ids::reference_of;
use crate::json_text::{members, utf16_order, write_json};
use crate::matching::{Basis, Matching};
use crate::pace::Pace;
use crate::seeded::Seeded;
use crate::side::{Edge, MAX_NESTING, Side};
use crate::source::{NOT_COMPARED, Source};
use crate::tabs::{Property, Tabs, items_of};
use spdx3_rs::{Object, Text, TextId, Value, json_string};
use std::collections::{HashMap, HashSet};
use std::pin::Pin;
use std::rc::Rc;

/// A comparison that goes on with each poll.
pub type Comparing = Pin<Box<dyn Future<Output = Difference>>>;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Added,
    Removed,
    Changed,
    Same,
}

#[derive(Clone, Copy)]
pub struct Change {
    pub kind: Kind,
    /// How the two elements were matched. None of a relationship.
    pub basis: Option<Basis>,
}

impl Change {
    pub fn new(kind: Kind) -> Change {
        Change { kind, basis: None }
    }
    /// The place of the kind, and 4 times the place of the basis after null.
    pub fn code(self) -> u32 {
        self.kind as u32 + 4 * self.basis.map_or(0, |basis| basis as u32 + 1)
    }
    pub fn from_code(code: u32) -> Change {
        const BASES: [Option<Basis>; 6] = [
            None,
            Some(Basis::SpdxId),
            Some(Basis::PackageUrl),
            Some(Basis::Name),
            Some(Basis::Content),
            Some(Basis::Root),
        ];
        let kinds = [Kind::Added, Kind::Removed, Kind::Changed, Kind::Same];
        Change {
            kind: kinds[code as usize % 4],
            basis: BASES[code as usize / 4],
        }
    }
}

/// `Detail` of src/model/diff.ts.
#[derive(Clone)]
pub enum Detail {
    Property {
        key: String,
        before: Vec<String>,
        after: Vec<String>,
    },
    /// The document of the relationship is the shown one if it was added, and else the older one.
    Relationship {
        is_added: bool,
        node: u32,
        to: Option<TextId>,
    },
    /// An empty status is null.
    Status {
        vulnerability: String,
        before: String,
        after: String,
    },
}

/// The change of one row of a relationship.
pub struct RowChange {
    pub node: u32,
    /// The places of its ends, as `Row::at` of columns.rs.
    pub at: [u32; 2],
    pub change: Change,
}

/// The changes on one side. The older document has only what was removed.
#[derive(Default)]
pub struct Changes {
    /// By node.
    pub elements: Vec<Option<Change>>,
    /// In the order of the nodes and then of the ends.
    pub rows: Vec<RowChange>,
    /// By number. TypeScript compares them.
    pub findings: Vec<Option<Change>>,
}

pub struct Difference {
    pub matching: Matching,
    pub before: Changes,
    pub after: Changes,
    /// Of the changed elements of the shown document.
    pub elements: HashMap<u32, Vec<Detail>, Seeded>,
    /// Of its changed relationships, by the node and the places of the ends.
    rows: HashMap<(u32, [u32; 2]), Vec<Detail>, Seeded>,
}

/// Gives each old item the first new one that is left with the same hash. The answer is the old and the new ones without a partner.
async fn pair_off(
    pace: &Pace,
    olds: &[(u128, u32)],
    news: &[(u128, u32)],
    mut paired: impl FnMut(u32, u32),
) -> [Vec<u32>; 2] {
    let mut waiting = Groups::default();
    for &(key, item) in news {
        pace.rest().await;
        waiting.add(key, item);
    }
    let mut gone = Vec::new();
    for &(key, old) in olds {
        pace.rest().await;
        match waiting.take(key) {
            Some(new) => paired(old, new),
            None => gone.push(old),
        }
    }
    [gone, waiting.into_left().collect()]
}

const EDGE_ENDS: [&str; 3] = ["from", "to", "relationshipType"];

/// The hashes of edges, with the properties of their relationships if `is_whole`.
async fn edge_hashes(
    side: &Side,
    edges: impl Iterator<Item = u32>,
    is_whole: bool,
) -> Vec<(u128, u32)> {
    let mut hashes = Vec::new();
    // The edges of a relationship follow each other.
    let (mut last, mut properties) = (None, String::new());
    let mut text = String::new();
    for at in edges {
        side.pace.rest().await;
        let Edge { node, from, to, .. } = side.edges[at as usize];
        let object = side.source.object(node);
        text.clear();
        text.extend(side.source.edge_type(object).map(Text::to_str));
        text.push('\n');
        side.write_end(&mut text, from);
        text.push('\n');
        side.write_end(&mut text, to);
        if is_whole {
            if last.replace(node) != Some(node) {
                properties.clear();
                side.write_properties(&mut properties, object, &EDGE_ENDS);
            }
            text.push('\n');
            text.push_str(&properties);
        }
        hashes.push((side.hash(&text), at));
    }
    hashes
}

/// byInterest of test/today/diff.ts.
fn interest(key: &str) -> usize {
    let first = ["software_packageVersion", "name"];
    first
        .iter()
        .position(|&other| other == key)
        .unwrap_or(first.len())
}

async fn property_details(
    Matching { old, now, .. }: &Matching,
    was: Object<'_>,
    is: Object<'_>,
    skip: &[&str],
) -> Vec<Detail> {
    let mut keys: Vec<&str> = was.iter().chain(is.iter()).map(|(key, _)| key).collect();
    keys.retain(|key| !NOT_COMPARED.contains(key) && !skip.contains(key));
    keys.sort_unstable_by(|a, b| {
        let by_interest = interest(a).cmp(&interest(b));
        by_interest.then_with(|| utf16_order(a, b))
    });
    keys.dedup();
    let mut details = Vec::new();
    for key in keys {
        let sides = [(old, was), (now, is)];
        let items = sides.map(|(_, object)| items_of(object.get(key)).collect::<Vec<_>>());
        let mut hashes = [Vec::new(), Vec::new()];
        for (at, (side, _)) in sides.into_iter().enumerate() {
            for (item, &value) in (0..).zip(&items[at]) {
                side.pace.rest().await;
                hashes[at].push((side.canonical_hash(value), item));
            }
        }
        let left = pair_off(&old.pace, &hashes[0], &hashes[1], |_, _| {}).await;
        if left.iter().all(Vec::is_empty) {
            continue;
        }
        let texts = |write: fn(&Source, &mut String, Value)| {
            [0, 1].map(|at| {
                let texts = left[at].iter().map(|&item| {
                    let mut text = String::new();
                    write(&sides[at].0.source, &mut text, items[at][item as usize]);
                    text
                });
                texts.collect::<Vec<_>>()
            })
        };
        let mut shown = texts(|source, out, value| source.write_shown(out, value, 0));
        if shown[0].join("\n") == shown[1].join("\n") {
            shown = texts(|_, out, value| match reference_of(value) {
                Some(id) => out.push_str(&id.to_str()),
                None => write_json(out, value),
            });
        }
        let [before, after] = shown;
        details.push(Detail::Property {
            key: key.into(),
            before,
            after,
        });
    }
    details
}

impl Source {
    fn edge_type<'a>(&self, relationship: Object<'a>) -> Option<Text<'a>> {
        self.tabs.string(relationship, Property::RelationshipType)
    }

    /// The name of the first element with an id, or else the id.
    fn label(&self, id: Text) -> String {
        let node = id.nodes().next();
        let name = node.and_then(|node| self.name_of(node.object()));
        name.unwrap_or(id).to_string()
    }

    /// Appends a value as the details show it. `nesting` counts the nodes around it.
    fn write_shown(&self, out: &mut String, value: Value, nesting: usize) {
        if let Some(id) = reference_of(value) {
            let node = self.value_node(id).filter(|_| nesting < MAX_NESTING);
            return match node {
                Some(node) => {
                    self.write_shown(out, Value::Object(self.object(node)), nesting + 1);
                }
                None => out.push_str(&self.label(id)),
            };
        }
        let Value::Object(object) = value else {
            return write_json(out, value);
        };
        let shown = members(object).into_iter();
        let shown = shown.filter(|(key, _)| *key != "type" && !NOT_COMPARED.contains(key));
        for (at, (_, value)) in shown.enumerate() {
            out.push_str(if at > 0 { " " } else { "" });
            for (at, item) in items_of(Some(value)).enumerate() {
                out.push_str(if at > 0 { ", " } else { "" });
                self.write_shown(out, item, nesting);
            }
        }
    }
}

/// The changes of the edges of a side with those of the repeated ones.
fn row_changes(side: &Side, changes: &[Option<Change>]) -> Vec<RowChange> {
    let own = side.edges.iter().map(|edge| (edge.node, edge.at));
    let own = own.zip(changes);
    let repeated = side.repeated.iter().map(|&(first, at)| {
        let first = first as usize;
        ((side.edges[first].node, at), &changes[first])
    });
    let rows = own.chain(repeated).filter_map(|((node, at), change)| {
        let change = (*change)?;
        Some(RowChange { node, at, change })
    });
    let mut rows: Vec<RowChange> = rows.collect();
    rows.sort_by_key(|row| (row.node, row.at));
    rows
}

type ByRow<T> = HashMap<(u32, [u32; 2]), T, Seeded>;

impl Difference {
    pub async fn new(
        older: Rc<Tabs>,
        shown: Rc<Tabs>,
        value_classes: Rc<HashSet<String, Seeded>>,
    ) -> Difference {
        let matching = Matching::new(older, shown, value_classes).await;
        let mut found = Difference {
            before: Changes::default(),
            after: Changes::default(),
            elements: HashMap::default(),
            rows: HashMap::default(),
            matching,
        };
        let notes = found.compare_edges().await;
        found.compare_elements(notes).await;
        for side in [&mut found.matching.old, &mut found.matching.now] {
            side.edges = Vec::new();
            side.repeated = Vec::new();
        }
        found
    }

    /// Gives the relationships that elements lost or got, each with the node of the element in the shown document, in the order of the details.
    async fn compare_edges(&mut self) -> Vec<(u32, Detail)> {
        let matching = &self.matching;
        let Matching { old, now, .. } = matching;
        let sides = [old, now];
        let mut changes = sides.map(|side| vec![None; side.edges.len()]);
        let whole = [
            edge_hashes(old, 0..old.edges.len() as u32, true).await,
            edge_hashes(now, 0..now.edges.len() as u32, true).await,
        ];
        let [old_rest, new_rest] = pair_off(&old.pace, &whole[0], &whole[1], |_, new| {
            changes[1][new as usize] = Some(Change::new(Kind::Same));
        })
        .await;
        let old_rest = edge_hashes(old, old_rest.into_iter(), false).await;
        let new_rest = edge_hashes(now, new_rest.into_iter(), false).await;
        let mut pairs = Vec::new();
        let left = pair_off(&old.pace, &old_rest, &new_rest, |old, new| {
            pairs.push((old, new));
        })
        .await;
        let mut details: ByRow<Vec<Detail>> = HashMap::default();
        for (was, is) in pairs {
            let [was, edge] = [&old.edges[was as usize], &now.edges[is as usize]];
            let objects = (old.source.object(was.node), now.source.object(edge.node));
            let found = property_details(matching, objects.0, objects.1, &EDGE_ENDS).await;
            details.insert((edge.node, edge.at), found);
            changes[1][is as usize] = Some(Change::new(Kind::Changed));
        }
        let repeated = now.repeated.iter().filter_map(|&(first, at)| {
            let first = &now.edges[first as usize];
            let texts = details.get(&(first.node, first.at))?;
            Some(((first.node, at), texts.clone()))
        });
        let repeated: Vec<_> = repeated.collect();
        details.extend(repeated);

        let mut notes = Vec::new();
        for (at, kind) in [(0, Kind::Removed), (1, Kind::Added)] {
            if left[at].is_empty() {
                continue;
            }
            let side = sides[at];
            let mut others: HashSet<u128, Seeded> = HashSet::default();
            for &(hash, _) in &whole[1 - at] {
                side.pace.rest().await;
                others.insert(hash);
            }
            for &edge_at in &left[at] {
                side.pace.rest().await;
                changes[at][edge_at as usize] = Some(Change::new(kind));
                let edge = &side.edges[edge_at as usize];
                let tabs = &side.source.tabs;
                let is_assessment = tabs
                    .kind(edge.node)
                    .is("security_VulnAssessmentRelationship");
                if is_assessment || others.contains(&whole[at][edge_at as usize].0) {
                    continue;
                }
                let owner = side.source.first(edge.from);
                let owner = match kind {
                    Kind::Removed => owner.and_then(|node| matching.partners[node as usize]),
                    _ => owner,
                };
                if let Some(owner) = owner {
                    let note = Detail::Relationship {
                        is_added: kind == Kind::Added,
                        node: edge.node,
                        to: edge.to,
                    };
                    notes.push((owner, note));
                }
            }
        }
        let [before, after] = [0, 1].map(|at| row_changes(sides[at], &changes[at]));
        (self.before.rows, self.after.rows) = (before, after);
        self.rows = details;
        notes
    }

    async fn compare_elements(&mut self, notes: Vec<(u32, Detail)>) {
        let matching = &self.matching;
        let Matching { old, now, .. } = matching;
        for (owner, note) in notes {
            if matching.bases[owner as usize].is_some() {
                self.elements.entry(owner).or_default().push(note);
            }
        }
        let unpaired = |side: &Side, kind| {
            let nodes = side.is_unpaired.iter();
            nodes
                .map(|is_unpaired| is_unpaired.then_some(Change::new(kind)))
                .collect()
        };
        self.before.elements = unpaired(old, Kind::Removed);
        self.after.elements = unpaired(now, Kind::Added);
        let pairs = (0..).zip(&matching.partners);
        for (was, is) in pairs.filter_map(|(was, is)| Some((was, (*is)?))) {
            old.pace.rest().await;
            let basis = matching.bases[is as usize];
            let is_collection = now.source.tabs.kind(is).is("ElementCollection");
            let skip: &[&str] = match (is_collection, basis) {
                (false, _) => &[],
                (true, Some(Basis::Root)) => &["element", "name"],
                (true, _) => &["element"],
            };
            let objects = (old.source.object(was), now.source.object(is));
            let mut details = property_details(matching, objects.0, objects.1, skip).await;
            if !details.is_empty() {
                let known = self.elements.entry(is).or_default();
                details.append(known);
                *known = details;
            }
            let kind = match self.elements.contains_key(&is) {
                true => Kind::Changed,
                false => Kind::Same,
            };
            self.after.elements[is as usize] = Some(Change { kind, basis });
        }
    }

    /// The details of a changed element, or of a changed row of a relationship with the places of its ends.
    pub fn details(&self, node: u32, at: Option<[u32; 2]>) -> &[Detail] {
        let found = match at {
            Some(at) => self.rows.get(&(node, at)),
            None => self.elements.get(&node),
        };
        found.map_or(&[], Vec::as_slice)
    }

    /// The type of a relationship, and the name of what it leads to.
    pub fn relationship(&self, is_added: bool, node: u32, to: Option<TextId>) -> (String, String) {
        let Matching { old, now, .. } = &self.matching;
        let source = if is_added { &now.source } else { &old.source };
        let kind = source.edge_type(source.object(node));
        let target = match source.text(to) {
            Some(id) => source.label(id),
            None => {
                let named = source.first(None).map(|node| source.object(node));
                let name = named.and_then(|object| source.name_of(object));
                name.map_or_else(String::new, |name| name.to_string())
            }
        };
        (
            kind.map_or_else(String::new, |kind| kind.to_string()),
            target,
        )
    }

    /// The JSON of a detail as src/model/diff.ts has it.
    pub fn json(&self, detail: &Detail) -> String {
        let status = |status: &str| match status {
            "" => "null".into(),
            status => json_string(status),
        };
        let list = |texts: &[String]| {
            let texts: Vec<_> = texts.iter().map(|text| json_string(text)).collect();
            texts.join(",")
        };
        match detail {
            Detail::Property { key, before, after } => format!(
                r#"{{"kind":"property","key":{},"before":[{}],"after":[{}]}}"#,
                json_string(key),
                list(before),
                list(after),
            ),
            &Detail::Relationship { is_added, node, to } => {
                let (kind, target) = self.relationship(is_added, node, to);
                format!(
                    r#"{{"kind":"relationship","change":"{}","type":{},"target":{}}}"#,
                    if is_added { "added" } else { "removed" },
                    json_string(&kind),
                    json_string(&target),
                )
            }
            Detail::Status {
                vulnerability,
                before,
                after,
            } => format!(
                r#"{{"kind":"vex","vulnerability":{},"before":{},"after":{}}}"#,
                json_string(vulnerability),
                status(before),
                status(after),
            ),
        }
    }
}
