//! Search over all values, and over the rows of the Files tab with the texts of their cells.

use crate::image::*;
use crate::index::*;
use core::arch::wasm32::*;

#[derive(Default)]
pub struct Bits(Vec<u32>);

impl Bits {
    pub fn new(length: usize) -> Bits {
        Bits(vec![0; length / 32 + 1])
    }
    #[inline(always)]
    pub fn set(&mut self, at: usize) {
        self.0[at >> 5] |= 1 << (at & 31);
    }
    #[inline(always)]
    pub fn has(&self, at: usize) -> bool {
        self.0[at >> 5] >> (at & 31) & 1 != 0
    }
}

struct Hits {
    texts: Bits,
    ids: Bits,
}

impl Hits {
    #[inline(always)]
    fn has(&self, word: u32) -> bool {
        match kind(word) {
            TEXT | LITERAL => self.texts.has(payload(word)),
            ID => self.ids.has(payload(word)),
            _ => false,
        }
    }
}

/// Calls `hit` once for each string that holds the needle. The needle is in lower case, and ASCII letters of the strings match in both cases.
fn scan(strings: &Strings, needle: &[u8], mut hit: impl FnMut(usize)) {
    let bytes = &strings.bytes[..];
    let (length, last) = (needle.len(), needle.len() - 1);
    let fold = |byte: u8| i8x16_splat(if byte.is_ascii_lowercase() { 0x20 } else { 0 });
    let (first_byte, last_byte) = (i8x16_splat(needle[0] as i8), i8x16_splat(needle[last] as i8));
    let (first_fold, last_fold) = (fold(needle[0]), fold(needle[last]));
    let (mut at, mut string) = (0, 0);
    while at + length <= bytes.len() {
        let mut candidates = if at + last + 16 <= bytes.len() {
            // SAFETY: both loads end at or before at + last + 16.
            let (head, tail) = unsafe { (v128_load(bytes.as_ptr().add(at).cast()), v128_load(bytes.as_ptr().add(at + last).cast())) };
            i8x16_bitmask(v128_and(i8x16_eq(v128_or(head, first_fold), first_byte), i8x16_eq(v128_or(tail, last_fold), last_byte)))
        } else {
            u16::MAX
        };
        let mut next = at + 16;
        while candidates != 0 {
            let found = at + candidates.trailing_zeros() as usize;
            candidates &= candidates - 1;
            if !bytes.get(found..found + length).is_some_and(|text| text.eq_ignore_ascii_case(needle)) {
                continue;
            }
            while strings.start[string + 1] as usize <= found {
                string += 1;
            }
            hit(string);
            next = strings.start[string + 1] as usize;
            break;
        }
        at = next;
    }
}

fn holds(text: &[u8], needle: &[u8]) -> bool {
    text.windows(needle.len()).any(|part| part == needle)
}

/// individualLabel of the source, in lower case, for an id that no element has.
fn individual_label(id: &[u8]) -> Option<&'static [u8]> {
    let rest = id.strip_prefix(b"http")?;
    let rest = rest.strip_prefix(b"s").unwrap_or(rest).strip_prefix(b"://spdx.org/rdf/")?;
    let mut parts = rest.split(|&byte| byte == b'/');
    let (version, terms, namespace, name) = (parts.next()?, parts.next()?, parts.next()?, parts.next()?);
    if parts.next().is_some() || version.is_empty() || terms != b"terms" || namespace.is_empty() || !namespace.iter().all(u8::is_ascii_alphabetic) {
        return None;
    }
    match name {
        b"NoneElement" | b"NoneLicense" => Some(b"none"),
        b"NoAssertionElement" | b"NoAssertionLicense" => Some(b"noassertion"),
        _ => None,
    }
}

