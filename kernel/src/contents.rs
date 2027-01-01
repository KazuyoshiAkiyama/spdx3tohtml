//! Which packages each file belongs to.

use crate::pairs::{Pairs, seconds};

#[derive(Default)]
pub struct Contents {
    /// Node -> the first owner of the file + 1, or 0.
    pub first_owner: Vec<u32>,
    /// Pairs of a file and a further owner, sorted.
    pub more_owners: Pairs,
    /// Snippets in the contents of the packages of their files, as pairs of package and snippet, sorted.
    pub snippets: Pairs,
}

impl Contents {
    pub fn add(&mut self, file: u32, owner: u32) {
        match &mut self.first_owner[file as usize] {
            first @ 0 => *first = owner + 1,
            _ => self.more_owners.push((file, owner)),
        }
    }
    pub fn is_owned(&self, file: u32) -> bool {
        self.first_owner[file as usize] > 0
    }
    /// The packages that hold a file, or else the collections that hold it, in ascending order.
    pub fn owners(&self, file: u32) -> impl Iterator<Item = u32> {
        self.first_owner[file as usize]
            .checked_sub(1)
            .into_iter()
            .chain(seconds(&self.more_owners, file))
    }
}
