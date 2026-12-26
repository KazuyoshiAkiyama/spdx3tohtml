//! The kernel: one document in linear memory, with the states that its edits lead to. JS writes an argument into `input(length)`, calls, and reads the words of `result()`.

mod base64;
mod cells;
mod collate;
mod columns;
mod edits;
mod packages;
mod passage;
mod security;
mod tabs;
mod view;

use cells::Given;
use collate::Weights;
use passage::Argument;
use spdx3_rs::{Change, Document, ImageError, JsonForm, JsonPieces, Reader, Undo, WriteOptions};
use std::cell::RefCell;
use std::pin::Pin;
use std::rc::Rc;
use std::task::{Context, Poll, Waker};
use tabs::Tabs;
use view::View;

/// The states that can be taken back, as HISTORY_LIMIT of src/app/page-commands.ts.
const HISTORY: usize = 100;

/// The nodes of all the versions on each side of the shown one that keep what was made of them.
const NODES_MADE: usize = 1_000_000;

/// A state of the document.
struct Version {
    /// No other version has it.
    number: u32,
    given: Rc<Given>,
    made: Option<Made>,
}

/// What is made of a version when it is shown.
struct Made {
    /// The place of this one among all that were made.
    number: u32,
    tabs: Tabs,
    view: View,
}

#[derive(Default)]
struct State {
    input: Vec<u8>,
    image: Vec<u8>,
    /// The document of `image` while it is read.
    reading: Option<Pin<Box<dyn Future<Output = Result<Document, ImageError>>>>>,
    words: Vec<u32>,
    bytes: Vec<u8>,
    result: [u32; 4],
    /// The version that is shown, without an index, which only the copies in `Made` have.
    document: Document,
    /// The tabs of the first version while they are made.
    opening: Option<Tabs>,
    versions: Vec<Version>,
    /// The place of the version that is shown.
    now: usize,
    /// The ways between each version and the next one.
    ways: Vec<Undo>,
    version_count: u32,
    made_count: u32,
    pieces: Option<JsonPieces>,
    reader: Option<Reader>,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::default();
}

/// Each exported function works in here, and none calls another one.
fn with<T>(work: impl FnOnce(&mut State) -> T) -> T {
    STATE.with_borrow_mut(work)
}

fn words_of(bytes: &[u8]) -> Vec<u32> {
    bytes.chunks_exact(4).map(|word| Argument(word).word()).collect()
}

fn weights_of(input: &[u8]) -> Weights {
    input.try_into().expect("a weight for each character of the table")
}

impl State {
    fn answer(&mut self, words: Vec<u32>, bytes: impl Into<Vec<u8>>) {
        (self.words, self.bytes) = (words, bytes.into());
        self.result = [self.words.as_ptr() as u32, self.words.len() as u32, self.bytes.as_ptr() as u32, self.bytes.len() as u32];
    }
    /// Puts a version behind the one that is shown, in place of those that were taken back.
    fn apply(&mut self, change: Change) -> u32 {
        match self.document.apply(change) {
            Ok(undo) => {
                self.answer(undo.changed().iter().map(|&node| node.into()).collect(), []);
                self.ways.truncate(self.now);
                self.ways.push(undo);
                let given = self.versions[self.now].given.clone();
                self.versions.truncate(self.now + 1);
                self.add_version(given);
                0
            }
            Err(error) => {
                self.answer(Vec::new(), error.to_string());
                1
            }
        }
    }
    fn add_version(&mut self, given: Rc<Given>) {
        self.version_count += 1;
        self.versions.push(Version { number: self.version_count, given, made: None });
        let oldest = self.versions.len().saturating_sub(HISTORY + 1);
        self.versions.drain(..oldest);
        self.ways.drain(..oldest);
        self.show(self.versions.len() - 1);
    }
    /// Makes what the version needs, and forgets that of the versions far away.
    fn show(&mut self, now: usize) {
        self.now = now;
        let near = NODES_MADE / self.document.len().max(1) + 1;
        for (at, version) in self.versions.iter_mut().enumerate() {
            version.made.take_if(|_| at.abs_diff(now) > near);
        }
        let Version { given, made, .. } = &mut self.versions[now];
        made.get_or_insert_with(|| {
            self.made_count += 1;
            let tabs = self.opening.take().unwrap_or_else(|| Tabs::new(self.document.clone())).finished();
            Made { number: self.made_count, tabs, view: View::new(given.clone()) }
        });
    }
    fn made(&mut self) -> &mut Made {
        self.versions[self.now].made.as_mut().expect("`show` made it")
    }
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

/// Address and length of the words of the last answer, then of its bytes. The next call may move them.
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
        state.answer(Vec::new(), bytes);
    })
}

