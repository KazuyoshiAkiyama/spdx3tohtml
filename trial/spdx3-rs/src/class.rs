//! The class tree of SPDX 3.

use crate::schema::CLASSES;

/// The profiles from the most telling one, for an element with types of several. A core class has no prefix.
const PROFILES: &[&str] = &["ai", "dataset", "build", "security", "expandedlicensing", "simplelicensing", "software", "extension", "core"];

fn parents(class: &str) -> Option<&'static [&'static str]> {
    CLASSES.iter().find(|(name, _)| *name == class).map(|(_, parents)| *parents)
}

fn descends(class: &str, from: &str) -> bool {
    class == from || parents(class).is_some_and(|parents| parents.iter().any(|parent| descends(parent, from)))
}

/// A class that the model does not know counts as an Element.
pub fn is_kind_of(class: &str, of: &str) -> bool {
    if parents(class).is_none() { of == "Element" } else { descends(class, of) }
}

/// The profile of a class: its prefix, or `core` for a known class without one.
pub fn profile(class: &str) -> Option<&str> {
    match class.find('_') {
        Some(end) if end > 0 => Some(&class[..end]).filter(|prefix| PROFILES.contains(prefix)),
        _ => parents(class).map(|_| "core"),
    }
}

fn rank(class: &str) -> usize {
    profile(class).and_then(|name| PROFILES.iter().position(|&other| other == name)).unwrap_or(PROFILES.len())
}

/// Letters without case first, with `_` before them, and then a small letter before its capital.
// shortcut: names outside ASCII sort by code point, not as localeCompare does; matters when one stands beside another unknown class
fn alphabet(name: &str) -> impl Iterator<Item = u8> {
    name.bytes().map(|byte| if byte == b'_' { b' ' } else { byte.to_ascii_lowercase() }).chain([0]).chain(name.bytes().map(|byte| byte.is_ascii_uppercase() as u8))
}

/// The place of the type that says most: a known class before an unknown one, then a class without a subclass beside it.
pub fn primary(types: &[&str]) -> Option<usize> {
    let known = types.iter().any(|name| parents(name).is_some());
    let pool = |name: &str| !known || parents(name).is_some();
    let specific = |name: &str| !types.iter().any(|&other| other != name && pool(other) && descends(other, name));
    (0..types.len()).filter(|&at| pool(types[at]) && specific(types[at])).min_by(|&a, &b| {
        let (a, b) = (types[a], types[b]);
        rank(a).cmp(&rank(b)).then_with(|| alphabet(a).cmp(alphabet(b)))
    })
}
