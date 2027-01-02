//! The ways from one card to others, in the product and outside it.

use crate::argument::words_of;
use crate::dependency::outside_scope;
use crate::links::Links;
use crate::pairs::{NONE, Pairs, joined_to, walk};
use crate::tabs::Tabs;
use std::collections::BTreeSet;

struct Step {
    place: u32,
    /// The index of the step that led here.
    before: usize,
}

/// What is below each place, by which a vulnerability reaches a card.
///
/// The places are the cards and the nodes, and then all of them again. In its second place a package is reached through one of its files, which does not lead to what its other files need.
pub struct Ways {
    cards: u32,
    /// Where the second places start.
    again: u32,
    /// By place, those that it needs or contains: first those in the product, and then those outside it.
    down: [Vec<Vec<u32>>; 2],
}

impl Ways {
    /// `cards` is their number, and `contents` are those of `Tree`.
    pub fn new(tabs: &Tabs, links: &Links, contents: &Pairs, card_of: &[u32], cards: u32) -> Ways {
        let again = cards + card_of.len() as u32;
        let has_card = |node: u32| card_of[node as usize] != NONE;
        let place = |node: u32| match card_of[node as usize] {
            NONE => cards + node,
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
        steps[0].extend(contents);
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
        let down = steps.map(|mut steps| {
            steps.retain(|&(from, to)| from != to);
            steps.sort_unstable();
            steps.dedup();
            let mut down = vec![Vec::new(); 2 * again as usize];
            for (place, below) in steps {
                down[place as usize].push(below);
            }
            down
        });
        Ways { cards, again, down }
    }

    /// The place, or the first one instead of a second one.
    fn first_place(&self, place: u32) -> u32 {
        place.checked_sub(self.again).unwrap_or(place)
    }

    /// The shortest ways to all places that one leads to, the nearest first. `downs` are parts of `Ways::down`.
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
        let mut seen = vec![false; self.again as usize];
        seen[start as usize] = true;
        [&self.down[..1], &self.down].map(|downs| {
            let steps = self.nearest_first(start, downs).into_iter();
            let mut places = Vec::from_iter(steps.map(|step| self.first_place(step.place)));
            places.retain(|&place| !std::mem::replace(&mut seen[place as usize], true));
            places
        })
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
                for place in [card, self.again + card] {
                    walk(place, &mut above, &|place| up[place as usize].clone());
                }
            }
            let above = above.into_iter().map(|place| self.first_place(place));
            BTreeSet::from_iter(above.filter(|&place| place < self.cards))
        };
        let [in_product, all] = self.down.each_ref().map(|down| add(down));
        let outside = Vec::from_iter(&all - &in_product);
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

    /// The places on the shortest way from a card to another, in the product if there is one, with both.
    pub fn shortest(&self, from: u32, to: u32) -> Vec<u32> {
        let end = |found: &[Step]| found.iter().position(|it| self.first_place(it.place) == to);
        let mut found = self.nearest_first(from, &self.down[..1]);
        if end(&found).is_none() {
            found = self.nearest_first(from, &self.down);
        }
        let (mut way, mut at) = (Vec::new(), end(&found));
        while let Some(step) = at {
            let Step { place, before } = found[step];
            way.push(self.first_place(place));
            at = (step > 0).then_some(before);
        }
        way.reverse();
        way
    }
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
