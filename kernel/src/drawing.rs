//! What the page draws of a graph, and its other questions about it: elementsToDraw of src/model/drawn-graph.ts.

use crate::argument::Argument;
use crate::depth::{Depth, Limit, Limited};
use crate::graph::{Edge, Graph, NONE, Outside, Point, individual};
use crate::labels::Labels;
use crate::neighbors::Neighbors;
use crate::state::{Made, State, with};
use crate::tabs::{Property, Tabs};
use crate::whole::Whole;
use spdx3_rs::Text;
use std::mem::take;

#[derive(Default, PartialEq)]
struct Filter {
    /// Trimmed and in lower case.
    query: String,
    class: String,
}

impl Filter {
    fn is_empty(&self) -> bool {
        self.query.is_empty() && self.class.is_empty()
    }

    /// objectMatches of src/model/query.ts, by node.
    fn matches(&self, tabs: &Tabs) -> Vec<bool> {
        let mut found = vec![false; tabs.node_end()];
        tabs.document
            .find(&self.query)
            .nodes(&tabs.document)
            .expect("the document has not changed")
            .filter(|&node| self.class.is_empty() || tabs.has_class(node, &self.class))
            .for_each(|node| found[u32::from(node.at()) as usize] = true);
        found
    }
}

/// The graph of a style, of all elements and in the scope of the last question, if it has one.
#[derive(Default)]
struct Style {
    whole: Whole,
    scoped: Option<Graph>,
}

/// What was made for the last question.
#[derive(Default)]
pub struct Graphs {
    /// `Made::number` of the document that all of this is of.
    made: u32,
    labels: Labels,
    simplified: Style,
    full: Style,
    is_full: bool,
    scope: Option<u32>,
    /// The depths of the simplified graph in the scope.
    depth: Option<Depth>,
    filter: Filter,
    /// What the filter leaves in the scope.
    filtered: Option<Graph>,
    /// What `Graphs::limited` reads.
    limit: Vec<u8>,
    /// That of the full graph.
    no_depth: Depth,
}

impl Style {
    /// Makes a part of the graph in the scope. False if nothing was left.
    fn make(
        &mut self,
        tabs: &Tabs,
        labels: &mut Labels,
        is_full: bool,
        scope: Option<u32>,
    ) -> bool {
        match (&self.whole.graph, scope) {
            (None, _) => self.whole.read(tabs, labels, is_full),
            (Some(graph), Some(scope)) if self.scoped.is_none() => {
                self.scoped = Some(graph.within(tabs, scope));
            }
            _ => return false,
        }
        true
    }

    fn graph(&self) -> &Graph {
        let graph = self.scoped.as_ref().or(self.whole.graph.as_ref());
        graph.expect("`make` made it")
    }
}

/// Reads a node as `nodeWords` of src/kernel/graph.ts writes it. None if it is not there.
fn read_key(from: &mut Argument, tabs: &Tabs, outsides: &[Outside]) -> Option<u32> {
    let (number, beside, is_to, asserts) =
        (from.word(), from.word(), from.word() == 1, from.word() == 1);
    if beside == NONE {
        return Some(number).filter(|&node| tabs.document.node(node.into()).is_some());
    }
    // They have the order of their relationships.
    let start = outsides.partition_point(|outside| outside.relationship < number);
    let at = outsides[start..]
        .iter()
        .take_while(|outside| outside.relationship == number)
        .position(|outside| {
            (outside.beside, outside.is_to) == (beside, is_to)
                && individual(&tabs.id_of(outside))
                    == Some(if asserts { "NOASSERTION" } else { "NONE" })
        })?;
    Some((tabs.node_end() + start + at) as u32)
}

impl Tabs {
    /// As `read_key` reads it.
    fn words_of(&self, outside: &Outside) -> [u32; 4] {
        let asserts = individual(&self.id_of(outside)) == Some("NOASSERTION");
        [
            outside.relationship,
            outside.beside,
            outside.is_to.into(),
            asserts.into(),
        ]
    }
    fn id_of(&self, outside: &Outside) -> String {
        let id = self.document.text(outside.id);
        id.expect("it is of this state").to_string()
    }
}

