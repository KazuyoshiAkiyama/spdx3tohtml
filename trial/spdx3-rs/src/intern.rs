//! Strings that are stored once.

use crate::image::Strings;

fn hash(bytes: &[u8], seed: u32) -> u32 {
    const MIX: u64 = 0x9fb2_1c65_1e98_df25;
    let mut hash = 0x9e37_79b9_7f4a_7c15 ^ (bytes.len() as u64) << 32 ^ seed as u64;
    let mut words = bytes.chunks_exact(8);
    for word in &mut words {
        hash = (hash ^ u64::from_le_bytes(word.try_into().unwrap())).wrapping_mul(MIX);
        hash ^= hash >> 32;
    }
    let rest = words.remainder().iter().fold(0, |sum, &byte| sum << 8 | byte as u64);
    hash = (hash ^ rest).wrapping_mul(MIX);
    (hash ^ hash >> 29) as u32
}

/// Distinct pairs of a string and a word beside it. The codes count up from 0.
pub struct Interned {
    pub strings: Strings,
    pub beside: Vec<u32>,
    hashes: Vec<u32>,
    table: Vec<u32>,
}

impl Interned {
    pub fn new() -> Interned {
        Interned { strings: Strings::new(), beside: Vec::new(), hashes: Vec::new(), table: vec![0; 1024] }
    }
    /// Gives back the memory that only `code` needs.
    pub fn close(&mut self) {
        (self.hashes, self.table) = (Vec::new(), Vec::new());
    }
    pub fn code(&mut self, text: &[u8], beside: u32) -> u32 {
        let hash = hash(text, beside);
        let mask = self.table.len() - 1;
        let mut at = hash as usize & mask;
        while self.table[at] != 0 {
            let code = self.table[at] as usize - 1;
            if self.hashes[code] == hash && self.beside[code] == beside && self.strings.get(code) == text {
                return code as u32;
            }
            at = at + 1 & mask;
        }
        self.strings.push(&[text]);
        self.beside.push(beside);
        self.hashes.push(hash);
        self.table[at] = self.hashes.len() as u32;
        if self.hashes.len() * 2 > self.table.len() {
            let mask = self.table.len() * 2 - 1;
            let mut table = vec![0; mask + 1];
            for (code, &hash) in self.hashes.iter().enumerate() {
                let mut at = hash as usize & mask;
                while table[at] != 0 {
                    at = at + 1 & mask;
                }
                table[at] = code as u32 + 1;
            }
            self.table = table;
        }
        self.hashes.len() as u32 - 1
    }
}

impl Default for Interned {
    fn default() -> Interned {
        Interned::new()
    }
}
