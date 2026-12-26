//! The document as it comes in and goes out: as JSON, and as the image of the library.

use crate::columns::TABS;
use crate::state::{State, with};
use crate::tabs::{Property, Tabs};
use spdx3_rs::{ImageReader, JsonForm, Limit, Node, ReadError, Reader, WriteOptions};
use std::rc::Rc;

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
    with(|state| state.reader = Reader::default());
}

/// The input is the next bytes of the document. 1 if it is refused, and the answer is the reason.
#[unsafe(no_mangle)]
extern "C" fn read_bytes() -> u32 {
    with(|state| {
        let result = state.reader.push(&state.input);
        let refused = result.err().map(|error| reason(&error));
        state.answer([], refused.clone().unwrap_or_default());
        refused.is_some() as u32
    })
}

/// Ends the reading. The answer is what the reader noticed, or with 1 the reason why the document is refused.
#[unsafe(no_mangle)]
extern "C" fn end_reading() -> u32 {
    with(|state| match std::mem::take(&mut state.reader).finish() {
        Ok(document) => {
            let report = document.report();
            let noticed = vec![
                report.replaced_utf8 as u32,
                report.replaced_surrogates as u32,
                report.inexact_numbers as u32,
                document.root_json().is_none() as u32,
            ];
            state.answer([noticed], []);
            state.read = document;
            0
        }
        Err(error) => {
            state.answer([], reason(&error));
            1
        }
    })
}

/// What to say about an error, then the text of the library.
fn reason(error: &ReadError) -> String {
    let kind = match error {
        ReadError::Syntax { .. } => "syntax",
        ReadError::RootNotObject => "root",
        ReadError::GraphNotArray | ReadError::NoGraphOrType => "graph",
        ReadError::NodeNotObject { .. } => "node",
        ReadError::RepeatedName { .. } => "repeated",
        ReadError::TooLarge { limit, .. } => match limit {
            Limit::Properties => "properties",
            Limit::Names | Limit::Nodes | Limit::Strings | Limit::TextBytes | Limit::Values => {
                "document"
            }
            _ => "part",
        },
        _ => "other",
    };
    format!("{kind}: {error}")
}

/// The input is the name of a class. Starts to give the elements of it, and of the classes that inherit from it, of the document that was read.
#[unsafe(no_mangle)]
extern "C" fn elements_of() {
    with(|state| {
        let class = str::from_utf8(&state.input).expect("a name of the schema");
        let found: Vec<_> = state.read.of_class(class).map(Node::at).collect();
        state.wanted = found.into_iter();
    })
}

/// The answer is a JSON array of the next elements, about `size` bytes long, and empty after the last one.
#[unsafe(no_mangle)]
extern "C" fn elements_of_next(size: usize) {
    with(|state| {
        let mut array = String::from("[");
        while array.len() < size
            && let Some(node) = state.wanted.next().and_then(|at| state.read.node(at))
        {
            if array.len() > 1 {
                array.push(',');
            }
            array += &node.object().to_string();
        }
        array.push(']');
        state.answer([], array);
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