impl Document {
    fn string_hits(&self, lowered: &Strings, needle: &[u8]) -> Hits {
        let image = &self.image;
        let mut hits = Hits { texts: Bits::new(image.texts.len()), ids: Bits::new(image.prefix_of.len()) };
        scan(&image.texts, needle, |text| hits.texts.set(text));
        let cut = needle.iter().rposition(|&byte| byte == b'/' || byte == b'#').map_or(0, |at| at + 1);
        if cut == 0 {
            scan(&image.tails, needle, |id| hits.ids.set(id));
        }
        const HOLDS: u8 = 1;
        const ENDS_WITH_HEAD: u8 = 2;
        let mut prefixes = vec![0; image.prefixes.len()];
        let mut any = false;
        scan(&image.prefixes, needle, |prefix| {
            prefixes[prefix] = HOLDS;
            any = true;
        });
        let (head, rest) = needle.split_at(cut);
        if cut > 0 && !rest.is_empty() {
            for (at, how) in prefixes.iter_mut().enumerate() {
                let prefix = image.prefixes.get(at);
                if *how == 0 && prefix.len() >= cut && prefix[prefix.len() - cut..].eq_ignore_ascii_case(head) {
                    *how = ENDS_WITH_HEAD;
                    any = true;
                }
            }
        }
        if any {
            for (id, &prefix) in image.prefix_of.iter().enumerate() {
                let how = prefixes[prefix as usize];
                if how == HOLDS || how == ENDS_WITH_HEAD && image.tails.get(id).get(..rest.len()).is_some_and(|tail| tail.eq_ignore_ascii_case(rest)) {
                    hits.ids.set(id);
                }
            }
        }
        for (at, &word) in image.wide.iter().enumerate() {
            if holds(lowered.get(at), needle) {
                if kind(word) == ID { &mut hits.ids } else { &mut hits.texts }.set(payload(word));
            }
        }
        hits
    }

    fn element_hits(&self, hits: &Hits) -> Vec<bool> {
        let image = &self.image;
        let mut found = vec![false; self.len()];
        for group in 0..self.index.programs.len() {
            let rows = self.rows(group);
            let pattern = &image.pattern[image.groups[group * 2] as usize..image.groups[group * 2 + 2] as usize];
            if pattern.iter().any(|&word| hits.has(word)) {
                rows.iter().for_each(|&element| found[element as usize] = true);
                continue;
            }
            for &word in pattern {
                if kind(word) == OWN {
                    rows.iter().for_each(|&element| found[element as usize] |= hits.ids.has(element as usize));
                } else if kind(word) == COLUMN {
                    let values = &image.values[image.column_at[payload(word)] as usize..][..rows.len()];
                    let bits = if kind(values[0]) == ID { &hits.ids } else { &hits.texts };
                    for (&element, &value) in rows.iter().zip(values) {
                        found[element as usize] |= bits.has(payload(value));
                    }
                }
            }
        }
        found
    }

    /// `lowered` holds the strings of `wide` in lower case.
    pub fn search(&self, lowered: &Strings, needle: &[u8]) -> Vec<u32> {
        marked(&self.element_hits(&self.string_hits(lowered, needle)))
    }

    pub fn search_files(&self, lowered: &Strings, needle: &[u8]) -> Vec<u32> {
        let hits = self.string_hits(lowered, needle);
        let mut found = self.element_hits(&hits);
        let label_hit = |id: u32| match self.owner(id) {
            NONE => individual_label(&self.id_text(id)).map_or(hits.ids.has(id as usize), |label| holds(label, needle)),
            element => hits.has(self.label(element)),
        };
        for (group, program) in self.index.programs.iter().enumerate() {
            if program.fact != DECLARED && program.fact != CONCLUDED {
                continue;
            }
            for &relationship in self.rows(group) {
                if self.targets(relationship).iter().any(|&license| label_hit(license)) {
                    for &source in self.sources(relationship) {
                        if self.owner(source) != NONE {
                            found[self.owner(source) as usize] = true;
                        }
                    }
                }
            }
        }
        // Only a needle with a comma can reach over two chips, and only one with a colon over the two parts of a hash.
        let (joined, hashed) = (needle.contains(&b','), needle.contains(&b':'));
        let mut owner_known = Bits::new(self.len());
        let mut owner_hits = Bits::new(self.len());
        for (group, program) in self.index.programs.iter().enumerate() {
            if program.tab != FILES {
                continue;
            }
            let snippets = self.ref_slots(program.fields[SNIPPET_FROM]);
            let mut checks_hashes = hashed;
            self.image.items(program.fields[HASHES], |item| {
                checks_hashes |= match self.image.kind_at(item) {
                    ID => true,
                    OBJECT => self.id_slot(&self.fields(item)) != NONE,
                    _ => false,
                }
            });
            for &file in self.rows(group) {
                if found[file as usize] {
                    continue;
                }
                let word: &[u8] = if program.flags & SNIPPET != 0 {
                    b"snippet"
                } else if self.has_text(program.fields[FILE_KIND], file) && self.image.texts.get(payload(self.at(program.fields[FILE_KIND], file))) == b"directory" {
                    b"directory"
                } else {
                    b"file"
                };
                let owners = self.index.owners.get(file as usize);
                found[file as usize] = holds(word, needle)
                    || owners.iter().any(|&owner| {
                        if !owner_known.has(owner as usize) {
                            owner_known.set(owner as usize);
                            if hits.has(self.label(owner)) {
                                owner_hits.set(owner as usize);
                            }
                        }
                        owner_hits.has(owner as usize)
                    })
                    || snippets.iter().any(|&slot| label_hit(self.at(slot, file) & PAYLOAD))
                    || checks_hashes && self.hash_hit(&hits, lowered, file, needle, hashed)
                    || joined && self.list_hit(lowered, file, owners, &snippets, needle);
            }
        }
        for (element, found) in found.iter_mut().enumerate() {
            *found &= self.tab(element as u32) == FILES;
        }
        marked(&found)
    }

