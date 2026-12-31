//! The tree of the cards of packages, and the questions about the cards.

use crate::cards::{
    Card, Cards, DEPENDENCIES, INSTALLED, Links, Member, Pairs, SECTIONS, joined_to, ranked,
};
use crate::graph::NONE;
use crate::packages::{Seen, nodes_of};
use crate::scope::referrers;
use crate::spelling::Spellings;
use crate::state::{weights_of, with, words_of};
use crate::tabs::{End, Fact, Property, Tabs, join};
use spdx3_rs::{LinkKey, json_string};
use std::cell::Cell;
use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet};

/// How many steps the search for the contents of the roots can take more than once.
const MOST_REPEATED: usize = 4_000_000;

pub struct Tree {
    /// A card and one below it.
    children: Pairs,
    /// For each of `children` the package that alone causes the dependency, if its card has another name, or NONE.
    via: Vec<u32>,
    roots: Vec<u32>,
    /// The card above each one on the shortest way from a root, the card itself for a root, or NONE outside the tree.
    above: Vec<u32>,
}

/// Adds what the start leads to, and the start. False if it was there.
fn walk(start: u32, seen: &mut BTreeSet<u32>, next: &dyn Fn(u32) -> Vec<u32>) -> bool {
    let is_new = seen.insert(start);
    let mut open = Vec::from_iter(is_new.then_some(start));
    while let Some(node) = open.pop() {
        open.extend(next(node).into_iter().filter(|&other| seen.insert(other)));
    }
    is_new
}

/// Those that no other one leads to, and the first one of each cycle that no other one leads to. The cards are in their order.
fn tops(mut cards: Vec<u32>, next: &dyn Fn(u32) -> Vec<u32>) -> Vec<u32> {
    // After a round, no start leads to a later one, but it can lead to an earlier one. So the second round goes backwards.
    for _ in 0..2 {
        let mut seen = BTreeSet::new();
        cards.retain(|&card| walk(card, &mut seen, next));
        cards.reverse();
    }
    cards
}

/// What the contents of the roots depend on.
struct Roots<'a> {
    tabs: &'a Tabs,
    links: &'a Links,
    card_of: &'a [u32],
    /// A card and a root on it, by card, with the makers last.
    in_cards: &'a Pairs,
    /// The roots that generate a package.
    makers: BTreeSet<u32>,
    /// A card and one that it depends on, sorted.
    children: &'a Pairs,
}

impl Roots<'_> {
    /// A maker is apart from what it generates, so that a package in the product stays directly below the card if a package of the source leads to it too.
    fn by_card(&self) -> impl Iterator<Item = (u32, Vec<u32>)> {
        let is_maker = |root: u32| self.makers.contains(&root);
        let of_cards = self
            .in_cards
            .chunk_by(move |a, b| a.0 == b.0 && is_maker(a.1) == is_maker(b.1));
        of_cards.map(|roots| (roots[0].0, roots.iter().map(|&(_, root)| root).collect()))
    }

    fn contained(&self, node: u32) -> Vec<u32> {
        nodes_of(self.tabs.joined(node, Fact::Contains)).collect()
    }

    fn products(&self, roots: &[u32]) -> impl Iterator<Item = u32> {
        let inputs = self.links.inputs(roots).into_iter();
        inputs.filter(|&input| self.links.is_product(self.tabs, input))
    }

    /// Each card with a root and all that its roots contain, at any depth. None if the roots share so much that this takes too long.
    fn contents(&self, is_child: &[bool]) -> Option<Pairs> {
        let steps = Cell::new(0);
        let count = |list: Vec<u32>| {
            steps.set(steps.get() + 1 + list.len());
            list
        };
        // One search over the whole document takes up to four steps for each of its parts.
        let most = 4 * (self.card_of.len() + self.children.len()) + MOST_REPEATED;
        let mut pairs = Vec::new();
        for (card, roots) in self.by_card() {
            let mut held = BTreeSet::new();
            for &root in &roots {
                walk(root, &mut held, &|node| count(self.contained(node)));
            }
            held.extend(self.products(&roots));
            let mut contents: BTreeSet<u32> = held
                .into_iter()
                .map(|node| self.card_of[node as usize])
                .filter(|&other| other != NONE && other != card)
                .collect();
            // What the card depends on is no content. The search ends when only cards are left that nothing depends on.
            let mut sought = contents
                .iter()
                .filter(|&&card| is_child[card as usize])
                .count();
            let (mut reached, mut at) = (vec![card], 0);
            let mut seen = BTreeSet::from([card]);
            while let Some(&card) = reached.get(at)
                && sought > 0
            {
                sought -= contents.remove(&card) as usize;
                let children = count(joined_to(self.children, card)).into_iter();
                reached.extend(children.filter(|&child| seen.insert(child)));
                at += 1;
            }
            let first = tops(contents.iter().copied().collect(), &|card| {
                let mut inside = count(joined_to(self.children, card));
                inside.retain(|child| contents.contains(child));
                inside
            });
            pairs.extend(first.into_iter().map(|child| (card, child)));
            if steps.get() > most {
                return None;
            }
        }
        Some(pairs)
    }

    /// Each card in a root and what it contains itself. A node without a card is passed through once.
    fn steps(&self) -> Pairs {
        let mut pairs = Vec::new();
        for (card, roots) in self.by_card() {
            let products = self.products(&roots);
            pairs.extend(products.map(|node| (card, self.card_of[node as usize])));
        }
        let mut open = self.in_cards.clone();
        let mut seen: BTreeSet<u32> = open.iter().map(|&(_, root)| root).collect();
        while let Some((card, node)) = open.pop() {
            for inner in self.contained(node) {
                let own = self.card_of[inner as usize];
                pairs.push((card, own));
                if seen.insert(inner) {
                    open.push((if own == NONE { card } else { own }, inner));
                }
            }
        }
        pairs.retain(|&(card, child)| {
            child != NONE && child != card && self.children.binary_search(&(card, child)).is_err()
        });
        pairs.sort_unstable();
        pairs.dedup();
        pairs
    }
}

