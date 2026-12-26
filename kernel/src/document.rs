//! The document as it comes in and goes out: as JSON, and as the image of the library.

use crate::columns::TABS;
use crate::state::{State, with};
use crate::tabs::{Property, Tabs};
use spdx3_rs::{
    Document, ImageReader, JsonForm, JsonPieces, Key, Limit, Node, ReadError, Reader, WriteOptions,
    limits,
};
use std::fmt::Write;
use std::rc::Rc;

/// About how many bytes of elements an answer has.
pub const ELEMENTS_BYTES: usize = 1 << 16;

/// The longest string of JavaScript in Node.js, `buffer.constants.MAX_STRING_LENGTH`.
pub const JS_STRING: usize = (1 << 29) - 24;

/// Starts an opening, and drops one that was not finished. The answer is room for an image of `length` bytes, which stays in its place until the first `open_image`.
#[unsafe(no_mangle)]
extern "C" fn image_room(length: usize) -> *mut u8 {
    with(|state| {
        state.image_reader = None;
        state.image = vec![0; length];
        state.image.as_mut_ptr()
    })
}

/// Opens a part of the image in its room. 2 if more is left, and 1 if it cannot be read.
#[unsafe(no_mangle)]
extern "C" fn open_image() -> u32 {
    with(|state| {
        let reader = state
            .image_reader
            .get_or_insert_with(|| ImageReader::new(std::mem::take(&mut state.image)));
        let Some(read) = reader.step() else { return 2 };
        state.image_reader = None;
        // Nothing of a document that was open before is left.
        read.map(|document| {
            *state = State {
                document,
                ..State::default()
            }
        })
        .is_err() as u32
    })
}

/// Makes a part of the tabs of the document. 1 if more is left. Else the answer is JSON: for each tab its columns, each as its name and the property that its cells show and edit, or "".
#[unsafe(no_mangle)]
extern "C" fn open_tabs() -> u32 {
    with(|state| {
        if state
            .opening
            .get_or_insert_with(|| Tabs::new(state.document.clone()))
            .read()
        {
            return 1;
        }
        state.add_version(Rc::default());
        let columns = TABS.map(|columns| {
            columns
                .iter()
                .map(|(name, reads)| [*name, reads.property().map_or("", Property::name)])
                .collect::<Vec<_>>()
        });
        state.answer([], format!("{columns:?}"));
        0
    })
}

/// Starts to read a document, and drops one that was not finished or was refused.
#[unsafe(no_mangle)]
extern "C" fn start_reading() {
    with(|state| {
        state.reader = Reader::default();
        state.finishing = None;
    });
}

/// The input is the next bytes of the document. 1 if it is refused, and the answer is what to tell the user.
#[unsafe(no_mangle)]
extern "C" fn read_bytes() -> u32 {
    with(|state| {
        let refused = state.reader.push(&state.input).err();
        state.answer([], refused.as_ref().map_or_else(String::new, refusal));
        refused.is_some() as u32
    })
}

/// Does a part of the end of the reading. 2 if more is left. Else the answer is what the reader noticed, or with 1 what to tell the user about the refusal.
#[unsafe(no_mangle)]
extern "C" fn end_reading() -> u32 {
    with(|state| {
        let steps = state
            .finishing
            .get_or_insert_with(|| std::mem::take(&mut state.reader).into_finish_steps());
        let Some(read) = steps.step() else { return 2 };
        state.finishing = None;
        // spdx3tohtml reads no document that is itself its one element.
        match read.and_then(|document| match document.root_json() {
            Some(_) => Ok(document),
            None => Err(ReadError::GraphNotArray),
        }) {
            Ok(document) => {
                let report = document.report();
                let noticed = vec![
                    report.replaced_utf8 as u32,
                    report.replaced_surrogates as u32,
                    report.inexact_numbers as u32,
                ];
                state.answer([noticed], []);
                state.read = document;
                0
            }
            Err(error) => {
                state.answer([], refusal(&error));
                1
            }
        }
    })
}

