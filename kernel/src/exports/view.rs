//! The rows that a tab shows.

use crate::argument::{Argument, words_of};
use crate::cells::Given;
use crate::collate::weights_of;
use crate::state::{Made, with};
use crate::tabs::TAB_COUNT;
use std::rc::Rc;

/// The input is the question of `View::ask`. Gives the number of rows.
#[unsafe(no_mangle)]
extern "C" fn view() -> u32 {
    with(|state| {
        let question = std::mem::take(&mut state.input);
        let Made { tabs, view, .. } = state.made();
        view.ask(tabs, question)
    })
}

/// The answer is that of `View::find_row`, with 1 among the rows of the older document, whose numbers these are.
#[unsafe(no_mangle)]
extern "C" fn find_row(node: u32, first: u32, second: u32, is_older: u32) -> u32 {
    with(|state| {
        let view = &state.made().view;
        let (row, count) = view.find_row([node, first, second], is_older == 1);
        state.answer([row], []);
        count
    })
}

/// The number of rows of a tab in a scope, as `View::in_scope`.
#[unsafe(no_mangle)]
extern "C" fn count(tab: u8, scope: u32) -> u32 {
    with(|state| {
        let Made { tabs, view, .. } = state.made();
        view.in_scope(tabs, tab, scope).len() as u32
    })
}

/// The input is, for each property with a column, its tab, its name and 1 if it holds references. What was made of the version that is shown goes.
#[unsafe(no_mangle)]
extern "C" fn set_properties() {
    with(|state| {
        let input = std::mem::take(&mut state.input);
        let (mut argument, mut properties) = (Argument(&input), <[Vec<_>; TAB_COUNT]>::default());
        while !argument.is_empty() {
            let tab = argument.word() as usize;
            properties[tab].push((argument.text().to_string(), argument.word() == 1));
        }
        state.properties = Rc::new(properties);
        let is_compared = state.made().view.older.is_some();
        state.renew_view(is_compared);
    })
}

/// The answer is that of `View::read_property`.
#[unsafe(no_mangle)]
extern "C" fn read_property(tab: u8, column: usize, is_older: u32) {
    with(|state| {
        let (tabs, view) = state.viewed(is_older);
        let (rows, json) = view.read_property(tabs, tab, column);
        state.answer([rows], json);
    })
}

/// The input is row, kind and text of each value of `read_property`.
#[unsafe(no_mangle)]
extern "C" fn set_property(tab: u8, column: usize, is_older: u32) {
    with(|state| {
        let input = std::mem::take(&mut state.input);
        let (_, view) = state.viewed(is_older);
        view.set_property(tab, column, Argument(&input));
    })
}

#[unsafe(no_mangle)]
extern "C" fn rows(from: usize, count: usize, drawn: usize) {
    with(|state| {
        let Made { tabs, view, .. } = state.made();
        let (lists, texts) = view.rows(tabs, from, count, drawn);
        state.answer(lists, texts);
    })
}

/// The answer is that of `View::texts`.
#[unsafe(no_mangle)]
extern "C" fn texts(column: usize, from: usize, count: usize) {
    with(|state| {
        let Made { tabs, view, .. } = state.made();
        let (lists, texts) = view.texts(tabs, column, from, count);
        state.answer(lists, texts);
    })
}

/// The input is the weights of the characters. The answer is the ends of the texts that JS has to rank, and the texts.
#[unsafe(no_mangle)]
extern "C" fn rank(tab: u8, column: usize) {
    with(|state| {
        let weights = weights_of(&state.input);
        let Made { tabs, view, .. } = state.made();
        let mut texts = String::new();
        let lists = view.rank(tabs, tab, column, &weights, &mut texts);
        state.answer(lists, texts);
    })
}

/// The input is the rank of each text of `rank`.
#[unsafe(no_mangle)]
extern "C" fn set_ranks(tab: u8, column: usize) {
    with(|state| {
        let ranks = words_of(&state.input);
        state.made().view.set_ranks(tab, column, &ranks);
    })
}

/// The input is the weights of the characters. The answer is that of `View::facets`.
#[unsafe(no_mangle)]
extern "C" fn facets(column: usize) -> u32 {
    with(|state| {
        let weights = weights_of(&state.input);
        let Made { tabs, view, .. } = state.made();
        let (lists, texts, is_ranked) = view.facets(tabs, column, &weights);
        state.answer(lists, texts);
        is_ranked as u32
    })
}

/// The input is the number of findings, the two nodes of each, and then tab, column, node or finding, shown text, counted text and kind of each text, ascending by the first three. They take the place of the ones before. With 1 they are of the older document, before `show_changes`.
#[unsafe(no_mangle)]
extern "C" fn give(is_older: u32) {
    with(|state| {
        let mut given = Given::default();
        let mut argument = Argument(&state.input);
        given.findings = (0..argument.word())
            .map(|_| [argument.word(), argument.word()])
            .collect();
        while !argument.is_empty() {
            given.add(
                [argument.word(), argument.word(), argument.word()],
                argument.text(),
                argument.text(),
                argument.word().into(),
            );
        }
        if is_older == 1 {
            state.given_older = Rc::new(given);
            return;
        }
        let now = state.now;
        state.versions[now].given = Rc::new(given);
        state.renew_view(false);
    })
}
