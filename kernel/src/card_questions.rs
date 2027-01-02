//! What the package view asks about the cards, answered in JSON.

use crate::argument::words_of;
use crate::card_tree::Card;
use crate::cards::{Cards, Member, SECTIONS};
use crate::packages::Seen;
use crate::pairs::{NONE, Pairs, joined_to};
use crate::spelling::Spellings;
use crate::tabs::{FILES, Property, Tabs, distinct};
use spdx3_rs::{LinkKey, json_string};
use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet};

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
            let [version, purpose] = [Property::Version, Property::Purpose]
                .map(|property| json_string(&text_of(tabs, *node, property)));
            let (node, name) = (node_json(tabs, *node), json_string(name));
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
        let members = self.members_of(card).iter();
        let holder = members
            .filter(|member| self.card_of[member.node as usize] == card)
            .flat_map(|member| joined_to(&self.links.holders, member.node))
            .find(|&holder| self.card_of[holder as usize] != card);
        holder.map_or("null".into(), |holder| json_string(&tabs.name_of(holder)))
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
                    .any(|member| is_joined(member) && holds(&tabs.name_of(member.node)))
        });
        let found = found.map(|members| members[0].card);
        let external = (0..).zip(&self.cards);
        let external = external.filter(|(_, card)| !tabs.has_node(card.node) && holds(&card.name));
        found.chain(external.map(|(card, _)| card)).collect()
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

    /// The JSON of the `Tie`s of a card: those that it depends on with `LinkKey::From`, or those that depend on it with `LinkKey::To`. Those outside the product come last, and before them those that only one split package causes.
    pub fn ties(&self, tabs: &Tabs, card: u32, own_end: LinkKey) -> String {
        // The other cards, each with the types and the scopes of the relationships.
        let mut found: BTreeMap<u32, BTreeSet<[String; 2]>> = BTreeMap::new();
        let ends = self.links.needs.iter().map(|&(from, to, relationship)| {
            let [from, to] = [from, to].map(|node| self.card_of[node as usize]);
            match own_end {
                LinkKey::From => (from, to, relationship),
                _ => (to, from, relationship),
            }
        });
        let others = ends.filter(|&(own, other, _)| own == card && other != card && other != NONE);
        // One relationship can name many packages of the card.
        let others =
            BTreeSet::from_iter(others.map(|(_, other, relationship)| (other, relationship)));
        for (other, relationship) in others {
            let kinds = [Property::RelationshipType, Property::Scope]
                .map(|property| text_of(tabs, relationship, property));
            found.entry(other).or_default().insert(kinds);
        }
        let ties = found.into_iter().map(|(other, kinds)| {
            let (above, below) = match own_end {
                LinkKey::From => (card, other),
                _ => (other, card),
            };
            let is_outside = self.tree.scope(above, below).is_some();
            (is_outside, self.tree.via(above, below), other, kinds)
        });
        let mut ties: Vec<_> = ties.collect();
        ties.sort_by_key(|&(is_outside, via, other, _)| (is_outside, via.is_some(), other));
        let ties = ties.into_iter().map(|(_, via, other, kinds)| {
            let Card { node, name } = &self.cards[other as usize];
            let version = json_string(&text_of(tabs, *node, Property::Version));
            let (node, name) = (node_json(tabs, *node), json_string(name));
            let via = via.map_or("null".into(), |via| json_string(&tabs.name_of(via)));
            let kinds = kinds.iter().map(|kind| {
                let [kind, scope] = kind.each_ref().map(|text| json_string(text));
                format!(r#"{{"type":{kind},"scope":{scope}}}"#)
            });
            let kinds = kinds.collect::<Vec<_>>().join(",");
            format!(r#"{{"card":{other},"node":{node},"name":{name},"version":{version},"via":{via},"kinds":[{kinds}]}}"#)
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

    /// For each node the cards that it is on. A file is on those of the packages that generate it, or else of those that contain it.
    pub fn cards_with(&self, tabs: &Tabs, nodes: &[u8]) -> String {
        let own = (0..).zip(self.card_of.iter().copied());
        let own = own.filter(|&(_, card)| card != NONE);
        let members = self.members.iter().map(|it| (it.node, it.card));
        let mut places: Pairs = own.chain(members).collect();
        places.sort_unstable();
        places.dedup();
        let found = words_of(nodes).into_iter().map(|node| {
            let Some(node) = tabs.document.node(node.into()) else {
                return Vec::new();
            };
            let node = tabs.first(node);
            let on = joined_to(&places, node);
            if !on.is_empty() || tabs.kind(node).tab != FILES {
                return on;
            }
            let packages = tabs.contents.packages(node).into_iter();
            distinct(packages.flat_map(|package| joined_to(&places, package)))
        });
        format!("{:?}", Vec::from_iter(found))
    }

    /// The names on the shortest way from a card to another, in the product if there is one.
    pub fn way_down(&self, tabs: &Tabs, from: u32, to: u32) -> String {
        let way = self.ways(tabs).shortest(from, to).into_iter();
        let names = way.map(|place| match self.cards.get(place as usize) {
            Some(card) => json_string(&card.name),
            None => json_string(&tabs.name_of(place - self.cards.len() as u32)),
        });
        format!("[{}]", names.collect::<Vec<_>>().join(","))
    }

    pub fn cards_named(&self, cards: &[u8]) -> String {
        let named = words_of(cards).into_iter().map(|card| {
            let Card { node, name } = &self.cards[card as usize];
            format!(r#"{{"node":{node},"name":{}}}"#, json_string(name))
        });
        format!("[{}]", named.collect::<Vec<_>>().join(","))
    }
}

/// The text of a property, or an empty one.
fn text_of(tabs: &Tabs, node: u32, property: Property) -> String {
    if !tabs.has_node(node) {
        return String::new();
    }
    tabs.text(tabs.node(node).object(), property)
        .map_or(String::new(), |text| text.to_string())
}

/// The number of a node, or null for one of `Links::external`.
fn node_json(tabs: &Tabs, node: u32) -> String {
    match tabs.has_node(node) {
        true => node.to_string(),
        false => "null".into(),
    }
}

/// The files of a package whose names hold the text, as a page of a list.
pub fn files_of_package(tabs: &Tabs, node: u32, [from, count]: [usize; 2], text: &[u8]) -> String {
    let wanted = Spellings::new(str::from_utf8(text).expect("JS writes UTF-8"));
    let files = tabs.files(node, &mut Seen::new(tabs));
    let files = files.into_iter().map(|file| (tabs.name_of(file), file));
    let mut files = Vec::from_iter(files.filter(|(name, _)| wanted.are_in(name)));
    files.sort_unstable_by(|a, b| numeric_order(&a.0, &b.0).then_with(|| a.cmp(b)));
    let shown = files
        .iter()
        .skip(from)
        .take(count)
        .map(|(name, file)| format!(r#"{{"node":{file},"name":{}}}"#, json_string(name)));
    let shown = shown.collect::<Vec<_>>().join(",");
    format!(r#"{{"items":[{shown}],"total":{}}}"#, files.len())
}

/// By code points, but a run of digits is one number: `lib2` comes before `lib10`.
fn numeric_order(a: &str, b: &str) -> Ordering {
    let number = |text: &[u8]| text.iter().take_while(|byte| byte.is_ascii_digit()).count();
    let (mut a, mut b) = (a.as_bytes(), b.as_bytes());
    loop {
        let (in_a, in_b) = (number(a), number(b));
        if in_a > 0 && in_b > 0 {
            let [left, right] = [&a[..in_a], &b[..in_b]].map(|digits| {
                let zeros = digits.iter().take_while(|&&digit| digit == b'0').count();
                &digits[zeros..]
            });
            let order = left.len().cmp(&right.len()).then_with(|| left.cmp(right));
            if order.is_ne() {
                return order;
            }
            (a, b) = (&a[in_a..], &b[in_b..]);
            continue;
        }
        match (a.split_first(), b.split_first()) {
            (Some((left, rest_a)), Some((right, rest_b))) if left == right => {
                (a, b) = (rest_a, rest_b);
            }
            _ => return a.cmp(b),
        }
    }
}
