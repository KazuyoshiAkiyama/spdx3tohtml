//! How far each node is from the document, and which nodes a depth leaves, with the rules of depthOf in src/model/depth.ts and limitDepth in test/today/depth.ts.

use crate::graph::{Graph, Point};
use crate::pairs::NONE;
use crate::seeded::Seeded;
use std::collections::{HashMap, HashSet};
use std::mem::replace;

/// Marks a neighbor that an edge leads to, and not from.
const OUT: u32 = 1 << 31;

/// Numbers by key, those of a key in the order in which they came.
struct Groups {
    starts: Vec<u32>,
    numbers: Vec<u32>,
}

impl Groups {
    fn new(key_end: usize, pairs: impl Iterator<Item = (u32, u32)> + Clone) -> Groups {
        // While they are filled, the start of a key stands one place later.
        let mut starts = vec![0; key_end + 2];
        pairs
            .clone()
            .for_each(|(key, _)| starts[key as usize + 2] += 1);
        for at in 2..starts.len() {
            starts[at] += starts[at - 1];
        }
        let mut numbers = vec![0; starts[key_end + 1] as usize];
        pairs.for_each(|(key, number)| {
            let next = &mut starts[key as usize + 1];
            numbers[*next as usize] = number;
            *next += 1;
        });
        Groups { starts, numbers }
    }

    fn of(&self, key: u32) -> &[u32] {
        let [start, end] = [key, key + 1].map(|key| self.starts[key as usize] as usize);
        &self.numbers[start..end]
    }
}

/// By key. NONE for what the graph does not have, as the parent of a root, and as the parent of a node that no other led to.
#[derive(Default)]
pub struct Depth {
    depth: Vec<u32>,
    parent: Vec<u32>,
    /// The numbers of nodes by depth.
    pub levels: Vec<u32>,
    /// Until the depths are made.
    neighbors: Option<Groups>,
}

/// The nodes of each depth in the order in which they were met, and how many of them have been walked from.
#[derive(Default)]
struct Level {
    keys: Vec<u32>,
    done: usize,
}

struct Walk<'a> {
    of: &'a mut Depth,
    neighbors: &'a Groups,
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
            for &next in self.neighbors.of(key) {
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
        let joining = graph.edges.iter().filter(|edge| edge.from != edge.to);
        let pairs = joining.flat_map(|edge| [(edge.from, edge.to | OUT), (edge.to, edge.from)]);
        Depth {
            depth: vec![NONE; key_end],
            parent: vec![NONE; key_end],
            levels: Vec::new(),
            neighbors: Some(Groups::new(key_end, pairs)),
        }
    }

    /// False if it was done before.
    pub fn reach_all(&mut self, graph: &Graph) -> bool {
        let Some(neighbors) = self.neighbors.take() else {
            return false;
        };
        let has_documents = graph.points.iter().any(|point| point.order == 0);
        let mut has_incoming = vec![false; self.depth.len()];
        for edge in graph.edges.iter().filter(|edge| edge.from != edge.to) {
            has_incoming[edge.to as usize] = true;
        }
        let mut walk = Walk {
            of: self,
            neighbors: &neighbors,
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
        true
    }

    pub fn has(&self, key: u32) -> bool {
        self.of(key) != NONE
    }
    pub fn of(&self, key: u32) -> u32 {
        self.depth.get(key as usize).copied().unwrap_or(NONE)
    }
    /// Those above, the nearest one first.
    pub fn ancestors(&self, mut key: u32) -> Vec<u32> {
        let mut above = Vec::new();
        while let Some(parent) = self.parent(key) {
            above.push(parent);
            key = parent;
        }
        above
    }

    fn parent(&self, key: u32) -> Option<u32> {
        let parent = self.parent.get(key as usize);
        parent.copied().filter(|&parent| parent != NONE)
    }
}

/// What a question allows. A link is the label of an edge x 2, and 1 more if it leads to the child.
#[derive(Default)]
pub struct Limit {
    pub depth: u32,
    /// The nodes deeper than `depth`, down to here, fade.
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

/// What a limit leaves of a graph, by key. The two counts are empty for neighbors, which have none.
#[derive(Default)]
pub struct Limited {
    pub states: Vec<u8>,
    /// How many nodes below it are not drawn.
    pub badges: Vec<u32>,
    /// How many of its children are not shown in full. Those that fade count too.
    pub collapsed: Vec<u32>,
    /// The node and each link of each of those, sorted.
    pub links: Vec<(u32, u32)>,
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

impl Depth {
    /// limitDepth, with a limit of the number of nodes too. Reads each node and edge a fixed number of times.
    pub fn limit(&self, graph: &Graph, key_end: usize, mut limit: Limit) -> Limited {
        let depth_of = |key| match self.of(key) {
            NONE => 1,
            depth => depth,
        };
        let links = graph.edges.iter().filter_map(|edge| {
            if self.parent(edge.to) == Some(edge.from) {
                Some((edge.to, edge.label * 2 + 1))
            } else if self.parent(edge.from) == Some(edge.to) {
                Some((edge.from, edge.label * 2))
            } else {
                None
            }
        });
        let parent_links = Groups::new(key_end, links);
        let link_end = parent_links.numbers.iter().max().map_or(0, |link| link + 1);
        // By link, the last node that has it. One list for all nodes, because one for each is slow.
        let mut met = vec![NONE; link_end as usize];
        let mut links = Vec::new();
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
            let drawn_parent = parent.filter(|&parent| above == Some(parent));
            links.clear();
            if drawn_parent.is_some() {
                let all = parent_links.of(key).iter().copied();
                links.extend(all.filter(|&link| replace(&mut met[link as usize], key) != key));
            }
            let expanded = drawn_parent
                .filter(|&parent| !limited.is_fading(parent) && limit.takes(parent, &links));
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
            if let Some(parent) = drawn_parent {
                limited.collapsed[parent as usize] += 1;
                limited
                    .links
                    .extend(links.iter().map(|&link| (parent, link)));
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
        limited.links.sort_unstable();
        limited
    }
}
