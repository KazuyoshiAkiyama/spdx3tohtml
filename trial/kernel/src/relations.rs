//! Questions about relationships, with the rules of src/model/scope.ts, table-index.ts and neighbor-graph.ts.

use crate::image::*;
use crate::index::*;
use crate::search::{distinct, marked};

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
        let range = self.index.into.start[id as usize] as usize..self.index.into.start[id as usize + 1] as usize;
        let edges = self.index.into.items[range.clone()].iter().zip(&self.index.into_code[range]);
        let from_here = edges.take_while(|&(_, &code)| code <= TO).filter(|&(&source, &code)| code == FROM && self.program(source).fact == fact);
        distinct(from_here.flat_map(|(&source, _)| self.targets(source).iter().copied()))
    }

    pub fn dependencies(&self, element: u32) -> Vec<u32> {
        self.related(element, DEPENDS).into_iter().map(|id| self.owner(id)).filter(|&owner| owner != NONE).collect()
    }

    /// 3 words a package: element, files, dependencies.
    pub fn package_counts(&self) -> Vec<u32> {
        let mut counts = Vec::new();
        for package in self.elements_where(|program| program.tab == PACKAGES) {
            let files = self.index.contents.get(package as usize).iter().filter(|&&member| self.tab(member) == FILES).count();
            counts.extend([package, files as u32, self.dependencies(package).len() as u32]);
        }
        counts
    }

    /// The relationships that name the id, in document order.
    fn relationships_of(&self, id: u32) -> Vec<u32> {
        if id == NONE {
            return Vec::new();
        }
        let from = self.index.into.start[id as usize] as usize;
        let sources = self.index.into.get(id as usize);
        let count = self.index.into_code[from..from + sources.len()].iter().take_while(|&&code| code <= TO).count();
        let mut found = sources[..count].to_vec();
        found.dedup();
        found
    }

    pub fn scope(&self, element: u32) -> Vec<u32> {
        let mut inside = vec![false; self.len()];
        let mut walked = vec![false; self.len()];
        for &member in self.index.contents.get(element as usize) {
            inside[member as usize] = true;
        }
        let mut queue = vec![element];
        while let Some(next) = queue.pop() {
            if !core::mem::replace(&mut walked[next as usize], true) {
                inside[next as usize] = true;
                queue.extend(self.dependencies(next));
            }
        }
        let id = self.own_id(element);
        for relationship in self.relationships_of(id) {
            let (sources, targets) = (self.sources(relationship), self.targets(relationship));
            for (near, far) in [(sources, targets), (targets, sources)] {
                if near.contains(&id) {
                    far.iter().map(|&end| self.owner(end)).filter(|&end| end != NONE).for_each(|end| inside[end as usize] = true);
                }
            }
        }
        marked(&inside)
    }

    pub fn license_users(&self, element: u32) -> u32 {
        let license = self.own_id(element);
        if license == NONE {
            return 0;
        }
        // Ids, and the number of ids + the element for an element without an id.
        let mut users = Vec::new();
        let from = self.index.into.start[license as usize] as usize;
        for (edge, &source) in self.index.into.get(license as usize).iter().enumerate() {
            let code = self.index.into_code[from + edge];
            if code > TO {
                let id = self.own_id(source);
                users.push(if id == NONE { self.index.owner.len() as u32 + source } else { id });
            } else if code == TO && self.owner(license) == element {
                users.extend_from_slice(self.sources(source));
            }
        }
        users.sort_unstable();
        users.dedup();
        users.retain(|&user| user != license);
        users.len() as u32
    }

    /// Visits all elements with one of the ids, and an element twice when an id is there twice.
    fn each_holder(&self, ids: &[u32], mut visit: impl FnMut(u32)) {
        for &id in ids {
            let from = self.index.repeated.partition_point(|&(other, _)| other < id);
            let same = self.index.repeated[from..].iter().take_while(|&&(other, _)| other == id);
            let count = same.map(|&(_, element)| visit(element)).count();
            if count == 0 && self.owner(id) != NONE {
                visit(self.owner(id));
            }
        }
    }

    fn holders(&self, ids: &[u32]) -> Vec<u32> {
        let mut found = Vec::with_capacity(ids.len());
        self.each_holder(ids, |element| found.push(element));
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
        let mut touching = self.relationships_of(id);
        if program.flags & RELATIONSHIP != 0 {
            touching.push(center);
            touching.sort_unstable();
            touching.dedup();
        }
        for &relationship in &touching {
            let (sources, targets) = (self.sources(relationship), self.targets(relationship));
            let label = self.relationship_label(relationship);
            if relationship == center || targets.contains(&id) {
                for source in self.holders(sources) {
                    graph.place(source, IN);
                    graph.add(relationship, source, center, label);
                }
            }
            if relationship == center || sources.contains(&id) {
                for target in self.holders(targets) {
                    graph.place(target, OUT);
                    graph.add(relationship, center, target, label);
                }
            }
        }
        let from = self.index.out.start[center as usize] as usize;
        for (edge, id) in self.index.out.get(center as usize).iter().enumerate().skip(program.ends as usize) {
            for target in self.holders(&[*id]) {
                graph.place(target, OUT);
                graph.add(NONE, center, target, cell(OBJECT, self.index.out_code[from + edge] as u32));
            }
        }
        if id != NONE {
            let from = self.index.into.start[id as usize] as usize;
            for (edge, &source) in self.index.into.get(id as usize).iter().enumerate() {
                let code = self.index.into_code[from + edge];
                if code > TO && source != center && self.program(source).flags & RELATIONSHIP == 0 {
                    graph.place(source, IN);
                    graph.add(NONE, source, center, cell(OBJECT, code as u32));
                }
            }
        }
        let link_of = |name: &[u8]| (0..self.image.keys.len()).find(|&key| self.image.keys.get(key) == name).map(|key| self.tables.link[key]);
        let creation_info = link_of(b"creationInfo").map(|link| cell(OBJECT, link as u32));
        let is_creation_info = |label: u32| Some(label) == creation_info || kind(label) == TEXT && self.image.texts.get(payload(label)) == b"creationInfo";
        let infos: Vec<u32> = graph.edges.iter().filter(|edge| edge[1] == center && is_creation_info(edge[3])).map(|edge| edge[2]).collect();
        for info in infos {
            for link in [link_of(b"createdBy"), link_of(b"createdUsing")].into_iter().flatten() {
                let slot = self.slot_of_link(self.image.group_of[info as usize] as usize, link);
                let agents: Vec<u32> = self.ref_slots(slot).into_iter().map(|slot| self.at(slot, info) & PAYLOAD).collect();
                for agent in self.holders(&agents) {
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
        let mut between: Vec<u32> = kept.iter().filter(|&&element| element != center).flat_map(|&element| self.relationships_of(self.own_id(element))).collect();
        between.sort_unstable();
        between.dedup();
        graph.edges.retain(|edge| is_kept(edge[1]) && is_kept(edge[2]));
        for relationship in between {
            if touching.binary_search(&relationship).is_ok() {
                continue;
            }
            let label = self.relationship_label(relationship);
            let kept_holders = |ids: &[u32]| {
                let mut found = Vec::new();
                self.each_holder(ids, |element| if is_kept(element) { found.push(element) });
                found
            };
            let targets = kept_holders(self.targets(relationship));
            for source in kept_holders(self.sources(relationship)) {
                graph.edges.extend(targets.iter().filter(|&&target| target != source).map(|&target| [relationship, source, target, label]));
            }
        }
        let mut words: Vec<u32> = counts.iter().map(|count| count.saturating_sub(NEIGHBOR_SIDE_LIMIT) as u32).collect();
        words.push(kept.len() as u32);
        words.extend(kept.iter().flat_map(|&element| [element, (graph.side[element as usize] & CENTER) as u32]));
        words.extend(graph.edges.iter().flatten());
        words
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