/// Opens a part of the image in its room. 2 if more is left, and 1 if it cannot be read.
#[unsafe(no_mangle)]
extern "C" fn open_image() -> u32 {
    with(|state| {
        let reading = state.reading.get_or_insert_with(|| {
            let image = std::mem::take(&mut state.image);
            Box::pin(async move { Document::from_image_in_steps(&image).await })
        });
        let Poll::Ready(read) = reading.as_mut().poll(&mut Context::from_waker(Waker::noop())) else { return 2 };
        state.reading = None;
        read.map(|document| state.document = document).is_err() as u32
    })
}

/// Makes a part of the tabs of the document. 1 if more is left. Else the answer is JSON: the names of the columns of each tab.
#[unsafe(no_mangle)]
extern "C" fn open_tabs() -> u32 {
    with(|state| {
        if state.opening.get_or_insert_with(|| Tabs::new(state.document.clone())).read() {
            return 1;
        }
        state.add_version(Rc::default());
        let names = columns::TABS.map(|columns| columns.iter().map(|(name, _)| *name).collect::<Vec<_>>());
        state.answer(Vec::new(), format!("{names:?}"));
        0
    })
}

/// The answer is the rows of each tab, the node of the document or NONE, the number of the version, how many versions are before and behind it, and the number of what was made of it.
#[unsafe(no_mangle)]
extern "C" fn facts() {
    with(|state| {
        let (before, behind) = (state.now as u32, (state.versions.len() - 1 - state.now) as u32);
        let version = state.versions[state.now].number;
        let Made { number, tabs, .. } = state.made();
        let words = tabs.counts.into_iter().chain([tabs.first_document.unwrap_or(u32::MAX), version, before, behind, *number]).collect();
        state.answer(words, []);
    })
}

/// The input is the question of `View::ask`. The answer is the number of rows before and after the filters.
#[unsafe(no_mangle)]
extern "C" fn view() {
    with(|state| {
        let question = std::mem::take(&mut state.input);
        let Made { tabs, view, .. } = state.made();
        let counts = view.ask(tabs, Argument(&question));
        state.answer(counts.to_vec(), []);
    })
}

/// The nodes of the shown rows.
#[unsafe(no_mangle)]
extern "C" fn shown() {
    with(|state| {
        let nodes = state.made().view.nodes();
        state.answer(nodes, []);
    })
}

#[unsafe(no_mangle)]
extern "C" fn rows(from: usize, count: usize) {
    with(|state| {
        let Made { tabs, view, .. } = state.made();
        let (words, texts) = view.rows(tabs, from, count);
        state.answer(words, texts);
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
        state.answer(ends, texts);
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
        let mut texts = String::new();
        let values = view.facets(tabs, column, &weights, &mut texts);
        state.answer(values, texts);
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
        state.answer(nodes, json);
    })
}

/// The input is nodes. The answer is the JSON of a list of them.
#[unsafe(no_mangle)]
extern "C" fn elements() {
    with(|state| {
        let nodes = words_of(&state.input);
        let tabs = &state.made().tabs;
        let objects: Vec<String> = nodes.into_iter().map(|node| tabs.node(node).object().to_string()).collect();
        state.answer(Vec::new(), format!("[{}]", objects.join(",")));
    })
}

/// The answer is that of `Tabs::frame`.
#[unsafe(no_mangle)]
extern "C" fn frame() {
    with(|state| {
        let nodes = state.made().tabs.frame();
        state.answer(nodes, []);
    })
}

/// The input is an id. 1 if it is defined as `Tabs::is_defined` says. The answer is the nodes that have it.
#[unsafe(no_mangle)]
extern "C" fn defined() -> u32 {
    with(|state| {
        let id = String::from_utf8(std::mem::take(&mut state.input)).expect("JS writes UTF-8");
        let tabs = &state.made().tabs;
        let (nodes, is_defined) = (tabs.document.all(&id).map(|node| node.at().into()).collect(), tabs.is_defined(&id));
        state.answer(nodes, []);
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
        // The way behind the shown version, or the one before it.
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
        state.answer(Vec::new(), piece);
    })
}

/// The input is the next bytes of a document. 1 if it is refused, and the answer is the reason.
#[unsafe(no_mangle)]
extern "C" fn read() -> u32 {
    with(|state| {
        let result = state.reader.get_or_insert_default().push(&state.input);
        let error = result.err().map(|error| error.to_string());
        state.answer(Vec::new(), error.clone().unwrap_or_default());
        error.is_some() as u32
    })
}

/// The answer is what the reader noticed and the image of the document of `read`, or with 1 the reason why it is refused.
#[unsafe(no_mangle)]
extern "C" fn image() -> u32 {
    with(|state| match state.reader.take().unwrap_or_default().finish() {
        Ok(document) => {
            let report = document.report();
            state.answer(vec![report.replaced_utf8 as u32, report.replaced_surrogates as u32, report.inexact_numbers as u32], document.to_image());
            0
        }
        Err(error) => {
            state.answer(Vec::new(), error.to_string());
            1
        }
    })
}
