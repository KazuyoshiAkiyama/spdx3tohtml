/// The lower case of `Σ` is `ς` at the end of a word and else `σ`, so one search text has several: as it is, and in a longer word.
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
        let mut found: Vec<String> =
            Vec::from([("", ""), ("α", ""), ("", "α"), ("α", "α")].map(within));
        found.push(text.into());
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
