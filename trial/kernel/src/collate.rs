//! The order of `Intl.Collator('en', { sensitivity: 'base', numeric: true })` for texts in ASCII, without a call for each comparison.
//! The collator itself gives the weight of each character. A run of digits counts as one number.

use core::ops::Range;

/// A character that the collator skips has weight 0.
pub type Weights = [u8; 128];

/// A text: a string that many texts can share, by its place in `heads`, and what follows.
pub struct Item<'a> {
    pub head: u32,
    pub rest: [&'a [u8]; 3],
}

/// `number` tells what follows a digit that starts a number: its count, or as many digits.
#[derive(Clone, Copy)]
struct Entry {
    /// The next 8 bytes of the key.
    next: u64,
    item: u32,
    at: u32,
    number: u32,
}

const COUNT: u32 = u32::MAX;
const LONGEST_NUMBER: usize = 254;

struct Texts<'a> {
    weights: &'a Weights,
    heads: &'a [&'a [u8]],
    items: &'a [Item<'a>],
    /// The heads in the order of their bytes, and the place of each there.
    in_order: Vec<&'a [u8]>,
    place: Vec<u32>,
}

/// Texts that the collator holds equal get the same number. None if a text needs the collator.
pub fn ranks(items: &[Item], heads: &[&[u8]], weights: &Weights) -> Option<Vec<u32>> {
    let is_known = |text: &[u8]| {
        let mut digits = 0;
        text.iter().all(|&byte| {
            digits = if byte.is_ascii_digit() { digits + 1 } else { 0 };
            byte < 128 && weights[byte as usize] > 0 && digits <= LONGEST_NUMBER
        })
    };
    // Digits do not go on from a head into the rest, because a head ends with a slash or a hash.
    let known_heads: Vec<bool> = heads.iter().map(|text| is_known(text)).collect();
    if !items.iter().all(|item| known_heads[item.head as usize] && item.rest.iter().all(|text| is_known(text))) {
        return None;
    }
    let mut in_order = heads.to_vec();
    in_order.sort_unstable();
    let place = heads.iter().map(|head| in_order.partition_point(|other| other < head) as u32).collect();
    let texts = Texts { weights, heads, items, in_order, place };
    Some(texts.sort())
}

impl Texts<'_> {
    /// Sorts 8 bytes of the keys at a time. The rank of a text is the number of texts before those that the collator holds equal to it.
    fn sort(&self) -> Vec<u32> {
        let mut entries: Vec<Entry> = (0..self.items.len() as u32).map(|item| Entry { next: 0, item, at: 0, number: 0 }).collect();
        let mut ranks = vec![0; entries.len()];
        // Ranges of texts whose keys are equal so far. A list and no recursion, because texts can share any number of bytes.
        let mut open = Vec::from_iter((!entries.is_empty()).then_some(0..entries.len()));
        while let Some(range) = open.pop() {
            self.split(&mut entries, range, &mut open, &mut ranks);
        }
        ranks
    }

    /// Sorts a range by the next 8 bytes, ranks the texts that are done, and opens the ranges that are still equal.
    fn split(&self, entries: &mut [Entry], range: Range<usize>, open: &mut Vec<Range<usize>>, ranks: &mut [u32]) {
        let mut from = range.start;
        let group = &mut entries[range];
        self.skip_shared(group);
        group.iter_mut().for_each(|entry| self.load(entry));
        group.sort_unstable_by_key(|entry| entry.next);
        for same in group.chunk_by(|a, b| a.next == b.next) {
            let end = from + same.len();
            // A key that ends has a byte 0 last.
            if same.len() == 1 || same[0].next & 255 == 0 {
                same.iter().for_each(|entry| ranks[entry.item as usize] = from as u32);
            } else {
                open.push(from..end);
            }
            from = end;
        }
    }

    /// Skips the characters that all heads share, but no digits at their end: a longer number can follow.
    fn skip_shared(&self, entries: &mut [Entry]) {
        let place = |entry: &Entry| self.place[self.items[entry.item as usize].head as usize];
        let (low, high) = entries.iter().fold((u32::MAX, 0), |(low, high), entry| (low.min(place(entry)), high.max(place(entry))));
        let [low, high] = [low, high].map(|place| self.in_order[place as usize]);
        let shared = low.iter().zip(high).take_while(|(a, b)| a == b).count();
        let end = low[..shared].iter().rposition(|byte| !byte.is_ascii_digit()).map_or(0, |at| at + 1) as u32;
        if end > entries[0].at {
            entries.iter_mut().for_each(|entry| (entry.at, entry.number) = (end, 0));
        }
    }

    // Not inside the loop over a range: V8 has no on-stack replacement for WebAssembly, so a running call never gets the TurboFan code.
    #[inline(never)]
    fn load(&self, entry: &mut Entry) {
        let Item { head, rest } = &self.items[entry.item as usize];
        let head = self.heads[*head as usize];
        let byte_at = |at: u32| {
            let mut at = at as usize;
            for text in [head, rest[0], rest[1], rest[2]] {
                if at < text.len() {
                    return text[at];
                }
                at -= text.len();
            }
            0
        };
        let mut next = 0u64;
        for _ in 0..8 {
            let byte = byte_at(entry.at);
            let key = match entry.number {
                0 if byte == 0 => 0,
                0 if byte.is_ascii_digit() => {
                    entry.number = COUNT;
                    self.weights[b'0' as usize]
                }
                0 => {
                    entry.at += 1;
                    self.weights[byte as usize]
                }
                COUNT => {
                    while byte_at(entry.at) == b'0' && byte_at(entry.at + 1).is_ascii_digit() {
                        entry.at += 1;
                    }
                    entry.number = (entry.at..).take_while(|&at| byte_at(at).is_ascii_digit()).count() as u32;
                    entry.number as u8
                }
                _ => {
                    entry.at += 1;
                    entry.number -= 1;
                    byte - b'0' + 1
                }
            };
            next = next << 8 | key as u64;
        }
        entry.next = next;
    }
}
