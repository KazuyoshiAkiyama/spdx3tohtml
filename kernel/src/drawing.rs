//! What the page draws of a graph, and its other questions about it: elementsToDraw of src/model/drawn-graph.ts.

use crate::argument::Argument;
use crate::depth::{Depth, Limit, Limited};
use crate::full::Building;
use crate::graph::{Edge, Graph, NONE, Outside, Point, Whole, individual};
use crate::labels::Labels;
use crate::neighbors::Neighbors;
use crate::state::{Made, State, with};
use crate::tabs::{Property, Tabs};
use spdx3_rs::Text;
use std::mem::take;

/// The nodes of a question, but for the depth and what is expanded or pinned.
#[derive(Default, PartialEq)]
struct Filter {
    is_full: bool,
    scope: Option<u32>,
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
            .filter(|&node| self.class.is_empty() || tabs.lists(node, &self.class))
            .for_each(|node| found[u32::from(node.at()) as usize] = true);
        found
    }
}

/// What was made for the last question.
#[derive(Default)]
pub struct Graphs {
    /// The number of the `Made` that all is of.
    made: u32,
    filter: Filter,
    /// What `Graphs::limit` reads.
    limit: Vec<u8>,
    labels: Labels,
    whole: Option<Whole>,
    /// The simplified graph in the scope, if there is one.
    scoped: Option<Graph>,
    /// Those of the simplified graph in the scope.
    depth: Option<Depth>,
    building: Option<Building>,
    /// The full graph in the scope, without the query.
    full: Option<Graph>,
    /// The graph of the query in the scope.
    filtered: Option<Graph>,
    /// Those of the graph without the query.
    totals: Option<Vec<u32>>,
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
                && individual(&tabs.id_of(outside)) == Some(asserts)
        })?;
    Some((tabs.node_end() + start + at) as u32)
}

impl Tabs {
    /// As `read_key` reads it.
    fn words_of(&self, outside: &Outside) -> [u32; 4] {
        let asserts = individual(&self.id_of(outside)) == Some(true);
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
        let filter = Filter {
            scope: Some(read.word()).filter(|&node| node != NONE),
            is_full: read.word() == 1,
            query: read.text().into(),
            class: read.text().into(),
        };
        self.limit = read.0.into();
        if filter == self.filter {
            return;
        }
        let is_of_scope = filter.scope == self.filter.scope;
        if !is_of_scope {
            (self.scoped, self.depth) = (None, None);
        }
        if !is_of_scope || filter.is_full != self.filter.is_full {
            (self.full, self.totals) = (None, None);
        }
        (self.building, self.filtered) = (None, None);
        self.filter = filter;
    }

    /// Makes a part of what the answers need. False if nothing was left.
    fn make(&mut self, tabs: &Tabs) -> bool {
        let Graphs {
            filter,
            labels,
            whole,
            scoped,
            depth,
            building,
            full,
            filtered,
            totals,
            ..
        } = self;
        let whole = whole.get_or_insert_with(|| Whole::new(tabs));
        let Some(graph) = &whole.graph else {
            whole.read(tabs, labels);
            return true;
        };
        let simplified = match filter.scope {
            Some(scope) => scoped.get_or_insert_with(|| graph.within(tabs, scope)),
            None => graph,
        };
        let Some(depth) = depth else {
            *depth = Some(Depth::new(simplified, simplified.key_end(tabs)));
            return true;
        };
        if depth.reach_all(simplified) {
            return true;
        }
        let in_scope = |graph: Graph| match filter.scope {
            Some(scope) => graph.within(tabs, scope),
            None => graph,
        };
        // The one without the query comes first, because the totals are of it.
        let is_first = filter.is_full && full.is_none();
        if is_first || !filter.is_empty() && filtered.is_none() {
            let made = if filter.is_full {
                let made = building.get_or_insert_with(|| {
                    Building::new(if is_first {
                        Filter::default().matches(tabs)
                    } else {
                        filter.matches(tabs)
                    })
                });
                if made.read(tabs, labels) {
                    return true;
                }
                take(building).expect("it was read").graph(tabs, labels)
            } else {
                whole.filtered(tabs, labels, &filter.matches(tabs))
            };
            *if is_first { full } else { filtered } = Some(in_scope(made));
            return true;
        }
        if totals.is_none() {
            *totals = Some(full.as_ref().unwrap_or(simplified).totals(tabs, labels));
            return true;
        }
        false
    }

