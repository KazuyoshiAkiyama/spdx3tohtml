//! Which packages each file belongs to.

use crate::pairs::{Pairs, seconds};

#[derive(Default)]
pub struct Contents {
    /// Pairs of a file and a package that generates it, sorted.
    pub makers: Pairs,
    /// Node -> the first other owner of the file + 1, or 0.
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
        self.owners(file).next().is_some()
    }
    /// The packages that generate a file, or else its other owners.
    pub fn packages(&self, file: u32) -> Vec<u32> {
        let made = Vec::from_iter(seconds(&self.makers, file));
        match made.is_empty() {
            true => self.owners(file).collect(),
            false => made,
        }
    }
    /// The packages that generate a file, and then those that hold it, or else the collections that hold it.
    pub fn owners(&self, file: u32) -> impl Iterator<Item = u32> {
        let first = self.first_owner[file as usize].checked_sub(1);
        seconds(&self.makers, file)
            .chain(first)
            .chain(seconds(&self.more_owners, file))
    }
}