    fn list_hit(&self, lowered: &Strings, file: u32, owners: &[u32], snippets: &[u32], needle: &[u8]) -> bool {
        let label_of_id = |id: u32| match self.owner(id) {
            NONE => individual_label(&self.id_text(id)).map_or_else(|| self.lower(lowered, cell(ID, id)), <[u8]>::to_vec),
            element => self.lower(lowered, self.label(element)),
        };
        let lists = [
            owners.iter().map(|&owner| self.lower(lowered, self.label(owner))).collect::<Vec<_>>(),
            self.related(file, DECLARED).into_iter().map(label_of_id).collect(),
            self.related(file, CONCLUDED).into_iter().map(label_of_id).collect(),
            distinct(snippets.iter().map(|&slot| self.at(slot, file) & PAYLOAD)).into_iter().map(label_of_id).collect(),
        ];
        lists.iter().any(|labels| labels.len() > 1 && holds(&labels.join(&b", "[..]), needle))
    }

    fn hash_hit(&self, hits: &Hits, lowered: &Strings, file: u32, needle: &[u8], hashed: bool) -> bool {
        let mut hit = false;
        self.image.items(self.program(file).fields[HASHES], |item| {
            let mut holder = file;
            let mut id = NONE;
            let mut fields = [NONE; 14];
            match self.image.kind_at(item) {
                ID => id = item as u32,
                OBJECT => {
                    fields = self.fields(item);
                    if self.image.shape(self.image.pattern[item]).len() == 1 && fields[AT_ID] != NONE && self.image.kind_at(fields[AT_ID] as usize) == ID {
                        id = fields[AT_ID];
                    }
                }
                _ => return,
            }
            if id != NONE {
                holder = self.value_node(self.at(id, file) & PAYLOAD);
                if holder == NONE {
                    return;
                }
                fields = self.program(holder).fields;
            }
            if !self.has_text(fields[HASH_VALUE], holder) {
                return;
            }
            let value = self.at(fields[HASH_VALUE], holder);
            hit |= hits.has(value);
            if self.has_text(fields[ALGORITHM], holder) {
                let algorithm = self.at(fields[ALGORITHM], holder);
                hit |= hits.has(algorithm) || hashed && holds(&[self.lower(lowered, algorithm), self.lower(lowered, value)].join(&b": "[..]), needle);
            }
        });
        hit
    }

    /// valueNode of the source: the element of the id, if it is a blank node or the value of another element.
    fn value_node(&self, id: u32) -> u32 {
        match self.owner(id) {
            NONE => NONE,
            element if self.program(element).flags & VALUE_CLASS != 0 || self.id_text(id).starts_with(b"_:") => element,
            _ => NONE,
        }
    }

    fn id_text(&self, id: u32) -> Vec<u8> {
        [self.image.prefixes.get(self.image.prefix_of[id as usize] as usize), self.image.tails.get(id as usize)].concat()
    }

    fn lower(&self, lowered: &Strings, word: u32) -> Vec<u8> {
        if let Ok(at) = self.image.wide.binary_search(&word) {
            return lowered.get(at).to_vec();
        }
        match kind(word) {
            ID => self.id_text(word & PAYLOAD).to_ascii_lowercase(),
            NULL => Vec::new(),
            _ => self.image.texts.get(payload(word)).to_ascii_lowercase(),
        }
    }
}

pub fn marked(found: &[bool]) -> Vec<u32> {
    (0..found.len() as u32).filter(|&element| found[element as usize]).collect()
}

/// The values without repeats, in the order of their first places.
pub fn distinct(values: impl Iterator<Item = u32>) -> Vec<u32> {
    let mut found: Vec<(u32, u32)> = values.enumerate().map(|(at, value)| (value, at as u32)).collect();
    found.sort_unstable();
    found.dedup_by_key(|&mut (value, _)| value);
    found.sort_unstable_by_key(|&(_, at)| at);
    found.into_iter().map(|(value, _)| value).collect()
}
