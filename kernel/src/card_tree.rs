//! The tree of the cards of packages.

use crate::links::{Links, outside_scope};
use crate::pairs::{NONE, Pairs, joined_to, walk};
use crate::tabs::{Fact, Tabs, nodes_of};
use std::cell::Cell;
use std::collections::{BTreeMap, BTreeSet};

/// How many steps the search for the contents of the roots can take more than once.
const MOST_REPEATED: usize = 4_000_000;

pub struct Card {
    /// The element that stands for it, or one of `Links::external`.
    pub node: u32,
    pub name: String,
}

pub struct Tree {
    /// A card and one below it.
    pub children: Pairs,
    /// For each of `children` the package that alone causes the dependency, if its card has another name, or NONE.
    via: Vec<u32>,
    /// For each of `children` the place in `OUTSIDE` of its scope, or None if the child is in the product.
    scopes: Vec<Option<usize>>,
    pub roots: Vec<u32>,
    /// The card above each one on the shortest way from a root, the card itself for a root, or NONE outside the tree. A way that leaves the product is there if no other one is.
    pub above: Vec<u32>,
    /// Those of `children` that only a root contains.
    contents: Pairs,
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
    /// A card and one that it depends on not only for the build, sorted.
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
            held.extend(self.links.products(self.tabs, &roots));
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
            let products = self.links.products(self.tabs, &roots);
            pairs.extend(
                products
                    .iter()
                    .map(|&node| (card, self.card_of[node as usize])),
            );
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
    /// By place, those that it needs or contains: first those in the product, and then those outside it.
    ///
    /// The places are the cards and the nodes, and then all of them again. In its second place a package is reached through one of its files, which does not lead to what its other files need.
    pub fn places_below(&self, tabs: &Tabs, links: &Links, card_of: &[u32]) -> [Vec<Vec<u32>>; 2] {
        let cards = self.above.len();
        let again = (cards + card_of.len()) as u32;
        let has_card = |node: u32| card_of[node as usize] != NONE;
        let place = |node: u32| match card_of[node as usize] {
            NONE => cards as u32 + node,
            card => card,
        };
        let places = |&(from, to): &(u32, u32)| (place(from), place(to));
        let whole = links.whole.iter();
        let whole = whole.filter(|&&(from, to, _)| has_card(from) && has_card(to));
        let mut steps = [Pairs::new(), Pairs::new()];
        let mut of_owners = Pairs::new();
        for &(from, to, relationship) in whole.chain(&links.in_files) {
            // Those of a file are the needs of its packages.
            let mut needing = joined_to(&links.owners, from);
            if needing.is_empty() {
                needing.push(from);
            }
            let is_outside = |&it: &u32| outside_scope(tabs, &(it, to, relationship)).is_some();
            let (outside, inside): (Vec<u32>, Vec<u32>) = needing.into_iter().partition(is_outside);
            steps[usize::from(!outside.is_empty())].push(places(&(from, to)));
            if !outside.is_empty() {
                of_owners.extend(inside.into_iter().map(|owner| places(&(owner, to))));
            }
        }
        let holders = links.holders.iter();
        steps[0].extend(holders.map(|&(inner, holder)| (place(holder), place(inner))));
        steps[0].extend(&self.contents);
        if !links.files.is_empty() {
            for steps in &mut steps {
                let twice = Pairs::from_iter(steps.iter().map(|&(from, to)| (again + from, to)));
                steps.extend(twice);
            }
            steps[0].extend(links.files.iter().map(places));
            let owners = links.owners.iter().map(places);
            steps[0].extend(owners.map(|(file, owner)| (file, again + owner)));
        }
        steps[0].extend(of_owners);
        steps.map(|mut steps| {
            steps.retain(|&(from, to)| from != to);
            steps.sort_unstable();
            steps.dedup();
            let mut down = vec![Vec::new(); 2 * again as usize];
            for (place, below) in steps {
                down[place as usize].push(below);
            }
            down
        })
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
        // Two cards, the element of the first one that needs the second one, and the scope if that is outside the product.
        let mut causes = Vec::new();
        for needs in links.needs.chunk_by(|a, b| (a.0, a.2) == (b.0, b.2)) {
            let (from, ..) = needs[0];
            let card = card_of[from as usize];
            if card == NONE {
                continue;
            }
            let scope = outside_scope(tabs, &needs[0]);
            let children = needs.iter().map(|need| card_of[need.1 as usize]);
            let children = children.filter(|&child| child != NONE && child != card);
            causes.extend(children.map(|child| (card, child, from, scope)));
        }
        causes.sort_unstable();
        causes.dedup();
        let holders = links.holders.iter();
        let holders =
            holders.map(|&(inner, holder)| [holder, inner].map(|it| card_of[it as usize]));
        let holders = BTreeSet::from_iter(holders);
        let edges = causes.chunk_by(|a, b| (a.0, a.1) == (b.0, b.1));
        let edges = edges.map(|causes| {
            let (card, child, cause, _) = causes[0];
            let Card { node, name } = &cards[card as usize];
            let is_split = causes.iter().all(|it| it.2 == cause)
                && cause != *node
                && !tabs.kind(cause).is("build_Build")
                && tabs.name_of(cause) != *name;
            let via = if is_split { cause } else { NONE };
            // What the card contains is in the product. None comes first.
            let scope = causes.iter().map(|it| it.3).min().flatten();
            let scope = scope.filter(|_| !holders.contains(&[card, child]));
            ((card, child), (via, scope))
        });
        let mut edges = BTreeMap::from_iter(edges);
        let in_use = edges.iter().filter(|(_, (_, scope))| scope.is_none());
        let needed = Pairs::from_iter(in_use.map(|(&pair, _)| pair));

        let mut is_child = vec![false; cards.len()];
        for &(_, child) in &needed {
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
            children: &needed,
        };
        let contents = roots.contents(&is_child).unwrap_or_else(|| roots.steps());
        edges.extend(contents.iter().map(|&pair| (pair, (NONE, None))));
        let children = Pairs::from_iter(edges.keys().copied());

        if tops_of_roots.is_empty() {
            tops_of_roots.extend(0..cards.len() as u32);
        }
        let roots = tops(tops_of_roots, &|card| joined_to(&children, card));
        let mut above = vec![NONE; cards.len()];
        for &root in &roots {
            above[root as usize] = root;
        }
        let mut in_use = Pairs::from_iter(needed.iter().chain(&contents).copied());
        in_use.sort_unstable();
        let mut queue = roots.clone();
        for children in [&in_use, &children] {
            let mut at = 0;
            while let Some(&card) = queue.get(at) {
                for child in joined_to(children, card) {
                    if above[child as usize] == NONE {
                        above[child as usize] = card;
                        queue.push(child);
                    }
                }
                at += 1;
            }
        }
        Tree {
            children,
            via: edges.values().map(|&(via, _)| via).collect(),
            scopes: edges.values().map(|&(_, scope)| scope).collect(),
            roots,
            above,
            contents,
        }
    }

    pub fn via(&self, card: u32, child: u32) -> Option<u32> {
        let at = self.children.binary_search(&(card, child)).ok()?;
        Some(self.via[at]).filter(|&via| via != NONE)
    }

    /// The place in `OUTSIDE` of the scope of the dependency, or None if the child is in the product.
    pub fn scope(&self, card: u32, child: u32) -> Option<usize> {
        let at = self.children.binary_search(&(card, child)).ok()?;
        self.scopes[at]
    }

    pub fn outside(&self) -> Vec<u32> {
        let cards = (0..).zip(&self.above);
        let cards = cards.filter(|&(_, &above)| above == NONE);
        cards.map(|(card, _)| card).collect()
    }
}