impl Graphs {
    /// Keeps what holds for the new question too.
    fn ask(&mut self, question: &[u8]) {
        let mut read = Argument(question);
        let scope = Some(read.word()).filter(|&node| node != NONE);
        let is_full = read.word() == 1;
        let filter = Filter {
            query: read.text().into(),
            class: read.text().into(),
        };
        self.limit = read.0.into();
        if scope != self.scope {
            (self.simplified.scoped, self.full.scoped, self.depth) = (None, None, None);
        }
        if (scope, is_full, &filter) != (self.scope, self.is_full, &self.filter) {
            self.filtered = None;
        }
        (self.scope, self.is_full, self.filter) = (scope, is_full, filter);
    }

    /// Makes a part of what the answers need. False if nothing was left.
    fn make(&mut self, tabs: &Tabs) -> bool {
        let (labels, scope) = (&mut self.labels, self.scope);
        if self.simplified.make(tabs, labels, false, scope) {
            return true;
        }
        let simplified = self.simplified.graph();
        let Some(depth) = &mut self.depth else {
            self.depth = Some(Depth::new(simplified, simplified.key_end(tabs)));
            return true;
        };
        if depth.reach_all(simplified) || self.is_full && self.full.make(tabs, labels, true, scope)
        {
            return true;
        }
        if self.filter.is_empty() || self.filtered.is_some() {
            return false;
        }
        let style = if self.is_full {
            &self.full
        } else {
            &self.simplified
        };
        let matches = self.filter.matches(tabs);
        let filtered = style
            .whole
            .filtered(tabs, &mut self.labels, matches, self.is_full);
        self.filtered = Some(match scope {
            Some(scope) => filtered.within(tabs, scope),
            None => filtered,
        });
        true
    }

    fn style(&self) -> &Style {
        if self.is_full {
            &self.full
        } else {
            &self.simplified
        }
    }
    fn depth(&self) -> &Depth {
        self.depth.as_ref().expect("`make` made it")
    }
    fn outsides(&self) -> &[Outside] {
        &self.simplified.graph().outsides
    }

    /// What the depth of the question, and what it expands and pins, leave of a graph.
    fn limited(&self, tabs: &Tabs, graph: &Graph, depth: &Depth) -> Limited {
        let labels = &self.labels.edges;
        let outsides = self.outsides();
        let mut read = Argument(&self.limit);
        let mut limit = Limit {
            depth: read.word(),
            frontier: read.word(),
            most: read.word(),
            ..Limit::default()
        };
        for _ in 0..read.word() {
            let key = read_key(&mut read, tabs, outsides);
            let (has_link, is_out, kind, count) =
                (read.word() == 1, read.word(), read.text(), read.word());
            let link = labels.find(kind).map(|label| label * 2 + is_out);
            if let Some(key) = key
                && (link.is_some() || !has_link)
            {
                limit.counts.insert((key, link.filter(|_| has_link)), count);
            }
        }
        while !read.is_empty() {
            limit.pinned.extend(read_key(&mut read, tabs, outsides));
        }
        depth.limit(graph, graph.key_end(tabs), labels.all.len(), limit)
    }

    /// The graph of the question, its depths, and what is drawn of it. The full one has no depths.
    fn drawn(&self, tabs: &Tabs) -> (&Graph, &Depth, Limited) {
        let graph = self.filtered.as_ref();
        let graph = graph.unwrap_or_else(|| self.style().graph());
        let depth = if self.is_full {
            &self.no_depth
        } else {
            self.depth()
        };
        (graph, depth, self.limited(tabs, graph, depth))
    }

    /// What pinElement of src/app/page-commands.ts pins to show an element: itself, or the ends of the relationship, and all above, as far as it is not drawn.
    fn pins(&self, tabs: &Tabs, node: u32) -> Vec<u32> {
        let (graph, depth) = (self.simplified.graph(), self.depth());
        let limited = self.limited(tabs, graph, depth);
        let own = |edge: &&Edge| !depth.has(node) && edge.relationship == node;
        let mut pairs = graph
            .edges
            .iter()
            .filter(own)
            .map(|edge| [edge.from, edge.to]);
        let first = pairs.next();
        if first
            .into_iter()
            .chain(pairs)
            .any(|pair| pair.iter().all(|&key| limited.is_drawn(key)))
        {
            return Vec::new();
        }
        first
            .map_or(vec![node], Vec::from)
            .into_iter()
            .flat_map(|key| [key].into_iter().chain(depth.ancestors(key)))
            .filter(|&key| depth.has(key) && !limited.is_drawn(key))
            .collect()
    }

