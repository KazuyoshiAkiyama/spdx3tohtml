//! How far each node is from the document, and which nodes a depth leaves, with the rules of depthOf and limitDepth in src/model/depth.ts.

use crate::graph::{Edge, Graph, NONE, Point};
use crate::state::Seeded;
use std::collections::{HashMap, HashSet};
use std::mem::{replace, take};

/// Marks a neighbor that an edge leads to, and not from.
const OUT: u32 = 1 << 31;

/// By key. NONE for what the graph does not have, and as the parent of a root.
#[derive(Default)]
pub struct Depth {
    depth: Vec<u32>,
    parent: Vec<u32>,
    /// The numbers of nodes by depth.
    pub levels: Vec<u32>,
    /// The neighbors of all keys in the order of the edges, and where those of each key start, until the depths are made.
    neighbors: Vec<u32>,
    starts: Vec<u32>,
}

/// The nodes of each depth in the order in which they were met, and how many of them have been walked from.
#[derive(Default)]
struct Level {
    keys: Vec<u32>,
    done: usize,
}

struct Walk<'a> {
    of: &'a mut Depth,
    levels: Vec<Level>,
}

impl Walk<'_> {
    fn reach(&mut self, key: u32, level: usize, from: u32) {
        self.of.depth[key as usize] = level as u32;
        self.of.parent[key as usize] = from;
        if self.levels.len() <= level {
            self.levels.resize_with(level + 1, Level::default);
        }
        self.levels[level].keys.push(key);
    }

    /// Walks on from the nodes that were not walked from, from the level on until one has none left. Without `both`, only along the edges.
    fn spread(&mut self, mut level: usize, both: bool) {
        while let Some(&mut Level {
            ref keys,
            ref mut done,
        }) = self.levels.get_mut(level)
        {
            let Some(&key) = keys.get(*done) else {
                level += 1;
                // Only a node of this level can have led to a new one in the next.
                if self
                    .levels
                    .get(level)
                    .is_none_or(|next| next.done == next.keys.len())
                {
                    break;
                }
                continue;
            };
            *done += 1;
            let [start, end] = [key, key + 1].map(|key| self.of.starts[key as usize] as usize);
            for at in start..end {
                let next = self.of.neighbors[at];
                if (both || next & OUT != 0) && self.of.depth[(next & !OUT) as usize] == NONE {
                    self.reach(next & !OUT, level + 1, key);
                }
            }
        }
    }
}

impl Depth {
    /// Finds the neighbors. `reach_all` makes the rest.
    pub fn new(graph: &Graph, key_end: usize) -> Depth {
        let joining = || graph.edges.iter().filter(|edge| edge.from != edge.to);
        let mut starts = vec![0; key_end + 2];
        for &Edge { from, to, .. } in joining() {
            starts[from as usize + 2] += 1;
            starts[to as usize + 2] += 1;
        }
        for at in 2..starts.len() {
            starts[at] += starts[at - 1];
        }
        let mut neighbors = vec![0; starts[key_end + 1] as usize];
        for &Edge { from, to, .. } in joining() {
            for (key, neighbor) in [(from, to | OUT), (to, from)] {
                let next = &mut starts[key as usize + 1];
                neighbors[*next as usize] = neighbor;
                *next += 1;
            }
        }
        Depth {
            depth: vec![NONE; key_end],
            parent: vec![NONE; key_end],
            levels: Vec::new(),
            neighbors,
            starts,
        }
    }

