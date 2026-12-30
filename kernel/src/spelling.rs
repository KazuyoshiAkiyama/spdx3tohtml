//! How a search text can be written in a text in lower case.

/// The lower case of `Σ` is `ς` at the end of a word and else `σ`. So a search text has another one than a longer text in which the word goes on, or has begun before.
pub struct Spellings(pub Vec<String>);

impl Spellings {
    /// The text is in lower case.
    pub fn new(text: &str) -> Spellings {
        if !text.contains(['σ', 'ς']) {
            return Spellings(vec![text.into()]);
        }
        let capital = text.replace(['σ', 'ς'], "Σ");
        let within = |(before, after): (&str, &str)| {
            let lower = format!("{before}{capital}{after}").to_lowercase();
            lower[before.len()..lower.len() - after.len()].into()
        };
        let mut found = Vec::from([("", ""), ("α", ""), ("", "α"), ("α", "α")].map(within));
        found.sort_unstable();
        found.dedup();
        Spellings(found)
    }
    pub fn are_in(&self, text: &str) -> bool {
        self.are_in_lower(&text.to_lowercase())
    }
    pub fn are_in_lower(&self, text: &str) -> bool {
        self.0.iter().any(|spelling| text.contains(spelling))
    }
}
