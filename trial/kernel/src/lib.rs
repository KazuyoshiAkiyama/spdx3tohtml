//! The kernel of the trial: one document in linear memory. JS writes an argument into `input(length)`, calls, and reads the words of `result()`.

mod cells;
mod collate;
mod neighbors;
mod packages;
mod security;
mod tabs;
mod view;

use core::cell::UnsafeCell;
use spdx3_rs::column::Bits;
use spdx3_rs::encode::Encoder;
use spdx3_rs::export::Export;
use spdx3_rs::image::Image;
use spdx3_rs::index::{Document, FROM, TO};
use spdx3_rs::page::Reader;
use spdx3_rs::search::Lowered;
use spdx3_rs::store::Store;
use tabs::Tabs;
use view::View;

#[derive(Default)]
struct State {
    input: Vec<u8>,
    words: Vec<u32>,
    bytes: Vec<u8>,
    result: [u32; 4],
    reader: Reader,
    /// The store of the page until `build_index` takes it.
    store: Store,
    document: Tabs,
    view: View,
    lowered: Lowered,
    export: Export,
    encoder: Option<Encoder>,
    /// What the encoder made.
    image: Image,
}

struct Global(UnsafeCell<Option<State>>);
// SAFETY: an instance has one thread.
unsafe impl Sync for Global {}
static STATE: Global = Global(UnsafeCell::new(None));

fn state() -> &'static mut State {
    // SAFETY: no exported function calls another one, so only one reference lives at a time.
    unsafe { (*STATE.0.get()).get_or_insert_default() }
}

fn words_of(bytes: &[u8]) -> Vec<u32> {
    bytes.chunks_exact(4).map(|word| u32::from_le_bytes(word.try_into().unwrap())).collect()
}

impl State {
    fn answer(&mut self, words: Vec<u32>) {
        self.words = words;
        self.result = [self.words.as_ptr() as u32, self.words.len() as u32, self.bytes.as_ptr() as u32, self.bytes.len() as u32];
    }
}

/// Room for an argument of `length` bytes.
#[unsafe(no_mangle)]
extern "C" fn input(length: usize) -> *mut u8 {
    let state = state();
    state.input = vec![0; length];
    state.input.as_mut_ptr()
}

/// Address and length of the words of the last answer, then of its bytes. The next call may move them.
#[unsafe(no_mangle)]
extern "C" fn result() -> *const u32 {
    state().result.as_ptr()
}

/// The answer is the room for the next bytes of the page. The next call reads them. The document is there when the room is empty.
#[unsafe(no_mangle)]
extern "C" fn read_page() {
    let state = state();
    let room = state.reader.next();
    state.result = [room.as_mut_ptr() as u32, room.len() as u32, 0, 0];
    if room.is_empty() {
        state.store = core::mem::take(&mut state.reader).store;
    }
}

/// The input is the tab of each kind.
/// The answer is the number of elements, the number of ids, the element of the document or NONE, and the rows of each tab.
#[unsafe(no_mangle)]
extern "C" fn build_index() {
    let state = state();
    state.document = Tabs::new(Document::new(core::mem::take(&mut state.store)), &state.input);
    state.view = View::default();
    let document = &state.document;
    let mut facts = vec![document.len() as u32, document.store.tails.count as u32, document.first_document];
    facts.extend(document.counts);
    state.answer(facts);
}

/// The answer is a section of the image that the encoder made, as bytes, by its number in SECTIONS.
#[unsafe(no_mangle)]
extern "C" fn section(number: u32) {
    let state = state();
    let image = &state.image;
    let words = |words: &[u32]| [0, 0, words.as_ptr() as u32, words.len() as u32 * 4];
    let bytes = |bytes: &[u8]| [0, 0, bytes.as_ptr() as u32, bytes.len() as u32];
    state.result = match number {
        0 => words(&image.group_of),
        1 => words(&image.groups),
        2 => words(&image.pattern),
        3 => words(&image.column_at),
        4 => words(&image.values),
        5 => words(&image.shape_start),
        6 => words(&image.shape_keys),
        7 => words(&image.keys.start),
        8 => bytes(&image.keys.bytes),
        9 => words(&image.texts.start),
        10 => bytes(&image.texts.bytes),
        11 => words(&image.prefix_of),
        12 => words(&image.tails.start),
        13 => bytes(&image.tails.bytes),
        14 => words(&image.prefixes.start),
        15 => bytes(&image.prefixes.bytes),
        16 => words(&image.wide),
        17 => words(&image.special),
        18 => bytes(&image.root),
        _ => bytes(&image.kinds),
    };
}

/// The answer is the JSON of the kinds, before `build_index`.
#[unsafe(no_mangle)]
extern "C" fn kinds() {
    let state = state();
    state.result = [0, 0, state.store.kinds.as_ptr() as u32, state.store.kinds.len() as u32];
}

#[unsafe(no_mangle)]
extern "C" fn root() {
    let state = state();
    state.result = [0, 0, state.document.store.root.as_ptr() as u32, state.document.store.root.len() as u32];
}

/// The input is cells. The answer is the start of the text of each and the end of the last, and the texts.
#[unsafe(no_mangle)]
extern "C" fn texts() {
    let state = state();
    state.bytes.clear();
    let mut start = vec![0];
    for word in words_of(&state.input) {
        state.document.store.push_text(&mut state.bytes, word);
        start.push(state.bytes.len() as u32);
    }
    state.answer(start);
}

/// The answer is all strings whose lower case the kernel does not know, each with a byte 0 behind it.
#[unsafe(no_mangle)]
extern "C" fn foreign() {
    let state = state();
    (state.lowered, state.bytes) = Lowered::ask(&state.document.store);
    state.answer(Vec::new());
}

