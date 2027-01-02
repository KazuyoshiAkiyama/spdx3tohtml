//! The document as it comes in and goes out: as JSON, and as the image of the library.

use crate::argument::Argument;
use crate::columns::TABS;
use crate::edits::change_of;
use crate::rings::{self, Walk};
use crate::state::{State, with};
use crate::tabs::{Property, Tabs};
use spdx3_rs::{
    Document, EditError, ImageReader, JsonForm, Limit, Node, NodeId, ReadError, Reader,
    WriteOptions, limits,
};
use std::fmt::Write;
use std::rc::Rc;

/// About how many bytes of elements an answer has.
const ELEMENTS_BYTES: usize = 1 << 16;

/// The longest string of JavaScript in Node.js, `buffer.constants.MAX_STRING_LENGTH`.
const JS_STRING: usize = (1 << 29) - 24;

/// Starts an opening, and drops one that was not finished. The answer is room for an image of `length` bytes, which stays in its place until the first `open_image`.
#[unsafe(no_mangle)]
extern "C" fn image_room(length: usize) -> *mut u8 {
    with(|state| {
        state.image_reader = None;
        state.opening_older = None;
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
                first: document.clone(),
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
        state.add_version(Rc::default(), Rc::default());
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

/// Opens a part of the image in its room as the older document of the comparison. 2 if more is left, and 1 if it cannot be read. The document that is shown is opened before.
#[unsafe(no_mangle)]
extern "C" fn open_older() -> u32 {
    with(|state| {
        if let Some(tabs) = &mut state.opening_older {
            if !tabs.read() {
                let tabs = state.opening_older.take().expect("it is there");
                state.older = Some(tabs.finished().into());
                return 0;
            }
            return 2;
        }
        let reader = state
            .image_reader
            .get_or_insert_with(|| ImageReader::new(std::mem::take(&mut state.image)));
        let Some(read) = reader.step() else { return 2 };
        state.image_reader = None;
        let Ok(document) = read else { return 1 };
        state.opening_older = Some(Tabs::new(document));
        2
    })
}

/// Starts to read a document, and drops one that was not finished or was refused.
#[unsafe(no_mangle)]
extern "C" fn start_reading() {
    with(|state| {
        state.reader = Reader::default().javascript_numbers();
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
                state.ring_walk = Walk::default();
                0
            }
            Err(error) => {
                state.answer([], refusal(&error));
                1
            }
        }
    })
}

/// Looks for a ring in a part of the document that was read. 2 if more is left, and 1 if there is a ring, and the answer is what to tell the user.
#[unsafe(no_mangle)]
extern "C" fn find_ring() -> u32 {
    with(|state| {
        let Some(ring) = state.ring_walk.step(&state.read) else {
            return 2;
        };
        if ring.is_empty() {
            return 0;
        }
        let refusal = rings::refusal(&state.read, &ring);
        state.answer([], refusal);
        1
    })
}

const REPORT: &str =
    "No SBOM needs this much, so report it to the maker of the program that wrote the input";

/// What is wrong with the input, where, and what to do.
fn refusal(error: &ReadError) -> String {
    const ONCE: &str = "Keep only one of the two";
    const CONTEXT: &str = "If the object is the @context, replace it with the URL of the context. Otherwise report it to the maker of the program that wrote the input, because no SBOM needs this many";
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

/// Answers with a JSON array of the next nodes until it has `size` bytes, with only the properties of `elements_of`, and with their numbers. 1 if it is too long for JavaScript.
fn answer_elements(
    state: &mut State,
    nodes: &mut impl Iterator<Item = NodeId>,
    size: usize,
) -> u32 {
    let mut given = Vec::new();
    let mut array = String::from("[");
    while array.len() < size
        && let Some(node) = nodes.next().and_then(|at| state.read.node(at))
    {
        given.push(node.at().into());
        let object = node.object();
        let values = state
            .wanted_keys
            .iter()
            .filter_map(|(name, key)| Some((name, object.value(*key)?)));
        array.push_str(if array.len() > 1 { ",{" } else { "{" });
        for (i, (name, value)) in values.enumerate() {
            let comma = if i > 0 { "," } else { "" };
            write!(array, "{comma}\"{name}\":{value}").expect("a string takes all");
        }
        array.push('}');
    }
    array.push(']');
    let is_too_long = array.len() > JS_STRING;
    state.answer([given], array);
    is_too_long as u32
}

/// The answer is that of `answer_elements`, and empty after the last one.
#[unsafe(no_mangle)]
extern "C" fn elements_of_next() -> u32 {
    with(|state| {
        let mut wanted = std::mem::take(&mut state.wanted);
        let is_too_long = answer_elements(state, &mut wanted, ELEMENTS_BYTES);
        state.wanted = wanted;
        is_too_long
    })
}

/// The input is ids. The answer is that of `answer_elements` for the first node with each id that has one.
#[unsafe(no_mangle)]
extern "C" fn elements_named() -> u32 {
    with(|state| {
        let mut ids = Argument(&state.input);
        let mut nodes = Vec::new();
        while !ids.is_empty() {
            nodes.extend(state.read.get(ids.text()).map(Node::at));
        }
        answer_elements(state, &mut nodes.into_iter(), usize::MAX)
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

/// The answer is the root of the document that is shown as JSON, with an empty `@graph`.
#[unsafe(no_mangle)]
extern "C" fn root() {
    with(|state| {
        let root = state.document.root_json().map(String::from);
        state.answer([], root.expect("a document has @graph"));
    })
}

/// The answer is the nodes of the members of `@graph`, in their order.
#[unsafe(no_mangle)]
extern "C" fn nodes() {
    with(|state| {
        let nodes: Vec<u32> = state.made().tabs.nodes_where(|_| true).collect();
        state.answer([nodes], "");
    })
}

/// The input is the operations of `change_of`. Starts to write the document that is shown with them, which changes nothing in the page. Later edits do not change what is written. The answer is a number for `export_next`, or with 1 the reason why they are refused.
#[unsafe(no_mangle)]
extern "C" fn export() -> u32 {
    with(|state| {
        let mut document = state.document.clone();
        if let Err(error) = document.apply(change_of(Argument(&state.input))) {
            state.answer([], error.to_string());
            return 1;
        }
        state.start_export(document);
        0
    })
}

/// The input is the operations of `change_of`. Starts to write the document that was read with them, and forgets it. The answer is that of `export`.
#[unsafe(no_mangle)]
extern "C" fn export_read() -> u32 {
    with(|state| {
        let mut document = std::mem::take(&mut state.read);
        match document.apply(change_of(Argument(&state.input))) {
            Ok(_) => {
                state.start_export(document);
                0
            }
            Err(error) => {
                let what = match &error {
                    EditError::TooLarge { limit, .. } => limit.to_string(),
                    _ => error.to_string(),
                };
                state.answer([], format!("The output is refused: {what}, with the new package verification codes. {REPORT}"));
                1
            }
        }
    })
}

impl State {
    fn start_export(&mut self, document: Document) {
        let options = WriteOptions::default().form(JsonForm::JavaScript).indent(2);
        self.export_count += 1;
        let number = self.export_count;
        self.exports
            .insert(number, document.into_json_pieces(&options));
        self.answer([vec![number]], []);
    }
}

/// The answer is, of the export with the number, the next piece of about `size` bytes, a line end as the last one, and then nothing.
#[unsafe(no_mangle)]
extern "C" fn export_next(number: u32, size: usize) {
    with(|state| {
        let mut piece = Vec::with_capacity(size + size / 8);
        if let Some(pieces) = state.exports.get_mut(&number)
            && !pieces.next(&mut piece, size)
        {
            piece.push(b'\n');
            state.exports.remove(&number);
        }
        state.answer([], piece);
    })
}
