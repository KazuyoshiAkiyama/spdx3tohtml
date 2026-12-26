//! What `rehash` needs of the document that was read: the packages with a package verification code, and the files that count for it.

use crate::columns::only_id;
use crate::document::{ELEMENTS_BYTES, JS_STRING, push_element};
use crate::state::{Seeded, with};
use spdx3_rs::schema::is_subclass;
use spdx3_rs::{LinkKey, Node, NodeId, Object, Target, Text, Value};
use std::collections::HashSet;

fn is_kind(node: Node, class: &str) -> bool {
    node.class()
        .is_some_and(|own| is_subclass(&own.to_str(), class))
}

fn has(object: Object, key: &str, wanted: &str) -> bool {
    object.text(key).is_some_and(|text| text == wanted)
}

/// The objects that the items of `verifiedUsing` are or name. An id that no node has gives None.
fn methods(node: Node<'_>) -> impl Iterator<Item = Option<Object<'_>>> {
    let (one, list) = match node.object().get("verifiedUsing") {
        Some(Value::Array(list)) => (None, Some(list.iter())),
        one => (one, None),
    };
    let items = one.into_iter().chain(list.into_iter().flatten());
    items.map(|item| {
        let id = match item {
            Value::Object(object) => match only_id(object) {
                None => return Some(object),
                id => id,
            },
            item => item.as_text(),
        };
        Some(id?.nodes().next()?.object())
    })
}

fn sha1(file: Node<'_>) -> Option<Text<'_>> {
    methods(file)
        .flatten()
        .filter(|&method| has(method, "type", "Hash") && has(method, "algorithm", "sha1"))
        .filter_map(|method| method.text("hashValue"))
        .find(|value| {
            let value = value.to_str();
            value.len() == 40 && value.bytes().all(|byte| byte.is_ascii_hexdigit())
        })
}

/// The files that a package contains, itself or through directories, but not through other files, packages or collections.
fn files(package: Node) -> Vec<NodeId> {
    let mut seen: HashSet<NodeId, Seeded> = HashSet::default();
    let mut files = Vec::new();
    // Of nodes with one id, the first one gets the references.
    let mut holders: Vec<_> = package
        .id()
        .and_then(|id| id.nodes().next())
        .into_iter()
        .collect();
    let mut next = 0;
    while let Some(&holder) = holders.get(next) {
        next += 1;
        let relationships = holder
            .referrers()
            .filter(|link| link.key == LinkKey::From)
            .filter_map(|link| link.from.relationship())
            .filter(|relationship| relationship.kind().is_some_and(|kind| kind == "contains"));
        for target in relationships.flat_map(|relationship| relationship.to()) {
            if let Target::Node(file) = target
                && is_kind(file, "software_File")
                && seen.insert(file.at())
            {
                if has(file.object(), "software_fileKind", "directory") {
                    holders.push(file);
                } else {
                    files.push(file.at());
                }
            }
        }
    }
    files
}

/// Goes on to the next of the packages that `elements_of` found that has a package verification code. The answer is its node with the places of the codes in `verifiedUsing`, and its JSON, or nothing after the last one. 1 if the JSON is too long for JavaScript, and the answer is what to tell the user.
#[unsafe(no_mangle)]
extern "C" fn next_code() -> u32 {
    with(|state| {
        state.answer([], []);
        while let Some(node) = state.wanted.next().and_then(|at| state.read.node(at)) {
            let mut answer = vec![node.at().into()];
            answer.extend((0..).zip(methods(node)).filter_map(|(place, method)| {
                has(method?, "type", "PackageVerificationCode").then_some(place)
            }));
            if answer.len() == 1 || !is_kind(node, "software_Package") {
                continue;
            }
            let mut json = String::new();
            push_element(&mut json, node, &state.wanted_keys);
            if json.len() > JS_STRING {
                state.answer([], "The input is refused: the verifiedUsing of one package has more than 512 MB. No SBOM needs this much, so report it to the maker of the program that wrote the input");
                return 1;
            }
            state.answer([answer], json);
            break;
        }
        0
    })
}

/// Starts to give the files that count for the codes of a package.
#[unsafe(no_mangle)]
extern "C" fn files_of(node: u32) {
    with(|state| {
        let package = state.read.node(NodeId::from(node));
        state.files = files(package.expect("`next_code` gave it")).into_iter();
    })
}

/// The answer is a JSON array of the next files, each as its id, its name and its SHA-1 or null, and empty after the last one.
#[unsafe(no_mangle)]
extern "C" fn next_files() {
    with(|state| {
        let mut array = String::from("[");
        while array.len() < ELEMENTS_BYTES
            && let Some(file) = state.files.next().and_then(|at| state.read.node(at))
        {
            let texts = [file.id(), file.object().text("name"), sha1(file)];
            let texts =
                texts.map(|text| text.map_or("null".into(), |text| Value::Text(text).to_string()));
            array.push_str(if array.len() > 1 { ",[" } else { "[" });
            array.push_str(&texts.join(","));
            array.push(']');
        }
        array.push(']');
        state.answer([], array);
    })
}

/// The input is the JSON of a new `verifiedUsing`, which `export_read` writes.
#[unsafe(no_mangle)]
extern "C" fn set_verified_using(node: u32) {
    with(|state| {
        let json = str::from_utf8(&state.input).expect("JS writes UTF-8");
        state.change.set(NodeId::from(node), "verifiedUsing", json);
    })
}
