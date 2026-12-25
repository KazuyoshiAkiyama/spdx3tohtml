//! The image of trial/format.mjs in linear memory, as the encoder writes it.

pub const TEXT: u32 = 0;
pub const ID: u32 = 1;
pub const LITERAL: u32 = 2;
pub const OBJECT: u32 = 3;
pub const ARRAY: u32 = 4;
pub const NULL: u32 = 5;
pub const COLUMN: u32 = 6;
pub const OWN: u32 = 7;
pub const PAYLOAD: u32 = 0x1fff_ffff;
pub const NONE: u32 = u32::MAX;

pub const fn cell(kind: u32, payload: u32) -> u32 {
    kind << 29 | payload
}
pub const fn kind(word: u32) -> u32 {
    word >> 29
}
pub const fn payload(word: u32) -> usize {
    (word & PAYLOAD) as usize
}

/// A byte 0 ends each string.
#[derive(Default)]
pub struct Strings {
    pub start: Vec<u32>,
    pub bytes: Vec<u8>,
}

impl Strings {
    pub fn new() -> Strings {
        Strings { start: vec![0], bytes: Vec::new() }
    }
    pub fn len(&self) -> usize {
        self.start.len() - 1
    }
    pub fn get(&self, at: usize) -> &[u8] {
        &self.bytes[self.start[at] as usize..self.start[at + 1] as usize - 1]
    }
    pub fn push(&mut self, pieces: &[&[u8]]) {
        for piece in pieces {
            self.bytes.extend_from_slice(piece);
        }
        self.bytes.push(0);
        self.start.push(self.bytes.len() as u32);
    }
}

#[derive(Default)]
pub struct Image {
    pub group_of: Vec<u32>,
    pub groups: Vec<u32>,
    pub pattern: Vec<u32>,
    pub column_at: Vec<u32>,
    pub values: Vec<u32>,
    pub shape_start: Vec<u32>,
    pub shape_keys: Vec<u32>,
    pub keys: Strings,
    pub texts: Strings,
    pub prefix_of: Vec<u32>,
    pub tails: Strings,
    pub prefixes: Strings,
    pub wide: Vec<u32>,
    pub special: Vec<u32>,
    pub root: Vec<u8>,
    pub kinds: Vec<u8>,
}
