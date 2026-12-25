//! Reads the packed form of an image in pieces, so that it is never whole in memory.

use crate::column::{Column, bits_of};
use crate::image::*;
use crate::store::*;

const HEADS: usize = 0;
const ELEMENTS: usize = 1;
const PATTERNS: usize = 2;
const CLASSES: usize = 3;
const LENGTHS: usize = 4;
const NUMBERS: usize = 5;
const HASHES: usize = 6;
const VALUES: usize = 7;
const TEXTS: usize = 8;
const HEX_BYTES: [usize; 5] = [16, 20, 32, 48, 64];
const HEX: &[u8; 16] = b"0123456789abcdef";
const PIECE: usize = 1 << 20;

/// The next byte of each stream in `bytes`.
#[derive(Default)]
struct Streams {
    bytes: Vec<u8>,
    at: [usize; 9],
}

impl Streams {
    #[inline(always)]
    fn varint(&mut self, stream: usize) -> u64 {
        varint(&self.bytes, &mut self.at[stream])
    }
    fn take(&mut self, stream: usize, length: usize) -> &[u8] {
        let from = self.at[stream];
        self.at[stream] = from + length;
        &self.bytes[from..from + length]
    }
}

#[inline(always)]
fn varint(bytes: &[u8], at: &mut usize) -> u64 {
    let mut byte = bytes[*at];
    *at += 1;
    let mut value = (byte & 127) as u64;
    let mut shift = 7;
    while byte > 127 {
        byte = bytes[*at];
        *at += 1;
        value |= ((byte & 127) as u64) << shift;
        shift += 7;
    }
    value
}

fn signed(value: u64) -> i64 {
    (value >> 1) as i64 ^ -((value & 1) as i64)
}

/// The next new code of each space of codes: texts, ids.
#[derive(Default)]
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

/// The column that values are read into.
#[derive(Default, Clone, Copy)]
struct OpenColumn {
    left: usize,
    kind: u32,
    before: u32,
}

#[derive(Default)]
enum Step {
    #[default]
    Start,
    Lengths,
    Small,
    Values,
    Texts,
}

#[derive(Default)]
pub struct Reader {
    step: Step,
    /// The bytes that the caller writes, behind `kept` bytes of the piece before.
    room: Vec<u8>,
    kept: usize,
    lengths: [usize; 9],
    streams: Streams,
    /// The length of each section.
    sizes: [usize; 20],
    codes: Codes,
    column: OpenColumn,
    column_end: u32,
    /// Strings read so far: texts, tails, prefixes. `waiting` is the length of the next one when its bytes are not there yet.
    strings: usize,
    waiting: Option<usize>,
    last_number: Vec<i64>,
    newest_prefix: usize,
    prefix: usize,
    pub store: Store,
}

impl Reader {
    /// Reads the room that the caller filled, and gives the next one. An empty room ends the page.
    pub fn next(&mut self) -> &mut [u8] {
        loop {
            self.kept = 0;
            match self.step {
                Step::Start => {
                    self.room = vec![0; 11 * 4];
                    self.step = Step::Lengths;
                }
                Step::Lengths => {
                    for (length, word) in self.lengths.iter_mut().zip(self.room[8..].chunks_exact(4)) {
                        *length = u32::from_le_bytes(word.try_into().unwrap()) as usize;
                    }
                    self.room = vec![0; self.lengths[..VALUES].iter().sum()];
                    self.step = Step::Small;
                }
                Step::Small => {
                    let mut from = 0;
                    for (at, length) in self.streams.at[..VALUES].iter_mut().zip(self.lengths) {
                        *at = from;
                        from += length;
                    }
                    self.streams.bytes = core::mem::take(&mut self.room);
                    self.heads();
                    self.step = Step::Values;
                    self.ask(VALUES, 0);
                }
                Step::Values => {
                    let read = self.values();
                    if self.store.column_at.len() < self.sizes[3] {
                        self.ask(VALUES, read);
                    } else {
                        self.store.values.finish();
                        self.room.clear();
                        self.step = Step::Texts;
                        self.ask(TEXTS, 0);
                    }
                }
                Step::Texts => {
                    let read = self.strings();
                    if self.strings == self.string_count() {
                        let store = &mut self.store;
                        [&mut store.texts.start, &mut store.tails.start, &mut store.prefixes.start, &mut store.prefix_of].into_iter().for_each(Column::finish);
                        self.room = Vec::new();
                        return &mut [];
                    }
                    assert!(self.lengths[TEXTS] > 0, "the texts end too early");
                    self.ask(TEXTS, read);
                }
            }
            if self.room.len() > self.kept {
                return &mut self.room[self.kept..];
            }
        }
    }

    /// Room for the next piece of a stream, behind the bytes that are not read yet.
    fn ask(&mut self, stream: usize, read: usize) {
        self.kept = self.room.len() - read;
        self.room.copy_within(read.., 0);
        let more = self.waiting.map_or(0, |length| length - self.kept).max(PIECE).min(self.lengths[stream]);
        self.lengths[stream] -= more;
        self.room.resize(self.kept + more, 0);
    }

