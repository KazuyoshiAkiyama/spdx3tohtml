//! Which relationships say that an element depends on another one, and whether that one is in the product.

use crate::tabs::{End, Property, Tabs};

/// The types of the relationships by which an element depends on another one, whatever the two are.
const DEPENDENCIES: [&str; 9] = [
    "dependsOn",
    "DEPENDS_ON",
    "hasPrerequisite",
    "hasStaticLink",
    "hasDynamicLink",
    "hasOptionalDependency",
    "hasProvidedDependency",
    "hasOptionalComponent",
    "trainedOn",
];

/// Whether `from` depends on `to`.
pub type IsNeed = fn(&Tabs, u32, End) -> bool;

/// The test for the ends of a relationship type, or None if the type is no dependency.
pub fn dependency_test(kind: &str) -> Option<IsNeed> {
    fn is(tabs: &Tabs, end: End, classes: &[&str]) -> bool {
        matches!(end, End::Node(node) if classes.iter().any(|class| tabs.kind(node).is(class)))
    }
    const DATASET: &str = "dataset_DatasetPackage";
    match kind {
        // What a Build takes in is a source. What a dataset was made from is a dependency.
        "hasInput" => {
            Some(|tabs, from, to| is(tabs, End::Node(from), &[DATASET]) && is(tabs, to, &[DATASET]))
        }
        // The type also names logs and temporary files.
        "hasDataFile" => Some(|tabs, _, to| is(tabs, to, &["ai_AIPackage", DATASET])),
        // A tool can also be no package.
        "usesTool" => Some(|tabs, _, to| is(tabs, to, &["software_Package"])),
        _ => DEPENDENCIES.contains(&kind).then_some(|_, _, _| true),
    }
}

/// A package, one that it needs, and the relationship that says so.
pub type Need = (u32, u32, u32);

/// What is not in the product itself is needed only with one of these scopes.
pub const OUTSIDE: [&str; 4] = ["build", "development", "test", "design"];

/// The place in `OUTSIDE` of the scope of a need, or None if what is needed is in the product. Without a scope, a tool and what a Build or a recipe needs are for the build. Linked code and the source of a product are in it, whatever the scope says.
pub fn outside_scope(tabs: &Tabs, &(from, _, relationship): &Need) -> Option<usize> {
    let object = tabs.node(relationship).object();
    let kind = tabs.text(object, Property::RelationshipType)?;
    if ["hasStaticLink", "hasDynamicLink", "generates"].contains(&&*kind.to_str()) {
        return None;
    }
    match tabs.text(object, Property::Scope) {
        Some(scope) => OUTSIDE.iter().position(|outside| scope == *outside),
        None => (kind == "usesTool" || is_build_or_recipe(tabs, from)).then_some(0),
    }
}

pub fn is_build_or_recipe(tabs: &Tabs, node: u32) -> bool {
    tabs.kind(node).is("build_Build") || has_purpose(tabs, node, "specification")
}

pub fn has_purpose(tabs: &Tabs, node: u32, purpose: &str) -> bool {
    let own = tabs.text(tabs.node(node).object(), Property::Purpose);
    own.is_some_and(|own| own == purpose)
}
