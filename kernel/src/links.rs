//! What relationships join packages, Builds, recipes and sources.

use crate::pairs::{Pairs, joined_to, seconds, walk};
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

/// How many needs the links of files can give.
/// shortcut: with more, the tree lacks edges, but not the impact of vulnerabilities. Raise it if a real document has files that thousands of packages share.
const MOST_NEEDS: usize = 2_000_000;

/// What the relationships of files say, as pairs of a file, or another element, and a package or what holds it.
#[derive(Default)]
struct Files {
    links: Vec<Need>,
    /// A file, the package that generates it, and the relationship.
    generated: Vec<Need>,
    /// An element that is no package, and what contains it.
    holders: Pairs,
}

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
    /// A file that depends on something or is depended on, and its packages, by `Links::owners_of`.
    pub owners: Pairs,
    /// A package and a file of `owners` that it generates or contains.
    pub files: Pairs,
    /// Two packages of which one is a variant of the other, in both orders.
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
        let mut files = Files::default();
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
                            files.generated.push((from, to, relationship));
                        }
                        _ => files.links.push((from, to, relationship)),
                    }
                }
            }
            // What `from` and `to` have to be, and whether the pairs start with `to`.
            let (pairs, is_from, is_to, is_reversed) = match &*kind {
                "hasOutput" => (&mut links.outputs, build, any, true),
                "generates" => (&mut links.recipes, package, package, true),
                "hasDistributionArtifact" => {
                    let artifacts = pairs_of(true).filter(|&(_, holder)| package(holder));
                    files.holders.extend(artifacts);
                    (&mut links.artifacts, package, any, false)
                }
                "hasInput" => (&mut links.inputs, build, any, false),
                "packagedBy" => (&mut links.packaged, any, package, true),
                "contains" => {
                    let inside = pairs_of(true).filter(|&(inner, _)| !package(inner));
                    files.holders.extend(inside);
                    (&mut links.holders, package, package, true)
                }
                "hasVariant" => {
                    let others = pairs_of(true).filter(|&(a, b)| package(a) && package(b));
                    links.variants.extend(others);
                    (&mut links.variants, package, package, false)
                }
                _ => continue,
            };
            let found = pairs_of(false).filter(|&(from, to)| is_from(from) && is_to(to));
            pairs.extend(found.map(|(from, to)| if is_reversed { (to, from) } else { (from, to) }));
        }
        links.recipes.sort_unstable();
        links.add_files(files, is_package);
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

    fn add_files(&mut self, mut files: Files, is_package: &[bool]) {
        files.generated.sort_unstable();
        files.holders.sort_unstable();
        let makers: Pairs = files
            .generated
            .iter()
            .map(|&(file, maker, _)| (file, maker))
            .collect();
        let is_package = |node: u32| is_package[node as usize];
        let ends = files.links.iter().flat_map(|&(from, to, _)| [from, to]);
        let ends = ends.chain(makers.iter().map(|&(file, _)| file));
        for file in BTreeSet::from_iter(ends.filter(|&end| !is_package(end))) {
            // Also through other files, but not through a package.
            let mut around = BTreeSet::new();
            walk(file, &mut around, &|node| match is_package(node) {
                true => Vec::new(),
                false => joined_to(&files.holders, node),
            });
            around.retain(|&node| is_package(node));
            let made = joined_to(&makers, file);
            let owners = match made.is_empty() {
                true => around.clone(),
                false => self.owners_of(&made, &around),
            };
            self.owners
                .extend(owners.iter().map(|&owner| (file, owner)));
            let packages = around.iter().chain(&made);
            self.files.extend(packages.map(|&package| (package, file)));
        }
        self.files.sort_unstable();
        let mut holders: Pairs = self
            .files
            .iter()
            .map(|&(package, file)| (file, package))
            .collect();
        holders.sort_unstable();
        let owners = |node: u32| match is_package(node) {
            true => vec![node],
            false => joined_to(&self.owners, node),
        };
        let mut needs = Vec::new();
        let mut add = |needing: Vec<u32>, needed: Vec<u32>, relationship: u32| {
            let pairs = needing
                .iter()
                .flat_map(|&a| needed.iter().map(move |&b| (a, b)));
            let pairs = pairs.filter(|&(a, b)| a != b);
            let left = MOST_NEEDS.saturating_sub(needs.len());
            needs.extend(pairs.take(left).map(|(a, b)| (a, b, relationship)));
        };
        for &(from, to, relationship) in &files.links {
            add(owners(from), owners(to), relationship);
        }
        // What contains a file needs the maker of the file.
        for &(file, maker, relationship) in &files.generated {
            let owners = owners(file);
            let needed = if owners.contains(&maker) {
                vec![maker]
            } else {
                owners
            };
            let mut needing = joined_to(&holders, file);
            needing.retain(|package| makers.binary_search(&(file, *package)).is_err());
            add(needing, needed, relationship);
        }
        self.needs.extend(needs);
        self.in_files = files
            .links
            .iter()
            .map(|&(from, to, _)| (from, to))
            .collect();
    }

    /// The packages that own a file with makers: a package around it that the same maker generates, which shares a card with the maker, or else the maker.
    fn owners_of(&self, makers: &[u32], around: &BTreeSet<u32>) -> BTreeSet<u32> {
        let mut owners = BTreeSet::new();
        for &maker in makers {
            let is_made = |&&package: &&u32| self.recipes.binary_search(&(package, maker)).is_ok();
            let before = owners.len();
            owners.extend(around.iter().filter(is_made));
            if owners.len() == before {
                owners.insert(maker);
            }
        }
        owners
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
