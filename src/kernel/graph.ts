// The questions about the graph, which kernel/src/drawing.rs and scope.rs answer.
import { primaryType, typeFamily } from '../model/classify.ts';
import { NO_EXPANSION, withDepth, type CollapsedLink, type Expansion } from '../model/depth.ts';
import type { Json } from '../model/json.ts';
import { edgeRecord, FAMILY_COLOR, individualLabel, nodeShape, nodeSize, type GraphElements, type GraphNodeData, type GraphStyle } from '../model/presentation.ts';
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
  // The numbers of nodes in the scope by depth, drawn or not.
  levels: readonly number[];
  // The numbers of nodes in the scope by type, without the query.
  types: ReadonlyMap<string, number>;
}

// A node as `read_key` of kernel/src/drawing.rs reads it: an element, or a relationship with NONE or NOASSERTION at one end.
type NodeWords = [number: number, beside: number, isTo: number, asserts: number];

function nodeWords(id: string): NodeWords[] {
  const element = /^n(\d+)$/.exec(id);
  if (element) return [[Number(element[1]), NONE, 0, 0]];
  const [, relationship, beside, end, label] = /^i(\d+)-(\d+)-([tf])-(NONE|NOASSERTION)$/.exec(id) ?? [];
  return label === undefined ? [] : [[Number(relationship), Number(beside), Number(end === 't'), Number(label === 'NOASSERTION')]];
}

const idOf = (words: Uint32Array, at: number): string => (word(words, at + 1) === NONE ? `n${words[at]}` : `i${words[at]}-${words[at + 1]}-${words[at + 2] === 1 ? 't' : 'f'}-${words[at + 3] === 1 ? 'NOASSERTION' : 'NONE'}`);

function questionOf({ style = 'simplified', scope = null, query = '', type = '', depth = null, most = NONE, expansion = NO_EXPANSION }: GraphAsk): (number | string)[] {
  const counts = [...expansion.counts].flatMap(([key, count]) => {
    const [id = '', direction, link = ''] = key.split('\0');
    return nodeWords(id).map((node) => [...node, Number(direction !== undefined), Number(direction === 'out'), link, count]);
  });
  return [scope ?? NONE, Number(style === 'full'), query.trim().toLowerCase(), type,
    ...(depth === null ? [NONE, NONE] : [Math.floor(depth), Math.ceil(depth)]), most, counts.length, ...counts.flat(), ...[...expansion.pinned].flatMap(nodeWords).flat()];
}

// Each turn makes a part of what the answers to the question need. The kernel keeps it for the next question.
// The question goes with each turn, so that another one between two turns only costs time. Of two that take turns with each other, none would end: drop the older one.
function* asked<T>({ calls }: Kernel, ask: GraphAsk, answer: () => T): Generator<void, T> {
  const question = argument(questionOf(ask));
  for (;;) {
    calls.put(question);
    if (calls.call('make_graph') === 0) return answer();
    yield;
  }
}

// The lists of `Graphs::batch` in kernel/src/drawing.rs, and its texts.
interface GraphBatch {
  // 9 for each node: element or NONE, order, degree, class, 1 with an id, state or side, depth or NONE, badge, collapsed.
  nodes: Uint32Array;
  // The NodeWords of each node without an element.
  outsides: Uint32Array;
  // 4 for each edge: the places of its nodes, label, relationship or NONE.
  edges: Uint32Array;
  // The ends in `text`: name and id of each node, then the labels, then the JSON of the classes.
  ends: Uint32Array;
  labelCount: number;
  total: number;
  // The neighbors that are left out at each side.
  leftOut: Uint32Array;
  // 3 for each link to nodes that are collapsed: place of the node, label x 2 and 1 more if it leads to them, count.
  links: Uint32Array;
  levels: Uint32Array;
  // Pairs of a class and its count.
  totals: Uint32Array;
  text: string;
}
const NODE_WORDS = 9;
const FADING = 2, ADDED = 4, EXPANDED = 8;
const SIDES = [undefined, 'in', 'out', 'center'] as const;

function batchOf({ calls: { list, text } }: Kernel): GraphBatch {
  return { nodes: list(0), outsides: list(1), edges: list(2), ends: list(3), labelCount: word(list(4), 0), total: word(list(4), 1), leftOut: list(5), links: list(6), levels: list(7), totals: list(8), text: text() };
}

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

