//! What relationships join packages, Builds, recipes and sources.

use crate::pairs::{Pairs, joined_to, seconds};
use crate::tabs::{Property, Tabs, distinct, nodes_of};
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

/// A package, one that it needs, and the relationship that says so.
pub type Need = (u32, u32, u32);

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
    /// What packages need, also through their files.
    pub needs: Vec<Need>,
    /// A package and one that it depends on as a whole.
    pub whole: Pairs,
    /// An element and one that it depends on, if one of them is no package. What generates a file is in `owners`.
    pub in_files: Pairs,
    /// A file that depends on something or is depended on, and its packages: those that generate it, or else those that contain it.
    pub owners: Pairs,
    /// A package and a file of `owners` that it generates or contains.
    pub files: Pairs,
    /// Two packages of which one is a variant of the other.
    pub variants: Pairs,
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
        let (mut in_files, mut makers, mut containers) = (Vec::new(), Vec::new(), Vec::new());
        for relationship in tabs.nodes_where(|kind| kind.is_relationship) {
            let node = tabs.node(relationship);
            let Some(kind) = tabs.text(node.object(), Property::RelationshipType) else {
                continue;
            };
            let ends = node.relationship().expect("its kind says so");
            let pairs_of = |is_reversed: bool| {
                nodes_of(ends.from().map(Into::into)).flat_map(move |from| {
                    let to = nodes_of(ends.to().map(Into::into)).filter(move |&to| to != from);
                    to.map(move |to| if is_reversed { (to, from) } else { (from, to) })
                })
            };
            let kind = kind.to_str();
            let is_generation = kind == "generates";
            if is_generation || DEPENDENCIES.contains(&&*kind) {
                for (from, to) in pairs_of(is_generation) {
                    match (package(from), package(to)) {
                        (true, true) if is_generation => {}
                        (true, true) => {
                            links.whole.push((from, to));
                            links.needs.push((from, to, relationship));
                        }
                        (false, true) if is_generation => {
                            makers.push((from, to));
                            in_files.push((from, to, relationship));
                        }
                        _ => in_files.push((from, to, relationship)),
                    }
                }
            }
            // What `from` and `to` have to be, and whether the pairs start with `to`.
            let (pairs, is_from, is_to, is_reversed) = match &*kind {
                "hasOutput" => (&mut links.outputs, build, any, true),
                "generates" => (&mut links.recipes, package, package, true),
                "hasDistributionArtifact" => (&mut links.artifacts, package, any, false),
                "hasInput" => (&mut links.inputs, build, any, false),
                "packagedBy" => (&mut links.packaged, any, package, true),
                "contains" => {
                    let inside = pairs_of(true).filter(|&(inner, _)| !package(inner));
                    containers.extend(inside.filter(|&(_, holder)| package(holder)));
                    (&mut links.holders, package, package, true)
                }
                "hasVariant" => (&mut links.variants, package, package, false),
                _ => continue,
            };
            let found = pairs_of(false).filter(|&(from, to)| is_from(from) && is_to(to));
            pairs.extend(found.map(|(from, to)| if is_reversed { (to, from) } else { (from, to) }));
        }
        links.add_files(in_files, makers, containers, is_package);
        for pairs in [
            &mut links.outputs,
            &mut links.recipes,
            &mut links.artifacts,
            &mut links.inputs,
            &mut links.packaged,
            &mut links.whole,
            &mut links.in_files,
            &mut links.owners,
            &mut links.files,
            &mut links.variants,
            &mut links.holders,
        ] {
            pairs.sort_unstable();
            pairs.dedup();
        }
        links.needs.sort_unstable();
        links.needs.dedup();
        links
    }

    /// `makers` and `containers` have a file and its package.
    fn add_files(
        &mut self,
        in_files: Vec<Need>,
        mut makers: Pairs,
        mut containers: Pairs,
        is_package: &[bool],
    ) {
        if in_files.is_empty() {
            return;
        }
        makers.sort_unstable();
        containers.sort_unstable();
        let owners = |node: u32| match is_package[node as usize] {
            true => vec![node],
            false => match joined_to(&makers, node) {
                made if made.is_empty() => joined_to(&containers, node),
                made => made,
            },
        };
        for (from, to, relationship) in in_files {
            // Its maker owns the file, so that the package with the file is what needs the maker.
            let needing = if makers.binary_search(&(from, to)).is_ok() {
                joined_to(&containers, from)
            } else {
                self.in_files.push((from, to));
                owners(from)
            };
            for needed in owners(to) {
                let others = needing.iter().filter(|&&package| package != needed);
                self.needs
                    .extend(others.map(|&package| (package, needed, relationship)));
            }
            for file in [from, to] {
                if !is_package[file as usize] {
                    self.owners
                        .extend(owners(file).iter().map(|&it| (file, it)));
                    let of_packages = [&makers, &containers].map(|pairs| joined_to(pairs, file));
                    self.files
                        .extend(of_packages.concat().iter().map(|&it| (it, file)));
                }
            }
        }
    }

    /// A package and one that it depends on.
    pub fn dependencies(&self) -> impl Iterator<Item = (u32, u32)> {
        self.needs.iter().map(|&(from, to, _)| (from, to))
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
