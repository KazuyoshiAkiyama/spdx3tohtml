//! The kernel of the trial: one document in linear memory. JS writes an argument into `input(length)`, calls, and reads the words of `result()`.

mod base64;
mod cells;
mod collate;
mod neighbors;
mod packages;
mod security;
mod tabs;
mod view;

use core::cell::RefCell;
use core::pin::Pin;
use core::task::{Context, Poll, Waker};
use spdx3_rs::column::Bits;
use spdx3_rs::encode::Encoder;
use spdx3_rs::export::Export;
use spdx3_rs::image::Image;
use spdx3_rs::index::{FROM, TO};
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
    opening: Option<Pin<Box<dyn Future<Output = Tabs>>>>,
    document: Tabs,
    view: View,
    lowered: Lowered,
    export: Export,
    encoder: Option<Encoder>,
    /// What the encoder made.
    image: Image,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::default();
}

/// Each exported function works in here, and none calls another one.
fn with<T>(work: impl FnOnce(&mut State) -> T) -> T {
    STATE.with_borrow_mut(work)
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
    with(|state| {
        state.input = vec![0; length];
        state.input.as_mut_ptr()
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
        state.result = [0, 0, state.input.as_ptr() as u32, state.input.len() as u32];
    })
}

/// The answer is the room for the next bytes of the page. The next call reads them. The store is ready when the room is empty.
#[unsafe(no_mangle)]
extern "C" fn read_page() {
    with(|state| {
        let room = state.reader.next();
        state.result = [room.as_mut_ptr() as u32, room.len() as u32, 0, 0];
        if room.is_empty() {
            state.store = core::mem::take(&mut state.reader).store;
        }
    })
}

/// The input is the tab of each kind. The work comes in steps: 0 asks for the next call, which reads no input.
/// The answer of the last one is the number of elements, the number of ids, the element of the document or NONE, and the rows of each tab.
#[unsafe(no_mangle)]
extern "C" fn build_index() -> u32 {
    with(|state| {
        let State { opening, store, input, .. } = state;
        let opening = opening.get_or_insert_with(|| Box::pin(Tabs::new(core::mem::take(store), core::mem::take(input))));
        let Poll::Ready(document) = opening.as_mut().poll(&mut Context::from_waker(Waker::noop())) else { return 0 };
        state.opening = None;
        state.view = View::default();
        let mut facts = vec![document.len() as u32, document.store.tails.count as u32, document.first_document];
        facts.extend(document.counts);
        state.document = document;
        state.answer(facts);
        1
    })
}

/// The answer is a section of the image that the encoder made, as bytes, by its number in SECTIONS.
#[unsafe(no_mangle)]
extern "C" fn section(number: u32) {
    with(|state| {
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
    })
}

/// The answer is the JSON of the kinds, before `build_index`.
#[unsafe(no_mangle)]
extern "C" fn kinds() {
    with(|state| {
        state.result = [0, 0, state.store.kinds.as_ptr() as u32, state.store.kinds.len() as u32];
    })
}

#[unsafe(no_mangle)]
extern "C" fn root() {
    with(|state| {
        state.result = [0, 0, state.document.store.root.as_ptr() as u32, state.document.store.root.len() as u32];
    })
}

/// The input is cells. The answer is the start of the text of each and the end of the last, and the texts.
#[unsafe(no_mangle)]
extern "C" fn texts() {
    with(|state| {
        state.bytes.clear();
        let mut start = vec![0];
        for word in words_of(&state.input) {
            state.document.store.push_text(&mut state.bytes, word);
            start.push(state.bytes.len() as u32);
        }
        state.answer(start);
    })
}

/// The answer is all strings whose lower case the kernel does not know, each with a byte 0 behind it.
#[unsafe(no_mangle)]
extern "C" fn foreign() {
    with(|state| {
        (state.lowered, state.bytes) = Lowered::ask(&state.document.store);
        state.answer(Vec::new());
    })
}

/// The input is the answer of `foreign` in lower case.
#[unsafe(no_mangle)]
extern "C" fn set_lowered() {
    with(|state| {
        state.lowered.set(&state.document.store, &state.input);
        state.document.document.store.wide = Vec::new();
        state.bytes = Vec::new();
    })
}

/// The input is the needle in lower case.
#[unsafe(no_mangle)]
extern "C" fn search() {
    with(|state| {
        let found = state.document.search(&state.lowered, &state.input);
        state.answer(found);
    })
}

