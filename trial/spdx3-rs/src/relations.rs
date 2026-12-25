//! Questions about relationships.

use crate::column::{of_key, pair};
use crate::image::NONE;
use crate::index::*;

impl Document {
    /// The distinct ids in `to` of the relationships of one type whose `from` names the element.
    pub fn related(&self, element: u32, relationship_type: &str) -> Vec<u32> {
        let id = self.own_id(element);
        if id == NONE || self.owner(id) != element {
            return Vec::new();
        }
        let from_here = self.index.ends_into.get(id as usize).filter(|&(source, code)| code == FROM && self.kind(source).relationship_type == relationship_type.as_bytes());
        distinct(from_here.flat_map(|(source, _)| self.targets(source)))
    }

    /// The relationships that name the id, in document order.
    pub fn relationships_of(&self, id: u32) -> Vec<u32> {
        if id == NONE {
            return Vec::new();
        }
        let mut found: Vec<u32> = self.index.ends_into.get(id as usize).map(|(relationship, _)| relationship).collect();
        found.dedup();
        found
    }

    /// All elements with one of the ids, sorted.
    pub fn holders(&self, ids: impl Iterator<Item = u32>) -> Vec<u32> {
        let mut found = Vec::new();
        for id in ids {
            let before = found.len();
            found.extend(of_key(&self.index.repeated, id));
            if found.len() == before && self.owner(id) != NONE {
                found.push(id);
            }
        }
        found.sort_unstable();
        found.dedup();
        found
    }

    /// Pairs of a relationship that names the id, and FROM or TO.
    pub fn ends_of(&self, id: u32) -> Vec<u64> {
        if id == NONE { Vec::new() } else { self.index.ends_into.get(id as usize).map(|(relationship, code)| pair(relationship, code as u32)).collect() }
    }
}
