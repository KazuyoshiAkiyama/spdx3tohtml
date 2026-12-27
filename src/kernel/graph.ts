// The questions about the graph, which kernel/src/drawing.rs answers.
import { primaryType, typeFamily } from '../model/classify.ts';
import { depthFactor, NO_EXPANSION, type CollapsedLink, type Expansion } from '../model/depth.ts';
import type { Json } from '../model/json.ts';
import { edgeRecord, FAMILY_COLOR, groupSize, individualLabel, nodeShape, nodeSize, type GraphElements, type GraphNodeData, type GraphStyle } from '../model/presentation.ts';
import { argument, NONE, word, type Kernel } from './kernel.ts';

export interface GraphAsk {
  style?: GraphStyle;
  scope?: number | null;
  query?: string;
  type?: string;
  depth?: number | null;
  // The most nodes that the depth gives. One that is left out is in the badge of the nearest drawn node above it, if there is one, and else only in `total`.
  most?: number;
  expansion?: Expansion;
}

export interface DrawnGraph {
  elements: GraphElements;
  // The number of nodes before the depth and `most` leave some out.
  total: number;
  // The numbers of nodes in the scope by depth in the simplified graph, also if the full one is asked for, without the query and the type. Empty for neighbors.
  levels: readonly number[];
  // The numbers of nodes in the scope by type, without the query and the type. Empty for neighbors.
  types: ReadonlyMap<string, number>;
}

// The scope or NONE, 1 for the full graph, the query and the type. Then the depth, the end of the fading nodes, `most`, the number of expansions, those, and the names of what is pinned.
const questionOf = ({ style = 'simplified', scope = null, query = '', type = '', depth = null, most = NONE, expansion: { counts, pinned } = NO_EXPANSION }: GraphAsk): (number | string)[] =>
  [scope ?? NONE, Number(style === 'full'), query.trim().toLowerCase(), type, Math.floor(depth ?? NONE), Math.ceil(depth ?? NONE), most, counts.size, ...[...counts].flat(), ...pinned];

// Each step makes a part of what the answers to the question need. The kernel keeps it for the next question.
// The question goes with each step, so that another one between two steps only costs time. Two that differ in scope or filter and alternate can keep each other from ending: drop the older one.
function* asked<T>({ calls }: Kernel, ask: GraphAsk, answer: () => T): Generator<void, T> {
  const question = argument(questionOf(ask));
  for (;;) {
    calls.put(question);
    if (calls.call('make_graph') === 0) return answer();
    yield;
  }
}

// Words for each node: element or NONE, order, degree, class or NONE, 1 with a label, state, depth or NONE, badge, collapsed.
const NODE_WORDS = 9;
// The states of a node. One of a neighbor graph is a side.
const FADING = 2, ADDED = 4, EXPANDED = 8;
const SIDES: Readonly<Record<number, 'in' | 'out' | 'center'>> = { 1: 'in', 3: 'out', 5: 'center' };

// `links` has 3 words for each link to nodes that are collapsed: place of the node, label x 2 and 1 more if it leads to them, count.
function collapsedLinks(links: Uint32Array, labels: readonly string[]): Map<number, CollapsedLink[]> {
  const found = new Map<number, CollapsedLink[]>();
  for (let at = 0; at < links.length; at += 3) {
    const node = word(links, at), link = word(links, at + 1), of = found.get(node) ?? [];
    of.push({ type: labels[link >> 1]!, direction: link % 2 === 1 ? 'out' : 'in', count: word(links, at + 2) });
    found.set(node, of);
  }
  for (const of of found.values()) of.sort((a, b) => b.count - a.count || a.type.localeCompare(b.type, 'en') || a.direction.localeCompare(b.direction, 'en'));
  return found;
}

// The nodes for what is left out at the two sides of the center.
function moreNodes(leftOut: Uint32Array, nodes: GraphElements['nodes']): GraphElements['nodes'] {
  const center = nodes.find(({ data }) => data.side === 'center')?.data.key;
  return (['in', 'out'] as const).flatMap((side, at) => (leftOut[at]! === 0 ? [] : [{ data: { id: `more-${side}`, key: `${center}\0more-${side}`, label: `+${leftOut[at]!}`, color: FAMILY_COLOR.other, shape: 'round-rectangle', size: nodeSize('external', 10), index: -1, degree: 0, order: 2_000_000, side } }]));
}