impl Tree {
    pub fn places_below(&self, holders: &Pairs, card_of: &[u32], cards: usize) -> Vec<Vec<u32>> {
        let place = |node: u32| match card_of[node as usize] {
            NONE => cards as u32 + node,
            card => card,
        };
        let holders = holders.iter();
        let holders = holders.map(|&(inner, holder)| (place(holder), place(inner)));
        let mut steps: Pairs = self.children.iter().copied().chain(holders).collect();
        steps.sort_unstable();
        steps.dedup();
        let mut down = vec![Vec::new(); cards + card_of.len()];
        for (place, below) in steps {
            down[place as usize].push(below);
        }
        down
    }

    /// `roots` are packages.
    pub fn new(
        tabs: &Tabs,
        links: &Links,
        roots: &[u32],
        makers: BTreeSet<u32>,
        cards: &[Card],
        card_of: &[u32],
    ) -> Tree {
        // Two cards and a package of the first one that causes the dependency.
        let mut causes = Vec::new();
        for &(from, to) in &links.dependencies {
            let [a, b] = [from, to].map(|node| card_of[node as usize]);
            if a != NONE && b != NONE && a != b {
                causes.push((a, b, from));
            }
        }
        causes.sort_unstable();
        causes.dedup();
        let mut edges = Vec::new();
        for causes in causes.chunk_by(|a, b| (a.0, a.1) == (b.0, b.1)) {
            let (card, child, cause) = causes[0];
            let Card { node, name } = &cards[card as usize];
            let is_alone = causes.len() == 1 && cause != *node && label(tabs, cause) != *name;
            edges.push((card, child, if is_alone { cause } else { NONE }));
        }
        let mut children: Pairs = edges
            .iter()
            .map(|&(card, child, _)| (card, child))
            .collect();

        let mut is_child = vec![false; cards.len()];
        for &(_, child) in &children {
            is_child[child as usize] = true;
        }

        let mut in_cards: Pairs = roots
            .iter()
            .map(|&root| (card_of[root as usize], root))
            .collect();
        in_cards.sort_unstable_by_key(|&(card, root)| (card, makers.contains(&root), root));
        let mut tops_of_roots: Vec<u32> = in_cards.iter().map(|&(card, _)| card).collect();
        tops_of_roots.dedup();
        let roots = Roots {
            tabs,
            links,
            card_of,
            in_cards: &in_cards,
            makers,
            children: &children,
        };
        let contents = roots.contents(&is_child).unwrap_or_else(|| roots.steps());
        edges.extend(
            contents
                .into_iter()
                .map(|(card, child)| (card, child, NONE)),
        );
        edges.sort_unstable();
        edges.dedup();
        children = edges
            .iter()
            .map(|&(card, child, _)| (card, child))
            .collect();

        if tops_of_roots.is_empty() {
            tops_of_roots.extend(0..cards.len() as u32);
        }
        let roots = tops(tops_of_roots, &|card| joined_to(&children, card));
        let mut above = vec![NONE; cards.len()];
        for &root in &roots {
            above[root as usize] = root;
        }
        let (mut queue, mut at) = (roots.clone(), 0);
        while let Some(&card) = queue.get(at) {
            for child in joined_to(&children, card) {
                if above[child as usize] == NONE {
                    above[child as usize] = card;
                    queue.push(child);
                }
            }
            at += 1;
        }
        Tree {
            children,
            via: edges.into_iter().map(|(.., via)| via).collect(),
            roots,
            above,
        }
    }

