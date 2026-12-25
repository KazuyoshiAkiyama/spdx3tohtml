//! The kernel of the trial: one document in linear memory. JS writes an argument into `input(length)`, calls, and reads the words of `result()`.

mod column;
mod encode;
mod export;
mod files;
mod image;
mod index;
mod packages;
mod page;
mod relations;
mod search;
mod store;

use core::cell::UnsafeCell;
use encode::Encoder;
use export::Export;
use column::Bits;
use image::Image;
use index::{Document, FROM, TO, Tables};
use page::Reader;
use search::Lowered;

#[derive(Default)]
struct State {
    input: Vec<u8>,
    words: Vec<u32>,
    bytes: Vec<u8>,
    result: [u32; 4],
    reader: Reader,
    document: Document,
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
        state.document = Document { store: core::mem::take(&mut state.reader).store, ..Default::default() };
    }
}

/// The input is a link code for each key, a role for each key, then 4 words for each kind.
/// The answer is the number of elements, the number of ids, the element of the document or NONE, and the rows of each tab.
#[unsafe(no_mangle)]
extern "C" fn build_index() {
    let state = state();
    let input = core::mem::take(&mut state.input);
    let (link, rest) = input.split_at(state.document.store.keys.len());
    let (role, kinds) = rest.split_at(link.len());
    state.document.build_index(Tables { link: link.to_vec(), role: role.to_vec(), kinds: words_of(kinds) });
    let document = &state.document;
    let mut facts = vec![document.len() as u32, document.store.tails.count as u32, document.index.document];
    facts.extend(document.index.counts);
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

/// The answer is what JS needs of an open document: 0 the starts and the bytes of the names of keys, 1 the kinds, 2 the root.
#[unsafe(no_mangle)]
extern "C" fn names(number: u32) {
    let state = state();
    let store = &state.document.store;
    let bytes = |bytes: &[u8]| [0, 0, bytes.as_ptr() as u32, bytes.len() as u32];
    state.result = match number {
        0 => [store.keys.start.as_ptr() as u32, store.keys.start.len() as u32, store.keys.bytes.as_ptr() as u32, store.keys.bytes.len() as u32],
        1 => bytes(&store.kinds),
        _ => bytes(&store.root),
    };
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
    state.document.store.wide = Vec::new();
    state.answer(Vec::new());
}

/// The input is the answer of `foreign` in lower case.
#[unsafe(no_mangle)]
extern "C" fn set_lowered() {
    let state = state();
    state.lowered.set(&state.document.store, &state.input);
    state.bytes = Vec::new();
}

/// The input is the needle in lower case.
#[unsafe(no_mangle)]
extern "C" fn search(files: bool) {
    let state = state();
    let found = if files { state.document.search_files(&state.lowered, &state.input) } else { state.document.search(&state.lowered, &state.input) };
    state.answer(found);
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
            2 => words.extend(document.owners(key, &mut seen)),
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

/// The input is the names whose strings are ids, one in each line.
#[unsafe(no_mangle)]
extern "C" fn encode_start() {
    let state = state();
    state.encoder = Some(Encoder::new(&state.input));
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
