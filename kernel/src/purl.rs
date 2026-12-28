//! The parts of a package URL, with the rules of purlParts in src/model/vex.ts.

pub struct PurlParts {
    pub path: String,
    pub version: String,
    /// The qualifiers and the subpath.
    pub rest: String,
}

/// decodeURIComponent of JavaScript, or None where it throws.
fn decode(text: &str) -> Option<String> {
    let mut decoded = Vec::with_capacity(text.len());
    let mut bytes = text.bytes();
    while let Some(byte) = bytes.next() {
        decoded.push(match byte {
            b'%' => {
                let mut digit = || char::from(bytes.next()?).to_digit(16);
                (digit()? * 16 + digit()?) as u8
            }
            _ => byte,
        });
    }
    String::from_utf8(decoded).ok()
}

/// Appends encodeURIComponent of JavaScript.
fn encode(out: &mut String, text: &str) {
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte) {
            out.push(byte.into());
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
}

impl PurlParts {
    pub fn new(purl: &str) -> Option<PurlParts> {
        let (scheme, named) = purl.split_at_checked(4)?;
        if !scheme.eq_ignore_ascii_case("pkg:") {
            return None;
        }
        let named = named.trim_start_matches('/');
        let (named, rest) = named.split_at(named.find(['#', '?']).unwrap_or(named.len()));
        let (names, version) = named.rsplit_once('@').unwrap_or((named, ""));
        let mut path = String::from("pkg:");
        let mut count = 0;
        for name in names.split('/').filter(|name| !name.is_empty()) {
            path.push_str(if count > 0 { "/" } else { "" });
            encode(&mut path, &decode(name)?.to_lowercase());
            count += 1;
        }
        (count > 1).then_some(PurlParts {
            path,
            version: decode(version)?,
            rest: rest.into(),
        })
    }
}
