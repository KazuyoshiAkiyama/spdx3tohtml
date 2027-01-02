//! What ids name, and the ids in an object.

use spdx3_rs::schema::is_reference;
use spdx3_rs::{Link, Node, Object, Text, Value};

/// The nodes that have an id.
pub fn nodes_with(id: Text) -> Vec<u32> {
    id.nodes().map(|node| node.at().into()).collect()
}

/// The id that an item names, itself or as an object with it.
pub fn id_of(item: Value<'_>) -> Option<Text<'_>> {
    match item {
        Value::Text(id) => Some(id),
        Value::Object(object) => object.text("spdxId").or_else(|| object.text("@id")),
        _ => None,
    }
}

/// The references to the id of a node. An element can have the id of one before it, and then has the references of that one.
pub fn referrers<'a>(node: Node<'a>) -> impl Iterator<Item = Link<'a>> + use<'a> {
    let first = node.id().and_then(|id| id.nodes().next());
    first.unwrap_or(node).referrers()
}

/// propertyRefs of src/model/links.ts: the ids that properties name, also in objects inside the object. The library refuses more than 64 levels.
/// `Node::links` has more: what stands in an object at an end of a relationship, or in a property that is no reference.
pub fn references<'a>(object: Object<'a>, visit: &mut dyn FnMut(&'a str, Text<'a>)) {
    for (key, value) in object.iter() {
        if matches!(value, Value::Text(_) | Value::Object(_) | Value::Array(_))
            && is_reference(key)
            && !matches!(key, "from" | "to")
        {
            references_in(value, key, visit);
        }
    }
}

fn references_in<'a>(value: Value<'a>, key: &'a str, visit: &mut dyn FnMut(&'a str, Text<'a>)) {
    if let Value::Array(items) = value {
        items
            .iter()
            .for_each(|item| references_in(item, key, visit));
        return;
    }
    if let Some(id) = id_of(value) {
        visit(key, id);
    }
    if let Value::Object(object) = value {
        references(object, visit);
    }
}

/// individualLabel of src/model/presentation.ts.
pub fn individual(id: &str) -> Option<&'static str> {
    let rest = id
        .strip_prefix("https://spdx.org/rdf/")
        .or_else(|| id.strip_prefix("http://spdx.org/rdf/"))?;
    let parts: Vec<&str> = rest.split('/').collect();
    let [version, "terms", profile, name] = parts[..] else {
        return None;
    };
    let label = match name {
        "NoneElement" | "NoneLicense" => "NONE",
        "NoAssertionElement" | "NoAssertionLicense" => "NOASSERTION",
        _ => return None,
    };
    let is_profile = !version.is_empty()
        && !profile.is_empty()
        && profile.bytes().all(|byte| byte.is_ascii_alphabetic());
    is_profile.then_some(label)
}

/// referenceOf of src/model/index.ts.
pub fn reference_of(value: Value<'_>) -> Option<Text<'_>> {
    match value {
        Value::Text(id) => Some(id),
        Value::Object(object) if object.iter().len() == 1 => object.text("@id"),
        _ => None,
    }
}

pub fn is_blank(id: Text) -> bool {
    let (start, end) = id.as_parts();
    start.chars().chain(end.chars()).take(2).eq("_:".chars())
}
