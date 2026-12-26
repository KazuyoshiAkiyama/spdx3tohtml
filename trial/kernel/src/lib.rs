//! The kernel: one document in linear memory, with the states that its edits lead to. JS writes an argument into `input(length)`, calls, and reads the answer that `result()` leads to.

mod base64;
mod cells;
mod collate;
mod columns;
mod edits;
mod packages;
mod passage;
mod security;
mod state;
mod tabs;
mod view;

use cells::Given;
use passage::Argument;
use spdx3_rs::{ImageReader, JsonForm, WriteOptions, set_hash_seed};
use state::{Made, State, weights_of, with, words_of};
use std::rc::Rc;
use tabs::{Property, Tabs};
use view::View;

/// For `spdx3_rs::set_hash_seed`, before a document is opened or read.
#[unsafe(no_mangle)]
extern "C" fn seed(seed: u64) {
    set_hash_seed(seed);
}

/// Room for an argument of `length` bytes.
#[unsafe(no_mangle)]
extern "C" fn input(length: usize) -> *mut u8 {
    with(|state| {
        state.input = vec![0; length];
        state.input.as_mut_ptr()
    })
}

/// Room for an image of `length` bytes, which stays in its place until the first `open_image`.
#[unsafe(no_mangle)]
extern "C" fn image_room(length: usize) -> *mut u8 {
    with(|state| {
        state.image = vec![0; length];
        state.image.as_mut_ptr()
    })
}

/// Address and length of the places of the lists of the last answer, then of its bytes. A place is the address and the length of a list. The next call may move all of them.
#[unsafe(no_mangle)]
extern "C" fn result() -> *const u32 {
    with(|state| state.result.as_ptr())
}

/// The input is base64, whole groups of 4 characters. The answer is its bytes.
#[unsafe(no_mangle)]
extern "C" fn decode_base64() {
    with(|state| {
        base64::decode(&mut state.input);
        let bytes = std::mem::take(&mut state.input);
        state.answer([], bytes);
    })
}

/// Opens a part of the image in its room. 2 if more is left, and 1 if it cannot be read.
#[unsafe(no_mangle)]
extern "C" fn open_image() -> u32 {
    with(|state| {
        let reader = state.image_reader.get_or_insert_with(|| ImageReader::new(std::mem::take(&mut state.image)));
        let Some(read) = reader.next() else { return 2 };
        // Nothing of a document that was open before is left.
        read.map(|document| *state = State { document, ..State::default() }).is_err() as u32
    })
}

/// Makes a part of the tabs of the document. 1 if more is left. Else the answer is JSON: for each tab its columns, each as its name and the property that its cells show and edit, or "".
#[unsafe(no_mangle)]
extern "C" fn open_tabs() -> u32 {
    with(|state| {
        if state.opening.get_or_insert_with(|| Tabs::new(state.document.clone())).read() {
            return 1;
        }
        state.add_version(Rc::default());
        let columns = columns::TABS.map(|columns| columns.iter().map(|(name, reads)| [*name, reads.property().map_or("", Property::name)]).collect::<Vec<_>>());
        state.answer([], format!("{columns:?}"));
        0
    })
}

