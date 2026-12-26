// The questions about the graph, which kernel/src/drawing.rs and scope.rs answer.
import { primaryType, typeFamily } from '../model/classify.ts';
import { NO_EXPANSION, withDepth, type CollapsedLink, type Expansion } from '../model/depth.ts';
import type { Json } from '../model/json.ts';
import { edgeRecord, FAMILY_COLOR, individualLabel, nodeShape, nodeSize, type GraphElements, type GraphNodeData, type GraphStyle } from '../model/presentation.ts';
import { argument, NONE, utf8, word, type Kernel } from './kernel.ts';

export interface GraphAsk {
  style?: GraphStyle;
  scope?: number | null;
  // The element of a neighbor graph. Nothing else then counts.
  center?: number | null;
  query?: string;
  type?: string;
  depth?: number | null;
  // The most nodes that the depth gives. Those left out are in the badges and counts of the nodes above them.
  most?: number;
  expansion?: Expansion;
}

export interface DrawnGraph {
  elements: GraphElements;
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

function questionOf({ style = 'simplified', scope = null, center = null, query = '', type = '', depth = null, most = NONE, expansion = NO_EXPANSION }: GraphAsk): (number | string)[] {
  const counts = [...expansion.counts].flatMap(([key, count]) => {
    const [id = '', direction, link = ''] = key.split('\0');
    return nodeWords(id).map((node) => [...node, Number(direction !== undefined), Number(direction === 'out'), link, count]);
  });
  return [center ?? NONE, scope ?? NONE, Number(style === 'full'), query.trim().toLowerCase(), type,
    ...(depth === null ? [NONE, NONE] : [Math.floor(depth), Math.ceil(depth)]), most, counts.length, ...counts.flat(), ...[...expansion.pinned].flatMap(nodeWords).flat()];
}

// Each turn makes a part of what the answers to the question need. The kernel keeps it for the next question.
function* asked<T>({ calls }: Kernel, ask: GraphAsk, answer: () => T): Generator<void, T> {
  calls.put(argument(questionOf(ask)));
  calls.call('ask_graph');
  while (calls.call('make_graph') === 1) yield;
  return answer();
}

// The lists of `Graphs::batch` in kernel/src/drawing.rs, and its texts.
interface GraphBatch {
  // 9 for each node: element or NONE, order, degree, class, 1 with an id, state or side, depth or NONE, badge, collapsed.
  nodes: Uint32Array;
  // The NodeWords of each node without an element.
  outsides: Uint32Array;
  // 4 for each edge: the places of its nodes, label, relationship or NONE.
  edges: Uint32Array;
  // The ends of the texts: name and id of each node, then the labels, then the JSON of the classes.
  ends: Uint32Array;
  labelCount: number;
  // The neighbors that are left out at each side.
  leftOut: Uint32Array;
  // 3 for each link to nodes that are collapsed: place of the node, label x 2 and 1 more if it leads to them, count.
  links: Uint32Array;
  levels: Uint32Array;
  // Pairs of a class and its count.
  totals: Uint32Array;
  bytes: Uint8Array;
}
const NODE_WORDS = 9;
const FADING = 2, ADDED = 4, EXPANDED = 8;
const SIDES = [undefined, 'in', 'out', 'center'] as const;

function batchOf({ calls: { call, list, bytes } }: Kernel): GraphBatch {
  call('graph');
  return { nodes: list(0), outsides: list(1), edges: list(2), ends: list(3), labelCount: word(list(4), 0), leftOut: list(5), links: list(6), levels: list(7), totals: list(8), bytes: bytes() };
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
function neighborEdges(edges: Uint32Array, labels: readonly string[]): number[][] {
  const all = Array.from({ length: edges.length / 4 }, (_, at) => [...edges.subarray(4 * at, 4 * at + 4)] as [number, number, number, number]);
  const indexOf = (relationship: number): number => (relationship === NONE ? -1 : relationship);
  all.sort((a, b) => a[0] - b[0] || a[1] - b[1] || labels[a[2]]!.localeCompare(labels[b[2]]!) || indexOf(a[3]) - indexOf(b[3]));
  const seen = new Set<string>();
  return all.filter((edge) => { const key = edge.join(); return !seen.has(key) && seen.add(key); });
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

function drawnGraph(kernel: Kernel, { center = null, style = 'simplified' }: GraphAsk): DrawnGraph {
  const { nodes, outsides, edges, ends, labelCount, leftOut, links, levels, totals, bytes } = batchOf(kernel);
  const textAt = (at: number): string => utf8.decode(bytes.subarray(at === 0 ? 0 : word(ends, at - 1), word(ends, at)));
  const count = nodes.length / NODE_WORDS, names = Array.from({ length: ends.length - 2 * count }, (_, at) => textAt(2 * count + at));
  const labels = names.slice(0, labelCount), types = names.slice(labelCount).map((type) => primaryType({ type: JSON.parse(type) as Json }));
  const collapsed = collapsedLinks(links, labels), looks = new Map<string, Look>();
  const joined = center === null ? Array.from({ length: edges.length / 4 }, (_, at) => edges.subarray(4 * at, 4 * at + 4)) : neighborEdges(edges, labels);
  const degrees = new Uint32Array(count);
  if (center !== null) for (const [from, to] of joined) { degrees[from!]! += 1; degrees[to!]! += 1; }

  const elements: GraphElements = { nodes: [], edges: [] };
  let outside = 0;
  for (let place = 0; place < count; place += 1) {
    const [index, order, ownDegree, type, hasId, state, level, badge, hidden] = nodes.subarray(place * NODE_WORDS, (place + 1) * NODE_WORDS) as unknown as [number, number, number, number, number, number, number, number, number];
    const degree = center === null ? ownDegree : degrees[place]!, depth = level === NONE ? undefined : level;
    const name = textAt(2 * place), id = hasId === 1 ? textAt(2 * place + 1) : undefined;
    const look = (type?: string): Look => {
      const key = `${type}\0${depth ?? `degree ${Math.min(degree, 10)}`}`, known = looks.get(key) ?? lookOf(type, degree, depth);
      looks.set(key, known);
      return known;
    };
    let data: GraphNodeData;
    if (index === NONE) {
      const external = id!, isTo = outsides[outside + 2] === 1;
      data = { external, label: individualLabel(external) ?? external, index: -1, degree, order, ...look(), ...(style === 'full' ? { id: `x${order - FIRST_OUTSIDE}`, key: external } : { id: idOf(outsides, outside), key: [name, isTo ? 'to' : 'from', external].join('\0') }) };
      outside += 4;
    } else {
      data = { id: `n${index}`, key: id ?? `n${index}`, label: name || (id ?? types[type]!), index, degree, order, type: types[type]!, ...look(types[type]!) };
    }
    if (depth !== undefined) data.depth = depth;
    if (badge > 0) data.badge = badge;
    if (center !== null) data.side = SIDES[state]!;
    else if ((state & FADING) !== 0) data.zone = 'fading';
    else {
      if (hidden > 0) Object.assign(data, { collapsed: hidden, collapsedBy: collapsed.get(place) ?? [] });
      if ((state & EXPANDED) !== 0) data.expanded = true;
      if ((state & ADDED) !== 0) data.zone = 'expanded-child';
    }
    elements.nodes.push({ data });
  }

  const idAt = (place: number): string => elements.nodes[place]!.data.id;
  for (const [from, to, at, relationship] of joined as Iterable<ArrayLike<number> & Iterable<number>>) {
    const source = idAt(from!), target = idAt(to!), label = labels[at!]!;
    if (relationship === NONE) {
      elements.edges.push({ data: edgeRecord(`p-${label}-${source}-${target}`, source, target, label, undefined, center === null && label !== 'creationInfo' ? 'property' : undefined) });
      continue;
    }
    const areElements = source.startsWith('n') && target.startsWith('n');
    const ends = center === null && style === 'full' ? (source === `n${relationship}` ? `t-${target}` : `f-${source}`) : center === null && areElements ? `${source.slice(1)}-${target.slice(1)}` : `${source}-${target}`;
    elements.edges.push({ data: edgeRecord(`e${relationship}-${ends}`, source, target, label, relationship) });
  }
  for (const [at, side] of (['in', 'out'] as const).entries()) {
    const more = leftOut[at] ?? 0;
    if (more > 0) elements.nodes.push({ data: { id: `more-${side}`, key: `${elements.nodes.find(({ data }) => data.side === 'center')!.data.key}\0more-${side}`, label: `+${more}`, color: FAMILY_COLOR.other, shape: 'round-rectangle', size: nodeSize('external', 10), index: -1, degree: 0, order: 2_000_000, side } });
  }

  const byType = new Map<string, number>();
  for (let at = 0; at < totals.length; at += 2) byType.set(types[totals[at]!]!, (byType.get(types[totals[at]!]!) ?? 0) + totals[at + 1]!);
  return { elements, levels: [...levels], types: byType };
}

// These four take turns: a caller can end the task between two of them, or run them through.
export const askGraph = (kernel: Kernel, ask: GraphAsk): Generator<void, DrawnGraph> => asked(kernel, ask, () => drawnGraph(kernel, ask));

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
