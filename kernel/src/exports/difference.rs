//! The comparison with the older document.

use crate::argument::{Argument, words_of};
use crate::difference::{Detail, Difference, Kind};
use crate::matching::Matching;
use crate::state::with;
use spdx3_rs::{Text, json_string};
use std::rc::Rc;
use std::task::{Context, Poll, Waker};

/// Starts to compare the older document with the version that is shown, and drops a comparison that was not finished. The input is the classes of the schema that are no Element, each on a line. An edit, an undo and a redo drop it too.
#[unsafe(no_mangle)]
extern "C" fn start_comparing() {
    with(|state| {
        let names = str::from_utf8(&state.input).expect("names of the schema");
        let classes = names.split('\n').map(String::from).collect();
        let older = state.older.clone().expect("the older document is open");
        let shown = state.made().tabs.clone();
        state.comparing = Some(Box::pin(Difference::new(older, shown, Rc::new(classes))));
    });
}

/// Does a part of the comparison. 1 if more is left.
#[unsafe(no_mangle)]
extern "C" fn compare_next() -> u32 {
    with(|state| {
        let comparing = state.comparing.as_mut().expect("a comparison was started");
        let mut context = Context::from_waker(Waker::noop());
        let Poll::Ready(difference) = comparing.as_mut().poll(&mut context) else {
            return 1;
        };
        state.comparing = None;
        state.made().difference = Some(difference.into());
        0
    })
}

/// The answer is five lists: the nodes of the elements with a change, the code of each change, the rows with a change as the node of the relationship and the places of its two ends, their codes, and pairs of a node of the older document and its partner in the shown one.
#[unsafe(no_mangle)]
extern "C" fn changes(is_older: u32) {
    with(|state| {
        let difference = state.difference();
        let changes = match is_older {
            1 => &difference.before,
            _ => &difference.after,
        };
        let elements = || {
            let elements = (0..).zip(&changes.elements);
            elements.filter_map(|(node, change)| Some((node, (*change)?.code())))
        };
        let rows = changes.rows.iter();
        let partners = (0..).zip(&difference.matching.partners);
        let lists = [
            elements().map(|(node, _)| node).collect(),
            elements().map(|(_, code)| code).collect(),
            rows.clone()
                .flat_map(|row| [row.node, row.at[0], row.at[1]])
                .collect(),
            rows.map(|row| row.change.code()).collect(),
            partners
                .filter_map(|(was, is)| Some([was, (*is)?]))
                .flatten()
                .collect(),
        ];
        state.answer(lists, []);
    })
}

/// The answer is a JSON array of the details of a changed element of the shown document, or with the places of two ends of a changed row of a relationship. The first place is u32::MAX for an element.
#[unsafe(no_mangle)]
extern "C" fn change_details(node: u32, from: u32, to: u32) {
    with(|state| {
        let difference = state.difference();
        let details = difference.details(node, (from != u32::MAX).then_some([from, to]));
        let texts: Vec<_> = details
            .iter()
            .map(|detail| difference.json(detail))
            .collect();
        state.answer([], format!("[{}]", texts.join(",")));
    })
}

/// The input is nodes. The answer is a JSON array of texts for their ids, by which findings of the two documents are compared.
#[unsafe(no_mangle)]
extern "C" fn id_texts(is_older: u32) {
    with(|state| {
        let nodes = words_of(&state.input);
        let Matching { old, now, .. } = &state.difference().matching;
        let side = if is_older == 1 { old } else { now };
        let texts = nodes.into_iter().map(|node| {
            let mut text = String::new();
            let id = side.source.tabs.node(node).id();
            side.write_end(&mut text, id.map(Text::id));
            json_string(&text)
        });
        let texts: Vec<_> = texts.collect();
        state.answer([], format!("[{}]", texts.join(",")));
    })
}

/// The input is changes of statuses, each as the node of a product of the shown document, the vulnerability, and the status before and after. They come after the other details, so this is called once.
#[unsafe(no_mangle)]
extern "C" fn note_statuses() {
    with(|state| {
        let input = std::mem::take(&mut state.input);
        let mut argument = Argument(&input);
        let difference = state.noted();
        while !argument.is_empty() {
            let node = argument.word();
            let [vulnerability, before, after] = [0; 3].map(|_| argument.text().to_string());
            // An added element has no details.
            if difference.matching.bases[node as usize].is_none() {
                continue;
            }
            let detail = Detail::Status {
                vulnerability,
                before,
                after,
            };
            difference.elements.entry(node).or_default().push(detail);
            if let Some(change) = &mut difference.after.elements[node as usize] {
                change.kind = Kind::Changed;
            }
        }
    })
}
