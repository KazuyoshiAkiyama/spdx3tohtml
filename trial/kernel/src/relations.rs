//! Questions about relationships, with the rules of src/model/table-index.ts and neighbor-graph.ts.

use crate::column::{of_key, pair};
use crate::image::*;
use crate::index::*;

const NEIGHBOR_SIDE_LIMIT: usize = 50;
const IN: u8 = 1;
const OUT: u8 = 2;
const CENTER: u8 = 3;
const KEPT: u8 = 4;

impl Document {
    /// The distinct ids at the other end of the relationships of one type, as relatedTargets of the source.
    pub fn related(&self, element: u32, fact: u32) -> Vec<u32> {
        let id = self.own_id(element);
        if id == NONE || self.owner(id) != element {
            return Vec::new();
        }
        let from_here = self.index.ends_into.get(id as usize).filter(|&(source, code)| code == FROM && self.program(source).fact == fact);
        distinct(from_here.flat_map(|(source, _)| self.targets(source)))
    }

    pub fn dependencies(&self, element: u32) -> Vec<u32> {
        self.owners_of_ids(self.related(element, DEPENDS).into_iter()).collect()
    }

    /// The relationships that name the id, in document order.
    pub fn relationships_of(&self, id: u32) -> Vec<u32> {
        if id == NONE {
            return Vec::new();
        }
        let mut found: Vec<u32> = self.index.ends_into.get(id as usize).map(|(relationship, _)| relationship).collect();
        found.dedup();
        found
    }

    pub fn license_users(&self, element: u32) -> u32 {
        let license = self.own_id(element);
        if license == NONE {
            return 0;
        }
        // Ids, and the number of ids + the element for an element without an id.
        let mut users = Vec::new();
        for (source, code) in self.index.ends_into.get(license as usize) {
            if code == TO && self.owner(license) == element {
                users.extend(self.sources(source));
            }
        }
        for (source, _) in self.index.references_into.get(license as usize) {
            let id = self.own_id(source);
            users.push(if id == NONE { self.store.tails.count as u32 + source } else { id });
        }
        users.sort_unstable();
        users.dedup();
        users.retain(|&user| user != license);
        users.len() as u32
    }

    /// All elements with one of the ids, sorted.
    fn holders(&self, ids: impl Iterator<Item = u32>) -> Vec<u32> {
        let mut found = Vec::new();
        for id in ids {
            let before = found.len();
            found.extend(of_key(&self.index.repeated, id));
            if found.len() == before && self.owner(id) != NONE {
                found.push(id);
            }
        }
        found.sort_unstable();
        found.dedup();
        found
    }

