//! The questions about the cards of packages.

use crate::argument::words_of;
use crate::card_questions::Step;
use crate::card_tree::{Card, label, walk};
use crate::cards::{Cards, ranked};
use crate::collate::weights_of;
use crate::graph::NONE;
use crate::packages::Seen;
use crate::pairs::{Pairs, joined_to};
use crate::spelling::Spellings;
use crate::state::with;
use crate::tabs::{Tabs, join};
use spdx3_rs::{LinkKey, json_string};
use std::cmp::Ordering;
use std::collections::BTreeSet;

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