/// The input is the answer of `foreign` in lower case.
#[unsafe(no_mangle)]
extern "C" fn set_lowered() {
    let state = state();
    state.lowered.set(&state.document.store, &state.input);
    state.document.document.store.wide = Vec::new();
    state.bytes = Vec::new();
}

/// The input is the needle in lower case.
#[unsafe(no_mangle)]
extern "C" fn search() {
    let state = state();
    let found = state.document.search(&state.lowered, &state.input);
    state.answer(found);
}

/// The input is the question of `View::ask`. The answer is the number of rows before and after the filters.
#[unsafe(no_mangle)]
extern "C" fn view() {
    let state = state();
    let counts = state.view.ask(&state.document, &state.lowered, &state.input);
    state.answer(counts.map(|count| count as u32).to_vec());
}

/// The elements of the shown rows.
#[unsafe(no_mangle)]
extern "C" fn shown() {
    let state = state();
    state.answer(state.view.elements());
}

#[unsafe(no_mangle)]
extern "C" fn rows(from: usize, count: usize) {
    let state = state();
    let (words, bytes) = state.view.rows(&state.document, from, count);
    state.bytes = bytes;
    state.answer(words);
}

/// The input is the weights of the characters. The answer is the ends of the texts that JS has to rank, and the texts.
#[unsafe(no_mangle)]
extern "C" fn rank(tab: u8, column: usize) {
    let state = state();
    let weights = state.input[..].try_into().unwrap();
    let ends = state.view.rank(&state.document, tab, column, weights, &mut state.bytes);
    state.answer(ends);
}

#[unsafe(no_mangle)]
extern "C" fn set_ranks(tab: u8, column: usize) {
    let state = state();
    state.view.set_ranks(&state.document, tab, column, &words_of(&state.input));
}

#[unsafe(no_mangle)]
extern "C" fn facets(column: usize) {
    let state = state();
    let values = state.view.facets(&state.document, column, &mut state.bytes);
    state.answer(values);
}

/// The input is `words` words and then bytes, as `Cells::give` reads them.
#[unsafe(no_mangle)]
extern "C" fn give(words: usize) {
    let state = state();
    let (words, bytes) = state.input.split_at(words * 4);
    state.view.cells.give(&words_of(words), bytes);
}

/// The answer is the elements that the findings about vulnerabilities come from, and the JSON of each with a comma between them.
#[unsafe(no_mangle)]
extern "C" fn security() {
    let state = state();
    let elements = state.document.security();
    state.bytes = state.document.write_elements(&elements);
    state.answer(elements);
}

#[unsafe(no_mangle)]
extern "C" fn package_counts() {
    let state = state();
    state.answer(state.document.package_counts());
}

/// The input is keys. The answer is the start of the list of each and the end of the last, then the lists.
/// Lists of elements: 0 dependencies, 1 contents, 2 owners. Lists of (id or element, code): 3 links out of an element, 4 links into an id.
#[unsafe(no_mangle)]
extern "C" fn lists(which: u32) {
    let state = state();
    let document = &state.document;
    let keys = words_of(&state.input);
    let mut seen = Bits::new(document.len());
    let mut words = vec![0; keys.len() + 1];
    for (at, &key) in keys.iter().enumerate() {
        match which {
            0 => words.extend(document.dependencies(key)),
            1 => {
                let from = words.len();
                words.extend(document.contents(key, &mut seen));
                words[from..].sort_unstable();
            }
            2 => words.extend(document.owners(key)),
            3 => {
                words.extend(document.sources(key).flat_map(|id| [id, FROM as u32]));
                words.extend(document.targets(key).flat_map(|id| [id, TO as u32]));
                words.extend(document.references(key).into_iter().flat_map(|(id, code)| [id, code as u32]));
            }
            _ => words.extend(document.index.ends_into.get(key as usize).chain(document.index.references_into.get(key as usize)).flat_map(|(element, code)| [element, code as u32])),
        }
        words[at + 1] = (words.len() - keys.len() - 1) as u32;
    }
    state.answer(words);
}

/// The first element with the id, or NONE.
#[unsafe(no_mangle)]
extern "C" fn owner(id: u32) -> u32 {
    state().document.owner(id)
}

#[unsafe(no_mangle)]
extern "C" fn scope(element: u32) {
    let state = state();
    state.answer(state.document.scope(element));
}

#[unsafe(no_mangle)]
extern "C" fn neighbors(element: u32) {
    let state = state();
    state.answer(state.document.neighbors(element));
}

#[unsafe(no_mangle)]
extern "C" fn license_users(element: u32) -> u32 {
    state().document.license_users(element)
}

/// Gives the element to go on with. The answer is the JSON.
#[unsafe(no_mangle)]
extern "C" fn export(from: u32, size: usize) -> u32 {
    let state = state();
    let next = state.document.export(&mut state.export, &mut state.bytes, from, size);
    state.answer(Vec::new());
    next
}

#[unsafe(no_mangle)]
extern "C" fn encode_start() {
    let state = state();
    state.encoder = Some(Encoder::new());
}

/// The input is a chunk of the document. 0, or the number of a reason in Refused.
#[unsafe(no_mangle)]
extern "C" fn encode_chunk() -> u32 {
    let state = state();
    let chunk = core::mem::take(&mut state.input);
    state.encoder.as_mut().map_or(1, |encoder| encoder.chunk(&chunk).map_or_else(|refused| refused as u32, |()| 0))
}

/// Makes the image of the chunks. The same answers as encode_chunk.
#[unsafe(no_mangle)]
extern "C" fn encode_end() -> u32 {
    let state = state();
    let Some(encoder) = state.encoder.take() else { return 1 };
    match encoder.finish() {
        Ok(image) => {
            state.image = image;
            0
        }
        Err(refused) => refused as u32,
    }
}
