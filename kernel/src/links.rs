//! What relationships join packages, Builds, recipes and sources.

use crate::cells::string;
use crate::ids::individual;
use crate::pairs::{Pairs, joined_to, seconds, walk};
use crate::seeded::Seeded;
use crate::tabs::{End, Property, Tabs, distinct, nodes_of};
use spdx3_rs::TextId;
use std::collections::{BTreeSet, HashMap};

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
        // Also for logs and temporary files.
        "hasDataFile" => Some(|tabs, _, to| is(tabs, to, &["ai_AIPackage", DATASET])),
        // A tool can also be no package.
        "usesTool" => Some(|tabs, _, to| is(tabs, to, &["software_Package"])),
        _ => DEPENDENCIES.contains(&kind).then_some(|_, _, _| true),
    }
}

/// A package, one that it needs, and the relationship that says so.
pub type Need = (u32, u32, u32);

/// How many needs the links of files can give.
/// shortcut: with more, the tree lacks edges, and a source or a recipe that only files need has no card of its own. Raise it if a real document has files that thousands of packages share.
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
    /// A recipe and a Build that only its name joins to it.
    pub named: Pairs,
    /// A package and its distribution artifact.
    pub artifacts: Pairs,
    /// A Build and its input.
    pub inputs: Pairs,
    /// A package and what it was packaged from.
    pub packaged: Pairs,
    /// What packages and Builds need, also through files.
    pub needs: Vec<Need>,
    /// The needs of packages and Builds as a whole.
    pub whole: Vec<Need>,
    /// The needs in which an end is neither a package nor a Build. A package that generates a file is in `owners`.
    pub in_files: Vec<Need>,
    /// A file that depends on something or is depended on, and its packages, by `Links::owners_of`.
    pub owners: Pairs,
    /// A package and a file of `owners` that it generates or contains.
    pub files: Pairs,
    /// A package and a variant of it.
    pub variants: Pairs,
    /// A variant and the package that it is a variant of.
    pub bases: Pairs,
    /// A package and one that contains it.
    pub holders: Pairs,
    /// The ids without an element that something depends on. Here they have the numbers after those of the nodes.
    pub external: Vec<TextId>,
}

impl Links {
    pub fn new(tabs: &Tabs, is_package: &[bool]) -> Links {
        type Test<'a> = &'a dyn Fn(u32) -> bool;
        let any: Test = &|_| true;
        let build: Test = &|node| tabs.kind(node).is("build_Build");
        // Whatever is not in the document counts as a package.
        let package: Test = &|node| is_package.get(node as usize).is_none_or(|&is| is);
        let mut links = Links::default();
        let mut files = Files::default();
        let mut external: HashMap<TextId, u32, Seeded> = HashMap::default();
        for relationship in tabs.nodes_where(|kind| kind.is_relationship) {
            let node = tabs.node(relationship);
            let Some(kind) = tabs.text(node.object(), Property::RelationshipType) else {
                continue;
            };
            let ends = node.relationship().expect("its kind says so");
            // An end can name a node many times.
            let pairs_of = |is_reversed: bool| {
                let [from, to] = [
                    distinct(nodes_of(ends.from().map(Into::into))),
                    distinct(nodes_of(ends.to().map(Into::into))),
                ];
                from.into_iter().flat_map(move |from| {
                    let to = to.clone().into_iter().filter(move |&to| to != from);
                    to.map(move |to| if is_reversed { (to, from) } else { (from, to) })
                })
            };
            let kind = kind.to_str();
            let is_generation = kind == "generates";
            let test: Option<IsNeed> = match is_generation {
                true => Some(|_, _, _| true),
                false => dependency_test(&kind),
            };
            if let Some(is_need) = test {
                let mut outside = Pairs::new();
                let needing = distinct(nodes_of(ends.from().map(Into::into)));
                for end in distinct(ends.to().map(End::from)) {
                    let End::Unknown(id) = end else { continue };
                    let name = string(tabs, id);
                    if is_generation || name.is_empty() || individual(&name).is_some() {
                        continue;
                    }
                    for &from in needing.iter().filter(|&&it| is_need(tabs, it, end)) {
                        let next = (tabs.node_end() + external.len()) as u32;
                        outside.push((from, *external.entry(id).or_insert(next)));
                    }
                }
                let pairs = pairs_of(is_generation)
                    .filter(|&(from, to)| is_need(tabs, from, End::Node(to)));
                for (from, to) in pairs.chain(outside) {
                    let need = (from, to, relationship);
                    if [from, to].iter().all(|&end| package(end) || build(end)) {
                        if !is_generation {
                            links.whole.push(need);
                            links.needs.push(need);
                        }
                    } else if is_generation && package(to) {
                        files.generated.push(need);
                    } else if is_generation && build(to) {
                        links.in_files.push(need);
                    } else {
                        files.links.push(need);
                    }
                }
            }
            // What `from` and `to` have to be, and whether the pairs start with `to`.
            let (pairs, is_from, is_to, is_reversed) = match &*kind {
                "hasOutput" => (&mut links.outputs, build, any, true),
                "generates" => (&mut links.recipes, package, package, true),
                "hasDistributionArtifact" => {
                    let artifacts = pairs_of(true)
                        .filter(|&(inner, holder)| !package(inner) && package(holder));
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
                    links.bases.extend(others);
                    (&mut links.variants, package, package, false)
                }
                _ => continue,
            };
            let found = pairs_of(false).filter(|&(from, to)| is_from(from) && is_to(to));
            pairs.extend(found.map(|(from, to)| if is_reversed { (to, from) } else { (from, to) }));
        }
        for pairs in [
            &mut links.outputs,
            &mut links.recipes,
            &mut links.artifacts,
            &mut links.inputs,
            &mut links.packaged,
            &mut links.variants,
            &mut links.bases,
            &mut links.holders,
        ] {
            pairs.sort_unstable();
            pairs.dedup();
        }
        links.add_files(files, is_package, build);
        for pairs in [&mut links.owners, &mut links.files] {
            pairs.sort_unstable();
            pairs.dedup();
        }
        links.needs.sort_unstable();
        links.needs.dedup();
        links.external = external.keys().copied().collect();
        links.external.sort_unstable_by_key(|id| external[id]);
        links
    }

