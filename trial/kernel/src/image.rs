//! The image of trial/format.mjs in linear memory, and its packed form of trial/pack.mjs.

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

struct Packed<'a> {
    bytes: &'a [u8],
    at: [usize; 9],
}

impl Packed<'_> {
    #[inline(always)]
    fn varint(&mut self, stream: usize) -> u64 {
        let mut at = self.at[stream];
        let mut byte = self.bytes[at];
        at += 1;
        let mut value = (byte & 127) as u64;
        let mut shift = 7;
        while byte > 127 {
            byte = self.bytes[at];
            at += 1;
            value |= ((byte & 127) as u64) << shift;
            shift += 7;
        }
        self.at[stream] = at;
        value
    }
    fn take(&mut self, stream: usize, length: usize) -> &[u8] {
        let from = self.at[stream];
        self.at[stream] = from + length;
        &self.bytes[from..from + length]
    }
}

fn signed(value: u64) -> i64 {
    (value >> 1) as i64 ^ -((value & 1) as i64)
}

/// The next new code of each space of codes: texts, ids.
struct Codes {
    next: [u32; 2],
}

impl Codes {
    #[inline(always)]
    fn read(&mut self, value: u64, space: usize, before: u32) -> u32 {
        if value == 0 {
            self.next[space] += 1;
            self.next[space] - 1
        } else if value & 1 == 1 {
            (before as i64 + signed(value >> 1)) as u32
        } else {
            self.next[space] - (value >> 1) as u32
        }
    }
}

const HEADS: usize = 0;
const ELEMENTS: usize = 1;
const PATTERNS: usize = 2;
const VALUES: usize = 3;
const CLASSES: usize = 4;
const LENGTHS: usize = 5;
const TEXTS: usize = 6;
const HASHES: usize = 7;
const NUMBERS: usize = 8;
const HEX_BYTES: [usize; 5] = [16, 20, 32, 48, 64];
const HEX: &[u8; 16] = b"0123456789abcdef";

pub fn unpack(bytes: &[u8]) -> Image {
    let word = |at: usize| u32::from_le_bytes(bytes[at * 4..at * 4 + 4].try_into().unwrap()) as usize;
    let mut at = [0; 9];
    let mut end = 11 * 4;
    for (stream, from) in at.iter_mut().enumerate() {
        *from = end;
        end += word(2 + stream);
    }
    let mut packed = Packed { bytes, at };
    let mut sizes = [0; 20];
    for size in &mut sizes {
        *size = packed.varint(HEADS) as usize;
    }
    let strings = |start: usize| Strings { start: Vec::with_capacity(sizes[start]), bytes: Vec::with_capacity(sizes[start + 1]) };
    let mut image = Image {
        group_of: Vec::with_capacity(sizes[0]),
        pattern: Vec::with_capacity(sizes[2]),
        column_at: Vec::with_capacity(sizes[3]),
        values: Vec::with_capacity(sizes[4]),
        keys: strings(7),
        texts: strings(9),
        prefix_of: Vec::with_capacity(sizes[11]),
        tails: strings(12),
        prefixes: strings(14),
        ..Default::default()
    };
    let mut small = |size: usize, differences: bool| {
        let mut words = Vec::with_capacity(size);
        let mut last = 0;
        for _ in 0..size {
            let value = (last + signed(packed.varint(HEADS))) as u32;
            words.push(value);
            last = if differences { value as i64 } else { 0 };
        }
        words
    };
    image.shape_start = small(sizes[5], true);
    image.shape_keys = small(sizes[6], true);
    image.groups = small(sizes[1], false);
    image.keys.start = small(sizes[7], true);
    image.wide = small(sizes[16], true);
    image.special = small(sizes[17], true);
    image.keys.bytes.extend_from_slice(packed.take(HEADS, sizes[8]));
    image.root = packed.take(HEADS, sizes[18]).to_vec();
    image.kinds = packed.take(HEADS, sizes[19]).to_vec();
    let n = sizes[0];
    for _ in 0..n {
        image.group_of.push(packed.varint(ELEMENTS) as u32);
    }

    let mut codes = Codes { next: [0, n as u32] };
    let mut last = [0, 0];
    for _ in 0..sizes[2] {
        let value = packed.varint(PATTERNS);
        let (word_kind, mut rest) = ((value & 7) as u32, (value >> 3) as u32);
        if word_kind <= LITERAL {
            let space = (word_kind == ID) as usize;
            rest = codes.read(value >> 3, space, last[space]);
            last[space] = rest;
        }
        image.pattern.push(cell(word_kind, rest));
    }
    image.column_at.push(0);
    for _ in 1..sizes[3] {
        let head = packed.varint(VALUES);
        let top = cell((head & 3) as u32, 0);
        let space = (head & 3 == ID as u64) as usize;
        let mut before = 0;
        for _ in 0..head >> 2 {
            before = codes.read(packed.varint(VALUES), space, before);
            image.values.push(top | before);
        }
        image.column_at.push(image.values.len() as u32);
    }

    image.texts.start.push(0);
    for _ in 1..sizes[9] {
        let class = packed.take(CLASSES, 1)[0] as usize;
        let out = &mut image.texts.bytes;
        if class == 0 {
            let length = packed.varint(LENGTHS) as usize;
            out.extend_from_slice(packed.take(TEXTS, length));
        } else {
            for &byte in packed.take(HASHES, HEX_BYTES[class - 1]) {
                out.extend_from_slice(&[HEX[byte as usize >> 4], HEX[byte as usize & 15]]);
            }
        }
        out.push(0);
        image.texts.start.push(out.len() as u32);
    }
    let mut last_number = vec![0i64; sizes[14]];
    let (mut newest, mut prefix) = (0usize, 0usize);
    image.tails.start.push(0);
    for _ in 0..sizes[11] {
        let head = packed.varint(NUMBERS);
        match head >> 1 {
            0 => {}
            1 => {
                newest += 1;
                prefix = newest;
            }
            back => prefix = newest - (back as usize - 2),
        }
        image.prefix_of.push(prefix as u32);
        let out = &mut image.tails.bytes;
        if head & 1 == 0 {
            let length = packed.varint(LENGTHS) as usize;
            out.extend_from_slice(packed.take(TEXTS, length));
        } else {
            last_number[prefix] += signed(packed.varint(NUMBERS));
            push_number(out, last_number[prefix] as u32);
        }
        out.push(0);
        image.tails.start.push(out.len() as u32);
    }
    image.prefixes.start.push(0);
    for _ in 1..sizes[14] {
        let length = packed.varint(LENGTHS) as usize;
        image.prefixes.push(&[packed.take(TEXTS, length)]);
    }
    image
}

fn push_number(out: &mut Vec<u8>, mut value: u32) {
    let mut digits = [0; 10];
    let mut at = digits.len();
    loop {
        at -= 1;
        digits[at] = b'0' + (value % 10) as u8;
        value /= 10;
        if value == 0 {
            break;
        }
    }
    out.extend_from_slice(&digits[at..]);
}
