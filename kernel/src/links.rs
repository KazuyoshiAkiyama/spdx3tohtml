//! What relationships join packages, Builds, recipes and sources.

use crate::cells::string;
use crate::dependency::{IsNeed, Need, dependency_test, has_purpose};
use crate::ids::individual;
use crate::pairs::{Pairs, joined_to, seconds, walk};
use crate::seeded::Seeded;
use crate::tabs::{End, Property, Tabs, distinct, nodes_of};
use spdx3_rs::{LinkKey, Node, TextId};
use std::collections::{BTreeSet, HashMap};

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

/// The ends of a relationship, each once. `to` also has the ids that no node has.
struct Ends {
    from: Vec<u32>,
    to: Vec<End>,
}

impl Ends {
    fn of(relationship: Node) -> Ends {
        let (mut from, mut to) = (Vec::new(), Vec::new());
        for link in relationship.links() {
            match link.key {
                LinkKey::From => from.push(End::from(link.to)),
                LinkKey::To => to.push(End::from(link.to)),
                _ => {}
            }
        }
        Ends {
            from: distinct(nodes_of(from)),
            to: distinct(to.into_iter()),
        }
    }

    /// Without the pair of a node with itself.
    fn pairs(&self) -> impl Iterator<Item = (u32, u32)> {
        let to = || nodes_of(self.to.iter().copied());
        let pairs = self
            .from
            .iter()
            .flat_map(move |&from| to().map(move |to| (from, to)));
        pairs.filter(|(from, to)| from != to)
    }
}

/// The ids without an element that something depends on, in the order in which they came.
#[derive(Default)]
struct External {
    ids: Vec<TextId>,
    places: HashMap<TextId, u32, Seeded>,
}

impl External {
    /// What needs something, and what it needs. An id without an element has its number in `Links::external`.
    fn pairs(&mut self, tabs: &Tabs, ends: &Ends, is_need: IsNeed) -> Pairs {
        let inside = ends.pairs();
        let mut pairs =
            Pairs::from_iter(inside.filter(|&(from, to)| is_need(tabs, from, End::Node(to))));
        for &end in &ends.to {
            let End::Unknown(id) = end else { continue };
            let name = string(tabs, id);
            if name.is_empty() || individual(&name).is_some() {
                continue;
            }
            for &from in ends.from.iter().filter(|&&it| is_need(tabs, it, end)) {
                let place = *self.places.entry(id).or_insert_with(|| {
                    self.ids.push(id);
                    (tabs.node_end() + self.ids.len() - 1) as u32
                });
                pairs.push((from, place));
            }
        }
        pairs
    }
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

/// The types that join elements to a card or a file to its packages.
const JOINING: [&str; 7] = [
    "generates",
    "contains",
    "hasDistributionArtifact",
    "hasOutput",
    "hasInput",
    "packagedBy",
    "hasVariant",
];

impl Links {
    pub fn new(tabs: &Tabs, is_package: &[bool]) -> Links {
        let is_build = Vec::from_iter(tabs.kinds().iter().map(|kind| kind.is("build_Build")));
        let build = |node: u32| tabs.has_node(node) && is_build[tabs.kind_at(node) as usize];
        // Whatever is not in the document counts as a package.
        let package = |node: u32| is_package.get(node as usize).is_none_or(|&is| is);
        let has_needs = |node: u32| package(node) || build(node);
        let mut links = Links::default();
        let mut files = Files::default();
        let mut external = External::default();
        for relationship in tabs.nodes_where(|kind| kind.is_relationship) {
            let node = tabs.node(relationship);
            let Some(kind) = tabs.text(node.object(), Property::RelationshipType) else {
                continue;
            };
            let kind = kind.to_str();
            let ends = Ends::of(node);
            if let Some(is_need) = dependency_test(&kind) {
                for (from, to) in external.pairs(tabs, &ends, is_need) {
                    let need = (from, to, relationship);
                    if has_needs(from) && has_needs(to) {
                        links.whole.push(need);
                        links.needs.push(need);
                    } else {
                        files.links.push(need);
                    }
                }
            }
            // To pair the ends of every other type takes long if it has many of both.
            if !JOINING.contains(&&*kind) {
                continue;
            }
            for (from, to) in ends.pairs() {
                match &*kind {
                    "generates" if package(from) && package(to) => links.recipes.push((to, from)),
                    "generates" if has_needs(from) && has_needs(to) => {}
                    "generates" if package(from) => files.generated.push((to, from, relationship)),
                    "generates" if build(from) => links.in_files.push((to, from, relationship)),
                    "generates" => files.links.push((to, from, relationship)),
                    "contains" if package(from) && package(to) => links.holders.push((to, from)),
                    "contains" if !package(to) => files.holders.push((to, from)),
                    "hasDistributionArtifact" if package(from) => {
                        links.artifacts.push((from, to));
                        if !package(to) {
                            files.holders.push((to, from));
                        }
                    }
                    "hasOutput" if build(from) => links.outputs.push((to, from)),
                    "hasInput" if build(from) => links.inputs.push((from, to)),
                    "packagedBy" if package(to) => links.packaged.push((to, from)),
                    "hasVariant" if package(from) && package(to) => {
                        links.variants.push((from, to));
                        links.bases.push((to, from));
                    }
                    _ => {}
                }
            }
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
        links.add_files(files, &package, &build);
        for pairs in [&mut links.owners, &mut links.files] {
            pairs.sort_unstable();
            pairs.dedup();
        }
        links.needs.sort_unstable();
        links.needs.dedup();
        links.external = external.ids;
        links
    }

    fn add_files(
        &mut self,
        mut files: Files,
        is_package: &dyn Fn(u32) -> bool,
        is_build: &dyn Fn(u32) -> bool,
    ) {
        files.generated.sort_unstable();
        let makers: Pairs = files
            .generated
            .iter()
            .map(|&(file, maker, _)| (file, maker))
            .collect();
        let ends = files.links.iter().flat_map(|&(from, to, _)| [from, to]);
        let ends = ends.chain(makers.iter().map(|&(file, _)| file));
        let wanted = BTreeSet::from_iter(ends.filter(|&end| !is_package(end) && !is_build(end)));
        let mut holders = packages_around(&files.holders, &wanted, is_package);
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

/// The wanted files and the packages that contain them, also through other files, but not through a package. `holders` have an element and what contains it.
fn packages_around(
    holders: &Pairs,
    wanted: &BTreeSet<u32>,
    is_package: &dyn Fn(u32) -> bool,
) -> Pairs {
    let mut above = holders.clone();
    above.sort_unstable();
    // The wanted files and what contains them. The rest of the contents, which can be most of the document, is not walked through.
    let mut in_way = BTreeSet::new();
    for &file in wanted {
        walk(file, &mut in_way, &|node| joined_to(&above, node));
    }
    let mut contents: Pairs = above
        .iter()
        .filter(|(inner, _)| in_way.contains(inner))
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
