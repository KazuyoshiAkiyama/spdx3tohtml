//! Numbers and bits in little memory. Nothing here knows the document.

use crate::pause::pause;

const BLOCK: usize = 128;

/// Numbers in blocks of 128. A block holds its smallest number, and what each number is above it in as many bits as the largest needs.
#[derive(Default)]
pub struct Column {
    /// The smallest number. Then, from bit 6, where the bits start in units of 16 bytes, and below it the width.
    blocks: Vec<[u32; 2]>,
    bits: Vec<u8>,
    /// The numbers of the last block, until `finish`.
    open: Vec<u32>,
}

impl Column {
    /// Takes room for numbers with `width` bits on average, and `finish` gives back what is left.
    pub fn with_capacity(length: usize, width: u32) -> Column {
        let blocks = length.div_ceil(BLOCK);
        Column { blocks: Vec::with_capacity(blocks), bits: Vec::with_capacity(blocks * (BLOCK / 8) * width as usize + 8), open: Vec::with_capacity(BLOCK) }
    }
    /// For numbers that ascend from 0 to `end`. Widths are whole bits, so the mean width can be up to one above that of the mean block.
    pub fn ascending(length: usize, end: usize) -> Column {
        Column::with_capacity(length, bits_of(end / length.div_ceil(BLOCK).max(1)) + 1)
    }
    #[inline(always)]
    pub fn push(&mut self, number: u32) {
        self.open.push(number);
        if self.open.len() == BLOCK {
            self.close_block();
        }
    }
    #[inline(never)]
    fn close_block(&mut self) {
        let low = self.open.iter().copied().min().unwrap();
        let width = 32 - self.open.iter().fold(0, |all, number| all | (number - low)).leading_zeros();
        assert!(self.bits.len() < 1 << 30);
        self.blocks.push([low, (self.bits.len() as u32 / 16) << 6 | width]);
        let mut bits = [0; BLOCK * 4 + 8];
        let (mut word, mut filled, mut at) = (0u64, 0, 0);
        for number in &self.open {
            word |= ((number - low) as u64) << filled;
            bits[at..at + 8].copy_from_slice(&word.to_le_bytes());
            filled += width;
            if filled >= 32 {
                word >>= 32;
                filled -= 32;
                at += 4;
            }
        }
        self.bits.extend_from_slice(&bits[..at + filled.div_ceil(8) as usize]);
        self.open.clear();
    }
    pub fn finish(&mut self) {
        if !self.open.is_empty() {
            self.close_block();
        }
        // `get` reads 8 bytes at once.
        self.bits.extend([0; 8]);
        self.bits.shrink_to_fit();
        self.open = Vec::new();
    }
    #[inline(always)]
    pub fn get(&self, at: usize) -> u32 {
        let [low, head] = self.blocks[at / BLOCK];
        let bit = at % BLOCK * (head & 63) as usize;
        let from = (head >> 6) as usize * 16 + bit / 8;
        let word = u64::from_le_bytes(self.bits[from..from + 8].try_into().unwrap());
        low.wrapping_add((word >> (bit % 8)) as u32 & span(head))
    }
    /// The numbers at a place and at the next one, as the start and the end of a string.
    #[inline(always)]
    pub fn range(&self, at: usize) -> core::ops::Range<usize> {
        self.get(at) as usize..self.get(at + 1) as usize
    }
    /// The places from `from` to `end` in parts that lie in one block, each with bounds of its numbers.
    pub fn parts(&self, from: usize, end: usize) -> impl Iterator<Item = (core::ops::Range<usize>, u32, u32)> {
        (from / BLOCK..end.div_ceil(BLOCK)).map(move |block| {
            let [low, head] = self.blocks[block];
            ((block * BLOCK).max(from)..((block + 1) * BLOCK).min(end), low, low.saturating_add(span(head)))
        })
    }
    /// The numbers of a part from `parts`. This is faster than `get` for each.
    #[inline(always)]
    pub fn numbers(&self, part: core::ops::Range<usize>) -> impl Iterator<Item = u32> {
        let [low, head] = self.blocks[part.start / BLOCK];
        let (width, span) = ((head & 63) as usize, span(head));
        let bits = &self.bits[(head >> 6) as usize * 16..];
        let first = part.start % BLOCK * width;
        (0..part.len()).map(move |at| {
            let bit = first + at * width;
            let word = u64::from_le_bytes(bits[bit / 8..bit / 8 + 8].try_into().unwrap());
            low.wrapping_add((word >> (bit % 8)) as u32 & span)
        })
    }
    /// For ascending numbers: the last place in `from..end` whose number is not above `number`. The number at `from` is not.
    pub fn place_of(&self, number: u32, mut from: usize, mut end: usize) -> usize {
        // Often the place is near.
        for _ in 0..4 {
            if from + 1 == end || self.get(from + 1) > number {
                return from;
            }
            from += 1;
        }
        let block = self.blocks.partition_point(|&[low, _]| low <= number) - 1;
        from = from.max(block * BLOCK);
        end = end.min((block + 1) * BLOCK);
        while from + 1 < end {
            let middle = (from + end) / 2;
            if self.get(middle) <= number {
                from = middle;
            } else {
                end = middle;
            }
        }
        from
    }
}