    fn via(&self, card: u32, child: u32) -> Option<u32> {
        let at = self.children.binary_search(&(card, child)).ok()?;
        Some(self.via[at]).filter(|&via| via != NONE)
    }

    fn outside(&self) -> Vec<u32> {
        let cards = (0..).zip(&self.above);
        let cards = cards.filter(|&(_, &above)| above == NONE);
        cards.map(|(card, _)| card).collect()
    }
}

fn label(tabs: &Tabs, node: u32) -> String {
    tabs.node_label(node)
        .map_or(String::new(), |label| label.to_string())
}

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
    fn list(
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
    fn holder(&self, tabs: &Tabs, card: u32) -> String {
        let installed = self.members_of(card).iter();
        let holder = installed
            .filter(|member| member.section == INSTALLED)
            .flat_map(|member| joined_to(&self.holders, member.node))
            .find(|&holder| self.card_of[holder as usize] != card);
        holder.map_or("null".into(), |holder| json_string(&label(tabs, holder)))
    }

    /// The cards whose name or whose joined elements hold a text in lower case.
    fn search(&self, tabs: &Tabs, text: &str) -> Vec<u32> {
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

    fn card_with(&self, tabs: &Tabs, node: u32) -> Option<u32> {
        let node = tabs.first(tabs.document.node(node.into())?);
        match self.card_of[node as usize] {
            NONE => {
                let member = self.members.iter().find(|member| member.node == node);
                member.map(|member| member.card)
            }
            card => Some(card),
        }
    }

    fn nearest_first_until(&self, start: u32, is_end: &dyn Fn(u32) -> bool) -> Vec<Step> {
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

    fn path_to(&self, card: u32) -> Vec<u32> {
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
    fn ties(&self, tabs: &Tabs, card: u32, own_end: LinkKey) -> String {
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

    fn sections(&self, tabs: &Tabs, card: u32) -> String {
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

/// Answers with JSON from the cards, which `make_cards` made.
fn answer(question: impl FnOnce(&Cards, &Tabs) -> String) {
    with(|state| {
        let tabs = state.made().tabs.clone();
        let cards = state.cards.as_ref().expect("`make_cards` made them");
        let json = question(cards, &tabs);
        state.answer([], json);
    })
}

fn answer_input(question: impl FnOnce(&Cards, &Tabs, &[u8]) -> String) {
    let input = with(|state| std::mem::take(&mut state.input));
    answer(|cards, tabs| question(cards, tabs, &input));
}

/// Makes the cards of the version that is shown, if they are not there. The input is the weights of the characters. The answer is empty if that is done. Else it is the ends of the names that JS has to rank, and the names, and the input of a second call with `is_ranked` is their ranks.
#[unsafe(no_mangle)]
extern "C" fn make_cards(is_ranked: u32) {
    with(|state| {
        let (mut ends, mut texts) = (Vec::new(), String::new());
        if state.cards.is_none() {
            let input = std::mem::take(&mut state.input);
            let tabs = state.made().tabs.clone();
            let made = Cards::new(&tabs, |names| match is_ranked {
                0 => ranked(names, &weights_of(&input)),
                _ => Some(words_of(&input)),
            });
            match made {
                Ok(cards) => state.cards = Some(cards),
                Err(names) => ends = join(&mut texts, names.into_iter()),
            }
        }
        state.answer([ends], texts);
    })
}

/// The answer is the JSON of `CardFacts` of src/kernel/cards.ts, as those of the next functions are of what the function there gives.
#[unsafe(no_mangle)]
extern "C" fn card_facts() {
    answer(|cards, _| {
        format!(
            r#"{{"cards":{},"outside":{},"idleRecipes":{},"unusedSources":{}}}"#,
            cards.cards.len(),
            cards.tree.outside().len(),
            cards.idle_recipes,
            cards.unused_sources
        )
    })
}

#[unsafe(no_mangle)]
extern "C" fn top_cards(from: usize, count: usize) {
    answer(|cards, tabs| cards.list(tabs, &cards.tree.roots, [from, count], &|_| String::new()))
}

#[unsafe(no_mangle)]
extern "C" fn outside_cards(from: usize, count: usize) {
    answer(|cards, tabs| {
        cards.list(tabs, &cards.tree.outside(), [from, count], &|card| {
            format!(r#","inside":{}"#, cards.holder(tabs, card))
        })
    })
}

#[unsafe(no_mangle)]
extern "C" fn child_cards(card: u32, from: usize, count: usize) {
    answer(|cards, tabs| {
        let children = joined_to(&cards.tree.children, card);
        cards.list(tabs, &children, [from, count], &|child| {
            let via = cards.tree.via(card, child);
            let via = via.map_or("null".into(), |via| json_string(&label(tabs, via)));
            format!(r#","via":{via}"#)
        })
    })
}

/// The input is the text, trimmed and in lower case.
#[unsafe(no_mangle)]
extern "C" fn search_cards(from: usize, count: usize) {
    answer_input(|cards, tabs, input| {
        let text = str::from_utf8(input).expect("JS writes UTF-8");
        let found = cards.search(tabs, text);
        cards.list(tabs, &found, [from, count], &|_| String::new())
    })
}

#[unsafe(no_mangle)]
extern "C" fn card_with(node: u32) {
    answer(|cards, tabs| {
        let card = cards.card_with(tabs, node);
        card.map_or("null".into(), |card| card.to_string())
    })
}

/// The input is nodes, and the answer has for each one the cards that it is on.
#[unsafe(no_mangle)]
extern "C" fn cards_with() {
    answer_input(|cards, tabs, input| {
        let own = (0..).zip(cards.card_of.iter().copied());
        let own = own.filter(|&(_, card)| card != NONE);
        let members = cards.members.iter().map(|it| (it.node, it.card));
        let mut places: Pairs = own.chain(members).collect();
        places.sort_unstable();
        places.dedup();
        let found = words_of(input).into_iter().map(|node| {
            let node = tabs.document.node(node.into());
            node.map_or(Vec::new(), |node| joined_to(&places, tabs.first(node)))
        });
        format!("{:?}", Vec::from_iter(found))
    })
}

/// The input is cards, and the answer has them and all that lead to them.
#[unsafe(no_mangle)]
extern "C" fn cards_above() {
    answer_input(|cards, _, input| {
        let mut up = vec![Vec::new(); cards.down.len()];
        for (place, below) in (0..).zip(&cards.down) {
            for &below in below {
                up[below as usize].push(place);
            }
        }
        let mut above = BTreeSet::new();
        for card in words_of(input) {
            walk(card, &mut above, &|place| up[place as usize].clone());
        }
        above.retain(|&place| place < cards.cards.len() as u32);
        format!("{:?}", Vec::from_iter(above))
    })
}

/// The input is cards to look for. The answer has those that the card leads to, the nearest first, without itself.
#[unsafe(no_mangle)]
extern "C" fn cards_below(card: u32) {
    answer_input(|cards, _, input| {
        let wanted = BTreeSet::from_iter(words_of(input));
        let below = cards
            .nearest_first_until(card, &|_| false)
            .into_iter()
            .skip(1);
        let below = below.map(|step| step.place);
        let found = Vec::from_iter(below.filter(|place| wanted.contains(place)));
        format!("{found:?}")
    })
}

/// The input is `count` cards, and then flaws: a card, a group, and a severity, of which 0 is the worst. The answer is for each of the first cards the `ImpactBelow` of the flaws below it whose group it does not have itself, or null.
#[unsafe(no_mangle)]
extern "C" fn impacts_below(count: usize) {
    answer_input(|cards, _, input| {
        let words = words_of(input);
        let (starts, given) = words.split_at(count);
        let (mut flaws, mut groups) = (vec![Vec::new(); cards.down.len()], 0);
        for &[card, group, severity] in given.as_chunks().0 {
            let group = group as usize;
            flaws[card as usize].push((group, severity));
            groups = groups.max(group + 1);
        }
        let found = starts.iter().map(|&start| {
            let mut is_own = vec![false; groups];
            for &(group, _) in &flaws[start as usize] {
                is_own[group] = true;
            }
            let steps = cards.nearest_first_until(start, &|_| false);
            let below = steps[1..].iter().flat_map(|step| {
                let flaws = flaws[step.place as usize].iter();
                let flaws = flaws.filter(|&&(group, _)| !is_own[group]);
                flaws.map(|&(group, severity)| (severity, step.place, group))
            });
            let Some((worst, nearest, _)) = below.clone().min_by_key(|flaw| flaw.0) else {
                return "null".into();
            };
            let mut is_worst = vec![false; groups];
            for (_, _, group) in below.clone().filter(|flaw| flaw.0 == worst) {
                is_worst[group] = true;
            }
            let mut from = Vec::from_iter(below.filter(|flaw| is_worst[flaw.2]).map(|flaw| flaw.1));
            from.dedup();
            let (count, others) = (is_worst.iter().filter(|&&it| it).count(), from.len() - 1);
            format!(
                r#"{{"severity":{worst},"count":{count},"nearest":{nearest},"others":{others}}}"#
            )
        });
        format!("[{}]", found.collect::<Vec<String>>().join(","))
    })
}

#[unsafe(no_mangle)]
extern "C" fn way_down(from: u32, to: u32) {
    answer(|cards, tabs| {
        let found = cards.nearest_first_until(from, &|place| place == to);
        let mut way = Vec::new();
        let mut at = found.iter().position(|step| step.place == to);
        while let Some(step) = at {
            let Step { place, before } = found[step];
            way.push(match cards.cards.get(place as usize) {
                Some(card) => json_string(&card.name),
                None => json_string(&label(tabs, place - cards.cards.len() as u32)),
            });
            at = (step > 0).then_some(before);
        }
        way.reverse();
        format!("[{}]", way.join(","))
    })
}

#[unsafe(no_mangle)]
extern "C" fn cards_named() {
    answer_input(|cards, _, input| {
        let named = words_of(input).into_iter().map(|card| {
            let Card { node, name } = &cards.cards[card as usize];
            format!(r#"{{"node":{node},"name":{}}}"#, json_string(name))
        });
        format!("[{}]", named.collect::<Vec<_>>().join(","))
    })
}

#[unsafe(no_mangle)]
extern "C" fn path_to_card(card: u32) {
    answer(|cards, _| format!("{:?}", cards.path_to(card)))
}

#[unsafe(no_mangle)]
extern "C" fn card_sections(card: u32) {
    answer(|cards, tabs| cards.sections(tabs, card))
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

/// The input is the text, trimmed and in lower case.
#[unsafe(no_mangle)]
extern "C" fn package_files(node: u32, from: usize, count: usize) {
    answer_input(|_, tabs, input| {
        let text = Spellings::new(str::from_utf8(input).expect("JS writes UTF-8"));
        let files = tabs.files(node, &mut Seen::new(tabs));
        let files = files.into_iter().map(|file| (label(tabs, file), file));
        let mut files = Vec::from_iter(files.filter(|(name, _)| text.are_in(name)));
        files.sort_unstable_by(|a, b| numeric_order(&a.0, &b.0).then_with(|| a.cmp(b)));
        let shown = files
            .iter()
            .skip(from)
            .take(count)
            .map(|(name, file)| format!(r#"{{"node":{file},"name":{}}}"#, json_string(name)));
        let shown = shown.collect::<Vec<_>>().join(",");
        format!(r#"{{"items":[{shown}],"total":{}}}"#, files.len())
    })
}

/// With 1 the cards that depend on the card, else those that it depends on.
#[unsafe(no_mangle)]
extern "C" fn card_ties(card: u32, is_needed: u32) {
    let own_end = match is_needed {
        1 => LinkKey::To,
        _ => LinkKey::From,
    };
    answer(|cards, tabs| cards.ties(tabs, card, own_end))
}
