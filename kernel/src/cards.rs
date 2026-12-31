//! The cards of packages: the packages that one maker produced are one card, with the makers and their sources.

use crate::card_tree::Tree;
use crate::collate::{Item, Weights, in_ascii, ranks};
use crate::graph::NONE;
use crate::packages::nodes_of;
use crate::state::Seeded;
use crate::tabs::{Property, Tabs, distinct, seconds};
use std::borrow::Cow;
use std::collections::{BTreeSet, HashMap};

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

/// Pairs of nodes or of cards, sorted.
pub type Pairs = Vec<(u32, u32)>;

/// The second ones of the pairs with a first one.
pub fn joined_to(pairs: &Pairs, first: u32) -> Vec<u32> {
    seconds(pairs, first).collect()
}

/// What relationships join, without the pairs of a node with itself. A node is the first one with its id.
#[derive(Default)]
pub struct Links {
    /// An element and the Build that has it as an output.
    outputs: Pairs,
    /// A package and its recipe.
    recipes: Pairs,
    /// A package and its distribution artifact.
    artifacts: Pairs,
    /// A Build and its input.
    inputs: Pairs,
    /// A package and what it was packaged from.
    packaged: Pairs,
    /// A package and one that it depends on.
    pub dependencies: Pairs,
    /// A package and one that contains it.
    pub holders: Pairs,
}