impl FromIterator<u32> for Column {
    fn from_iter<I: IntoIterator<Item = u32>>(numbers: I) -> Column {
        let numbers = numbers.into_iter();
        let mut column = Column::with_capacity(numbers.size_hint().0, 32);
        numbers.for_each(|number| column.push(number));
        column.finish();
        column
    }
}

pub fn bits_of(number: usize) -> u32 {
    usize::BITS - number.leading_zeros()
}

/// How far a number can be above the smallest of its block.
#[inline(always)]
fn span(head: u32) -> u32 {
    ((1u64 << (head & 63)) - 1) as u32
}

/// Links into each key: ascending elements, each with a code. The first element is stored as its distance from the key, a later one as its distance from the one before.
#[derive(Default)]
pub struct Links {
    start: Column,
    bytes: Vec<u8>,
    code_bits: u32,
}

impl Links {
    /// `each` visits (key, element, code) in the same order both times, and the elements of a key in ascending order.
    pub async fn new(keys: usize, code_bits: u32, each: impl AsyncFn(&mut Entries)) -> Links {
        let mut entries = Entries { last: vec![NOTHING; keys], at: vec![0; keys], bytes: None, code_bits };
        each(&mut entries).await;
        let mut start = Column::ascending(keys + 1, entries.at.iter().sum::<u32>() as usize);
        let mut sum = 0;
        for at in &mut entries.at {
            start.push(sum);
            sum += core::mem::replace(at, sum);
        }
        start.push(sum);
        start.finish();
        pause().await;
        entries.last.fill(NOTHING);
        entries.bytes = Some(vec![0; sum as usize]);
        each(&mut entries).await;
        Links { start, bytes: entries.bytes.unwrap(), code_bits }
    }
    pub fn get(&self, key: usize) -> impl Iterator<Item = (u32, u8)> {
        let mut bytes = &self.bytes[self.start.range(key)];
        let mut last = None;
        core::iter::from_fn(move || {
            let (&first, mut rest) = bytes.split_first()?;
            let (mut value, mut shift, mut byte) = ((first & 127) as u64, 7, first);
            while byte > 127 {
                byte = rest[0];
                rest = &rest[1..];
                value |= ((byte & 127) as u64) << shift;
                shift += 7;
            }
            bytes = rest;
            let distance = value >> self.code_bits;
            let element = match last {
                None => (key as i64 + ((distance >> 1) as i64 ^ -((distance & 1) as i64))) as u32,
                Some(last) => last + distance as u32,
            };
            last = Some(element);
            Some((element, (value & ((1 << self.code_bits) - 1)) as u8))
        })
    }
}

const NOTHING: u32 = u32::MAX;

/// Counts the bytes of each key while `bytes` is None, and writes them after that.
pub struct Entries {
    last: Vec<u32>,
    at: Vec<u32>,
    bytes: Option<Vec<u8>>,
    code_bits: u32,
}

