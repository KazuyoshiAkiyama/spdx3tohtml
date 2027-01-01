//! Words and texts from JS, as `argument` of src/kernel/kernel.ts writes them.

pub struct Argument<'a>(pub &'a [u8]);

impl<'a> Argument<'a> {
    fn take(&mut self, length: usize) -> &'a [u8] {
        let (taken, rest) = self.0.split_at(length);
        self.0 = rest;
        taken
    }
    pub fn word(&mut self) -> u32 {
        u32::from_le_bytes(self.take(4).try_into().expect("a word has 4 bytes"))
    }
    /// A text after its length.
    pub fn text(&mut self) -> &'a str {
        let length = self.word() as usize;
        std::str::from_utf8(self.take(length)).expect("TextEncoder writes UTF-8")
    }
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

pub fn words_of(bytes: &[u8]) -> Vec<u32> {
    let (words, _) = bytes.as_chunks();
    words.iter().map(|&word| u32::from_le_bytes(word)).collect()
}
