//! Edits as changes of the library, with the rules of src/model/edit.ts and test/today/edit.ts.

use crate::argument::{Argument, words_of};
use crate::ids::{id_of, references};
use crate::state::with;
use crate::tabs::{Property, Tabs, distinct, items_of};
use spdx3_rs::{Change, Key, LinkKey, Node, NodeId, Object, Text, Value, json_string};
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::fmt::Write;
use std::mem::replace;

/// The ends of a relationship, and the members of a collection: MEMBER_KEYS of test/today/integrity.ts.
const LISTS: [Property; 4] = [
    Property::From,
    Property::To,
    Property::Element,
    Property::RootElement,
];

/// The place in `LISTS` of the first property of a collection. Those before it are the ends of a relationship.
const COLLECTIONS: usize = 2;

/// What the removal of a node removes and changes.
struct Cascade<'a> {
    /// The node, the relationships that have no `from` or no `to` left, and the nodes of `named`.
    removed: BTreeSet<u32>,
    /// The nodes that go because they refer to an id of `gone`, with the properties that do, in the order of test/today/edit.ts.
    named: BTreeMap<u32, Vec<Key>>,
    /// The other relationships and the collections that name an id of `gone`, with the place of the property in `LISTS`, once for each id, sorted.
    changed: Vec<(u32, u32)>,
    /// The ids that no node has any more.
    gone: BTreeSet<Text<'a>>,
    /// How many external identifiers the import maps of `removed` explain.
    imports: usize,
    /// How many references to `gone` the properties of the other nodes have, as `references` of whole.rs gives them, without repeats in a property.
    references_left: usize,
}

/// The operations: the place of its name in OPERATIONS of src/kernel/kernel.ts, the node, the property and the JSON of each.
pub fn change_of(mut operations: Argument) -> Change {
    let mut change = Change::new();
    while !operations.is_empty() {
        let (operation, node, key, text) = (
            operations.word(),
            NodeId::from(operations.word()),
            operations.text(),
            operations.text(),
        );
        match operation {
            0 => change.append(text),
            1 => change.set(node, key, text),
            2 => change.unset(node, key),
            3 => change.rename(node, text),
            4 => change.insert(node, key, text),
            _ => unreachable!("an operation has a place in OPERATIONS"),
        };
    }
    change
}

impl Cascade<'_> {
    /// DeleteImpact of src/model/edit.ts: how many relationships go and change, how many references stay, how many collections lose a member, and how many entries of import maps go.
    fn impact(&self) -> [u32; 5] {
        // The properties of a node come in a row.
        let (mut relationships, mut collections, mut lost) = (Vec::new(), Vec::new(), 0);
        for &(from, list) in &self.changed {
            if (list as usize) < COLLECTIONS {
                relationships.push(from);
            } else {
                collections.push(from);
                lost += 1;
            }
        }
        relationships.dedup();
        collections.dedup();
        [
            self.removed.len() - 1 - self.named.len(),
            relationships.len(),
            self.references_left - lost,
            collections.len(),
            self.imports,
        ]
        .map(|count| count as u32)
    }
}

impl Tabs {
    /// What createElement and addExternalMaps read of the document: the SpdxDocument, and the first CreationInfo with an id, or else the first node with one inside, in document order.
    pub fn frame(&self) -> Vec<u32> {
        let has = |node: u32, key: &str, test: fn(&Value) -> bool| {
            self.node(node).object().get(key).as_ref().is_some_and(test)
        };
        // A relationship can be an SpdxDocument too, as one with the types SpdxDocument and x_Relationship, and is none for the tabs.
        let document = self.nodes_where(|kind| kind.is("SpdxDocument")).next();
        let info = self
            .nodes_where(|kind| kind.is("CreationInfo"))
            // creationInfoValue of src/model/edit.ts takes no CreationInfo whose `type` is a list.
            .filter(|&node| has(node, "type", |kind| matches!(kind, Value::Text(_))))
            .find(|&node| has(node, "@id", |id| matches!(id, Value::Text(_))));
        let info = info.or_else(|| {
            self.nodes_where(|_| true).find(|&node| {
                has(node, "creationInfo", |info| {
                    matches!(info, Value::Object(_))
                })
            })
        });
        let mut found: Vec<u32> = document.into_iter().chain(info).collect();
        found.sort_unstable();
        found.dedup();
        found
    }

