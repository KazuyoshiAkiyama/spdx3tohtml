//! The questions about the cards of packages.

use crate::argument::words_of;
use crate::card_questions::files_of_package;
use crate::cards::{Cards, ranked};
use crate::collate::weights_of;
use crate::dependency::OUTSIDE;
use crate::pairs::joined_to;
use crate::state::with;
use crate::tabs::{Tabs, join};
use spdx3_rs::{LinkKey, json_string};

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
        let mut children = joined_to(&cards.tree.children, card);
        children.sort_by_key(|&child| cards.tree.scope(card, child).is_some());
        cards.list(tabs, &children, [from, count], &|child| {
            let via = cards.tree.via(card, child);
            let via = via.map_or("null".into(), |via| json_string(&tabs.name_of(via)));
            let scope = cards.tree.scope(card, child);
            let scope = scope.map_or("null".into(), |scope| json_string(OUTSIDE[scope]));
            format!(r#","via":{via},"outsideFor":{scope}"#)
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
    answer_input(|cards, tabs, input| cards.cards_with(tabs, input))
}

/// The input is cards, and the answer has them and all that lead to them.
#[unsafe(no_mangle)]
extern "C" fn cards_above() {
    answer_input(|cards, tabs, input| cards.ways(tabs).cards_above(input))
}

/// The input is cards to look for. The answer has those that the card leads to, the nearest first, without itself.
#[unsafe(no_mangle)]
extern "C" fn cards_below(card: u32) {
    answer_input(|cards, tabs, input| cards.ways(tabs).cards_below(card, input))
}

/// The input is `count` cards, and then flaws: a card, a group, and a severity, of which 0 is the worst. The answer is for each of the first cards the `ImpactBelow` of the flaws below it whose group it does not have itself, or null.
#[unsafe(no_mangle)]
extern "C" fn impacts_below(count: usize) {
    answer_input(|cards, tabs, input| cards.ways(tabs).impacts_below(count, input))
}

#[unsafe(no_mangle)]
extern "C" fn way_down(from: u32, to: u32) {
    answer(|cards, tabs| cards.way_down(tabs, from, to))
}

#[unsafe(no_mangle)]
extern "C" fn cards_named() {
    answer_input(|cards, _, input| cards.cards_named(input))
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
    answer_input(|_, tabs, input| files_of_package(tabs, node, [from, count], input))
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