// Those of a neighbor graph come in no order and with repeats, because only JS has localeCompare.
function neighborEdges(edges: Uint32Array, labels: readonly string[]): number[] {
  const all = Array.from({ length: edges.length / 4 }, (_, at) => [...edges.subarray(4 * at, 4 * at + 4)] as [number, number, number, number]);
  const indexOf = (relationship: number): number => (relationship === NONE ? -1 : relationship);
  all.sort((a, b) => a[0] - b[0] || a[1] - b[1] || labels[a[2]]!.localeCompare(labels[b[2]]!) || indexOf(a[3]) - indexOf(b[3]));
  const seen = new Set<string>();
  return all.filter((edge) => { const key = edge.join(); return !seen.has(key) && seen.add(key); }).flat();
}

type Look = Pick<GraphNodeData, 'color' | 'shape' | 'size'>;
const OUTSIDE = { color: FAMILY_COLOR.other, shape: 'ellipse' } as const;

function lookOf(type: string | undefined, degree: number, depth: number | undefined): Look {
  const look = { ...(type === undefined ? OUTSIDE : { color: FAMILY_COLOR[typeFamily(type)], shape: nodeShape(type) }), size: nodeSize(type ?? 'external', degree) };
  if (depth === undefined) return look;
  const node: GraphNodeData = { id: '', key: '', label: '', index: 0, order: 0, degree, ...(type !== undefined && { type }), ...look };
  return { ...look, size: withDepth({ nodes: [{ data: node }], edges: [] }, { depth: new Map([['', depth]]), parent: new Map(), max: 0 }).nodes[0]!.data.size };
}

const FIRST_OUTSIDE = 1_000_000;

function typeCounts(totals: Uint32Array, types: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (let at = 0; at < totals.length; at += 2) {
    const type = types[totals[at]!]!;
    counts.set(type, (counts.get(type) ?? 0) + totals[at + 1]!);
  }
  return counts;
}

// The nodes for what is left out at the two sides of the center.
function moreNodes(leftOut: Uint32Array, nodes: GraphElements['nodes']): GraphElements['nodes'] {
  const center = nodes.find(({ data }) => data.side === 'center')?.data.key;
  return (['in', 'out'] as const).flatMap((side, at) => (leftOut[at]! === 0 ? [] : [{ data: { id: `more-${side}`, key: `${center}\0more-${side}`, label: `+${leftOut[at]!}`, color: FAMILY_COLOR.other, shape: 'round-rectangle', size: nodeSize('external', 10), index: -1, degree: 0, order: 2_000_000, side } }]));
}