    /// The answer of `graph`, or with a center that of `neighbors`.
    fn batch(&mut self, tabs: &Tabs, center: Option<u32>) -> (Vec<Vec<u32>>, String) {
        let mut batch = Batch::default();
        let mut others = Vec::new();
        let total;
        if let Some(center) = center {
            let Neighbors {
                nodes,
                edges,
                left_out,
            } = Neighbors::new(tabs, &mut self.labels, center);
            total = nodes.len() as u32 + left_out.iter().sum::<u32>();
            let mut place_of = vec![NONE; tabs.node_end()];
            for (place, (key, side)) in (0..).zip(nodes) {
                place_of[key as usize] = place;
                let (class, order) = self.labels.class_and_order(tabs, key);
                let point = Point {
                    key,
                    order,
                    degree: 0,
                    class,
                };
                batch.element(tabs, point, [side, NONE, 0, 0]);
            }
            batch.add_edges(&edges, &place_of);
            others.extend([left_out.into(), Vec::new(), Vec::new(), Vec::new()]);
        } else {
            let (graph, depth, limited) = self.drawn(tabs);
            total = graph.points.len() as u32;
            let mut place_of = vec![NONE; graph.key_end(tabs)];
            let drawn = graph
                .points
                .iter()
                .filter(|point| limited.is_drawn(point.key));
            for (place, &point) in (0..).zip(drawn) {
                let key = point.key as usize;
                place_of[key] = place;
                let words = [
                    limited.states[key].into(),
                    depth.of(point.key),
                    limited.badges[key],
                    limited.collapsed[key],
                ];
                match key.checked_sub(tabs.node_end()) {
                    Some(at) => batch.outside(tabs, &graph.outsides[at], point, words),
                    None => batch.element(tabs, point, words),
                }
            }
            batch.add_edges(&graph.edges, &place_of);
            let links = limited
                .links
                .iter()
                .flat_map(|&[key, link, count]| [place_of[key as usize], link, count]);
            others.extend([
                Vec::new(),
                links.collect(),
                self.depth().levels.clone(),
                self.style().graph().totals(),
            ]);
        }
        let labels = &self.labels;
        labels
            .edges
            .all
            .iter()
            .chain(&labels.classes.all)
            .for_each(|name| batch.text(name));
        let label_count = labels.edges.all.len() as u32;
        let mut lists = vec![
            batch.nodes,
            batch.outsides,
            batch.edges,
            batch.ends,
            vec![label_count, total],
        ];
        lists.extend(others);
        (lists, batch.texts)
    }
}

/// The nodes and edges of an answer.
#[derive(Default)]
struct Batch {
    nodes: Vec<u32>,
    outsides: Vec<u32>,
    edges: Vec<u32>,
    /// The ends of the texts, in the units of a string of JavaScript.
    ends: Vec<u32>,
    end: u32,
    texts: String,
}

impl Batch {
    fn text(&mut self, text: &str) {
        self.texts.push_str(text);
        self.end += text.encode_utf16().count() as u32;
        self.ends.push(self.end);
    }

    fn element(&mut self, tabs: &Tabs, point: Point, words: [u32; 4]) {
        let node = tabs.node(point.key);
        let (name, id) = (tabs.text(node.object(), Property::Name), node.id());
        self.nodes.extend([point.key, point.order, point.degree]);
        self.nodes.extend([point.class, id.is_some().into()]);
        self.nodes.extend(words);
        self.text(&name.map_or("".into(), Text::to_str));
        self.text(&id.map_or("".into(), Text::to_str));
    }

    fn outside(&mut self, tabs: &Tabs, outside: &Outside, point: Point, words: [u32; 4]) {
        self.nodes
            .extend([NONE, point.order, point.degree, NONE, 1]);
        self.nodes.extend(words);
        self.outsides.extend(tabs.words_of(outside));
        let key_of = |node| match tabs.node(node).id() {
            Some(id) => id.to_string(),
            None => format!("n{node}"),
        };
        let keys = [outside.beside, outside.relationship]
            .into_iter()
            .filter(|&node| node != NONE)
            .map(key_of);
        self.text(&keys.collect::<Vec<_>>().join("\0"));
        self.text(&tabs.id_of(outside));
    }

