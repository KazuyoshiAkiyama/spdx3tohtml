//! What the package view asks about the cards, answered in JSON.

use crate::argument::words_of;
use crate::card_tree::Card;
use crate::cards::{Cards, Member, SECTIONS};
use crate::packages::Seen;
use crate::pairs::{NONE, Pairs, joined_to, walk};
use crate::spelling::Spellings;
use crate::tabs::{FILES, Property, Tabs, distinct};
use spdx3_rs::{LinkKey, json_string};
use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet};

struct Step {
    place: u32,
    /// The index of the step that led here.
    before: usize,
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
            .flat_map(|member| joined_to(&self.holders, member.node))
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

    /// Where the second places start.
    fn again(&self) -> u32 {
        (self.cards.len() + self.card_of.len()) as u32
    }

    /// The place, or the first one instead of a second one.
    fn first_place(&self, place: u32) -> u32 {
        place.checked_sub(self.again()).unwrap_or(place)
    }

    /// The shortest ways to all places that one leads to, the nearest first. `downs` are parts of `Cards::down`.
    fn nearest_first(&self, start: u32, downs: &[Vec<Vec<u32>>]) -> Vec<Step> {
        let mut seen = vec![false; self.down[0].len()];
        seen[start as usize] = true;
        let mut found = vec![Step {
            place: start,
            before: 0,
        }];
        let mut at = 0;
        while let Some(&Step { place, .. }) = found.get(at) {
            for &place in downs.iter().flat_map(|down| &down[place as usize]) {
                if !std::mem::replace(&mut seen[place as usize], true) {
                    found.push(Step { place, before: at });
                }
            }
            at += 1;
        }
        found
    }

    /// The places that one leads to in the product, and those that it leads to only with a step outside it, the nearest first, without itself. Each card is there once, in its first place.
    fn places_from(&self, start: u32) -> [Vec<u32>; 2] {
        let mut seen = vec![false; self.card_of.len() + self.cards.len()];
        seen[start as usize] = true;
        [&self.down[..1], &self.down].map(|downs| {
            let steps = self.nearest_first(start, downs).into_iter();
            let mut places = Vec::from_iter(steps.map(|step| self.first_place(step.place)));
            places.retain(|&place| !std::mem::replace(&mut seen[place as usize], true));
            places
        })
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
        let ends = self.needs.iter().map(|&(from, to, relationship)| {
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

    /// The cards and all that lead to them in the product, and those that lead to them only outside it.
    pub fn cards_above(&self, cards: &[u8]) -> String {
        let mut up = vec![Vec::new(); self.down[0].len()];
        let cards = words_of(cards);
        let mut add = |down: &[Vec<u32>]| {
            for (place, below) in (0..).zip(down) {
                for &below in below {
                    up[below as usize].push(place);
                }
            }
            let mut above = BTreeSet::new();
            for &card in &cards {
                for place in [card, self.again() + card] {
                    walk(place, &mut above, &|place| up[place as usize].clone());
                }
            }
            let above = above.into_iter().map(|place| self.first_place(place));
            BTreeSet::from_iter(above.filter(|&place| place < self.cards.len() as u32))
        };
        let [in_product, all] = [&self.down[0], &self.down[1]].map(|down| add(down));
        let outside = Vec::from_iter(all.difference(&in_product));
        format!("[{:?},{outside:?}]", Vec::from_iter(&in_product))
    }

    /// Those of `wanted` that the card leads to, in the product and outside it, the nearest first, without itself.
    pub fn cards_below(&self, card: u32, wanted: &[u8]) -> String {
        let wanted = BTreeSet::from_iter(words_of(wanted));
        let found = self.places_from(card).map(|mut places| {
            places.retain(|place| wanted.contains(place));
            places
        });
        format!("{found:?}")
    }

    pub fn impacts_below(&self, count: usize, input: &[u8]) -> String {
        let words = words_of(input);
        let (starts, given) = words.split_at(count);
        let (mut flaws, mut groups) = (vec![Vec::new(); self.down[0].len()], 0);
        for &[card, group, severity] in given.as_chunks().0 {
            let group = group as usize;
            flaws[card as usize].push((group, severity));
            groups = groups.max(group + 1);
        }
        let found = starts.iter().map(|&start| {
            // What the card has itself, or the product as severely, is not said again.
            let mut known = vec![u32::MAX; groups];
            for &(group, _) in &flaws[start as usize] {
                known[group] = 0;
            }
            let of_part = self.places_from(start).map(|places| {
                let below = places.iter().flat_map(|&place| {
                    let flaws = flaws[place as usize].iter();
                    flaws.map(move |&(group, severity)| (severity, place, group))
                });
                let below = Vec::from_iter(below.filter(|flaw| flaw.0 < known[flaw.2]));
                for &(severity, _, group) in &below {
                    known[group] = known[group].min(severity);
                }
                worst_of(&below, groups)
            });
            format!("[{}]", of_part.join(","))
        });
        format!("[{}]", found.collect::<Vec<String>>().join(","))
    }

    /// The names on the shortest way from a card to another, in the product if there is one.
    pub fn way_down(&self, tabs: &Tabs, from: u32, to: u32) -> String {
        let mut way = Vec::new();
        let end = |found: &[Step]| found.iter().position(|it| self.first_place(it.place) == to);
        let mut found = self.nearest_first(from, &self.down[..1]);
        if end(&found).is_none() {
            found = self.nearest_first(from, &self.down);
        }
        let mut at = end(&found);
        while let Some(step) = at {
            let Step { place, before } = found[step];
            let place = self.first_place(place);
            way.push(match self.cards.get(place as usize) {
                Some(card) => json_string(&card.name),
                None => json_string(&tabs.name_of(place - self.cards.len() as u32)),
            });
            at = (step > 0).then_some(before);
        }
        way.reverse();
        format!("[{}]", way.join(","))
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
    let text = tabs
        .has_node(node)
        .then(|| tabs.text(tabs.node(node).object(), property));
    text.flatten()
        .map_or(String::new(), |text| text.to_string())
}

/// The number of a node, or null for one of `Links::external`.
fn node_json(tabs: &Tabs, node: u32) -> String {
    tabs.has_node(node)
        .then_some(node)
        .map_or("null".into(), |node| node.to_string())
}

/// The JSON of an `ImpactBelow`, or null. `flaws` have a severity, a place and a group, those of the nearest place first.
fn worst_of(flaws: &[(u32, u32, usize)], groups: usize) -> String {
    let Some(&(worst, nearest, _)) = flaws.iter().min_by_key(|flaw| flaw.0) else {
        return "null".into();
    };
    let mut is_worst = vec![false; groups];
    for &(_, _, group) in flaws.iter().filter(|flaw| flaw.0 == worst) {
        is_worst[group] = true;
    }
    let from = flaws.iter().filter(|flaw| is_worst[flaw.2]);
    let mut from = Vec::from_iter(from.map(|flaw| flaw.1));
    from.dedup();
    let (count, others) = (is_worst.iter().filter(|&&it| it).count(), from.len() - 1);
    format!(r#"{{"severity":{worst},"count":{count},"nearest":{nearest},"others":{others}}}"#)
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