function drawnGraph(kernel: Kernel, kind: GraphStyle | 'neighbors'): DrawnGraph {
  const { nodes, outsides, edges, ends, labelCount, total, leftOut, links, levels, totals, text } = batchOf(kernel);
  const textAt = (at: number): string => text.slice(at === 0 ? 0 : ends[at - 1], ends[at]);
  const count = nodes.length / NODE_WORDS, names = Array.from({ length: ends.length - 2 * count }, (_, at) => textAt(2 * count + at));
  const labels = names.slice(0, labelCount), types = names.slice(labelCount).map((type) => primaryType({ type: JSON.parse(type) as Json }));
  const isNeighbors = kind === 'neighbors', isFull = kind === 'full';
  const collapsed = collapsedLinks(links, labels), joined = isNeighbors ? neighborEdges(edges, labels) : edges;
  const degrees = new Uint32Array(count);
  if (isNeighbors) for (let at = 0; at < joined.length; at += 4) { degrees[joined[at]!]! += 1; degrees[joined[at + 1]!]! += 1; }
  const looks = new Map<string, Look>();
  const look = (type: string | undefined, degree: number, depth: number | undefined): Look => {
    const key = `${type}\0${depth ?? `degree ${Math.min(degree, 10)}`}`, known = looks.get(key) ?? lookOf(type, degree, depth);
    looks.set(key, known);
    return known;
  };

  const elements: GraphElements = { nodes: [], edges: [] };
  for (let place = 0, outside = 0; place < count; place += 1) {
    // Read in place: a view for each node is slow.
    const at = place * NODE_WORDS, index = nodes[at]!, order = nodes[at + 1]!, state = nodes[at + 5]!, level = nodes[at + 6]!, badge = nodes[at + 7]!, hidden = nodes[at + 8]!;
    const degree = isNeighbors ? degrees[place]! : nodes[at + 2]!, depth = level === NONE ? undefined : level;
    const name = textAt(2 * place), id = nodes[at + 4] === 1 ? textAt(2 * place + 1) : undefined;
    let data: GraphNodeData;
    if (index === NONE) {
      const external = id!, end = outsides[outside + 2] === 1 ? 'to' : 'from';
      const named = isFull ? { id: `x${order - FIRST_OUTSIDE}`, key: external } : { id: idOf(outsides, outside), key: [name, end, external].join('\0') };
      data = { ...named, label: individualLabel(external) ?? external, external, index: -1, degree, order, ...look(undefined, degree, depth) };
      outside += 4;
    } else {
      const type = types[nodes[at + 3]!]!;
      data = { id: `n${index}`, key: id ?? `n${index}`, label: name || (id ?? type), index, degree, order, type, ...look(type, degree, depth) };
    }
    if (depth !== undefined) data.depth = depth;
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

  const idAt = (place: number): string => elements.nodes[place]!.data.id;
  // The ids are those of src/model/presentation.ts and neighbor-graph.ts.
  const endsOf = (source: string, target: string, relationship: number): string => {
    if (isFull) return source === `n${relationship}` ? `t-${target}` : `f-${source}`;
    return isNeighbors || !source.startsWith('n') || !target.startsWith('n') ? `${source}-${target}` : `${source.slice(1)}-${target.slice(1)}`;
  };
  for (let at = 0; at < joined.length; at += 4) {
    const source = idAt(joined[at]!), target = idAt(joined[at + 1]!), label = labels[joined[at + 2]!]!, relationship = joined[at + 3]!;
    elements.edges.push({ data: relationship === NONE
      ? edgeRecord(`p-${label}-${source}-${target}`, source, target, label, undefined, isNeighbors || label === 'creationInfo' ? undefined : 'property')
      : edgeRecord(`e${relationship}-${endsOf(source, target, relationship)}`, source, target, label, relationship) });
  }
  if (isNeighbors) elements.nodes.push(...moreNodes(leftOut, elements.nodes));
  return { elements, total, levels: [...levels], types: typeCounts(totals, types) };
}

// These take turns: a caller can end the task between two of them, or run them through.
export const askGraph = (kernel: Kernel, ask: GraphAsk): Generator<void, DrawnGraph> => asked(kernel, ask, () => { kernel.calls.call('graph'); return drawnGraph(kernel, ask.style ?? 'simplified'); });

// An element with what is next to it. Without nodes if the element is not there.
export function neighborsOf(kernel: Kernel, center: number): DrawnGraph {
  kernel.calls.call('neighbors', center);
  return drawnGraph(kernel, 'neighbors');
}

// The elements in the scope that match the query, drawn or not.
export const matchesOf = (kernel: Kernel, ask: GraphAsk): Generator<void, Uint32Array> => asked(kernel, ask, () => { kernel.calls.call('matches'); return kernel.calls.words(); });

// Whether the element is drawn, as a node or as an edge.
export const drawsNode = (kernel: Kernel, ask: GraphAsk, node: number): Generator<void, boolean> => asked(kernel, ask, () => kernel.calls.call('draws', node) === 1);

const idsOf = (words: Uint32Array): string[] => Array.from({ length: words.length / 4 }, (_, at) => idOf(words, 4 * at));

// The nodes to pin so that the element is drawn: itself or the ends of the relationship, and those above, as far as the question does not draw them.
export const pinsFor = (kernel: Kernel, ask: GraphAsk, node: number): Generator<void, string[]> => asked(kernel, ask, () => { kernel.calls.call('pins', node); return idsOf(kernel.calls.words()); });

// The nodes above a node in the simplified graph of the scope, the nearest one first.
export const ancestorsIn = (kernel: Kernel, scope: number | null, id: string): Generator<void, string[]> => asked(kernel, { scope }, () => {
  kernel.calls.put(argument(nodeWords(id).flat()));
  kernel.calls.call('ancestors');
  return idsOf(kernel.calls.words());
});

// The nodes that belong to an element which limits the graph, ascending. Itself is one of them.
export function scopeMembers({ calls }: Kernel, scope: number): Uint32Array {
  calls.call('scope', scope);
  return calls.words();
}
