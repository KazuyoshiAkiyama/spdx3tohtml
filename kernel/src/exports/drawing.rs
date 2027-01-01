//! What the page draws of a graph.

use crate::argument::Argument;
use crate::depth::Limited;
use crate::drawing::{batch, key_of};
use crate::neighbors::neighbors_of;
use crate::state::with;
use std::mem::take;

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
