//! The cards of packages: the packages that one maker produced are one card, with the makers and their sources.

use crate::card_tree::{Card, Tree};
use crate::card_ways::Ways;
use crate::cells::string;
use crate::collate::{Item, Weights, in_ascii, ranks};
use crate::dependency::{has_purpose, is_build_or_recipe};
use crate::links::Links;
use crate::pairs::{NONE, Pairs, joined_to, seconds};
use crate::seeded::Seeded;
use crate::tabs::{CardNeeds, Property, Tabs, distinct};
use std::borrow::Cow;
use std::cell::OnceCell;
use std::collections::{BTreeSet, HashMap};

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
const INSTALLED: u8 = 0;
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

/// The numbers of the cards have the order of their names. Those of elements that are not in the document come last.
pub struct Cards {
    pub cards: Vec<Card>,
    /// By card and section, and then in the order of the names.
    pub members: Vec<Member>,
    /// Node -> the card whose dependencies it has, or NONE.
    pub card_of: Vec<u32>,
    pub tree: Tree,
    pub links: Links,
    /// Made for the first question about them, which a document without vulnerabilities does not lead to.
    ways: OnceCell<Ways>,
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

/// The name of the recipe in that of a Build, as in `zlib:do_package`.
fn recipe_name(tabs: &Tabs, build: u32) -> String {
    let name = tabs.text(tabs.node(build).object(), Property::Name);
    let name = name.map_or(String::new(), |name| name.to_string());
    name.split(':').next().unwrap_or_default().to_string()
}

/// Node -> its role if it is a package, or a Build with a card of its own.
struct Roles(Vec<Option<Role>>);

impl Roles {
    /// Also adds the guessed recipes and Builds to the links, and gives the elements that only a guess joins.
    fn new(tabs: &Tabs, links: &mut Links, packages: &[u32], roots: &[u32]) -> (Roles, Vec<u32>) {
        let mut roles = Roles(vec![None; tabs.node_end() + links.external.len()]);
        for &package in packages {
            let is_recipe = has_purpose(tabs, package, "specification");
            let role = if is_recipe { Role::Idle } else { Role::Main };
            roles.0[package as usize] = Some(role);
        }
        let mut stays = vec![false; tabs.node_end()];
        let holders = links.holders.iter().copied();
        for (package, _) in links.dependencies().chain(holders) {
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
        roles.join_builds(tabs, links, packages);
        roles.keep_makers(tabs, links);
        let inferred = guesses
            .iter()
            .flat_map(|&(package, recipe)| [package, recipe]);
        let inferred = inferred.chain(links.named.iter().map(|&(_, build)| build));
        (roles, inferred.collect())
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
    /// Gives a card to all that a package with a card depends on, to its variants, and to what it is a variant of, also if it is a recipe or a source.
    fn keep_dependencies(&mut self, links: &Links) {
        let needs = links.distinct_dependencies();
        let mut open = self.nodes(Role::Main);
        while let Some(package) = open.pop() {
            let variants = seconds(&links.variants, package);
            let bases = seconds(&links.bases, package);
            for other in seconds(&needs, package).chain(variants).chain(bases) {
                // `keep_makers` follows the Builds.
                if self.0[other as usize].is_some_and(|role| role != Role::Main) {
                    self.set(other, Role::Main);
                    open.push(other);
                }
            }
        }
    }
    /// The packages with a card, their recipes and their Builds.
    fn on_cards(&self, links: &Links) -> BTreeSet<u32> {
        let mut nodes = self.nodes(Role::Main);
        for package in nodes.clone() {
            nodes.extend(joined_to(&links.recipes, package));
            nodes.extend(links.builds(package));
        }
        nodes.into_iter().collect()
    }
    /// Joins each Build that is on no card, but has or is a dependency, to the only recipe with its name.
    fn join_builds(&self, tabs: &Tabs, links: &mut Links, packages: &[u32]) {
        let on_cards = self.on_cards(links);
        let mut recipes: HashMap<String, Vec<u32>, Seeded> = HashMap::default();
        for &recipe in packages {
            if has_purpose(tabs, recipe, "specification")
                && let Some(name) = tabs.text(tabs.node(recipe).object(), Property::Name)
            {
                recipes.entry(name.to_string()).or_default().push(recipe);
            }
        }
        let ends = links.dependencies().flat_map(|(from, to)| [from, to]);
        for build in distinct(ends.filter(|&end| tabs.has_node(end))) {
            if tabs.kind(build).is("build_Build")
                && !on_cards.contains(&build)
                && let Some(&[recipe]) = recipes.get(&recipe_name(tabs, build)).map(|it| &it[..])
            {
                links.named.push((recipe, build));
            }
        }
        links.named.sort_unstable();
    }
    /// Gives a card to the recipes, Builds and sources that are on no card, but that those of the cards need.
    fn keep_makers(&mut self, tabs: &Tabs, links: &Links) {
        let mut on_cards = self.on_cards(links);
        let mut open = Vec::from_iter(on_cards.iter().copied());
        let recipe_of: HashMap<u32, u32, Seeded> = links
            .named
            .iter()
            .map(|&(recipe, build)| (build, recipe))
            .collect();
        let needs = links.distinct_dependencies();
        while let Some(node) = open.pop() {
            // `Groups::card_of` leaves out the needs of the others.
            if self.0[node as usize] != Some(Role::Main) && !is_build_or_recipe(tabs, node) {
                continue;
            }
            for needed in seconds(&needs, node).filter(|&needed| tabs.has_node(needed)) {
                let maker = recipe_of.get(&needed).copied().unwrap_or(needed);
                if on_cards.insert(maker) {
                    self.0[maker as usize] = Some(Role::Main);
                    open.push(maker);
                    open.extend(links.builds(maker));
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

/// The place in `names` of the name of a card, and the element that stands for it. If packages are variants, that is the one that they are variants of.
fn name_card(
    members: &[Member],
    names: &[Cow<str>],
    ranks: &[u32],
    roles: &Roles,
    bases: &Pairs,
) -> (u32, u32) {
    let of_section = |section| {
        members
            .iter()
            .filter(move |member| member.section == section)
    };
    let installed: Vec<&Member> = of_section(INSTALLED).collect();
    let with_variants = installed
        .iter()
        .flat_map(|member| seconds(bases, member.node));
    let with_variants = BTreeSet::from_iter(with_variants);
    let is_base = |member: &&Member| {
        with_variants.contains(&member.node) && seconds(bases, member.node).next().is_none()
    };
    let mut standing: Vec<&Member> = installed.iter().copied().filter(is_base).collect();
    let has_base = !standing.is_empty();
    if !has_base {
        standing.clone_from(&installed);
    }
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
    if let Some(same) = first(&mut standing.iter().copied().filter(is_maker)) {
        return same;
    }
    let shown = first(&mut standing.iter().copied()).expect("a card has a package");
    let from = if of_recipes.is_empty() {
        of_builds
    } else {
        of_recipes
    };
    let of_maker = from.into_iter().min_by_key(|&name| ranks[name as usize]);
    match of_maker {
        Some(name) if installed.len() > 1 && !has_base => (name, shown.1),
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
        for variant in seconds(&links.variants, package) {
            sets.join(package, variant);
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
                let mut label = label.unwrap_or_default();
                let is_build = section == BUILD && roles.0[node as usize].is_none();
                // Without a name it is empty.
                let of_recipe = is_build.then(|| recipe_name(tabs, node));
                if section == INSTALLED && tabs.kind(node).is("build_Build") {
                    let name = recipe_name(tabs, node);
                    if !name.is_empty() {
                        label = name.into();
                    }
                }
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

/// The elements of the cards before the cards have an order.
struct Groups<'a> {
    links: Links,
    roles: Roles,
    /// The packages among the root elements.
    roots: Vec<u32>,
    /// Those of them that generate a package.
    makers: BTreeSet<u32>,
    /// What only a name or a purl joins to its card.
    inferred: Vec<u32>,
    members: Vec<Member>,
    names: Vec<Cow<'a, str>>,
}

impl<'a> Groups<'a> {
    fn new(tabs: &'a Tabs) -> Groups<'a> {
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
        let (roles, inferred) = Roles::new(tabs, &mut links, &packages, &roots);
        let makers = links.makers(&roots);
        let (members, names) = gather(tabs, &links, &roles, &makers);
        Groups {
            links,
            roles,
            roots,
            makers,
            inferred,
            members,
            names,
        }
    }

    /// Node -> the card whose dependencies it has, or NONE. Each of `Links::external` that a card needs is a card of its own.
    fn card_of(&self, tabs: &Tabs) -> Vec<u32> {
        let mut card_of = vec![NONE; tabs.node_end() + self.links.external.len()];
        let of_section = |section| self.members.iter().filter(move |it| it.section == section);
        for member in of_section(INSTALLED) {
            card_of[member.node as usize] = member.card;
        }
        for member in of_section(BUILD) {
            let card = &mut card_of[member.node as usize];
            let has_needs =
                self.makers.contains(&member.node) || is_build_or_recipe(tabs, member.node);
            if *card == NONE && has_needs {
                *card = member.card;
            }
        }
        let mut next = self.members.last().map_or(0, |member| member.card + 1);
        for (from, to) in self
            .links
            .dependencies()
            .filter(|&(_, to)| !tabs.has_node(to))
        {
            if card_of[from as usize] != NONE && card_of[to as usize] == NONE {
                card_of[to as usize] = next;
                next += 1;
            }
        }
        card_of
    }
}

pub fn card_needs(tabs: &Tabs) -> &CardNeeds {
    tabs.card_needs.get_or_init(|| {
        let groups = Groups::new(tabs);
        needs_of(tabs, &groups, groups.card_of(tabs))
    })
}

fn needs_of(tabs: &Tabs, groups: &Groups, card_of: Vec<u32>) -> CardNeeds {
    let counts = dependency_counts(tabs, groups, &card_of);
    let links = &groups.links;
    let holders = links.holders.iter().map(|&(inner, holder)| (holder, inner));
    let contents = holders.map(|(from, to)| (from, to, None));
    let mut products = links.inputs.clone();
    products.retain(|&(_, input)| links.is_product(tabs, input));
    let made = groups.roots.iter().flat_map(|&root| {
        let place = card_or_node(&card_of, root);
        let builds = links.builds(root).into_iter();
        builds.map(move |build| (place, root, build))
    });
    let mut made = Vec::from_iter(made);
    made.retain(|&(_, _, build)| seconds(&products, build).next().is_some());
    made.sort_unstable();
    let needs = links.needs.iter();
    let needs = needs.map(|&(from, to, relationship)| (from, to, Some(relationship)));
    let steps = needs
        .chain(contents)
        .map(|step| (card_or_node(&card_of, step.0), step));
    let mut steps = Vec::from_iter(steps);
    steps.sort_unstable();
    CardNeeds {
        counts,
        card_of,
        steps,
        files: links.files.clone(),
        made,
        products,
    }
}

/// The card of a node, or a number after those of all cards.
pub fn card_or_node(card_of: &[u32], node: u32) -> u32 {
    match card_of[node as usize] {
        NONE => card_of.len() as u32 + node,
        card => card,
    }
}

fn dependency_counts(tabs: &Tabs, groups: &Groups, card_of: &[u32]) -> Vec<u32> {
    let links = &groups.links;
    let needs = links.distinct_dependencies();
    let end = card_of.len() as u32;
    // An element without a card counts as one.
    let card_or_node = |node: u32| card_or_node(card_of, node);
    let cards_of = |node: u32| seconds(&needs, node).map(card_or_node);
    // Many packages can share their makers.
    let mut of_makers: HashMap<(u32, Vec<u32>), BTreeSet<u32>, Seeded> = HashMap::default();
    let mut counts = vec![0; tabs.node_end()];
    for package in tabs.nodes_where(|kind| kind.is("software_Package")) {
        let own = card_or_node(package);
        let mut makers = joined_to(&links.recipes, package);
        makers.extend(links.builds(package));
        // A maker without needs of its own has no place in `card_of`, but is on the card.
        let is_other = |makers: &[u32], card: u32| {
            card != own && !makers.iter().any(|&maker| card == end + maker)
        };
        let needed = BTreeSet::from_iter(cards_of(package).filter(|&card| is_other(&makers, card)));
        let shared = of_makers
            .entry((own, makers))
            .or_insert_with_key(|(_, makers)| {
                let on_card = makers.iter().filter(|&&maker| card_or_node(maker) == own);
                let cards = on_card.flat_map(|&maker| cards_of(maker));
                cards.filter(|&card| is_other(makers, card)).collect()
            });
        counts[package as usize] = (shared.len() + (&needed - shared).len()) as u32;
    }
    counts
}

impl Cards {
    /// Without ranks, the answer is the names that need them.
    pub fn new<'a>(
        tabs: &'a Tabs,
        rank: impl Fn(&[Cow<str>]) -> Option<Vec<u32>>,
    ) -> Result<Cards, Vec<Cow<'a, str>>> {
        let groups = Groups::new(tabs);
        let mut card_of = groups.card_of(tabs);
        // The table asks for them too, and to group the packages takes most of the time.
        tabs.card_needs
            .get_or_init(|| needs_of(tabs, &groups, card_of.clone()));
        let Groups {
            links,
            roles,
            roots,
            makers,
            inferred,
            mut members,
            names,
        } = groups;
        let Some(ranks) = rank(&names) else {
            return Err(names);
        };

        let mut guessed = vec![false; tabs.node_end()];
        for node in inferred {
            guessed[node as usize] = true;
        }
        let (mut order, mut shown) = (Vec::new(), Vec::new());
        for of_card in members.chunk_by_mut(|a, b| a.card == b.card) {
            let (name, node) = name_card(of_card, &names, &ranks, &roles, &links.bases);
            for member in &mut *of_card {
                let is_joined =
                    member.node == node || links.bases.binary_search(&(member.node, node)).is_ok();
                member.is_inferred = !is_joined && guessed[member.node as usize];
            }
            order.push((ranks[name as usize], node, shown.len() as u32));
            shown.push(name);
        }
        order.sort_unstable();
        let external = (tabs.node_end() as u32..).zip(&links.external);
        let external = external.filter(|&(node, _)| card_of[node as usize] != NONE);
        let external = external.map(|(node, &id)| (string(tabs, id), node));
        let external = BTreeSet::from_iter(external);
        let mut place = vec![0; order.len() + external.len()];
        let mut cards = Vec::new();
        for (_, node, card) in order {
            place[card as usize] = cards.len() as u32;
            let name = names[shown[card as usize] as usize].to_string();
            cards.push(Card { node, name });
        }
        for (name, node) in external {
            place[card_of[node as usize] as usize] = cards.len() as u32;
            let name = name.into();
            cards.push(Card { node, name });
        }
        for card in card_of.iter_mut().filter(|card| **card != NONE) {
            *card = place[*card as usize];
        }
        let mut is_used = vec![false; tabs.node_end()];
        for member in &mut members {
            member.card = place[member.card as usize];
            is_used[member.node as usize] = true;
            if member.section == INSTALLED && is_build_or_recipe(tabs, member.node) {
                member.section = BUILD;
            }
            if member.section == BUILD && has_purpose(tabs, member.node, "source") {
                member.section = SOURCES;
            }
        }
        members.sort_unstable_by_key(|member| {
            let rank = ranks[member.name as usize];
            (member.card, member.section, rank, member.node)
        });
        // Such a source can be among the sources already.
        members.dedup_by_key(|member| (member.card, member.section, member.node));
        let unused = |role| {
            let nodes = roles.nodes(role).into_iter();
            nodes.filter(|&node| !is_used[node as usize]).count()
        };
        let tree = Tree::new(tabs, &links, &roots, makers, &cards, &card_of);
        Ok(Cards {
            tree,
            links,
            ways: OnceCell::new(),
            idle_recipes: unused(Role::Idle),
            unused_sources: unused(Role::Source),
            cards,
            members,
            card_of,
        })
    }

    pub fn ways(&self, tabs: &Tabs) -> &Ways {
        let cards = self.cards.len() as u32;
        self.ways
            .get_or_init(|| Ways::new(tabs, &self.links, &self.tree.contents, &self.card_of, cards))
    }
}
