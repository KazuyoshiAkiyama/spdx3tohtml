//! JSON as JavaScript writes it, and the order that it gives texts and properties.

use spdx3_rs::{Object, Text, Value, json_string};
use std::cmp::Ordering;
use std::fmt::Write;

/// The order of JavaScript, which compares UTF-16 units: a character with two of them comes before U+E000.
pub fn utf16_order(a: &str, b: &str) -> Ordering {
    let differ = a.bytes().zip(b.bytes()).find(|(a, b)| a != b);
    let place = |byte: u8| match byte {
        0xee | 0xef => byte + 0x10,
        _ => byte,
    };
    differ.map_or(a.len().cmp(&b.len()), |(a, b)| place(a).cmp(&place(b)))
}

/// The properties of an object in the order of JavaScript, where those that are array indexes come first.
pub fn members<'a>(object: Object<'a>) -> Vec<(&'a str, Value<'a>)> {
    let index = |key: &str| {
        let index = key.parse::<u32>().ok()?;
        (index != u32::MAX && index.to_string() == key).then_some(index)
    };
    let mut members: Vec<_> = object.iter().collect();
    if members.iter().any(|(key, _)| index(key).is_some()) {
        members.sort_by_key(|(key, _)| index(key).unwrap_or(u32::MAX));
    }
    members
}

/// Appends the two texts as one string of JSON.
pub fn write_string(out: &mut String, start: &str, text: Text) {
    let (first, second) = text.as_parts();
    let parts = [start, first, second];
    let is_plain = |part: &str| {
        part.bytes()
            .all(|byte| byte >= b' ' && byte != b'"' && byte != b'\\')
    };
    if parts.into_iter().all(is_plain) {
        out.push('"');
        out.extend(parts);
        out.push('"');
    } else {
        out.push_str(&json_string(&parts.concat()));
    }
}

/// Appends the JSON of a value as JSON.stringify writes it.
pub fn write_json(out: &mut String, value: Value) {
    match value {
        Value::Text(text) => write_string(out, "", text),
        Value::Array(list) => {
            out.push('[');
            for (at, item) in list.iter().enumerate() {
                out.push_str(if at > 0 { "," } else { "" });
                write_json(out, item);
            }
            out.push(']');
        }
        Value::Object(object) => {
            out.push('{');
            for (at, (key, value)) in members(object).into_iter().enumerate() {
                out.push_str(if at > 0 { "," } else { "" });
                out.push_str(&json_string(key));
                out.push(':');
                write_json(out, value);
            }
            out.push('}');
        }
        other => write!(out, "{other}").expect("a String takes all"),
    }
}

/// Appends the text of each item, in the order of the texts and with `between` between them.
pub fn write_sorted<T>(
    out: &mut String,
    between: &str,
    items: impl Iterator<Item = T>,
    mut write: impl FnMut(&mut String, T),
) {
    let start = out.len();
    let mut ends = Vec::new();
    for item in items {
        write(out, item);
        ends.push(out.len() - start);
    }
    if ends.len() < 2 {
        return;
    }
    let all = out.split_off(start);
    let mut from = 0;
    let mut texts: Vec<&str> = ends
        .into_iter()
        .map(|end| &all[std::mem::replace(&mut from, end)..end])
        .collect();
    texts.sort_unstable_by(|a, b| utf16_order(a, b));
    for (at, text) in texts.into_iter().enumerate() {
        out.push_str(if at > 0 { between } else { "" });
        out.push_str(text);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn texts_have_the_order_of_their_utf16_units() {
        let texts = [
            "",
            "a",
            "a\u{ff}",
            "a\u{d7ff}",
            "a\u{1f600}",
            "a\u{e000}",
            "b",
        ];
        for (at, a) in texts.iter().enumerate() {
            for (other, b) in texts.iter().enumerate() {
                assert_eq!(utf16_order(a, b), at.cmp(&other), "{a:?} {b:?}");
                assert_eq!(utf16_order(a, b), a.encode_utf16().cmp(b.encode_utf16()));
            }
        }
    }
}