    fn simplified(&self) -> &Graph {
        let whole = self.whole.as_ref().and_then(|whole| whole.graph.as_ref());
        self.scoped.as_ref().or(whole).expect("`make` made it")
    }
    fn unfiltered(&self) -> &Graph {
        self.full.as_ref().unwrap_or_else(|| self.simplified())
    }
    fn depth(&self) -> &Depth {
        self.depth.as_ref().expect("`make` made it")
    }

    /// What the depth of the question, and what it expands and pins, leave of a graph.
    fn limited(&self, tabs: &Tabs, labels: &Labels, graph: &Graph, depth: &Depth) -> Limited {
        let labels = &labels.edges;
        let outsides = &self.simplified().outsides;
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

    /// The graph of the question, and what is drawn of it. The full one has no depths.
    fn drawn(&self, tabs: &Tabs, labels: &Labels) -> (&Graph, Limited) {
        let graph = self.filtered.as_ref().unwrap_or_else(|| self.unfiltered());
        let none = Depth::default();
        let depth = if self.filter.is_full {
            &none
        } else {
            self.depth()
        };
        (graph, self.limited(tabs, labels, graph, depth))
    }

    /// What pinElement of src/app/page-commands.ts pins to show an element: itself, or the ends of the relationship, and all above, as far as it is not drawn.
    fn pins(&self, tabs: &Tabs, node: u32) -> Vec<u32> {
        let (graph, depth) = (self.simplified(), self.depth());
        let limited = self.limited(tabs, &self.labels, graph, depth);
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
        let mut labels = take(&mut self.labels);
        let mut batch = Batch::default();
        let mut others = Vec::new();
        let total;
        if let Some(center) = center {
            let Neighbors {
                nodes,
                edges,
                left_out,
            } = Neighbors::new(tabs, &mut labels, center);
            total = nodes.len() as u32 + left_out.iter().sum::<u32>();
            let mut place_of = vec![NONE; tabs.node_end()];
            for (place, (key, side)) in (0..).zip(nodes) {
                place_of[key as usize] = place;
                let order = labels.order(tabs, key);
                let point = Point {
                    key,
                    order,
                    degree: 0,
                };
                batch.element(tabs, &mut labels, point, [side, NONE, 0, 0]);
            }
            batch.add_edges(&edges, &place_of);
            others.extend([left_out.into(), Vec::new(), Vec::new(), Vec::new()]);
        } else {
            let (graph, limited) = self.drawn(tabs, &labels);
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
                    if self.filter.is_full {
                        NONE
                    } else {
                        self.depth().of(point.key)
                    },
                    limited.badges[key],
                    limited.collapsed[key],
                ];
                match key.checked_sub(tabs.node_end()) {
                    Some(at) => batch.outside(tabs, &graph.outsides[at], point, words),
                    None => batch.element(tabs, &mut labels, point, words),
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
                self.totals.clone().expect("`make` made it"),
            ]);
        }
        labels
            .edges
            .all
            .iter()
            .chain(&labels.classes.all)
            .for_each(|name| batch.text(name));
        let label_count = labels.edges.all.len() as u32;
        self.labels = labels;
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

    fn element(&mut self, tabs: &Tabs, labels: &mut Labels, point: Point, words: [u32; 4]) {
        let node = tabs.node(point.key);
        let (name, id) = (tabs.text(node.object(), Property::Name), node.id());
        self.nodes.extend([point.key, point.order, point.degree]);
        self.nodes
            .extend([labels.class(tabs, node), id.is_some().into()]);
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
            Some(at) => tabs.words_of(&graphs.simplified().outsides[at]),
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
        let mut found: Vec<u32> = graphs.unfiltered().elements(tabs).collect();
        found.retain(|&node| is_match[node as usize]);
        state.answer([found], []);
    })
}

/// 1 if the element is drawn, as a node or as an edge.
#[unsafe(no_mangle)]
extern "C" fn draws(node: u32) -> u32 {
    with(|state| {
        let (tabs, graphs) = state.graph_parts();
        let (graph, limited) = graphs.drawn(tabs, &graphs.labels);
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
        let outsides = &graphs.simplified().outsides;
        let key = Some(Argument(&input)).filter(|input| !input.is_empty());
        let key = key.and_then(|mut input| read_key(&mut input, tabs, outsides));
        let keys = key.map_or_else(Vec::new, |key| graphs.depth().ancestors(key).collect());
        state.answer_keys(keys);
    })
}