/// The input is the question of `View::ask`. The answer is the number of rows before and after the filters.
#[unsafe(no_mangle)]
extern "C" fn view() {
    with(|state| {
        let counts = state.view.ask(&state.document, &state.lowered, &state.input);
        state.answer(counts.map(|count| count as u32).to_vec());
    })
}

/// The elements of the shown rows.
#[unsafe(no_mangle)]
extern "C" fn shown() {
    with(|state| {
        state.answer(state.view.elements());
    })
}

#[unsafe(no_mangle)]
extern "C" fn rows(from: usize, count: usize) {
    with(|state| {
        let (words, bytes) = state.view.rows(&state.document, from, count);
        state.bytes = bytes;
        state.answer(words);
    })
}

/// The input is the weights of the characters. The answer is the ends of the texts that JS has to rank, and the texts.
#[unsafe(no_mangle)]
extern "C" fn rank(tab: u8, column: usize) {
    with(|state| {
        let weights = state.input[..].try_into().unwrap();
        let ends = state.view.rank(&state.document, tab, column, weights, &mut state.bytes);
        state.answer(ends);
    })
}

#[unsafe(no_mangle)]
extern "C" fn set_ranks(tab: u8, column: usize) {
    with(|state| {
        state.view.set_ranks(&state.document, tab, column, &words_of(&state.input));
    })
}

#[unsafe(no_mangle)]
extern "C" fn facets(column: usize) {
    with(|state| {
        let values = state.view.facets(&state.document, column, &mut state.bytes);
        state.answer(values);
    })
}

/// The input is `words` words and then bytes, as `Cells::give` reads them.
#[unsafe(no_mangle)]
extern "C" fn give(words: usize) {
    with(|state| {
        let (words, bytes) = state.input.split_at(words * 4);
        state.view.give(&words_of(words), bytes);
    })
}

/// The answer is the elements that the findings about vulnerabilities come from, and the JSON of what the findings need of each, with a comma between them.
#[unsafe(no_mangle)]
extern "C" fn security() {
    with(|state| {
        let elements = state.document.security();
        state.bytes = state.document.write_security(&elements);
        state.answer(elements);
    })
}

#[unsafe(no_mangle)]
extern "C" fn package_counts() {
    with(|state| {
        state.answer(state.document.package_counts());
    })
}

/// The input is keys. The answer is the start of the list of each and the end of the last, then the lists.
/// Lists of elements: 0 dependencies, 1 contents, 2 owners. Lists of (id or element, code): 3 links out of an element, 4 links into an id.
#[unsafe(no_mangle)]
extern "C" fn lists(which: u32) {
    with(|state| {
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
    })
}

/// The first element with the id, or NONE.
#[unsafe(no_mangle)]
extern "C" fn owner(id: u32) -> u32 {
    with(|state| state.document.owner(id))
}

#[unsafe(no_mangle)]
extern "C" fn scope(element: u32) {
    with(|state| {
        state.answer(state.document.scope(element));
    })
}

#[unsafe(no_mangle)]
extern "C" fn neighbors(element: u32) {
    with(|state| {
        state.answer(state.document.neighbors(element));
    })
}

#[unsafe(no_mangle)]
extern "C" fn license_users(element: u32) -> u32 {
    with(|state| state.document.license_users(element))
}

/// Gives the element to go on with. The answer is the JSON.
#[unsafe(no_mangle)]
extern "C" fn export(from: u32, size: usize) -> u32 {
    with(|state| {
        let next = state.document.export(&mut state.export, &mut state.bytes, from, size);
        state.answer(Vec::new());
        next
    })
}

#[unsafe(no_mangle)]
extern "C" fn encode_start() {
    with(|state| {
        state.encoder = Some(Encoder::new());
    })
}

/// The input is a chunk of the document. 0, or the number of a reason in Refused.
#[unsafe(no_mangle)]
extern "C" fn encode_chunk() -> u32 {
    with(|state| {
        let chunk = core::mem::take(&mut state.input);
        state.encoder.as_mut().map_or(1, |encoder| encoder.chunk(&chunk).map_or_else(|refused| refused as u32, |()| 0))
    })
}

/// Makes the image of the chunks. The same answers as encode_chunk.
#[unsafe(no_mangle)]
extern "C" fn encode_end() -> u32 {
    with(|state| {
        let Some(encoder) = state.encoder.take() else { return 1 };
        match encoder.finish() {
            Ok(image) => {
                state.image = image;
                0
            }
            Err(refused) => refused as u32,
        }
    })
}