    /// Those whose two nodes have a place.
    fn add_edges(&mut self, edges: &[Edge], place_of: &[u32]) {
        for edge in edges {
            let [from, to] = [edge.from, edge.to].map(|key| place_of[key as usize]);
            if from != NONE && to != NONE {
                self.edges.extend([from, to, edge.label, edge.relationship]);
            }
        }
    }
}

impl State {
    /// The document that is shown, and what was made for its graph.
    fn graph_parts(&mut self) -> (&Tabs, &mut Graphs) {
        let made = self.versions[self.now].made.as_ref();
        let Made { number, tabs, .. } = made.expect("`show` made it");
        if self.graphs.made != *number {
            self.graphs = Graphs {
                made: *number,
                ..Graphs::default()
            };
        }
        (tabs, &mut self.graphs)
    }

    fn answer_keys(&mut self, keys: Vec<u32>) {
        let (tabs, graphs) = self.graph_parts();
        let outsides = keys
            .iter()
            .map(|&key| (key, (key as usize).checked_sub(tabs.node_end())));
        let words = outsides.flat_map(|(key, outside)| match outside {
            Some(at) => tabs.words_of(&graphs.outsides()[at]),
            None => [key, NONE, 0, 0],
        });
        let words = words.collect();
        self.answer([words], []);
    }
}

/// Makes a part of what the answers to a question need. 1 if more can be left. `graph`, `matches`, `draws`, `pins` and `ancestors` are about the last question, after this gave 0.
/// The input is the scope or NONE, 1 for the full graph, the query and the class. Then the depth, the end of the fading ones, the most nodes, the number of expansions, those, and what is pinned.
#[unsafe(no_mangle)]
extern "C" fn make_graph() -> u32 {
    with(|state| {
        let question = take(&mut state.input);
        let (tabs, graphs) = state.graph_parts();
        graphs.ask(&question);
        graphs.make(tabs).into()
    })
}

/// The answer is the lists of `GraphBatch` in src/kernel/graph.ts and its texts.
#[unsafe(no_mangle)]
extern "C" fn graph() {
    with(|state| {
        let (tabs, graphs) = state.graph_parts();
        let (lists, texts) = graphs.batch(tabs, None);
        state.answer(lists, texts);
    })
}

/// The answer is as that of `graph`, of an element and what is next to it. It needs no question.
#[unsafe(no_mangle)]
extern "C" fn neighbors(center: u32) {
    with(|state| {
        let (tabs, graphs) = state.graph_parts();
        let (lists, texts) = graphs.batch(tabs, Some(center));
        state.answer(lists, texts);
    })
}

/// The answer is the elements of the graph that match the query, drawn or not.
#[unsafe(no_mangle)]
extern "C" fn matches() {
    with(|state| {
        let (tabs, graphs) = state.graph_parts();
        let is_match = graphs.filter.matches(tabs);
        let mut found: Vec<u32> = graphs.style().graph().elements(tabs).collect();
        found.retain(|&node| is_match[node as usize]);
        state.answer([found], []);
    })
}

/// 1 if the element is drawn, as a node or as an edge.
#[unsafe(no_mangle)]
extern "C" fn draws(node: u32) -> u32 {
    with(|state| {
        let (tabs, graphs) = state.graph_parts();
        let (graph, _, limited) = graphs.drawn(tabs);
        let is_drawn = limited.is_drawn(node)
            || graph.edges.iter().any(|edge| {
                edge.relationship == node
                    && limited.is_drawn(edge.from)
                    && limited.is_drawn(edge.to)
            });
        is_drawn.into()
    })
}

/// The answer is that of `Graphs::pins`, each node as `read_key` reads it.
#[unsafe(no_mangle)]
extern "C" fn pins(node: u32) {
    with(|state| {
        let (tabs, graphs) = state.graph_parts();
        let keys = graphs.pins(tabs, node);
        state.answer_keys(keys);
    })
}

/// The input is a node as `read_key` reads it. The answer is the nodes above it, the nearest one first.
#[unsafe(no_mangle)]
extern "C" fn ancestors() {
    with(|state| {
        let input = take(&mut state.input);
        let (tabs, graphs) = state.graph_parts();
        let outsides = graphs.outsides();
        let key = Some(Argument(&input)).filter(|input| !input.is_empty());
        let key = key.and_then(|mut input| read_key(&mut input, tabs, outsides));
        let keys = key.map_or_else(Vec::new, |key| graphs.depth().ancestors(key).collect());
        state.answer_keys(keys);
    })
}
