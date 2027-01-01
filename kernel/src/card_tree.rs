//! The tree of the cards of packages.

use crate::links::Links;
use crate::pairs::{NONE, Pairs, joined_to};
use crate::tabs::{Fact, Tabs, nodes_of};
use std::cell::Cell;
use std::collections::BTreeSet;

/// How many steps the search for the contents of the roots can take more than once.
const MOST_REPEATED: usize = 4_000_000;

pub struct Card {
    /// The element that stands for it.
    pub node: u32,
    pub name: String,
}

pub struct Tree {
    /// A card and one below it.
    pub children: Pairs,
    /// For each of `children` the package that alone causes the dependency, if its card has another name, or NONE.
    via: Vec<u32>,
    pub roots: Vec<u32>,
    /// The card above each one on the shortest way from a root, the card itself for a root, or NONE outside the tree.
    pub above: Vec<u32>,
    /// Those of `children` that only a root contains.
    contents: Pairs,
}

/// Adds what the start leads to, and the start. False if it was there.
pub fn walk(start: u32, seen: &mut BTreeSet<u32>, next: &dyn Fn(u32) -> Vec<u32>) -> bool {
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
    /// By place, those that it needs or contains.
    ///
    /// The places are the cards, the nodes, and the cards again. In its second place a card is reached through one of its files, which does not lead to what its other files need.
    pub fn places_below(&self, links: &Links, card_of: &[u32]) -> Vec<Vec<u32>> {
        let cards = self.above.len();
        let place = |node: u32| match card_of[node as usize] {
            NONE => cards as u32 + node,
            card => card,
        };
        let holders = links.holders.iter();
        let holders = holders.map(|&(inner, holder)| (place(holder), place(inner)));
        let whole = links.whole.iter();
        let whole = whole.map(|&(from, to)| (place(from), place(to)));
        let contents = self.contents.iter().copied();
        let mut steps: Pairs = holders.chain(whole).chain(contents).collect();
        let in_files = links.in_files.iter();
        steps.extend(in_files.map(|&(from, to)| (place(from), place(to))));
        if !links.files.is_empty() {
            let again = (cards + card_of.len()) as u32;
            let of_cards = steps.iter().filter(|&&(from, _)| from < cards as u32);
            let twice: Pairs = of_cards.map(|&(from, to)| (again + from, to)).collect();
            steps.extend(twice);
            let files = links.files.iter();
            steps.extend(files.map(|&(package, file)| (place(package), place(file))));
            for &(file, owner) in &links.owners {
                let card = card_of[owner as usize];
                if card != NONE {
                    steps.push((place(file), again + card));
                }
            }
        }
        steps.retain(|&(from, to)| from != to);
        steps.sort_unstable();
        steps.dedup();
        let mut down = vec![Vec::new(); 2 * cards + card_of.len()];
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
        for (from, to) in links.dependencies() {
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
            let is_alone = causes.len() == 1 && cause != *node && tabs.name_of(cause) != *name;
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
        edges.extend(contents.iter().map(|&(card, child)| (card, child, NONE)));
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
            contents,
        }
    }

    pub fn via(&self, card: u32, child: u32) -> Option<u32> {
        let at = self.children.binary_search(&(card, child)).ok()?;
        Some(self.via[at]).filter(|&via| via != NONE)
    }

    pub fn outside(&self) -> Vec<u32> {
        let cards = (0..).zip(&self.above);
        let cards = cards.filter(|&(_, &above)| above == NONE);
        cards.map(|(card, _)| card).collect()
    }
}