impl Entries {
    #[inline(always)]
    pub fn add(&mut self, key: usize, element: u32, code: u8) {
        let distance = match core::mem::replace(&mut self.last[key], element) {
            NOTHING => {
                let distance = element as i64 - key as i64;
                (distance << 1 ^ distance >> 63) as u64
            }
            last => (element - last) as u64,
        };
        let mut value = distance << self.code_bits | code as u64;
        let at = &mut self.at[key];
        match &mut self.bytes {
            None => *at += (64 - (value | 1).leading_zeros()).div_ceil(7),
            Some(bytes) => {
                while value > 127 {
                    bytes[*at as usize] = value as u8 | 128;
                    *at += 1;
                    value >>= 7;
                }
                bytes[*at as usize] = value as u8;
                *at += 1;
            }
        }
    }
}

#[derive(Default)]
pub struct Bits(Vec<u32>);

impl Bits {
    pub fn new(length: usize) -> Bits {
        Bits(vec![0; length / 32 + 1])
    }
    #[inline(always)]
    pub fn set(&mut self, at: usize) {
        self.0[at / 32] |= 1 << (at % 32);
    }
    #[inline(always)]
    pub fn unset(&mut self, at: usize) {
        self.0[at / 32] &= !(1 << (at % 32));
    }
    #[inline(always)]
    pub fn has(&self, at: usize) -> bool {
        self.0[at / 32] >> (at % 32) & 1 != 0
    }
    /// Sets the bit, and tells if it was not set.
    #[inline(always)]
    pub fn meets(&mut self, at: usize) -> bool {
        let is_new = !self.has(at);
        self.set(at);
        is_new
    }
    /// Takes the bits before `length` from another one.
    pub fn first(of: &Bits, length: usize) -> Bits {
        let mut bits = Bits(of.0[..length / 32 + 1].to_vec());
        bits.0[length / 32] &= (1 << (length % 32)) - 1;
        bits
    }
    pub fn any(&self) -> bool {
        self.0.iter().any(|&word| word != 0)
    }
    /// Which words of 32 places have one that is set.
    pub fn summary(&self) -> Bits {
        let mut summary = Bits::new(self.0.len());
        self.0.iter().enumerate().filter(|&(_, &word)| word != 0).for_each(|(at, _)| summary.set(at));
        summary
    }
    /// For a summary. False only if no place from `low` to `high` is set.
    #[inline(always)]
    pub fn may_have(&self, low: usize, high: usize) -> bool {
        let words = &self.0[low / 1024..(high / 1024 + 1).min(self.0.len())];
        let first = words[0] >> (low / 32 % 32);
        if low / 1024 == high / 1024 { first & (u32::MAX >> (31 - (high - low / 32 * 32) / 32)) != 0 } else { first != 0 || words[1..].iter().any(|&word| word != 0) }
    }
    pub fn has_all(&self, others: &Bits) -> bool {
        self.0.iter().zip(&others.0).all(|(word, other)| other & !word == 0)
    }
    pub fn keep(&mut self, others: &Bits) {
        self.0.iter_mut().zip(&others.0).for_each(|(word, other)| *word &= other);
    }
    pub fn fill(&mut self, mut places: core::ops::Range<usize>) {
        while places.start < places.end {
            if places.start % 32 == 0 && places.len() >= 32 {
                self.0[places.start / 32] = u32::MAX;
                places.start += 32;
            } else {
                self.set(places.start);
                places.start += 1;
            }
        }
    }
    pub fn list(&self) -> Vec<u32> {
        let mut found = Vec::with_capacity(self.0.iter().map(|word| word.count_ones() as usize).sum());
        for (at, &word) in self.0.iter().enumerate() {
            let mut left = word;
            while left != 0 {
                found.push(at as u32 * 32 + left.trailing_zeros());
                left &= left - 1;
            }
        }
        found
    }
}

/// Two numbers as one, so that pairs sort by the first and then by the second.
pub fn pair(first: u32, second: u32) -> u64 {
    (first as u64) << 32 | second as u64
}

/// The second numbers of the sorted pairs whose first number is `key`.
pub fn of_key(pairs: &[u64], key: u32) -> impl Iterator<Item = u32> {
    pairs[pairs.partition_point(|&pair| pair >> 32 < key as u64)..].iter().take_while(move |&&pair| pair >> 32 == key as u64).map(|&pair| pair as u32)
}