impl Links {
    fn new(tabs: &Tabs, is_package: &[bool]) -> Links {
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
    fn builds(&self, package: u32) -> Vec<u32> {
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

fn has_purpose(tabs: &Tabs, node: u32, purpose: &str) -> bool {
    let own = tabs.text(tabs.node(node).object(), Property::Purpose);
    own.is_some_and(|own| own == purpose)
}

/// What a package is to the cards.
#[derive(Clone, Copy, PartialEq)]
enum Role {
    /// Listed as a package of its card.
    Main,
    Recipe,
    Source,
    /// A recipe that generates no package.
    Idle,
}

/// The names of `Section` in src/kernel/cards.ts, by the numbers here.
pub const SECTIONS: [&str; 4] = ["installed", "build", "sources", "distribution"];
pub const INSTALLED: u8 = 0;
const BUILD: u8 = 1;
const SOURCES: u8 = 2;
const DISTRIBUTION: u8 = 3;

pub struct Member {
    pub card: u32,
    pub section: u8,
    pub node: u32,
    /// Only a name or a purl joins it to the element that stands for the card.
    pub is_inferred: bool,
    /// The place of its name. That of a Build is followed by the name of its recipe.
    name: u32,
}

pub struct Card {
    /// The element that stands for it.
    pub node: u32,
    pub name: String,
}

/// The numbers of the cards have the order of their names.
pub struct Cards {
    pub cards: Vec<Card>,
    /// By card and section, and then in the order of the names.
    pub members: Vec<Member>,
    /// Node -> the card that lists it as a package, or NONE.
    pub card_of: Vec<u32>,
    pub tree: Tree,
    pub holders: Pairs,
    /// By place, those that it needs or contains. The tree has only what the roots contain. A package without a card has a place after the cards, because it can contain one and be in another one.
    pub down: Vec<Vec<u32>>,
    pub idle_recipes: usize,
    pub unused_sources: usize,
}

/// The ranks of names in the order of the tables, or None if JS has to rank them.
pub fn ranked(names: &[Cow<str>], weights: &Weights) -> Option<Vec<u32>> {
    let names = names.iter().map(|name| in_ascii(name, weights));
    let names: Vec<String> = names.collect::<Option<_>>()?;
    let items = names.iter().map(|name| Item {
        head: 0,
        rest: [name, "", ""],
    });
    ranks(&items.collect::<Vec<_>>(), &[""], weights)
}

/// Pairs of a package and the only recipe with its name and version, or else the only one with its purl. All are without a relationship that would tell.
fn guess_recipes(tabs: &Tabs, packages: Vec<u32>, recipes: Vec<u32>) -> Pairs {
    let version_of = |node: u32| {
        let object = tabs.node(node).object();
        let name = tabs.text(object, Property::Name)?;
        let version = tabs.text(object, Property::Version)?;
        Some(format!("{name}\0{version}"))
    };
    let purl_of = |node: u32| {
        let purls = tabs.purls(tabs.node(node).object());
        let purl = purls.first()?.to_str();
        let purl = purl.split('?').next()?;
        (!purl.is_empty()).then(|| purl.to_string())
    };
    // The recipes by the name with the version, and by the purl, which starts with another text.
    let mut known: HashMap<String, Vec<(u32, Option<String>)>, Seeded> = HashMap::default();
    for recipe in recipes {
        let purl = purl_of(recipe);
        for key in [version_of(recipe), purl.clone()].into_iter().flatten() {
            known.entry(key).or_default().push((recipe, purl.clone()));
        }
    }
    let guess = |package: u32| {
        let purl = purl_of(package);
        for key in [version_of(package), purl.clone()].into_iter().flatten() {
            let mut found = known
                .get(&key)
                .into_iter()
                .flatten()
                .filter(|(_, other)| purl.is_none() || other.is_none() || purl == *other);
            if let Some(&(recipe, _)) = found.next() {
                return found.next().is_none().then_some((package, recipe));
            }
        }
        None
    };
    packages.into_iter().filter_map(guess).collect()
}

/// Sets of nodes: each node leads to another one of its set, and the last one to itself.
struct Sets(Vec<u32>);

impl Sets {
    fn find(&mut self, mut node: u32) -> u32 {
        while self.0[node as usize] != node {
            let next = self.0[node as usize];
            self.0[node as usize] = self.0[next as usize];
            node = next;
        }
        node
    }
    fn join(&mut self, one: u32, other: u32) {
        let (one, other) = (self.find(one), self.find(other));
        self.0[one as usize] = other;
    }
}

/// Node -> its role if it is a package.
struct Roles(Vec<Option<Role>>);

impl Roles {
    /// Also adds the guessed recipes to the links, and gives them.
    fn new(tabs: &Tabs, links: &mut Links, packages: &[u32], roots: &[u32]) -> (Roles, Pairs) {
        let mut roles = Roles(vec![None; tabs.node_end()]);
        for &package in packages {
            let is_recipe = has_purpose(tabs, package, "specification");
            let role = if is_recipe { Role::Idle } else { Role::Main };
            roles.0[package as usize] = Some(role);
        }
        let mut stays = vec![false; tabs.node_end()];
        for &(package, _) in links.dependencies.iter().chain(&links.holders) {
            stays[package as usize] = true;
        }
        for &(_, input) in &links.inputs {
            if !stays[input as usize] && !links.is_product(tabs, input) {
                roles.set(input, Role::Source);
            }
        }
        for &(_, source) in &links.packaged {
            roles.set(source, Role::Source);
        }
        for &(_, recipe) in &links.recipes {
            roles.set(recipe, Role::Recipe);
        }
        roles.keep_dependencies(links);
        let mut without_maker = roles.nodes(Role::Main);
        without_maker.retain(|&package| {
            joined_to(&links.recipes, package).is_empty() && links.builds(package).is_empty()
        });
        let guesses = guess_recipes(tabs, without_maker, roles.nodes(Role::Idle));
        for &(_, recipe) in &guesses {
            roles.set(recipe, Role::Recipe);
        }
        links.recipes.extend(&guesses);
        links.recipes.sort_unstable();
        for &root in roots {
            roles.set(root, Role::Main);
        }
        roles.give_places(tabs, links);
        (roles, guesses)
    }
    /// Gives a card to each recipe and source that would be on none, except the sources that only the Builds of idle recipes use. Such a Build has no output, and nothing else tells whose it is.
    fn give_places(&mut self, tabs: &Tabs, links: &Links) {
        self.keep_dependencies(links);
        let mut has_output = vec![false; self.0.len()];
        for &(_, build) in &links.outputs {
            has_output[build as usize] = true;
        }
        let mut needs_place = vec![false; self.0.len()];
        for &(build, input) in &links.inputs {
            needs_place[input as usize] |= has_output[build as usize];
        }
        for &(_, node) in links.packaged.iter().chain(&links.recipes) {
            needs_place[node as usize] = true;
        }
        let main = self.nodes(Role::Main);
        let on_cards = |pairs| {
            main.iter()
                .flat_map(move |&package| seconds(pairs, package))
        };
        let placed = on_cards(&links.recipes).chain(on_cards(&links.packaged));
        // A card does not list its inputs that are products.
        let inputs = links.inputs(&main).into_iter();
        for node in placed.chain(inputs.filter(|&input| !links.is_product(tabs, input))) {
            needs_place[node as usize] = false;
        }
        for role in [Role::Recipe, Role::Source] {
            for node in self.nodes(role) {
                if needs_place[node as usize] {
                    self.set(node, Role::Main);
                }
            }
        }
        self.keep_dependencies(links);
    }
    /// Gives a card to all that a package with a card depends on, also if it is a recipe or a source.
    fn keep_dependencies(&mut self, links: &Links) {
        let mut open = self.nodes(Role::Main);
        while let Some(package) = open.pop() {
            for other in seconds(&links.dependencies, package) {
                if self.0[other as usize] != Some(Role::Main) {
                    self.set(other, Role::Main);
                    open.push(other);
                }
            }
        }
    }
    /// Nothing for a node that is no package.
    fn set(&mut self, node: u32, role: Role) {
        if let Some(own) = &mut self.0[node as usize] {
            *own = role;
        }
    }
    fn nodes(&self, wanted: Role) -> Vec<u32> {
        let roles = (0..).zip(&self.0);
        let nodes = roles.filter(|&(_, &role)| role == Some(wanted));
        nodes.map(|(node, _)| node).collect()
    }
}

/// The place in `names` of the name of a card, and the element that stands for it.
fn name_card(members: &[Member], names: &[Cow<str>], ranks: &[u32], roles: &Roles) -> (u32, u32) {
    let of_section = |section| {
        members
            .iter()
            .filter(move |member| member.section == section)
    };
    let first = |members: &mut dyn Iterator<Item = &Member>| {
        let members = members.map(|member| (ranks[member.name as usize], member.node, member.name));
        members.min().map(|(_, node, name)| (name, node))
    };
    // The names of the recipes, and those that the Builds have instead.
    let (mut of_recipes, mut of_builds) = (Vec::new(), Vec::new());
    for member in of_section(BUILD) {
        match roles.0[member.node as usize] {
            Some(_) => of_recipes.push(member.name),
            None if names[member.name as usize + 1].is_empty() => {}
            None => of_builds.push(member.name + 1),
        }
    }
    let makers = of_recipes.iter().chain(&of_builds);
    let mut makers: Vec<&str> = makers.map(|&name| &*names[name as usize]).collect();
    makers.sort_unstable();
    let is_maker = |member: &&Member| makers.binary_search(&&*names[member.name as usize]).is_ok();
    if let Some(same) = first(&mut of_section(INSTALLED).filter(is_maker)) {
        return same;
    }
    let shown = first(&mut of_section(INSTALLED)).expect("a card has a package");
    let from = if of_recipes.is_empty() {
        of_builds
    } else {
        of_recipes
    };
    let of_maker = from.into_iter().min_by_key(|&name| ranks[name as usize]);
    match of_maker {
        Some(name) if of_section(INSTALLED).count() > 1 => (name, shown.1),
        _ => shown,
    }
}

/// The packages with one maker, and what each card has beside them. `Member::name` is a place in the names.
///
/// The `makers` are roots that generate a package. Each is on one card with what it generates.
fn gather<'a>(
    tabs: &'a Tabs,
    links: &Links,
    roles: &Roles,
    makers: &BTreeSet<u32>,
) -> (Vec<Member>, Vec<Cow<'a, str>>) {
    let main = roles.nodes(Role::Main);
    // As a maker, a node has a second place, because a recipe can have a card of its own.
    let end = tabs.node_end() as u32;
    let mut sets = Sets((0..2 * end).collect());
    for &package in &main {
        let recipes = joined_to(&links.recipes, package);
        for maker in recipes.into_iter().chain(links.builds(package)) {
            sets.join(package, end + maker);
        }
    }
    for &maker in makers {
        sets.join(maker, end + maker);
    }
    let mut in_sets: Pairs = main.iter().map(|&node| (sets.find(node), node)).collect();
    in_sets.sort_unstable();
    let (mut members, mut names) = (Vec::new(), Vec::new());
    for (card, set) in (0..).zip(in_sets.chunk_by(|a, b| a.0 == b.0)) {
        let mut joined: [Vec<u32>; SECTIONS.len()] = Default::default();
        let nodes: Vec<u32> = set.iter().map(|&(_, node)| node).collect();
        for &node in &nodes {
            joined[BUILD as usize].extend(joined_to(&links.recipes, node));
            joined[BUILD as usize].extend(links.builds(node));
            joined[SOURCES as usize].extend(joined_to(&links.packaged, node));
            joined[DISTRIBUTION as usize].extend(joined_to(&links.artifacts, node));
        }
        let build = &joined[BUILD as usize];
        let is_product = |node: &u32| !makers.contains(node) || !build.contains(node);
        let mut products: Vec<u32> = nodes.iter().copied().filter(is_product).collect();
        // In a cycle, all are makers.
        if products.is_empty() {
            products.clone_from(&nodes);
        }
        joined[INSTALLED as usize] = products;
        let sources = links.inputs(&nodes).into_iter();
        joined[SOURCES as usize].extend(sources.filter(|&input| !links.is_product(tabs, input)));
        for (section, nodes) in (0..).zip(joined) {
            for node in distinct(nodes.into_iter()) {
                let label = tabs.node_label(node).map(|label| label.to_str());
                let label = label.unwrap_or_default();
                let is_build = section == BUILD && roles.0[node as usize].is_none();
                // Without a name it is empty.
                let of_recipe = is_build.then(|| {
                    let name = tabs.text(tabs.node(node).object(), Property::Name);
                    let name = name.map_or(String::new(), |name| name.to_string());
                    name.split(':').next().unwrap_or_default().to_string()
                });
                members.push(Member {
                    card,
                    section,
                    node,
                    is_inferred: false,
                    name: names.len() as u32,
                });
                names.push(label);
                names.extend(of_recipe.map(Cow::from));
            }
        }
    }
    (members, names)
}

impl Cards {
    /// Without ranks, the answer is the names that need them.
    pub fn new<'a>(
        tabs: &'a Tabs,
        rank: impl Fn(&[Cow<str>]) -> Option<Vec<u32>>,
    ) -> Result<Cards, Vec<Cow<'a, str>>> {
        // Of nodes with the same id, the first one has all relationships.
        let mut packages: Vec<u32> = tabs
            .nodes_where(|kind| kind.is("software_Package"))
            .collect();
        packages.retain(|&node| tabs.first(tabs.node(node)) == node);
        let mut is_package = vec![false; tabs.node_end()];
        for &node in &packages {
            is_package[node as usize] = true;
        }
        let mut links = Links::new(tabs, &is_package);
        let mut roots: Vec<u32> = tabs
            .nodes_where(|kind| kind.is("ElementCollection"))
            .flat_map(|collection| tabs.first_named(collection, Property::RootElement))
            .collect();
        roots.retain(|&root| is_package[root as usize]);
        let (roles, guesses) = Roles::new(tabs, &mut links, &packages, &roots);

        let makers = links.makers(&roots);
        let (mut members, names) = gather(tabs, &links, &roles, &makers);
        let Some(ranks) = rank(&names) else {
            return Err(names);
        };

        let mut guessed = vec![false; tabs.node_end()];
        for (package, recipe) in guesses {
            guessed[package as usize] = true;
            guessed[recipe as usize] = true;
        }
        let (mut order, mut shown) = (Vec::new(), Vec::new());
        for of_card in members.chunk_by_mut(|a, b| a.card == b.card) {
            let (name, node) = name_card(of_card, &names, &ranks, &roles);
            for member in &mut *of_card {
                member.is_inferred = member.node != node && guessed[member.node as usize];
            }
            order.push((ranks[name as usize], node, shown.len() as u32));
            shown.push(name);
        }
        order.sort_unstable();
        let mut place = vec![0; order.len()];
        let mut cards = Vec::new();
        for (_, node, card) in order {
            place[card as usize] = cards.len() as u32;
            let name = names[shown[card as usize] as usize].to_string();
            cards.push(Card { node, name });
        }
        let mut card_of = vec![NONE; tabs.node_end()];
        let mut is_used = vec![false; tabs.node_end()];
        for member in &mut members {
            member.card = place[member.card as usize];
            is_used[member.node as usize] = true;
            if member.section == INSTALLED {
                card_of[member.node as usize] = member.card;
            }
        }
        for member in &members {
            let card = &mut card_of[member.node as usize];
            if *card == NONE && member.section == BUILD && makers.contains(&member.node) {
                *card = member.card;
            }
        }
        for member in &mut members {
            if member.section == BUILD && has_purpose(tabs, member.node, "source") {
                member.section = SOURCES;
            }
        }
        members.sort_unstable_by_key(|member| {
            let rank = ranks[member.name as usize];
            (member.card, member.section, rank, member.node)
        });
        // Such a source can be an input of the Build too.
        members.dedup_by_key(|member| (member.card, member.section, member.node));
        let unused = |role| {
            let nodes = roles.nodes(role).into_iter();
            nodes.filter(|&node| !is_used[node as usize]).count()
        };
        let tree = Tree::new(tabs, &links, &roots, makers, &cards, &card_of);
        Ok(Cards {
            down: tree.places_below(&links.holders, &card_of, cards.len()),
            tree,
            holders: links.holders,
            idle_recipes: unused(Role::Idle),
            unused_sources: unused(Role::Source),
            cards,
            members,
            card_of,
        })
    }
}