    /// Has a node the id, or an object inside a node as its `spdxId`?
    pub fn is_defined(&self, id: &str) -> bool {
        fn has(value: Value, id: &str) -> bool {
            match value {
                Value::Object(object) => {
                    object.text("spdxId").is_some_and(|own| own == id)
                        || object.iter().any(|(_, value)| has(value, id))
                }
                Value::Array(items) => items.iter().any(|item| has(item, id)),
                _ => false,
            }
        }
        self.document.get(id).is_some() || {
            // Looks at all strings of the document.
            let hits = self.document.find(id);
            hits.nodes(&self.document)
                .expect("the document has not changed")
                .any(|node| has(Value::Object(node.object()), id))
        }
    }

    /// planDelete of test/today/edit.ts. If another node has its id too, only the node goes.
    fn cascade(&self, node: u32, with_referrers: bool) -> Cascade<'_> {
        let mut removed = BTreeSet::from([node]);
        let mut named: BTreeMap<u32, Vec<Key>> = BTreeMap::new();
        let mut changed = Vec::new();
        let mut gone: BTreeSet<Text> = BTreeSet::new();
        // The first to come is the first to go on, because what a node goes for depends on it.
        let mut queue = VecDeque::from([node]);
        let lists = LISTS.map(|of| self.key(of));
        // The node and the property of each reference to `gone` that is counted.
        let mut holders: Vec<(u32, Key)> = Vec::new();
        while let Some(node) = queue.pop_front() {
            let node = self.node(node);
            let Some(id) = node.id().filter(|id| id.nodes().nth(1).is_none()) else {
                continue;
            };
            gone.insert(id);
            let (start, first_holder) = (changed.len(), holders.len());
            // Several references of an element come in a row.
            let (mut last, mut own, mut is_walked) = (None, 0, false);
            for link in node.referrers() {
                let from = u32::from(link.from.at());
                if last.replace(from) != Some(from) {
                    (own, is_walked) = (holders.len(), false);
                }
                let list = match link.key {
                    LinkKey::From => 0,
                    LinkKey::To => 1,
                    LinkKey::Property(key) => {
                        let list = lists.iter().position(|&of| of == Some(key));
                        let is_counted = list.is_none_or(|at| at >= COLLECTIONS);
                        if link.is_inside && !replace(&mut is_walked, true) {
                            // `Node::referrers` gives more of those in an object inside of a node.
                            holders.truncate(own);
                            let keys = self.keys_naming(link.from.object(), id);
                            holders.extend(keys.into_iter().map(|key| (from, key)));
                        } else if !is_walked && is_counted && !holders[own..].contains(&(from, key))
                        {
                            holders.push((from, key));
                        }
                        match list {
                            Some(at @ COLLECTIONS..) => at,
                            _ => continue,
                        }
                    }
                    _ => continue,
                };
                let this = (from, list as u32);
                if changed[start..].last() == Some(&this) || removed.contains(&from) {
                    continue;
                }
                // An end is no reference in src/model/ if it stands in a list inside of the list.
                let is_end = || !link.is_inside || self.ids(from, LISTS[list]).contains(&id);
                if list < COLLECTIONS && !self.has_ends_left(link.from.object(), &gone) && is_end()
                {
                    removed.insert(from);
                    queue.push_back(from);
                } else if !link.is_inside {
                    changed.push(this);
                }
            }
            for &(from, key) in &holders[first_holder..] {
                if !with_referrers || lists[COLLECTIONS..].contains(&Some(key)) {
                    continue;
                }
                if removed.insert(from) {
                    named.insert(from, vec![key]);
                    queue.push_back(from);
                } else if let Some(keys) = named.get_mut(&from)
                    && !keys.contains(&key)
                {
                    keys.push(key);
                }
            }
        }
        holders.retain(|(from, _)| !removed.contains(from));
        changed.retain(|(from, _)| !removed.contains(from));
        changed.sort_unstable();
        let imports = removed
            .iter()
            .filter(|&&node| self.kind(node).is("SpdxDocument"))
            .flat_map(|&node| items_of(self.node(node).object().get("import")))
            .filter(|item| matches!(item, Value::Object(_)));
        Cascade {
            imports: imports.count(),
            removed,
            named,
            changed,
            gone,
            references_left: holders.len(),
        }
    }

    /// The change that a `Cascade` is, and the collections that have elements after it and no root element any more.
    fn removal(&self, cascade: Cascade) -> (Change, Vec<u32>) {
        let Cascade {
            removed,
            mut changed,
            gone,
            ..
        } = cascade;
        changed.dedup();
        let (mut change, mut without_root) = (Change::new(), Vec::new());
        let names_any = |items: &[Value]| items.iter().any(|&item| id_of(item).is_some());
        for (from, list) in changed {
            let (object, property) = (self.node(from).object(), LISTS[list as usize]);
            let left = |property| -> Vec<Value> {
                let items = self.items(object, property);
                items.filter(|&item| !is_gone(item, &gone)).collect()
            };
            let rest = left(property);
            if property == Property::RootElement
                && !names_any(&rest)
                && names_any(&left(Property::Element))
            {
                without_root.push(from);
            }
            // One text, because a list can have every element.
            let mut json = String::from("[");
            for (at, item) in rest.into_iter().enumerate() {
                let comma = if at > 0 { "," } else { "" };
                write!(json, "{comma}{item}").expect("a String takes all");
            }
            json.push(']');
            change.set(NodeId::from(from), property.name(), &json);
            // The list no longer has all that the relationship said is complete.
            let completeness = Property::Completeness;
            if property == Property::To
                && self
                    .text(object, completeness)
                    .is_some_and(|it| it == "complete")
            {
                change.set(NodeId::from(from), completeness.name(), "\"incomplete\"");
            }
        }
        for node in removed {
            change.remove(NodeId::from(node));
        }
        (change, without_root)
    }

    /// The type, the name and the properties of each node of `named`, as JSON.
    fn referrers_json<'a>(&self, named: impl Iterator<Item = (&'a u32, &'a Vec<Key>)>) -> String {
        let all: Vec<String> = named
            .map(|(&node, keys)| {
                let name = self.node_label(node).map(|name| name.to_str());
                let (class, name) = (
                    json_string(self.class(self.kind_at(node))),
                    json_string(&name.unwrap_or_default()),
                );
                let keys = keys.iter().filter_map(|&key| self.document.key_name(key));
                let keys: Vec<String> = keys.map(json_string).collect();
                let keys = keys.join(",");
                format!(r#"{{"index":{node},"type":{class},"name":{name},"keys":[{keys}]}}"#)
            })
            .collect();
        format!("[{}]", all.join(","))
    }

    /// rootCandidates of test/today/edit.ts, as JSON.
    fn root_candidates(&self, collection: u32) -> String {
        let ids = distinct(self.ids(collection, Property::Element).into_iter());
        let all: Vec<String> = ids
            .into_iter()
            .filter_map(|id| {
                let node = id.nodes().next().map(|node| u32::from(node.at()));
                if node.is_some_and(|node| self.kind(node).is("SpdxDocument")) {
                    return None;
                }
                let class = node.map_or("", |node| self.class(self.kind_at(node)));
                let name = node.map_or(Some(id), |node| self.node_label(node));
                let name = name.map(|name| name.to_str()).unwrap_or_default();
                let [id, class, name] = [&*id.to_str(), class, &name].map(json_string);
                Some(format!(r#"{{"id":{id},"type":{class},"name":{name}}}"#))
            })
            .collect();
        format!("[{}]", all.join(","))
    }

    /// The properties that name the id, as propertyRefs of src/model/links.ts finds them, without repeats.
    fn keys_naming(&self, object: Object, id: Text) -> Vec<Key> {
        let mut keys = Vec::new();
        references(object, &mut |name, named| {
            if named == id
                && let Some(key) = self.document.key(name)
                && !keys.contains(&key)
            {
                keys.push(key);
            }
        });
        keys
    }

    /// Whether both ends of a relationship have more than ids of `gone`.
    fn has_ends_left(&self, relationship: Object, gone: &BTreeSet<Text>) -> bool {
        [Property::From, Property::To]
            .into_iter()
            .all(|end| match self.value(relationship, end) {
                Some(Value::Array(items)) => items.iter().any(|item| !is_gone(item, gone)),
                value => value.is_some_and(|value| !is_gone(value, gone)),
            })
    }
}

fn is_gone(item: Value, gone: &BTreeSet<Text>) -> bool {
    item.as_text().is_some_and(|id| gone.contains(&id))
}

/// The input is nodes. The answer is the JSON of a list of them. With `is_short` an SpdxDocument has no items in its `element`, which can name every element.
#[unsafe(no_mangle)]
extern "C" fn elements(is_short: u32) {
    with(|state| {
        let nodes = words_of(&state.input);
        let tabs = &state.made().tabs;
        let objects: Vec<String> = nodes
            .into_iter()
            .map(|node| {
                let object = tabs.node(node).object();
                if is_short == 0 || !tabs.kind(node).is("SpdxDocument") {
                    return object.to_string();
                }
                let fields = object.iter().map(|(key, value)| match value {
                    Value::Array(_) if key == "element" => r#""element":[]"#.into(),
                    _ => format!("{}:{value}", json_string(key)),
                });
                format!("{{{}}}", fields.collect::<Vec<_>>().join(","))
            })
            .collect();
        state.answer([], format!("[{}]", objects.join(",")));
    })
}

/// The answer is that of `Tabs::frame`.
#[unsafe(no_mangle)]
extern "C" fn frame() {
    with(|state| {
        let nodes = state.made().tabs.frame();
        state.answer([nodes], []);
    })
}

/// The input is an id. The answer is the nodes that have it.
#[unsafe(no_mangle)]
extern "C" fn nodes_of_id() {
    with(|state| {
        let id = String::from_utf8(std::mem::take(&mut state.input)).expect("JS writes UTF-8");
        let nodes = state.made().tabs.document.all(&id);
        let nodes = nodes.map(|node| node.at().into()).collect();
        state.answer([nodes], []);
    })
}

/// The input is an id. The answer is the nodes with it as an `@id` beside an `spdxId`.
#[unsafe(no_mangle)]
extern "C" fn nodes_beside_id() {
    with(|state| {
        let id = String::from_utf8(std::mem::take(&mut state.input)).expect("JS writes UTF-8");
        let is_beside = |node: &Node| {
            let [spdx_id, at_id] = ["spdxId", "@id"].map(|key| node.object().text(key));
            spdx_id.is_some() && at_id.is_some_and(|text| *text.to_str() == *id)
        };
        let nodes = state.document.nodes().filter(is_beside);
        let nodes = nodes.map(|node| node.at().into()).collect();
        state.answer([nodes], []);
    })
}

/// The input is an id. 1 if it is defined as `Tabs::is_defined` says.
#[unsafe(no_mangle)]
extern "C" fn defined() -> u32 {
    with(|state| {
        let id = String::from_utf8(std::mem::take(&mut state.input)).expect("JS writes UTF-8");
        state.made().tabs.is_defined(&id).into()
    })
}

/// The input is the operations of `change_of`. The answer is the nodes that they were for, or with 1 the reason why they are refused.
#[unsafe(no_mangle)]
extern "C" fn edit() -> u32 {
    with(|state| {
        let change = change_of(Argument(&state.input));
        state.apply(change)
    })
}

/// The answer is that of `Cascade::impact` for the node alone.
#[unsafe(no_mangle)]
extern "C" fn impact(node: u32) {
    with(|state| {
        let impact = state.made().tabs.cascade(node, false).impact();
        state.answer([impact.to_vec()], []);
    })
}

/// What the dialog of a removal says. The answer is `impact`, how many nodes go with those that refer to the node, and deleteReferrers of test/today/edit.ts as `Tabs::referrers_json` gives it.
#[unsafe(no_mangle)]
extern "C" fn removal(node: u32) {
    with(|state| {
        let tabs = &state.made().tabs;
        let [alone, all] = [false, true].map(|with_referrers| tabs.cascade(node, with_referrers));
        let named = all.named.iter();
        let json = tabs.referrers_json(named.filter(|(node, _)| !alone.removed.contains(node)));
        let lists = [alone.impact().to_vec(), vec![all.removed.len() as u32]];
        state.answer(lists, json);
    })
}

/// Removes a node as removeElementCascade of test/today/edit.ts. The answer is the impact, the number of nodes that went because they referred to it, and the collections without a root element, or with 1 the reason why it is refused.
#[unsafe(no_mangle)]
extern "C" fn remove_node(node: u32, with_referrers: u32) -> u32 {
    with(|state| {
        let tabs = &state.made().tabs;
        let cascade = tabs.cascade(node, with_referrers == 1);
        let (impact, named) = (cascade.impact(), cascade.named.len() as u32);
        let (change, without_root) = tabs.removal(cascade);
        let refused = state.apply(change);
        if refused == 0 {
            state.answer([impact.to_vec(), vec![named], without_root], []);
        }
        refused
    })
}

/// The answer is that of `Tabs::root_candidates`.
#[unsafe(no_mangle)]
extern "C" fn root_candidates(node: u32) {
    with(|state| {
        let candidates = state.made().tabs.root_candidates(node);
        state.answer([], candidates);
    })
}