    fn heads(&mut self) {
        let streams = &mut self.streams;
        for size in &mut self.sizes {
            *size = streams.varint(HEADS) as usize;
        }
        // First what stays, so that the memory of what goes is at the end, where the index can take it.
        self.make_strings();
        let (sizes, streams) = (&self.sizes, &mut self.streams);
        let mut small = |size: usize, differences: bool| {
            let mut words = Vec::with_capacity(size);
            let mut last = 0;
            for _ in 0..size {
                let value = (last + signed(streams.varint(HEADS))) as u32;
                words.push(value);
                last = if differences { value as i64 } else { 0 };
            }
            words
        };
        let store = &mut self.store;
        store.shape_start = small(sizes[5], true);
        store.shape_keys = small(sizes[6], true);
        store.groups = small(sizes[1], false);
        store.keys.start = small(sizes[7], true);
        store.wide = small(sizes[16], true);
        store.escapes_ids = small(sizes[17], true).into_iter().any(|word| kind(word) == ID);
        store.keys.bytes = streams.take(HEADS, sizes[8]).to_vec();
        store.root = streams.take(HEADS, sizes[18]).to_vec();
        store.kinds = streams.take(HEADS, sizes[19]).to_vec();
        let elements = &streams.bytes[streams.at[ELEMENTS]..];
        let mut at = 0;
        let group_of = (0..sizes[0]).map(move |_| varint(elements, &mut at) as u32);
        store.places = Places::new(group_of, sizes[1] / 2 - 1);

        store.column_at = Vec::with_capacity(sizes[3]);
        store.column_at.push(0);
        store.values = Column::with_capacity(sizes[4], (self.lengths[VALUES] * 8 / sizes[4].max(1)) as u32 + 1);

        self.codes.next = [0, sizes[0] as u32];
        let mut last = [0, 0];
        store.pattern.reserve_exact(sizes[2]);
        for _ in 0..sizes[2] {
            let value = streams.varint(PATTERNS);
            let (word_kind, mut rest) = ((value & 7) as u32, (value >> 3) as u32);
            if word_kind <= LITERAL {
                let space = (word_kind == ID) as usize;
                rest = self.codes.read(value >> 3, space, last[space]);
                last[space] = rest;
            }
            store.pattern.push(cell(word_kind, rest));
        }
    }

    /// Reads values while the room holds a whole one for sure, and gives the number of bytes read.
    fn values(&mut self) -> usize {
        const LONGEST: usize = 10;
        let store = &mut self.store;
        let mut read = 0;
        while store.column_at.len() < self.sizes[3] && (read + LONGEST <= self.room.len() || self.lengths[VALUES] == 0) {
            if self.column.left == 0 {
                let head = varint(&self.room, &mut read);
                self.column = OpenColumn { left: (head >> 2) as usize, kind: (head & 3) as u32, before: 0 };
                self.column_end += self.column.left as u32;
            }
            let OpenColumn { mut left, kind, mut before } = self.column;
            let space = (kind == ID) as usize;
            while left > 0 && (read + LONGEST <= self.room.len() || self.lengths[VALUES] == 0) {
                before = self.codes.read(varint(&self.room, &mut read), space, before);
                store.values.push(cell(kind, before));
                left -= 1;
            }
            self.column = OpenColumn { left, kind, before };
            if left == 0 {
                store.column_at.push(self.column_end);
            }
        }
        read
    }

    fn make_strings(&mut self) {
        let strings = |start: usize| Texts::with_capacity(self.sizes[start] - 1, self.sizes[start + 1]);
        self.store.texts = strings(9);
        self.store.tails = strings(12);
        self.store.prefixes = strings(14);
        self.store.prefix_of = Column::with_capacity(self.sizes[11], bits_of(self.sizes[14]));
        self.last_number = vec![0; self.sizes[14]];
    }

    fn string_count(&self) -> usize {
        self.sizes[9] - 1 + self.sizes[11] + self.sizes[14] - 1
    }

    /// Reads strings while the room holds their bytes, and gives the number of bytes read.
    fn strings(&mut self) -> usize {
        let (texts, tails, count) = (self.sizes[9] - 1, self.sizes[9] - 1 + self.sizes[11], self.string_count());
        let store = &mut self.store;
        let mut read = 0;
        while self.strings < count {
            let out = if self.strings < texts {
                &mut store.texts
            } else if self.strings < tails {
                &mut store.tails
            } else {
                &mut store.prefixes
            };
            let length = self.waiting.take().or_else(|| {
                if self.strings < texts {
                    let class = self.streams.take(CLASSES, 1)[0] as usize;
                    if class > 0 {
                        for &byte in self.streams.take(HASHES, HEX_BYTES[class - 1]) {
                            out.bytes.extend_from_slice(&[HEX[byte as usize >> 4], HEX[byte as usize & 15]]);
                        }
                        return None;
                    }
                } else if self.strings < tails {
                    let head = self.streams.varint(NUMBERS);
                    match head >> 1 {
                        0 => {}
                        1 => {
                            self.newest_prefix += 1;
                            self.prefix = self.newest_prefix;
                        }
                        back => self.prefix = self.newest_prefix - (back as usize - 2),
                    }
                    store.prefix_of.push(self.prefix as u32);
                    if head & 1 == 1 {
                        self.last_number[self.prefix] += signed(self.streams.varint(NUMBERS));
                        push_number(&mut out.bytes, self.last_number[self.prefix] as u32);
                        return None;
                    }
                }
                Some(self.streams.varint(LENGTHS) as usize)
            });
            if let Some(length) = length {
                if read + length > self.room.len() {
                    self.waiting = Some(length);
                    break;
                }
                out.bytes.extend_from_slice(&self.room[read..read + length]);
                read += length;
            }
            out.end();
            self.strings += 1;
        }
        read
    }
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
