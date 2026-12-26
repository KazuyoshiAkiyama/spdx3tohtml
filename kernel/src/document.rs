//! The document as it comes in and goes out: as JSON, and as the image of the library.

use crate::columns::TABS;
use crate::state::{State, with};
use crate::tabs::{Property, Tabs};
use spdx3_rs::{ImageReader, JsonForm, Reader, WriteOptions};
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
        let error = result.err().map(|error| error.to_string());
        state.answer([], error.clone().unwrap_or_default());
        error.is_some() as u32
    })
}

/// The answer is what the reader noticed and the image of the document from `read_bytes`, or with 1 the reason why it is refused.
#[unsafe(no_mangle)]
extern "C" fn image() -> u32 {
    with(|state| match std::mem::take(&mut state.reader).finish() {
        Ok(document) => {
            let report = document.report();
            state.answer(
                [vec![
                    report.replaced_utf8 as u32,
                    report.replaced_surrogates as u32,
                    report.inexact_numbers as u32,
                ]],
                document.to_image(),
            );
            0
        }
        Err(error) => {
            state.answer([], error.to_string());
            1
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