    fn add_files(&mut self, mut files: Files, is_package: &[bool], is_build: &dyn Fn(u32) -> bool) {
        files.generated.sort_unstable();
        let makers: Pairs = files
            .generated
            .iter()
            .map(|&(file, maker, _)| (file, maker))
            .collect();
        let is_package = |node: u32| is_package.get(node as usize).is_none_or(|&is| is);
        let ends = files.links.iter().flat_map(|&(from, to, _)| [from, to]);
        let ends = ends.chain(makers.iter().map(|&(file, _)| file));
        let wanted = BTreeSet::from_iter(ends.filter(|&end| !is_package(end) && !is_build(end)));
        let mut holders = packages_around(&files.holders, &wanted, &is_package);
        for &file in &wanted {
            let around = joined_to(&holders, file);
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
        holders.retain(|pair| makers.binary_search(pair).is_err());
        let owners = |node: u32| match is_package(node) || is_build(node) {
            true => vec![node],
            false => joined_to(&self.owners, node),
        };
        let mut needs = Vec::new();
        let mut add = |needing: Vec<u32>, needed: Vec<u32>, relationship: u32| {
            let pairs = needing
                .iter()
                .flat_map(|&a| needed.iter().map(move |&b| (a, b)));
            // A recipe or a source shares the card of what it generates.
            let pairs =
                pairs.filter(|pair| pair.0 != pair.1 && self.recipes.binary_search(pair).is_err());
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
            // What a Build takes in is a source of its package, and no dependency.
            let mut needing = joined_to(&holders, file);
            needing.retain(|&package| !self.inputs(&[package]).contains(&maker));
            add(needing, needed, relationship);
        }
        self.needs.extend(needs);
        self.in_files.extend(files.links);
    }

    /// The packages that own a file with makers: a package around it that the same maker generates, which shares a card with the maker, or else the maker.
    fn owners_of(&self, makers: &[u32], around: &[u32]) -> Vec<u32> {
        let owners = makers.iter().flat_map(|&maker| {
            let mut owners = around.to_vec();
            owners.retain(|&package| self.recipes.binary_search(&(package, maker)).is_ok());
            if owners.is_empty() {
                vec![maker]
            } else {
                owners
            }
        });
        owners.collect()
    }

    /// A package and one that it depends on.
    pub fn dependencies(&self) -> impl Iterator<Item = (u32, u32)> {
        self.needs.iter().map(|&(from, to, _)| (from, to))
    }

    /// `dependencies`, each pair once.
    pub fn distinct_dependencies(&self) -> Pairs {
        let mut pairs: Pairs = self.dependencies().collect();
        pairs.dedup();
        pairs
    }

    /// The Builds that made a package, also through its distribution artifact, and those with the name of its recipe.
    pub fn builds(&self, package: u32) -> Vec<u32> {
        let mut builds = joined_to(&self.outputs, package);
        for artifact in joined_to(&self.artifacts, package) {
            builds.extend(joined_to(&self.outputs, artifact));
        }
        for recipe in seconds(&self.recipes, package).chain([package]) {
            builds.extend(seconds(&self.named, recipe));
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

    /// Those of the `inputs` that are products of their own.
    pub fn products(&self, tabs: &Tabs, packages: &[u32]) -> Vec<u32> {
        let mut inputs = self.inputs(packages);
        inputs.retain(|&input| self.is_product(tabs, input));
        inputs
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

/// The wanted files and the packages that contain them, also through other files, but not through a package. `holders` have an element and what contains it.
fn packages_around(
    holders: &Pairs,
    wanted: &BTreeSet<u32>,
    is_package: &dyn Fn(u32) -> bool,
) -> Pairs {
    let mut contents: Pairs = holders
        .iter()
        .map(|&(inner, holder)| (holder, inner))
        .collect();
    contents.sort_unstable();
    let packages = BTreeSet::from_iter(
        contents
            .iter()
            .map(|&(holder, _)| holder)
            .filter(|&it| is_package(it)),
    );
    let mut around = Pairs::new();
    for package in packages {
        let mut inside = BTreeSet::new();
        walk(package, &mut inside, &|node| joined_to(&contents, node));
        around.extend(inside.intersection(wanted).map(|&file| (file, package)));
    }
    around.sort_unstable();
    around
}