/// The answer is JSON: `counts` are the rows of each tab, `document` its node or null, `versions` the numbers of all versions with the place of the shown one in `now`, and `made` the number of what was made of it.
#[unsafe(no_mangle)]
extern "C" fn facts() {
    with(|state| {
        let (now, versions) = (state.now, state.versions.iter().map(|version| version.number).collect::<Vec<_>>());
        let Made { number, tabs, .. } = state.made();
        let document = tabs.first_document.map_or("null".into(), |node| node.to_string());
        let facts = format!(r#"{{"counts":{:?},"document":{document},"versions":{versions:?},"now":{now},"made":{number}}}"#, tabs.counts);
        state.answer([], facts);
    })
}

/// The input is the question of `View::ask`. The answer is the number of rows before and after the filters.
#[unsafe(no_mangle)]
extern "C" fn view() {
    with(|state| {
        let question = std::mem::take(&mut state.input);
        let Made { tabs, view, .. } = state.made();
        let counts = view.ask(tabs, Argument(&question));
        state.answer([counts.to_vec()], []);
    })
}

/// The nodes of the shown rows.
#[unsafe(no_mangle)]
extern "C" fn shown() {
    with(|state| {
        let nodes = state.made().view.nodes();
        state.answer([nodes], []);
    })
}

#[unsafe(no_mangle)]
extern "C" fn rows(from: usize, count: usize) {
    with(|state| {
        let Made { tabs, view, .. } = state.made();
        let (lists, texts) = view.rows(tabs, from, count);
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
        let ends = view.rank(tabs, tab, column, &weights, &mut texts);
        state.answer([ends], texts);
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
extern "C" fn facets(column: usize) {
    with(|state| {
        let weights = weights_of(&state.input);
        let Made { tabs, view, .. } = state.made();
        let (lists, texts) = view.facets(tabs, column, &weights);
        state.answer(lists, texts);
    })
}

/// The input is tab, column, node, shown text and counted text of each text, ascending by the first three. They take the place of the ones before.
#[unsafe(no_mangle)]
extern "C" fn give() {
    with(|state| {
        let mut given = Given::default();
        let mut argument = Argument(&state.input);
        while !argument.is_empty() {
            given.add([argument.word(), argument.word(), argument.word()], argument.text(), argument.text());
        }
        let given = Rc::new(given);
        state.versions[state.now].given = given.clone();
        state.made().view = View::new(given);
    })
}

/// The answer is that of `Tabs::security`.
#[unsafe(no_mangle)]
extern "C" fn security() {
    with(|state| {
        let (nodes, json) = state.made().tabs.security();
        state.answer([nodes], json);
    })
}

/// The input is nodes. The answer is the JSON of a list of them.
#[unsafe(no_mangle)]
extern "C" fn elements() {
    with(|state| {
        let nodes = words_of(&state.input);
        let tabs = &state.made().tabs;
        let objects: Vec<String> = nodes.into_iter().map(|node| tabs.node(node).object().to_string()).collect();
        state.answer([], format!("[{}]", objects.join(",")));
    })
}

/// The answer is that of `Tabs::frame`.
#[unsafe(no_mangle)]
extern "C" fn frame() {
    with(|state| {
        let nodes = state.made().tabs.frame();
        state.answer([nodes], []);
    })
}

/// The input is an id. 1 if it is defined as `Tabs::is_defined` says. The answer is the nodes that have it.
#[unsafe(no_mangle)]
extern "C" fn defined() -> u32 {
    with(|state| {
        let id = String::from_utf8(std::mem::take(&mut state.input)).expect("JS writes UTF-8");
        let tabs = &state.made().tabs;
        let (nodes, is_defined) = (tabs.document.all(&id).map(|node| node.at().into()).collect(), tabs.is_defined(&id));
        state.answer([nodes], []);
        is_defined as u32
    })
}

/// The input is the operations of `edits::change_of`. The answer is the nodes that they were for, or with 1 the reason why they are refused.
#[unsafe(no_mangle)]
extern "C" fn edit() -> u32 {
    with(|state| {
        let change = edits::change_of(Argument(&state.input));
        state.apply(change)
    })
}

/// Removes a node as `Tabs::removal` says. The same answer as `edit`.
#[unsafe(no_mangle)]
extern "C" fn remove(node: u32) -> u32 {
    with(|state| {
        let change = state.made().tabs.removal(node);
        state.apply(change)
    })
}

/// Shows the version before with 0, or the one behind with 1, if it is there.
#[unsafe(no_mangle)]
extern "C" fn step(forward: u32) {
    with(|state| {
        let way = if forward == 1 { Some(state.now) } else { state.now.checked_sub(1) };
        if let Some(way) = way
            && let Some(undo) = state.ways.get_mut(way)
        {
            state.document.revert(undo).expect("the ways are taken in their order");
            state.show(if forward == 1 { way + 1 } else { way });
        }
    })
}

/// Starts to write the document that is shown. Edits after that do not change what is written.
#[unsafe(no_mangle)]
extern "C" fn export() {
    with(|state| {
        let options = WriteOptions::default().form(JsonForm::JavaScript).indent(2);
        state.pieces = Some(state.document.clone().into_json_pieces(&options));
    })
}

/// The answer is the next piece of about `size` bytes, a line end as the last one, and then nothing.
#[unsafe(no_mangle)]
extern "C" fn export_next(size: usize) {
    with(|state| {
        let mut piece = Vec::with_capacity(size + size / 8);
        if let Some(pieces) = &mut state.pieces
            && !pieces.next(&mut piece, size)
        {
            piece.push(b'\n');
            state.pieces = None;
        }
        state.answer([], piece);
    })
}

/// The input is the next bytes of a document. 1 if it is refused, and the answer is the reason.
#[unsafe(no_mangle)]
extern "C" fn read() -> u32 {
    with(|state| {
        let result = state.reader.get_or_insert_default().push(&state.input);
        let error = result.err().map(|error| error.to_string());
        state.answer([], error.clone().unwrap_or_default());
        error.is_some() as u32
    })
}

/// The answer is what the reader noticed and the image of the document of `read`, or with 1 the reason why it is refused.
#[unsafe(no_mangle)]
extern "C" fn image() -> u32 {
    with(|state| match state.reader.take().unwrap_or_default().finish() {
        Ok(document) => {
            let report = document.report();
            state.answer([vec![report.replaced_utf8 as u32, report.replaced_surrogates as u32, report.inexact_numbers as u32]], document.to_image());
            0
        }
        Err(error) => {
            state.answer([], error.to_string());
            1
        }
    })
}
