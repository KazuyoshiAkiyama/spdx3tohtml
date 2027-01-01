//! The random number of all hashes.

use spdx3_rs::set_hash_seed;
use std::hash::{BuildHasher, DefaultHasher, Hasher};
use std::sync::atomic::{AtomicU64, Ordering};

static SEED: AtomicU64 = AtomicU64::new(0);

/// The hashes of each table of the kernel, because WebAssembly gives those of the standard library no random number.
#[derive(Clone, Default)]
pub struct Seeded;

impl BuildHasher for Seeded {
    type Hasher = DefaultHasher;
    fn build_hasher(&self) -> DefaultHasher {
        let mut hasher = DefaultHasher::new();
        hasher.write_u64(SEED.load(Ordering::Relaxed));
        hasher
    }
}

/// The random number of all hashes, before a document is opened or read.
#[unsafe(no_mangle)]
extern "C" fn seed(seed: u64) {
    set_hash_seed(seed);
    SEED.store(seed, Ordering::Relaxed);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_hashes_depend_on_the_seed() {
        let before = Seeded.hash_one("a");
        seed(1);
        assert_ne!(Seeded.hash_one("a"), before);
    }
}