    /// Words: hidden in, hidden out, number of nodes, then (element, side) for each, then (relationship or NONE, source, target, label) for each edge.
    /// A label is a cell of a text, NULL, or OBJECT with the number of a link key.
    pub fn neighbors(&self, center: u32) -> Vec<u32> {
        let mut graph = Neighbors { center, side: vec![0; self.len()], placed: vec![center], edges: Vec::new() };
        graph.side[center as usize] = CENTER;
        let id = self.own_id(center);
        let program = self.program(center);
        // Pairs of a relationship and the end where the center is: FROM or TO.
        let mut touching = self.ends_of(id);
        if program.flags & RELATIONSHIP != 0 {
            touching.extend([pair(center, FROM as u32), pair(center, TO as u32)]);
        }
        touching.sort_unstable();
        touching.dedup();
        for &end in &touching {
            let relationship = (end >> 32) as u32;
            let label = self.relationship_label(relationship);
            if end as u32 == TO as u32 {
                for source in self.holders(self.sources(relationship)) {
                    graph.place(source, IN);
                    graph.add(relationship, source, center, label);
                }
            } else {
                for target in self.holders(self.targets(relationship)) {
                    graph.place(target, OUT);
                    graph.add(relationship, center, target, label);
                }
            }
        }
        for (id, code) in self.references(center) {
            for target in self.holders([id].into_iter()) {
                graph.place(target, OUT);
                graph.add(NONE, center, target, cell(OBJECT, code as u32));
            }
        }
        if id != NONE {
            for (source, code) in self.index.references_into.get(id as usize) {
                if source != center && self.program(source).flags & RELATIONSHIP == 0 {
                    graph.place(source, IN);
                    graph.add(NONE, source, center, cell(OBJECT, code as u32));
                }
            }
        }
        let link_of = |name: &[u8]| (0..self.store.keys.len()).find(|&key| self.store.keys.get(key) == name).map(|key| self.tables.link[key]);
        let creation_info = link_of(b"creationInfo").map(|link| cell(OBJECT, link as u32));
        let is_creation_info = |label: u32| Some(label) == creation_info || kind(label) == TEXT && self.store.texts.get(payload(label)) == b"creationInfo";
        let infos: Vec<u32> = graph.edges.iter().filter(|edge| edge[1] == center && is_creation_info(edge[3])).map(|edge| edge[2]).collect();
        for info in infos {
            for link in [link_of(b"createdBy"), link_of(b"createdUsing")].into_iter().flatten() {
                let slot = self.slot_of_link(self.store.places.group(info), link);
                let agents = self.ref_slots(slot).into_iter().map(|slot| self.at(slot, info) & PAYLOAD);
                for agent in self.holders(agents) {
                    graph.place(agent, OUT);
                    graph.add(NONE, info, agent, cell(OBJECT, link as u32));
                }
            }
        }

        graph.placed.sort_unstable();
        let mut counts = [0; 2];
        let mut kept = Vec::new();
        for &element in &graph.placed {
            let side = graph.side[element as usize];
            if side != CENTER {
                counts[side as usize - 1] += 1;
                if counts[side as usize - 1] > NEIGHBOR_SIDE_LIMIT {
                    continue;
                }
            }
            kept.push(element);
        }
        for &element in &kept {
            graph.side[element as usize] |= KEPT;
        }
        let is_kept = |element: u32| graph.side[element as usize] & KEPT != 0;
        graph.edges.retain(|edge| is_kept(edge[1]) && is_kept(edge[2]));
        // Pairs of a relationship and a kept element at one of its ends: its place in `kept`, and TO above that.
        const TO_BIT: u32 = 31;
        let mut between = Vec::new();
        for (at, &element) in kept.iter().enumerate().filter(|&(_, &element)| element != center) {
            between.extend(self.ends_of(self.own_id(element)).into_iter().map(|end| end & !(u32::MAX as u64) | pair(0, (end as u32) << TO_BIT | at as u32)));
        }
        between.sort_unstable();
        for ends in between.chunk_by(|a, b| a >> 32 == b >> 32) {
            let relationship = (ends[0] >> 32) as u32;
            if of_key(&touching, relationship).next().is_some() {
                continue;
            }
            let (sources, targets) = ends.split_at(ends.partition_point(|&end| end as u32 >> TO_BIT == FROM as u32));
            let label = self.relationship_label(relationship);
            for source in sources.iter().map(|&end| kept[end as u32 as usize]) {
                let targets = targets.iter().map(|&end| kept[(end as u32 & !(1 << TO_BIT)) as usize]);
                graph.edges.extend(targets.filter(|&target| target != source).map(|target| [relationship, source, target, label]));
            }
        }
        let mut words: Vec<u32> = counts.iter().map(|count| count.saturating_sub(NEIGHBOR_SIDE_LIMIT) as u32).collect();
        words.push(kept.len() as u32);
        words.extend(kept.iter().flat_map(|&element| [element, (graph.side[element as usize] & CENTER) as u32]));
        words.extend(graph.edges.iter().flatten());
        words
    }

    /// Pairs of a relationship that names the id, and FROM or TO.
    fn ends_of(&self, id: u32) -> Vec<u64> {
        if id == NONE { Vec::new() } else { self.index.ends_into.get(id as usize).map(|(relationship, code)| pair(relationship, code as u32)).collect() }
    }

    fn relationship_label(&self, relationship: u32) -> u32 {
        let slot = self.program(relationship).fields[RELATIONSHIP_TYPE];
        if self.has_text(slot, relationship) { self.at(slot, relationship) } else { cell(NULL, 0) }
    }
}

struct Neighbors {
    center: u32,
    side: Vec<u8>,
    placed: Vec<u32>,
    edges: Vec<[u32; 4]>,
}

impl Neighbors {
    fn place(&mut self, element: u32, side: u8) {
        if element == self.center {
            return;
        }
        let current = &mut self.side[element as usize];
        if *current == 0 {
            self.placed.push(element);
        }
        *current = (*current).max(side);
    }
    fn add(&mut self, relationship: u32, source: u32, target: u32, label: u32) {
        if source != target {
            self.edges.push([relationship, source, target, label]);
        }
    }
}
