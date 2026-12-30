//! What the page draws of a graph, and its other questions about it: elementsToDraw of test/today/drawn-graph.ts.

use crate::argument::Argument;
use crate::depth::{Depth, Limit, Limited};
use crate::graph::{Graph, NONE, OUTSIDE_ORDER, Outside, individual};
use crate::labels::Labels;
use crate::neighbors::neighbors_of;
use crate::spelling::Spellings;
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
        for spelling in Spellings::new(&self.query).0 {
            tabs.document
                .find(&spelling)
                .nodes(&tabs.document)
                .expect("the document has not changed")
                .filter(|&node| self.class.is_empty() || tabs.has_class(node, &self.class))
                .for_each(|node| found[u32::from(node.at()) as usize] = true);
        }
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

/// The name of a node in the simplified graph, which is its id in test/today/presentation.ts.
fn name_of(tabs: &Tabs, outsides: &[Outside], key: u32) -> String {
    let Some(at) = (key as usize).checked_sub(tabs.node_end()) else {
        return format!("n{key}");
    };
    let outside = &outsides[at];
    format!(
        "i{}-{}-{}-{}",
        outside.relationship,
        outside.beside,
        if outside.is_to { "t" } else { "f" },
        individual(&tabs.id_of(outside)).unwrap_or_default()
    )
}

/// The key of the node with a name. None if it is not there.
fn key_of(tabs: &Tabs, outsides: &[Outside], name: &str) -> Option<u32> {
    let number = name.get(1..)?.split('-').next()?.parse().ok()?;
    // They have the order of their relationships.
    let start = outsides.partition_point(|outside| outside.relationship < number);
    let count = outsides[start..]
        .iter()
        .take_while(|outside| outside.relationship == number)
        .count();
    let first = (tabs.node_end() + start) as u32;
    let node = tabs.document.node(number.into()).map(|_| number);
    node.into_iter()
        .chain(first..first + count as u32)
        .find(|&key| name_of(tabs, outsides, key) == name)
}

impl Tabs {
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
        let mut read = Argument(&self.limit);
        let mut limit = Limit {
            depth: read.word(),
            frontier: read.word(),
            most: read.word(),
            ..Limit::default()
        };
        for _ in 0..read.word() {
            // The keys of `Expansion` in src/model/depth.ts: a node, or a node, a direction and a label.
            let (mut parts, count) = (read.text().splitn(3, '\0'), read.word());
            let key = key_of(tabs, self.outsides(), parts.next().unwrap_or_default());
            let link = match (parts.next(), parts.next()) {
                (Some(direction), Some(label)) => {
                    let label = self.labels.edges.find(label);
                    label.map(|label| Some(label * 2 + u32::from(direction == "out")))
                }
                _ => Some(None),
            };
            if let (Some(key), Some(link)) = (key, link) {
                limit.counts.insert((key, link), count);
            }
        }
        while !read.is_empty() {
            let key = key_of(tabs, self.outsides(), read.text());
            limit.pinned.extend(key);
        }
        depth.limit(graph, graph.key_end(tabs), limit)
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

    /// The nodes to pin to show an element: itself, or the ends of the relationship, and all above, as far as it is not drawn.
    fn pins(&self, tabs: &Tabs, node: u32) -> Vec<u32> {
        if tabs.document.node(node.into()).is_none() {
            return Vec::new();
        }
        let (graph, depth) = (self.simplified.graph(), self.depth());
        let limited = self.limited(tabs, graph, depth);
        let mut ends = None;
        if !depth.has(node) {
            for edge in graph.edges.iter().filter(|edge| edge.relationship == node) {
                if limited.is_drawn(edge.from) && limited.is_drawn(edge.to) {
                    return Vec::new();
                }
                ends.get_or_insert([edge.from, edge.to]);
            }
        }
        let mut pins = Vec::new();
        for key in ends.map_or(vec![node], Vec::from) {
            pins.push(key);
            pins.extend(depth.ancestors(key));
        }
        pins.retain(|&key| depth.has(key) && !limited.is_drawn(key));
        pins
    }

    /// The answer to a question about nodes: their names, each with a line end.
    fn names(&self, tabs: &Tabs, keys: impl IntoIterator<Item = u32>) -> String {
        let names = keys.into_iter();
        names
            .map(|key| name_of(tabs, self.outsides(), key) + "\n")
            .collect()
    }
}

