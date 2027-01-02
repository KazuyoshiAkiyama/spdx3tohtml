//! Items that share a key.

use crate::seeded::Seeded;
use std::collections::HashMap;

/// Items by the hash of a text, in the order in which the texts first came.
#[derive(Default)]
pub struct Groups {
    places: HashMap<u128, u32, Seeded>,
    /// The hash, the place of the next item that is left, and the items.
    pub lists: Vec<(u128, usize, Vec<u32>)>,
}

impl Groups {
    pub fn add(&mut self, key: u128, item: u32) {
        let place = *self.places.entry(key).or_insert(self.lists.len() as u32) as usize;
        if place == self.lists.len() {
            self.lists.push((key, 0, Vec::new()));
        }
        self.lists[place].2.push(item);
    }
    pub fn of(&self, key: u128) -> &[u32] {
        self.places.get(&key).map_or(&[], |&place| {
            let (_, next, items) = &self.lists[place as usize];
            &items[*next..]
        })
    }
    /// Takes the items at the start of a group away for which the test holds.
    pub fn skip(&mut self, key: u128, test: impl Fn(u32) -> bool) {
        if let Some(&place) = self.places.get(&key) {
            let (_, next, items) = &mut self.lists[place as usize];
            while items.get(*next).is_some_and(|&item| test(item)) {
                *next += 1;
            }
        }
    }
    pub fn take(&mut self, key: u128) -> Option<u32> {
        let (_, next, items) = &mut self.lists[*self.places.get(&key)? as usize];
        let item = items.get(*next).copied()?;
        *next += 1;
        Some(item)
    }
    pub fn into_left(self) -> impl Iterator<Item = u32> {
        self.lists
            .into_iter()
            .flat_map(|(_, next, items)| items.into_iter().skip(next))
    }
}
