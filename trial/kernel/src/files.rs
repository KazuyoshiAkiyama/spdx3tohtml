//! Search over the rows of the Files tab: the values of a file, and the texts of its cells.

use crate::column::Bits;
use crate::image::*;
use crate::index::*;
use crate::search::{Hits, Lowered, holds};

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
    pub fn search_files(&self, lowered: &Lowered, needle: &[u8]) -> Vec<u32> {
        if needle.is_empty() {
            return self.index.files.list();
        }
        let hits = self.string_hits(lowered, needle);
        let mut found = self.element_hits(&hits);
        if found.has_all(&self.index.files) {
            return self.index.files.list();
        }
        let label_hit = |id: u32| match self.owner(id) {
            NONE => individual_label(&self.store.text(cell(ID, id))).map_or(hits.ids.has(id as usize), |label| holds(label, needle)),
            element => hits.has(self.label(element)),
        };
        let (mut known, mut hit) = (Bits::new(self.store.tails.count), Bits::new(self.store.tails.count));
        for (group, program) in self.index.programs.iter().enumerate() {
            if program.fact != DECLARED && program.fact != CONCLUDED {
                continue;
            }
            for relationship in self.store.places.rows(group) {
                for license in self.targets(relationship) {
                    if known.meets(license as usize) && label_hit(license) {
                        hit.set(license as usize);
                    }
                    if hit.has(license as usize) {
                        self.owners_of_ids(self.sources(relationship)).for_each(|source| found.set(source as usize));
                    }
                }
            }
        }
        let mut seen = Bits::new(self.len());
        for package in self.elements_where(|program| program.tab == PACKAGES) {
            if hits.has(self.label(package)) {
                self.contents(package, &mut seen).iter().for_each(|&member| found.set(member as usize));
            }
        }
        for pair in &self.index.extra_owners {
            if hits.has(self.label(*pair as u32)) {
                found.set((pair >> 32) as usize);
            }
        }
        // Only a needle with a comma can reach over two chips, and only one with a colon over the two parts of a hash.
        let (joined, hashed) = (needle.contains(&b','), needle.contains(&b':'));
        for (group, program) in self.index.programs.iter().enumerate() {
            if program.tab != FILES {
                continue;
            }
            let kind_slot = program.fields[FILE_KIND];
            let kind_varies = kind_slot != NONE && kind(self.store.pattern[kind_slot as usize]) == COLUMN;
            let snippets = self.ref_slots(program.fields[SNIPPET_FROM]);
            let mut checks_hashes = hashed;
            self.store.items(program.fields[HASHES], |item| {
                checks_hashes |= match self.store.kind_at(item) {
                    ID => true,
                    OBJECT => self.id_slot(&self.fields(item)) != NONE,
                    _ => false,
                }
            });
            let mut rows = self.store.places.rows(group).peekable();
            let word_hit = |file: u32| {
                let word: &[u8] = if program.flags & SNIPPET != 0 {
                    b"snippet"
                } else if self.has_text(kind_slot, file) && self.store.texts.get(payload(self.at(kind_slot, file))) == b"directory" {
                    b"directory"
                } else {
                    b"file"
                };
                holds(word, needle)
            };
            if !kind_varies && rows.peek().is_some_and(|&file| word_hit(file)) {
                rows.for_each(|file| found.set(file as usize));
                continue;
            }
            if !kind_varies && snippets.is_empty() && !checks_hashes && !joined {
                continue;
            }
            for file in rows {
                if !found.has(file as usize)
                    && (kind_varies && word_hit(file)
                        || snippets.iter().any(|&slot| label_hit(self.at(slot, file) & PAYLOAD))
                        || checks_hashes && self.hash_hit(&hits, lowered, file, needle, hashed)
                        || joined && self.list_hit(lowered, file, &self.owners(file, &mut seen), &snippets, needle))
                {
                    found.set(file as usize);
                }
            }
        }
        found.keep(&self.index.files);
        found.list()
    }

    fn list_hit(&self, lowered: &Lowered, file: u32, owners: &[u32], snippets: &[u32], needle: &[u8]) -> bool {
        let label_of_id = |id: u32| match self.owner(id) {
            NONE => individual_label(&self.store.text(cell(ID, id))).map_or_else(|| self.lower(lowered, cell(ID, id)), <[u8]>::to_vec),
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

    fn hash_hit(&self, hits: &Hits, lowered: &Lowered, file: u32, needle: &[u8], hashed: bool) -> bool {
        let mut hit = false;
        self.store.items(self.program(file).fields[HASHES], |item| {
            let mut holder = file;
            let mut id = NONE;
            let mut fields = [NONE; 14];
            match self.store.kind_at(item) {
                ID => id = item as u32,
                OBJECT => {
                    fields = self.fields(item);
                    if self.store.shape(self.store.pattern[item]).len() == 1 && fields[AT_ID] != NONE && self.store.kind_at(fields[AT_ID] as usize) == ID {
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

    /// valueNode of the source: the element of the id, if it is a blank node or its class is no Element.
    fn value_node(&self, id: u32) -> u32 {
        match self.owner(id) {
            NONE => NONE,
            element if self.program(element).flags & VALUE_CLASS != 0 || self.store.text(cell(ID, id)).starts_with(b"_:") => element,
            _ => NONE,
        }
    }
}