// Reads the lists of `batch` in kernel/src/drawing.rs.
function drawnGraph({ calls: { list, text: allText } }: Kernel, kind: GraphStyle | 'neighbors'): GraphElements & { total: number; types: string[] } {
  const nodes = list(0), edges = list(1), ends = list(2), counts = list(3), links = list(4), text = allText();
  const isNeighbors = kind === 'neighbors', count = nodes.length / NODE_WORDS;
  // Three for each node: id, key, and label or id of what has no element. Then the labels, and the JSON of the classes.
  const textAt = (at: number): string => text.slice(at === 0 ? 0 : ends[at - 1], ends[at]);
  const names = Array.from({ length: ends.length - 3 * count }, (_, at) => textAt(3 * count + at));
  const labels = names.slice(0, word(counts, 0)), types = names.slice(labels.length).map((type) => primaryType({ type: JSON.parse(type) as Json }));
  const looks = types.map((type) => ({ type, color: FAMILY_COLOR[typeFamily(type)], shape: nodeShape(type) })), collapsed = collapsedLinks(links, labels);

  const elements: GraphElements = { nodes: [], edges: [] };
  for (let place = 0; place < count; place += 1) {
    // Read in place: a view for each node is slow.
    const at = place * NODE_WORDS, index = nodes[at]!, degree = nodes[at + 2]!, state = nodes[at + 5]!, depth = nodes[at + 6]!, badge = nodes[at + 7]!, hidden = nodes[at + 8]!;
    const label = textAt(3 * place + 2), look = looks[nodes[at + 3]!], sizeType = look?.type ?? 'external';
    const data: GraphNodeData = {
      id: textAt(3 * place), key: textAt(3 * place + 1), index: index === NONE ? -1 : index, order: nodes[at + 1]!, degree,
      size: depth === NONE ? nodeSize(sizeType, degree) : Math.round(groupSize(sizeType) * depthFactor(depth)),
      ...(look ? { ...look, label: nodes[at + 4] === 1 ? label : look.type } : { label: individualLabel(label) ?? label, external: label, color: FAMILY_COLOR.other, shape: 'ellipse' }),
    };
    if (depth !== NONE) data.depth = depth;
    if (badge > 0) data.badge = badge;
    if (isNeighbors) data.side = SIDES[state]!;
    else if ((state & FADING) !== 0) data.zone = 'fading';
    else {
      if (hidden > 0) Object.assign(data, { collapsed: hidden, collapsedBy: collapsed.get(place) ?? [] });
      if ((state & EXPANDED) !== 0) data.expanded = true;
      if ((state & ADDED) !== 0) data.zone = 'expanded-child';
    }
    elements.nodes.push({ data });
  }

  // Those of neighbors come in no order. The order is that of localeCompare, which only JavaScript has.
  const places = Array.from({ length: edges.length / 4 }, (_, at) => 4 * at), indexOf = (at: number): number => (edges[at + 3] === NONE ? -1 : edges[at + 3]!);
  if (isNeighbors) places.sort((a, b) => edges[a]! - edges[b]! || edges[a + 1]! - edges[b + 1]! || labels[edges[a + 2]!]!.localeCompare(labels[edges[b + 2]!]!) || indexOf(a) - indexOf(b));
  // The ids are those of src/model/presentation.ts and neighbor-graph.ts.
  const endsOf = (source: string, target: string, relationship: number): string => {
    if (kind === 'full') return source === `n${relationship}` ? `t-${target}` : `f-${source}`;
    return isNeighbors || !source.startsWith('n') || !target.startsWith('n') ? `${source}-${target}` : `${source.slice(1)}-${target.slice(1)}`;
  };
  for (const at of places) {
    // 4 words: the places of its nodes, label, relationship or NONE.
    const source = elements.nodes[edges[at]!]!.data.id, target = elements.nodes[edges[at + 1]!]!.data.id, label = labels[edges[at + 2]!]!, relationship = edges[at + 3]!;
    elements.edges.push({ data: relationship === NONE
      ? edgeRecord(`p-${label}-${source}-${target}`, source, target, label, undefined, isNeighbors || label === 'creationInfo' ? undefined : 'property')
      : edgeRecord(`e${relationship}-${endsOf(source, target, relationship)}`, source, target, label, relationship) });
  }
  return { ...elements, total: word(counts, 1), types };
}

// A caller can end these tasks between two steps, or run them through.
export const askGraph = (kernel: Kernel, ask: GraphAsk): Generator<void, DrawnGraph> => asked(kernel, ask, () => {
  kernel.calls.call('graph');
  const { nodes, edges, total, types: names } = drawnGraph(kernel, ask.style ?? 'simplified'), types = new Map<string, number>();
  kernel.calls.list(6).forEach((count, at) => { if (count > 0) types.set(names[at]!, (types.get(names[at]!) ?? 0) + count); });
  return { elements: { nodes, edges }, total, levels: [...kernel.calls.list(5)], types };
});

// An element and what is next to it. Without nodes if the element is not there.
export function neighborsOf(kernel: Kernel, center: number): DrawnGraph {
  kernel.calls.call('neighbors', center);
  const { nodes, edges, total } = drawnGraph(kernel, 'neighbors'), leftOut = kernel.calls.list(5);
  return { elements: { nodes: [...nodes, ...moreNodes(leftOut, nodes)], edges }, total: total + word(leftOut, 0) + word(leftOut, 1), levels: [], types: new Map() };
}

// The elements in the scope that match the query and the type, drawn or not.
export const matchesOf = (kernel: Kernel, ask: GraphAsk): Generator<void, Uint32Array> => asked(kernel, ask, () => { kernel.calls.call('matches'); return kernel.calls.words(); });

// The number of objects in the document that are written inside other objects. No graph draws them, and the scope and the filter do not change the number.
export const inlineObjectsOf = (kernel: Kernel, ask: GraphAsk): Generator<void, number> => asked(kernel, ask, () => kernel.calls.call('inline_objects'));

// Whether the element is drawn, as a node or as an edge.
export const drawsElement = (kernel: Kernel, ask: GraphAsk, node: number): Generator<void, boolean> => asked(kernel, ask, () => kernel.calls.call('draws', node) === 1);

const names = ({ calls }: Kernel): string[] => calls.text().split('\n').slice(0, -1);

// The nodes to pin so that the element is drawn: itself or the ends of the relationship, and those above, as far as the question does not draw them. For the simplified graph only.
export const pinsFor = (kernel: Kernel, ask: GraphAsk, node: number): Generator<void, string[]> => asked(kernel, ask, () => { kernel.calls.call('pins', node); return names(kernel); });

// The nodes above a node in the simplified graph of the scope, the nearest one first.
export const ancestorsIn = (kernel: Kernel, scope: number | null, id: string): Generator<void, string[]> => asked(kernel, { scope }, () => {
  kernel.calls.put(argument([id]));
  kernel.calls.call('ancestors');
  return names(kernel);
});
