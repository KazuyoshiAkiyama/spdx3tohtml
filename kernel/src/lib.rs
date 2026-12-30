//! The kernel: one document in linear memory, with the states that its edits lead to. JS writes an argument into `input(length)`, calls, and reads the answer that `result()` leads to.
//! Each file has the functions that it exports at its end. An exported name must not be one of the C library, because `cargo test` links it into a program: `read` would take the place of its own.

mod argument;
mod card_tree;
mod cards;
mod cells;
mod collate;
mod columns;
mod depth;
mod details;
mod difference;
mod document;
mod drawing;
mod edited_export;
mod edits;
mod graph;
mod labels;
mod matching;
mod neighbors;
mod older;
mod packages;
mod purl;
mod questions;
mod scope;
mod security;
mod spelling;
mod state;
mod tabs;
mod verification;
mod view;
mod whole;
