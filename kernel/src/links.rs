//! What relationships join packages, Builds, recipes and sources.

use crate::packages::nodes_of;
use crate::pairs::{Pairs, joined_to, seconds};
use crate::tabs::{Property, Tabs, distinct};
use std::collections::BTreeSet;

/// The types of the relationships by which a package depends on another one.
pub const DEPENDENCIES: [&str; 9] = [
    "dependsOn",
    "DEPENDS_ON",
    "hasPrerequisite",
    "hasStaticLink",
    "hasDynamicLink",
    "hasOptionalDependency",
    "hasProvidedDependency",
    "hasOptionalComponent",
    "hasRequirement",
];

/// What relationships join, without the pairs of a node with itself. A node is the first one with its id.
#[derive(Default)]
pub struct Links {
    /// An element and the Build that has it as an output.
    pub outputs: Pairs,
    /// A package and its recipe.
    pub recipes: Pairs,
    /// A package and its distribution artifact.
    pub artifacts: Pairs,
    /// A Build and its input.
    pub inputs: Pairs,
    /// A package and what it was packaged from.
    pub packaged: Pairs,
    /// A package and one that it depends on.
    pub dependencies: Pairs,
    /// A package and one that contains it.
    pub holders: Pairs,
}

impl Links {
    pub fn new(tabs: &Tabs, is_package: &[bool]) -> Links {
        type Test<'a> = &'a dyn Fn(u32) -> bool;
        let any: Test = &|_| true;
        let build: Test = &|node| tabs.kind(node).is("build_Build");
        let package: Test = &|node| is_package[node as usize];
        let mut links = Links::default();
        for relationship in tabs.nodes_where(|kind| kind.is_relationship) {
            let node = tabs.node(relationship);
            let Some(kind) = tabs.text(node.object(), Property::RelationshipType) else {
                continue;
            };
            // What `from` and `to` have to be, and whether the pairs start with `to`.
            let (pairs, is_from, is_to, is_reversed) = match &*kind.to_str() {
                "hasOutput" => (&mut links.outputs, build, any, true),
                "generates" => (&mut links.recipes, package, package, true),
                "hasDistributionArtifact" => (&mut links.artifacts, package, any, false),
                "hasInput" => (&mut links.inputs, build, any, false),
                "packagedBy" => (&mut links.packaged, any, package, true),
                "contains" => (&mut links.holders, package, package, true),
                kind if DEPENDENCIES.contains(&kind) => {
                    (&mut links.dependencies, package, package, false)
                }
                _ => continue,
            };
            let ends = node.relationship().expect("its kind says so");
            for from in nodes_of(ends.from().map(Into::into)).filter(|&from| is_from(from)) {
                let to = nodes_of(ends.to().map(Into::into));
                let to = to.filter(|&to| to != from && is_to(to));
                pairs.extend(to.map(|to| if is_reversed { (to, from) } else { (from, to) }));
            }
        }
        for pairs in [
            &mut links.outputs,
            &mut links.recipes,
            &mut links.artifacts,
            &mut links.inputs,
            &mut links.packaged,
            &mut links.dependencies,
            &mut links.holders,
        ] {
            pairs.sort_unstable();
            pairs.dedup();
        }
        links
    }

    /// The Builds that made a package, also through its distribution artifact.
    pub fn builds(&self, package: u32) -> Vec<u32> {
        let mut builds = joined_to(&self.outputs, package);
        for artifact in joined_to(&self.artifacts, package) {
            builds.extend(joined_to(&self.outputs, artifact));
        }
        builds
    }

    /// The inputs of the Builds that made the packages.
    pub fn inputs(&self, packages: &[u32]) -> Vec<u32> {
        // The packages can share a Build with many inputs.
        let builds = distinct(packages.iter().flat_map(|&package| self.builds(package)));
        let inputs = builds
            .iter()
            .flat_map(|&build| seconds(&self.inputs, build));
        inputs.collect()
    }

    /// Those of the packages that generate a package.
    pub fn makers(&self, packages: &[u32]) -> BTreeSet<u32> {
        let makers: BTreeSet<u32> = self.recipes.iter().map(|&(_, recipe)| recipe).collect();
        let packages = packages.iter().copied();
        packages.filter(|node| makers.contains(node)).collect()
    }

    /// Is an input a product of its own, and not a source?
    pub fn is_product(&self, tabs: &Tabs, input: u32) -> bool {
        seconds(&self.outputs, input).next().is_some() || has_purpose(tabs, input, "install")
    }
}

pub fn has_purpose(tabs: &Tabs, node: u32, purpose: &str) -> bool {
    let own = tabs.text(tabs.node(node).object(), Property::Purpose);
    own.is_some_and(|own| own == purpose)
}