    /// Reads each edge at most four times. False if it was done before.
    pub fn reach_all(&mut self, graph: &Graph) -> bool {
        if self.starts.is_empty() {
            return false;
        }
        let has_documents = graph.points.iter().any(|point| point.order == 0);
        let mut has_incoming = vec![false; self.depth.len()];
        for edge in graph.edges.iter().filter(|edge| edge.from != edge.to) {
            has_incoming[edge.to as usize] = true;
        }
        let mut walk = Walk {
            of: self,
            levels: Vec::new(),
        };
        let is_root = |point: &&Point| match has_documents {
            true => point.order == 0,
            false => !has_incoming[point.key as usize],
        };
        for point in graph.points.iter().filter(is_root) {
            walk.reach(point.key, 0, NONE);
        }
        walk.spread(0, false);
        for level in 0..walk.levels.len() {
            walk.levels[level].done = 0;
        }
        walk.spread(0, true);
        for point in &graph.points {
            if walk.of.depth[point.key as usize] == NONE {
                walk.reach(point.key, 1, NONE);
                walk.spread(1, true);
            }
        }
        let levels = walk.levels.iter().map(|level| level.keys.len() as u32);
        self.levels = levels.collect();
        (self.neighbors, self.starts) = (Vec::new(), Vec::new());
        true
    }

    pub fn has(&self, key: u32) -> bool {
        self.of(key) != NONE
    }
    pub fn of(&self, key: u32) -> u32 {
        self.depth.get(key as usize).copied().unwrap_or(NONE)
    }
    fn parent(&self, key: u32) -> Option<u32> {
        let parent = self.parent.get(key as usize);
        parent.copied().filter(|&parent| parent != NONE)
    }
    pub fn ancestors(&self, key: u32) -> impl Iterator<Item = u32> {
        std::iter::successors(self.parent(key), |&key| self.parent(key))
    }
}

/// What a question allows. A link is the label of an edge x 2, and 1 more if it leads to the child.
#[derive(Default)]
pub struct Limit {
    pub depth: u32,
    /// The nodes from `depth` to here fade.
    pub frontier: u32,
    /// The number of nodes that the depth can give. What is expanded or pinned comes on top.
    pub most: u32,
    /// How many children more a node shows, of all links or of one.
    pub counts: HashMap<(u32, Option<u32>), u32, Seeded>,
    pub pinned: HashSet<u32, Seeded>,
}

impl Limit {
    /// Counts a child of these links, if one more is asked for.
    fn takes(&mut self, parent: u32, links: &[u32]) -> bool {
        [None]
            .into_iter()
            .chain(links.iter().copied().map(Some))
            .any(|link| match self.counts.get_mut(&(parent, link)) {
                Some(left) if *left > 0 => {
                    *left -= 1;
                    true
                }
                _ => false,
            })
    }
}

// The bits of `Limited::states`.
const DRAWN: u8 = 1;
const FADING: u8 = 2;
/// Drawn because its parent is expanded or because it is pinned.
const ADDED: u8 = 4;
const EXPANDED: u8 = 8;

/// What a limit leaves of a graph, by key.
pub struct Limited {
    pub states: Vec<u8>,
    /// How many nodes below it are not drawn.
    pub badges: Vec<u32>,
    /// How many of its children the depth leaves out.
    pub collapsed: Vec<u32>,
    /// Those by link, as node, link and count.
    pub links: Vec<[u32; 3]>,
}

impl Limited {
    pub fn is_drawn(&self, key: u32) -> bool {
        let state = self.states.get(key as usize);
        state.is_some_and(|state| state & DRAWN != 0)
    }
    pub fn is_fading(&self, key: u32) -> bool {
        self.states[key as usize] & FADING != 0
    }
}

/// The links from its parent to each node, each once and in the order of the edges.
struct ParentLinks {
    links: Vec<u32>,
    ends: Vec<u32>,
}

