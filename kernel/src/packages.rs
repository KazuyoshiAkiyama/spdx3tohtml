//! What a package contains and which packages a file belongs to, with the rules of test/today/table-index.ts.

use crate::tabs::*;

/// The nodes that a walk has met. Each walk leaves it empty.
pub struct Seen(Vec<bool>);

impl Seen {
    pub fn new(tabs: &Tabs) -> Seen {
        Seen(vec![false; tabs.node_end()])
    }
    fn meets(&mut self, node: u32) -> bool {
        !std::mem::replace(&mut self.0[node as usize], true)
    }
}

#[derive(Default)]
pub struct Contents {
    /// Node -> the first owner of the file + 1, or 0.
    first_owner: Vec<u32>,
    /// Pairs of a file and a further owner, sorted.
    more_owners: Vec<(u32, u32)>,
    /// Snippets in the contents of the packages of their files, as pairs of package and snippet, sorted.
    snippets: Vec<(u32, u32)>,
}

impl Contents {
    fn add(&mut self, file: u32, owner: u32) {
        match &mut self.first_owner[file as usize] {
            first @ 0 => *first = owner + 1,
            _ => self.more_owners.push((file, owner)),
        }
    }
    fn is_owned(&self, file: u32) -> bool {
        self.first_owner[file as usize] > 0
    }
    /// The packages that hold a file, or else the collections that hold it, in ascending order.
    pub fn owners(&self, file: u32) -> impl Iterator<Item = u32> {
        self.first_owner[file as usize]
            .checked_sub(1)
            .into_iter()
            .chain(seconds(&self.more_owners, file))
    }

    /// Walks down from the packages and the collections, because a walk up from each file takes quadratic time when files contain files.
    pub fn new(tabs: &Tabs) -> Contents {
        let is_file = |node: u32| tabs.kind(node).tab == FILES;
        let mut seen = Seen::new(tabs);
        let mut contents = Contents {
            first_owner: vec![0; tabs.node_end()],
            ..Contents::default()
        };
        for package in tabs.nodes_where(|kind| kind.tab == PACKAGES) {
            tabs.held(package, &mut seen)
                .into_iter()
                .filter(|&member| is_file(member))
                .for_each(|member| contents.add(member, package));
        }
        let mut of_collections = Vec::new();
        for collection in tabs.nodes_where(|kind| {
            kind.is("ElementCollection") && !kind.is("SpdxDocument") && kind.tab != PACKAGES
        }) {
            let mut members = tabs.held(collection, &mut seen);
            let named = [Property::Element, Property::RootElement]
                .into_iter()
                .flat_map(|property| tabs.first_named(collection, property));
            members.extend(named);
            members.sort_unstable();
            members.dedup();
            of_collections.extend(
                members
                    .into_iter()
                    .filter(|&member| is_file(member) && !contents.is_owned(member))
                    .map(|member| (member, collection)),
            );
        }
        of_collections
            .into_iter()
            .for_each(|(file, owner)| contents.add(file, owner));
        contents.more_owners.sort_unstable();

        // Pairs of a snippet and its file, for the snippets so far, which are in ascending order.
        let mut holders = Vec::new();
        let mut of_snippets = Vec::new();
        for snippet in tabs
            .nodes_where(|kind| kind.tab == FILES && tabs.has(Property::SnippetFrom))
            .filter(|&snippet| !contents.is_owned(snippet))
        {
            let Some(file) = tabs.first_named(snippet, Property::SnippetFrom).next() else {
                continue;
            };
            let holder = seconds(&holders, file).next().unwrap_or(file);
            holders.push((snippet, holder));
            of_snippets.extend(contents.owners(holder).map(|owner| (snippet, owner)));
        }
        contents.snippets = of_snippets
            .iter()
            .filter(|&&(_, owner)| tabs.kind(owner).tab == PACKAGES)
            .map(|&(snippet, owner)| (owner, snippet))
            .collect();
        contents.snippets.sort_unstable();
        of_snippets
            .into_iter()
            .for_each(|(snippet, owner)| contents.add(snippet, owner));
        contents.more_owners.sort_unstable();
        contents
    }
}

pub fn nodes_of(ends: impl IntoIterator<Item = End>) -> impl Iterator<Item = u32> {
    ends.into_iter().filter_map(|end| match end {
        End::Node(node) => Some(node),
        End::Unknown(_) => None,
    })
}

impl Tabs {
    /// What the node holds, also through others, but not what a package inside it holds, in no order.
    fn held(&self, holder: u32, seen: &mut Seen) -> Vec<u32> {
        let mut found = Vec::new();
        seen.meets(holder);
        let mut node = holder;
        let mut next = 0;
        loop {
            let kind = self.kind(node);
            if kind.is_holder && (node == holder || kind.tab != PACKAGES) {
                found.extend(
                    nodes_of(self.joined(node, Fact::Contains))
                        .filter(|&member| seen.meets(member)),
                );
            }
            let Some(&member) = found.get(next) else {
                break;
            };
            node = member;
            next += 1;
        }
        for &node in found.iter().chain([&holder]) {
            seen.0[node as usize] = false;
        }
        found
    }

    /// The contents of a package, in ascending order, and nothing for another node.
    pub fn contents(&self, node: u32, seen: &mut Seen) -> Vec<u32> {
        if self.kind(node).tab != PACKAGES {
            return Vec::new();
        }
        let mut found = self.held(node, seen);
        found.extend(seconds(&self.contents.snippets, node));
        found.sort_unstable();
        found
    }

    /// How many files a package contains.
    pub fn file_count(&self, node: u32, seen: &mut Seen) -> u32 {
        let members = self.contents(node, seen).into_iter();
        let files = members.filter(|&member| self.kind(member).tab == FILES);
        files.count() as u32
    }

    pub fn dependencies(&self, node: u32) -> Vec<u32> {
        distinct(nodes_of(self.joined(node, Fact::DependsOn)))
    }
}