/// What is wrong with the input, where, and what to do.
fn refusal(error: &ReadError) -> String {
    const ONCE: &str = "Keep only one of the two";
    const CONTEXT: &str = "If the object is the @context, replace it with the URL of the context. Otherwise report it to the maker of the program that wrote the input, because no SBOM needs this many";
    const REPORT: &str =
        "No SBOM needs this much, so report it to the maker of the program that wrote the input";
    const DIVIDE: &str = "Divide the document into smaller ones";
    let (what, advice) = match error {
        ReadError::Syntax { offset } => {
            return format!(
                "The input is not JSON, at byte {offset}. Correct it there, or write the file again if it is not complete"
            );
        }
        ReadError::RootNotObject => return "The root must be an object".into(),
        ReadError::GraphNotArray | ReadError::NoGraphOrType => {
            return "@graph must be an array".into();
        }
        ReadError::NodeNotObject { position } => {
            return format!(
                "Each item of @graph must be an object, and item {} is not",
                position + 1
            );
        }
        ReadError::RepeatedName { .. } => (error.to_string(), ONCE),
        ReadError::TooLarge { limit, offset } => {
            let (what, advice) = match limit {
                Limit::Nodes => (format!("more than {} elements", limits::NODES), DIVIDE),
                Limit::Values => (
                    format!("more than {} values of properties", limits::VALUES),
                    DIVIDE,
                ),
                Limit::TextBytes => ("more than 4 GB of text".into(), DIVIDE),
                Limit::Strings => (limit.to_string(), DIVIDE),
                Limit::Properties => (limit.to_string(), CONTEXT),
                _ => (limit.to_string(), REPORT),
            };
            (format!("{what}, at byte {offset}"), advice)
        }
        _ => (error.to_string(), REPORT),
    };
    format!("The input is refused: {what}. {advice}")
}

/// Appends the JSON of a node with only these properties.
pub fn push_element(json: &mut String, node: Node, keys: &[(String, Key)]) {
    let object = node.object();
    let values = keys
        .iter()
        .filter_map(|(name, key)| Some((name, object.value(*key)?)));
    json.push('{');
    for (i, (name, value)) in values.enumerate() {
        let comma = if i > 0 { "," } else { "" };
        write!(json, "{comma}\"{name}\":{value}").expect("a string takes all");
    }
    json.push('}');
}

/// The input is the name of a class, then the names of properties, each on a line. Starts to give the elements of the class, and of those that inherit from it, of the document that was read, with only these properties.
#[unsafe(no_mangle)]
extern "C" fn elements_of() {
    with(|state| {
        let input = str::from_utf8(&state.input).expect("names of the schema");
        let (class, names) = input.split_once('\n').expect("a class and properties");
        let key = |name: &str| Some((name.into(), state.read.key(name)?));
        state.wanted_keys = names.split('\n').filter_map(key).collect();
        let found: Vec<_> = state.read.of_class(class).map(Node::at).collect();
        state.wanted = found.into_iter();
    })
}

/// The answer is a JSON array of the next elements, and empty after the last one. 1 if an element is too long for JavaScript, and the answer is what to tell the user.
#[unsafe(no_mangle)]
extern "C" fn elements_of_next() -> u32 {
    with(|state| {
        let mut array = String::from("[");
        while array.len() < ELEMENTS_BYTES
            && let Some(node) = state.wanted.next().and_then(|at| state.read.node(at))
        {
            if array.len() > 1 {
                array.push(',');
            }
            push_element(&mut array, node, &state.wanted_keys);
        }
        array.push(']');
        let is_too_long = array.len() > JS_STRING;
        if is_too_long {
            array = "The input is refused: the license or the package URLs of one element have more than 512 MB. No SBOM needs this much, so report it to the maker of the program that wrote the input".into();
        }
        state.answer([], array);
        is_too_long as u32
    })
}

/// Starts to give the image of the document that was read, and forgets the document.
#[unsafe(no_mangle)]
extern "C" fn image() {
    with(|state| state.image_pieces = Some(std::mem::take(&mut state.read).into_image_pieces()));
}

/// Does a step. The answer is the bytes that are ready, often none. 0 after the last step.
#[unsafe(no_mangle)]
extern "C" fn image_next() -> u32 {
    with(|state| {
        let mut piece = Vec::new();
        let is_step = (state.image_pieces.as_mut()).is_some_and(|pieces| pieces.next(&mut piece));
        if !is_step {
            state.image_pieces = None;
        }
        state.answer([], piece);
        is_step as u32
    })
}

/// Starts to write the document that is shown. Edits after that do not change what is written.
#[unsafe(no_mangle)]
extern "C" fn export() {
    with(|state| state.pieces = Some(pieces(state.document.clone())))
}

/// Starts to write the document that was read, with `State::change`, and forgets it. 1 if the change is refused, and the answer is the reason.
#[unsafe(no_mangle)]
extern "C" fn export_read() -> u32 {
    with(|state| {
        let mut document = std::mem::take(&mut state.read);
        match document.apply(std::mem::take(&mut state.change)) {
            Ok(_) => {
                state.pieces = Some(pieces(document));
                0
            }
            Err(error) => {
                state.answer([], error.to_string());
                1
            }
        }
    })
}

fn pieces(document: Document) -> JsonPieces {
    document.into_json_pieces(&WriteOptions::default().form(JsonForm::JavaScript).indent(2))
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
