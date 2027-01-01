//! What the package view asks about the cards, answered in JSON.

use crate::card_tree::{Card, label};
use crate::cards::{Cards, INSTALLED, Member, SECTIONS};
use crate::ids::referrers;
use crate::links::DEPENDENCIES;
use crate::packages::Seen;
use crate::pairs::NONE;
use crate::pairs::joined_to;
use crate::spelling::Spellings;
use crate::tabs::nodes_of;
use crate::tabs::{End, Property, Tabs};
use spdx3_rs::{LinkKey, json_string};
use std::collections::{BTreeMap, BTreeSet};

pub struct Step {
    pub place: u32,
    /// The index of the step that led here.
    pub before: usize,
}

impl Cards {
    fn members_of(&self, card: u32) -> &[Member] {
        let start = self.members.partition_point(|member| member.card < card);
        let end = self.members.partition_point(|member| member.card <= card);
        &self.members[start..end]
    }

    /// The JSON of a `CardList`. `more` gives the other members of an item.
    pub fn list(
        &self,
        tabs: &Tabs,
        cards: &[u32],
        [from, count]: [usize; 2],
        more: &dyn Fn(u32) -> String,
    ) -> String {
        let items = cards.iter().skip(from).take(count).map(|&card| {
            let Card { node, name } = &self.cards[card as usize];
            let [version, purpose] = [Property::Version, Property::Purpose].map(|property| {
                let text = tabs.text(tabs.node(*node).object(), property);
                text.map_or(String::new(), |text| text.to_string())
            });
            let [name, version, purpose] = [name, &version, &purpose].map(|text| json_string(text));
            let members = self.members_of(card);
            let sections = (0..).zip(SECTIONS).map(|(section, name)| {
                let count = members.iter().filter(|member| member.section == section).count();
                format!(r#""{name}":{count}"#)
            });
            let sections = sections.collect::<Vec<_>>().join(",");
            let children = joined_to(&self.tree.children, card).len();
            let is_inferred = members.iter().any(|member| member.is_inferred);
            let more = more(card);
            format!(r#"{{"card":{card},"node":{node},"name":{name},"version":{version},"purpose":{purpose},"sections":{{{sections}}},"children":{children},"isInferred":{is_inferred}{more}}}"#)
        });
        let items = items.collect::<Vec<_>>().join(",");
        format!(r#"{{"items":[{items}],"total":{}}}"#, cards.len())
    }

    /// The name of the first package outside the card that contains one of the card.
    pub fn holder(&self, tabs: &Tabs, card: u32) -> String {
        let installed = self.members_of(card).iter();
        let holder = installed
            .filter(|member| member.section == INSTALLED)
            .flat_map(|member| joined_to(&self.holders, member.node))
            .find(|&holder| self.card_of[holder as usize] != card);
        holder.map_or("null".into(), |holder| json_string(&label(tabs, holder)))
    }

    /// The cards whose name or whose joined elements hold a text in lower case.
    pub fn search(&self, tabs: &Tabs, text: &str) -> Vec<u32> {
        let spellings = Spellings::new(text);
        let holds = |name: &str| spellings.are_in(name);
        // A member that has a card of its own is not joined.
        let is_joined =
            |member: &Member| [NONE, member.card].contains(&self.card_of[member.node as usize]);
        let cards = self.members.chunk_by(|a, b| a.card == b.card);
        let found = cards.filter(|members| {
            holds(&self.cards[members[0].card as usize].name)
                || members
                    .iter()
                    .any(|member| is_joined(member) && holds(&label(tabs, member.node)))
        });
        found.map(|members| members[0].card).collect()
    }

    pub fn card_with(&self, tabs: &Tabs, node: u32) -> Option<u32> {
        let node = tabs.first(tabs.document.node(node.into())?);
        match self.card_of[node as usize] {
            NONE => {
                let member = self.members.iter().find(|member| member.node == node);
                member.map(|member| member.card)
            }
            card => Some(card),
        }
    }

    pub fn nearest_first_until(&self, start: u32, is_end: &dyn Fn(u32) -> bool) -> Vec<Step> {
        let mut seen = vec![false; self.down.len()];
        seen[start as usize] = true;
        let first = Step {
            place: start,
            before: 0,
        };
        let (mut found, mut at) = (vec![first], 0);
        while let Some(&Step { place, .. }) = found.get(at)
            && !is_end(place)
        {
            for &place in &self.down[place as usize] {
                if !std::mem::replace(&mut seen[place as usize], true) {
                    found.push(Step { place, before: at });
                }
            }
            at += 1;
        }
        found
    }

    pub fn path_to(&self, card: u32) -> Vec<u32> {
        let mut path = vec![card];
        let mut last = card;
        while let Some(&above) = self.tree.above.get(last as usize)
            && above != NONE
            && above != last
        {
            path.push(above);
            last = above;
        }
        path.reverse();
        path
    }

    /// The JSON of the `Tie`s of a card: those that it depends on with `LinkKey::From`, or those that depend on it with `LinkKey::To`. Those that only one split package causes come last.
    pub fn ties(&self, tabs: &Tabs, card: u32, own_end: LinkKey) -> String {
        // The other cards, each with the types and the scopes of the relationships.
        let mut found: BTreeMap<u32, BTreeSet<[String; 2]>> = BTreeMap::new();
        // One relationship can name many packages of the card.
        let mut seen = BTreeSet::new();
        let members = self.members_of(card).iter();
        for member in members.filter(|member| self.card_of[member.node as usize] == card) {
            let links = referrers(tabs.node(member.node)).filter(|link| link.key == own_end);
            for node in links.map(|link| link.from) {
                if !seen.insert(u32::from(node.at())) {
                    continue;
                }
                let [kind, scope] = [Property::RelationshipType, Property::Scope].map(|property| {
                    let text = tabs.text(node.object(), property);
                    text.map_or(String::new(), |text| text.to_string())
                });
                if !DEPENDENCIES.contains(&&*kind) {
                    continue;
                }
                let ends = node.relationship().expect("it has ends");
                let ends: [Vec<End>; 2] = [
                    ends.from().map(End::from).collect(),
                    ends.to().map(End::from).collect(),
                ];
                let [near, far] = match own_end {
                    LinkKey::From => [&ends[0], &ends[1]],
                    _ => [&ends[1], &ends[0]],
                };
                let mut near = nodes_of(near.iter().copied());
                if !near.any(|own| self.card_of[own as usize] == card) {
                    continue;
                }
                for other in nodes_of(far.iter().copied()) {
                    let other = self.card_of[other as usize];
                    if other != NONE && other != card {
                        let ties = found.entry(other).or_default();
                        ties.insert([kind.clone(), scope.clone()]);
                    }
                }
            }
        }
        let ties = found.into_iter().map(|(other, kinds)| {
            let via = match own_end {
                LinkKey::From => self.tree.via(card, other),
                _ => self.tree.via(other, card),
            };
            (via, other, kinds)
        });
        let mut ties: Vec<_> = ties.collect();
        ties.sort_by_key(|&(via, other, _)| (via.is_some(), other));
        let ties = ties.into_iter().map(|(via, other, kinds)| {
            let Card { node, name } = &self.cards[other as usize];
            let version = tabs.text(tabs.node(*node).object(), Property::Version);
            let version = version.map_or(String::new(), |version| version.to_string());
            let [name, version] = [name, &version].map(|text| json_string(text));
            let via = via.map_or("null".into(), |via| json_string(&label(tabs, via)));
            let kinds = kinds.iter().map(|kind| {
                let [kind, scope] = kind.each_ref().map(|text| json_string(text));
                format!(r#"{{"type":{kind},"scope":{scope}}}"#)
            });
            let kinds = kinds.collect::<Vec<_>>().join(",");
            format!(r#"{{"node":{node},"name":{name},"version":{version},"via":{via},"kinds":[{kinds}]}}"#)
        });
        format!("[{}]", ties.collect::<Vec<_>>().join(","))
    }

    pub fn sections(&self, tabs: &Tabs, card: u32) -> String {
        let members = self.members_of(card);
        let mut seen = Seen::new(tabs);
        let sections = (0..).zip(SECTIONS).map(|(section, name)| {
            let members = members.iter().filter(|member| member.section == section);
            let members = members.map(
                |&Member {
                     node, is_inferred, ..
                 }| {
                    let files = tabs.files(node, &mut seen).len();
                    format!(r#"{{"node":{node},"isInferred":{is_inferred},"files":{files}}}"#)
                },
            );
            format!(r#""{name}":[{}]"#, members.collect::<Vec<_>>().join(","))
        });
        format!("{{{}}}", sections.collect::<Vec<_>>().join(","))
    }
}
