//! The kernel of the trial: one document in linear memory. JS writes an argument into `input(length)`, calls, and reads the words of `result()`.

mod encode;
mod export;
mod image;
mod index;
mod relations;
mod search;

use core::cell::UnsafeCell;
use encode::Encoder;
use export::Export;
use image::Strings;
use index::{Document, Tables};

#[derive(Default)]
struct State {
    input: Vec<u8>,
    words: Vec<u32>,
    bytes: Vec<u8>,
    result: [u32; 2],
    document: Document,
    lowered: Strings,
    export: Export,
    encoder: Option<Encoder>,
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
        self.result = [self.words.as_ptr() as u32, self.words.len() as u32];
    }
}

/// Room for an argument of `length` bytes.
#[unsafe(no_mangle)]
extern "C" fn input(length: usize) -> *mut u8 {
    let state = state();
    state.input = vec![0; length];
    state.input.as_mut_ptr()
}

/// Address and length of the last answer. The next call may move it.
#[unsafe(no_mangle)]
extern "C" fn result() -> *const u32 {
    state().result.as_ptr()
}

/// The input is a packed image.
#[unsafe(no_mangle)]
extern "C" fn unpack() {
    let state = state();
    let packed = core::mem::take(&mut state.input);
    state.document = Document { image: image::unpack(&packed), ..Default::default() };
}

/// The input is a link code for each key, a role for each key, then 4 words for each kind.
#[unsafe(no_mangle)]
extern "C" fn build_index() {
    let state = state();
    let input = core::mem::take(&mut state.input);
    let (link, rest) = input.split_at(state.document.image.keys.len());
    let (role, kinds) = rest.split_at(link.len());
    state.document.build_index(Tables { link: link.to_vec(), role: role.to_vec(), kinds: words_of(kinds) });
}

/// Address and length in bytes of a section of the image, by its number in SECTIONS, and of the arrays of the index after them. The number after those gives the element of the document, not an address.
#[unsafe(no_mangle)]
extern "C" fn section(number: u32) {
    let state = state();
    let (image, index) = (&state.document.image, &state.document.index);
    let words = |words: &[u32]| [words.as_ptr() as u32, words.len() as u32 * 4];
    let bytes = |bytes: &[u8]| [bytes.as_ptr() as u32, bytes.len() as u32];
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
        19 => bytes(&image.kinds),
        20 => words(&index.owner),
        21 => words(&index.out.start),
        22 => words(&index.out.items),
        23 => bytes(&index.out_code),
        24 => words(&index.into.start),
        25 => words(&index.into.items),
        26 => bytes(&index.into_code),
        27 => words(&index.contents.start),
        28 => words(&index.contents.items),
        29 => words(&index.owners.start),
        30 => words(&index.owners.items),
        31 => words(&index.counts),
        _ => [index.document, 0],
    };
}

/// The input is the start of each string of `wide` in lower case, one more word for the end, then the strings, each with a byte 0 behind it.
#[unsafe(no_mangle)]
extern "C" fn set_lowered() {
    let state = state();
    let (start, bytes) = state.input.split_at((state.document.image.wide.len() + 1) * 4);
    state.lowered = Strings { start: words_of(start), bytes: bytes.to_vec() };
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

#[unsafe(no_mangle)]
extern "C" fn dependencies(element: u32) {
    let state = state();
    state.answer(state.document.dependencies(element));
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
    state.result = [state.bytes.as_ptr() as u32, state.bytes.len() as u32];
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

/// Makes the image of the chunks the document. The same answers as encode_chunk.
#[unsafe(no_mangle)]
extern "C" fn encode_end() -> u32 {
    let state = state();
    let Some(encoder) = state.encoder.take() else { return 1 };
    match encoder.finish() {
        Ok(image) => {
            state.document = Document { image, ..Default::default() };
            0
        }
        Err(refused) => refused as u32,
    }
}