impl ParentLinks {
    fn new(graph: &Graph, depth: &Depth, key_end: usize, label_count: usize) -> ParentLinks {
        let mut starts = vec![0; key_end + 1];
        let child_links = || {
            graph.edges.iter().filter_map(|edge| {
                if depth.parent(edge.to) == Some(edge.from) {
                    Some((edge.to, edge.label * 2 + 1))
                } else if depth.parent(edge.from) == Some(edge.to) {
                    Some((edge.from, edge.label * 2))
                } else {
                    None
                }
            })
        };
        child_links().for_each(|(child, _)| starts[child as usize + 1] += 1);
        for at in 1..starts.len() {
            starts[at] += starts[at - 1];
        }
        let mut next = starts.clone();
        let mut all = vec![0; starts[key_end] as usize];
        for (child, link) in child_links() {
            all[next[child as usize] as usize] = link;
            next[child as usize] += 1;
        }
        let mut last_child = vec![NONE; label_count * 2];
        let (mut links, mut ends) = (Vec::with_capacity(all.len()), Vec::with_capacity(key_end));
        for child in 0..key_end {
            for &link in &all[starts[child] as usize..starts[child + 1] as usize] {
                if replace(&mut last_child[link as usize], child as u32) != child as u32 {
                    links.push(link);
                }
            }
            ends.push(links.len() as u32);
        }
        ParentLinks { links, ends }
    }

    fn of(&self, child: u32) -> &[u32] {
        let start = (child as usize)
            .checked_sub(1)
            .map_or(0, |at| self.ends[at]);
        &self.links[start as usize..self.ends[child as usize] as usize]
    }
}

impl Depth {
    /// limitDepth, with a limit of the number of nodes too. Reads each node and edge a fixed number of times.
    pub fn limit(
        &self,
        graph: &Graph,
        key_end: usize,
        label_count: usize,
        mut limit: Limit,
    ) -> Limited {
        let depth_of = |key| match self.of(key) {
            NONE => 1,
            depth => depth,
        };
        let parent_links = ParentLinks::new(graph, self, key_end, label_count);
        let mut by_depth = vec![Vec::new(); self.levels.len().max(2)];
        for point in &graph.points {
            by_depth[depth_of(point.key) as usize].push(point.key);
        }
        let by_depth = by_depth.concat();

        let mut limited = Limited {
            states: vec![0; key_end],
            badges: vec![0; key_end],
            collapsed: vec![0; key_end],
            links: Vec::new(),
        };
        // The nearest node above that is drawn, or the node itself.
        let mut drawn_above = vec![NONE; key_end];
        let mut room = limit.most;
        for &key in &by_depth {
            let parent = self.parent(key);
            let above = parent
                .map(|parent| drawn_above[parent as usize])
                .filter(|&above| above != NONE);
            let is_within = depth_of(key) <= limit.depth || above.is_none();
            if is_within && room > 0 {
                room -= 1;
                limited.states[key as usize] = DRAWN;
                drawn_above[key as usize] = key;
                continue;
            }
            let links = parent_links.of(key);
            // The parent, if it is drawn and does not fade.
            let shown = parent.filter(|&parent| above == Some(parent));
            let expanded =
                shown.filter(|&parent| !limited.is_fading(parent) && limit.takes(parent, links));
            if let Some(parent) = expanded {
                limited.states[parent as usize] |= EXPANDED;
            }
            if expanded.is_some() || limit.pinned.contains(&key) {
                limited.states[key as usize] = DRAWN | ADDED;
                drawn_above[key as usize] = key;
                continue;
            }
            let Some(above) = above else { continue };
            drawn_above[key as usize] = above;
            if let Some(parent) = shown {
                limited.collapsed[parent as usize] += 1;
                for &link in links {
                    match limited.links.last_mut() {
                        Some(last) if last[..2] == [parent, link] => last[2] += 1,
                        _ => limited.links.push([parent, link, 1]),
                    }
                }
            }
            if !is_within && depth_of(key) <= limit.frontier && room > 0 {
                room -= 1;
                limited.states[key as usize] = DRAWN | FADING;
                drawn_above[key as usize] = key;
            }
        }
        for &key in &by_depth {
            let above = drawn_above[key as usize];
            if above != key && above != NONE {
                limited.badges[above as usize] += 1;
            }
        }
        let mut links = take(&mut limited.links);
        links.sort_unstable();
        for link in links {
            match limited.links.last_mut() {
                Some(last) if last[..2] == link[..2] => last[2] += link[2],
                _ => limited.links.push(link),
            }
        }
        limited
    }
}
