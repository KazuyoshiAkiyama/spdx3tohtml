//! Sorted pairs of numbers, which join a first one to several second ones.

/// In the place of a node or a card, if there is none.
pub const NONE: u32 = u32::MAX;

/// Pairs of nodes or of cards, sorted.
pub type Pairs = Vec<(u32, u32)>;

/// The second numbers of the pairs with a first one. The pairs are sorted.
pub fn seconds(pairs: &[(u32, u32)], first: u32) -> impl Iterator<Item = u32> + Clone {
    let start = pairs.partition_point(|&(other, _)| other < first);
    pairs[start..]
        .iter()
        .take_while(move |&&(other, _)| other == first)
        .map(|&(_, second)| second)
}

/// The second ones of the pairs with a first one.
pub fn joined_to(pairs: &Pairs, first: u32) -> Vec<u32> {
    seconds(pairs, first).collect()
}