/// The nodes and edges that are drawn, as lists that `drawnGraph` of src/kernel/graph.ts reads, and their texts.
fn batch(
    tabs: &Tabs,
    labels: &Labels,
    graph: &Graph,
    depth: &Depth,
    limited: Limited,
) -> (Vec<Vec<u32>>, String) {
    let (mut nodes, mut edges) = (Vec::new(), Vec::new());
    // The ends count in the units of a string of JavaScript.
    let (mut texts, mut ends, mut end) = (String::new(), Vec::new(), 0);
    let mut add_text = |text: &str| {
        texts.push_str(text);
        end += text.encode_utf16().count() as u32;
        ends.push(end);
    };
    let mut place_of = vec![NONE; graph.key_end(tabs)];
    let drawn = graph
        .points
        .iter()
        .filter(|point| limited.is_drawn(point.key));
    for (place, point) in (0..).zip(drawn) {
        let key = point.key as usize;
        place_of[key] = place;
        let id_of = |node: u32| match tabs.node(node).id() {
            Some(id) => id.to_string(),
            None => format!("n{node}"),
        };
        let name = name_of(tabs, &graph.outsides, point.key);
        let (index, is_labeled) = match key.checked_sub(tabs.node_end()) {
            Some(at) => {
                let outside = &graph.outsides[at];
                let id = tabs.id_of(outside);
                if outside.relationship == NONE {
                    add_text(&format!("x{}", point.order - OUTSIDE_ORDER));
                    add_text(&id);
                } else {
                    let end = if outside.is_to { "to" } else { "from" };
                    let [beside, relationship] = [outside.beside, outside.relationship].map(id_of);
                    add_text(&name);
                    add_text(&[&beside, &relationship, end, &id].join("\0"));
                }
                add_text(&id);
                (NONE, true)
            }
            None => {
                let node = tabs.node(point.key);
                let label = tabs.text(node.object(), Property::Name).or(node.id());
                add_text(&name);
                add_text(&id_of(point.key));
                add_text(&label.map_or("".into(), Text::to_str));
                (point.key, label.is_some())
            }
        };
        let count = |counts: &[u32]| counts.get(key).copied().unwrap_or(0);
        nodes.extend([
            index,
            point.order,
            point.degree,
            point.class,
            is_labeled.into(),
            limited.states[key].into(),
            depth.of(point.key),
            count(&limited.badges),
            count(&limited.collapsed),
        ]);
    }
    for edge in &graph.edges {
        let [from, to] = [edge.from, edge.to].map(|key| place_of[key as usize]);
        if from != NONE && to != NONE {
            edges.extend([from, to, edge.label, edge.relationship]);
        }
    }
    let labels = [&labels.edges.all, &labels.classes.all];
    labels.into_iter().flatten().for_each(|name| add_text(name));
    let counts = vec![labels[0].len() as u32, graph.points.len() as u32];
    let same = limited.links.chunk_by(|one, next| one == next);
    let mut links = Vec::new();
    for of in same {
        links.extend([place_of[of[0].0 as usize], of[0].1, of.len() as u32]);
    }
    (vec![nodes, edges, ends, counts, links], texts)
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
}

/// Makes a part of what the answers to a question need. 1 if more can be left. `graph`, `matches`, `draws`, `pins`, `ancestors` and `inline_objects` are about the last question, after this gave 0.
/// The input is that of `questionOf` in src/kernel/graph.ts.
#[unsafe(no_mangle)]
extern "C" fn make_graph() -> u32 {
    with(|state| {
        let question = take(&mut state.input);
        let (tabs, graphs) = state.graph_parts();
        graphs.ask(&question);
        graphs.make(tabs).into()
    })
}

/// The answer is that of `batch`, with the numbers of nodes in the scope by depth and by class.
#[unsafe(no_mangle)]
extern "C" fn graph() {
    with(|state| {
        let (tabs, graphs) = state.graph_parts();
        let (graph, depth, limited) = graphs.drawn(tabs);
        let (mut lists, texts) = batch(tabs, &graphs.labels, graph, depth, limited);
        lists.extend([
            graphs.depth().levels.clone(),
            graphs.style().graph().totals(),
        ]);
        state.answer(lists, texts);
    })
}

/// The answer is that of `batch` for an element and what is next to it, with the numbers of nodes that are left out at the two sides. It needs no question.
#[unsafe(no_mangle)]
extern "C" fn neighbors(center: u32) {
    with(|state| {
        let (tabs, graphs) = state.graph_parts();
        let (graph, sides, left_out) = neighbors_of(tabs, &mut graphs.labels, center);
        let limited = Limited {
            states: sides,
            ..Limited::default()
        };
        let (mut lists, texts) = batch(tabs, &graphs.labels, &graph, &graphs.no_depth, limited);
        lists.push(left_out.into());
        state.answer(lists, texts);
    })
}

/// The number of objects in the document that are written inside other objects, which no graph draws.
#[unsafe(no_mangle)]
extern "C" fn inline_objects() -> u32 {
    with(|state| state.graph_parts().1.simplified.whole.inline_objects)
}

/// The answer is the elements of the graph that match the query and the type, drawn or not.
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
        let is_drawn = tabs.document.node(node.into()).is_some()
            && (limited.is_drawn(node)
                || graph.edges.iter().any(|edge| {
                    edge.relationship == node
                        && limited.is_drawn(edge.from)
                        && limited.is_drawn(edge.to)
                }));
        is_drawn.into()
    })
}

/// The answer is the names of `Graphs::pins`.
#[unsafe(no_mangle)]
extern "C" fn pins(node: u32) {
    with(|state| {
        let (tabs, graphs) = state.graph_parts();
        let names = graphs.names(tabs, graphs.pins(tabs, node));
        state.answer([], names);
    })
}

/// The input is the name of a node. The answer is the names of those above it, the nearest one first.
#[unsafe(no_mangle)]
extern "C" fn ancestors() {
    with(|state| {
        let input = take(&mut state.input);
        let (tabs, graphs) = state.graph_parts();
        let key = key_of(tabs, graphs.outsides(), Argument(&input).text());
        let above = key.map_or(Vec::new(), |key| graphs.depth().ancestors(key));
        let names = graphs.names(tabs, above);
        state.answer([], names);
    })
}
