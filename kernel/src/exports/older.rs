//! What the tables show of the older document.

use crate::argument::{Argument, words_of};
use crate::difference::{Change, Kind};
use crate::state::with;

/// Ends the comparison: from now on the tables show it. The input is the number of the findings of the shown document, the code of the change of each, and for each finding of the older one 1 if it is gone.
#[unsafe(no_mangle)]
extern "C" fn show_changes() {
    with(|state| {
        let words = words_of(&state.input);
        let (after, before) = words[1..].split_at(words[0] as usize);
        let difference = state.noted();
        difference.after.findings = after
            .iter()
            .map(|&code| Some(Change::from_code(code)))
            .collect();
        let gone = |&is_gone: &u32| (is_gone == 1).then_some(Change::new(Kind::Removed));
        difference.before.findings = before.iter().map(gone).collect();
        state.renew_view(true);
    })
}

/// The code of the change of an element of the shown document, or with the places of two ends of a row of a relationship. u32::MAX if it has none.
#[unsafe(no_mangle)]
extern "C" fn change_of(node: u32, from: u32, to: u32) -> u32 {
    with(|state| {
        let after = &state.difference().after;
        let found = if from == u32::MAX {
            after.elements.get(node as usize).copied().flatten()
        } else {
            let rows = &after.rows;
            let place = rows.binary_search_by_key(&(node, [from, to]), |row| (row.node, row.at));
            place.ok().map(|at| rows[at].change)
        };
        found.map_or(u32::MAX, Change::code)
    })
}

/// The node of the shown document that is the partner of one of the older one, or u32::MAX.
#[unsafe(no_mangle)]
extern "C" fn partner(node: u32) -> u32 {
    with(|state| state.difference().matching.partners[node as usize].unwrap_or(u32::MAX))
}

/// The number of added, removed and changed rows of a tab in a scope, as `View::in_scope`.
#[unsafe(no_mangle)]
extern "C" fn change_counts(tab: u8, scope: u32) {
    with(|state| {
        let (tabs, view) = state.viewed(0);
        let counts = view.change_counts(tabs, tab, scope);
        state.answer([counts.to_vec()], []);
    })
}

/// 1 if JS has to put the changes of a tab in words. Then the answer is the changed rows, as the node and the two lists of `Row::at`.
#[unsafe(no_mangle)]
extern "C" fn read_changes(tab: u8) -> u32 {
    with(|state| {
        let (tabs, view) = state.viewed(0);
        let rows = view.changed_rows(tabs, tab);
        let is_left = rows.is_some();
        state.answer(rows.unwrap_or_default(), []);
        is_left as u32
    })
}

/// The input is the shown text and the counted text of a change with each code, up to the first one that is empty, and then of each row of `read_changes`.
#[unsafe(no_mangle)]
extern "C" fn set_changes(tab: u8) {
    with(|state| {
        let input = std::mem::take(&mut state.input);
        let (_, view) = state.viewed(0);
        view.set_changes(tab, Argument(&input));
    })
}
