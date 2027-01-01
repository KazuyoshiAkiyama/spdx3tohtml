import { ancestorsIn, askGraph, drawsElement, inlineObjectsOf, matchesOf, neighborsOf, pinsFor, type GraphAsk, type Kernel } from '../../src/kernel/index.ts';
import { runThrough } from '../../src/kernel/node.ts';
import { NO_EXPANSION, type Expansion } from '../../src/model/depth.ts';
import { elementId, graphOf, isRelationship, type SpdxDocument } from '../../src/model/document.ts';
import { depthElements, elementsToDraw, scopeDepth, scopedElements } from '../today/drawn-graph.ts';
import { documentIndex } from '../../src/model/index.ts';
import { draws, typeLegend, type GraphElements } from '../../src/model/presentation.ts';
import { objectMatches } from '../../src/model/query.ts';
import { listedTypes } from '../../src/model/classify.ts';
import { makeRandom } from '../random-edits.ts';
import { placedGraph, placedId } from './kernel-answers.ts';
import { same } from './kernel-views.ts';
import { ancestorsOf, drawnAt } from '../today/depth.ts';
import { belowIn } from '../today/scope.ts';

const QUERIES = ['a', 'e', '1', ' LIB ', 'contains', 'no such text'];

const mapped = (expansion: Expansion, id: (id: string) => string): Expansion => ({
  counts: new Map(Array.from(expansion.counts, ([key, count]) => { const [node = '', ...link] = key.split('\0'); return [[id(node), ...link].join('\0'), count]; })),
  pinned: new Set(Array.from(expansion.pinned, id)),
});

// The nodes that the page before 0.14.0 pinned to show an element.
function expectedPins(doc: SpdxDocument, scope: number | null, limit: number, expansion: Expansion, index: number): string[] {
  const info = scopeDepth(doc, scope, 'simplified'), whole = depthElements(doc, scope, 'simplified'), shown = drawnAt(whole, info, limit, expansion);
  const links = info.depth.has(`n${index}`) ? [] : whole.edges.filter((edge) => edge.data.index === index).map((edge) => [edge.data.source, edge.data.target]);
  const ends = links.some((pair) => pair.every(shown)) ? [] : links[0] ?? [`n${index}`];
  return ends.flatMap((id) => [id, ...ancestorsOf(info, id)]).filter((id) => info.depth.has(id) && !shown(id));
}

// Compares the answers to random questions with src/model, in its order. `nodes` are the numbers of the elements in the kernel.
export function compareGraphs(name: string, doc: SpdxDocument, side: Kernel, nodes: readonly number[], { asks, seed }: { asks: number; seed: number }): void {
  const graph = graphOf(doc), { int } = makeRandom(seed), pick = <T>(items: readonly T[]): T => items[int(items.length)]!;
  if (graph.length === 0) return;
  const places = new Map(nodes.map((node, at) => [node, at])), placeOf = (node: number): number => places.get(node)!, nodeOf = (at: number | null): number | null => (at === null ? null : nodes[at]!);
  const toNodes = (id: string): string => placedId(id, (at) => nodes[at]!), toPlaces = (id: string): string => placedId(id, placeOf);
  const placed = (elements: GraphElements): GraphElements => placedGraph(elements, placeOf, (at) => elementId(graph[at]!) !== undefined);
  const below = new Map<number, number[]>();
  belowIn.set(doc, (scope) => {
    const known = below.get(scope) ?? runThrough(askGraph(side, { style: 'full', scope: nodes[scope]! })).elements.nodes.flatMap(({ data: { index } }) => (index >= 0 && !isRelationship(graph[placeOf(index)]!) ? [placeOf(index)] : []));
    below.set(scope, known);
    return known;
  });
  let scope: number | null = null;
  for (let at = 0; at < asks; at += 1) {
    // A scope stays for some questions, because the kernel keeps what it made for it.
    if (at % 3 === 0) scope = int(3) === 0 ? null : int(graph.length);
    const style = int(4) === 0 ? 'full' as const : 'simplified' as const, query = int(3) === 0 ? pick(QUERIES) : '', type = int(5) === 0 ? pick(listedTypes(pick(graph))) ?? '' : '', filter = { query, type };
    const info = scopeDepth(doc, scope, style), depth = int(6) === 0 ? null : int(2 * info.max + 3) / 2, ids = [...info.depth.keys()];
    let expansion = NO_EXPANSION;
    if (int(2) === 0 && ids.length > 0) {
      const drawn = elementsToDraw({ doc, scope, graphStyle: 'simplified', center: null, filter: { query: '', type: '' }, depth, expansion }).nodes.filter(({ data }) => data.collapsedBy);
      const keys = drawn.length === 0 ? [] : Array.from({ length: 3 }, () => { const { data } = pick(drawn), link = pick(data.collapsedBy!); return int(2) === 0 ? data.id : `${data.id}\0${link.direction}\0${link.type}`; });
      expansion = { counts: new Map(keys.map((key) => [key, 1 + int(4)])), pinned: new Set(Array.from({ length: int(4) }, () => pick(ids))) };
    }
    const ask: GraphAsk = { style, scope: nodeOf(scope), query, type, depth, expansion: mapped(expansion, toNodes) }, label = `${name}: graph of ${JSON.stringify({ scope, style, filter, depth, counts: [...expansion.counts], pinned: [...expansion.pinned] })}`;

    const expected = elementsToDraw({ doc, scope, graphStyle: style, center: null, filter, depth, expansion }), whole = scopedElements(doc, scope, style);
    const { elements, levels, types } = runThrough(askGraph(side, ask)), counts = Array.from({ length: levels.length }, () => 0);
    for (const level of info.depth.values()) counts[level]! += 1;
    same(label, expected, placed(elements));
    same(`${label}, levels`, [info.max, counts], [Math.max(0, levels.length - 1), levels]);
    same(`${label}, types`, typeLegend(whole).map((entry) => [entry.type, entry.count]).sort(), [...types].sort());
    same(`${label}, objects inside others`, documentIndex(doc).inlineObjects, runThrough(inlineObjectsOf(side, ask)));
    const one = int(graph.length), matching = whole.nodes.flatMap(({ data: { index } }) => (index >= 0 && objectMatches(graph[index]!, filter) ? [index] : []));
    same(`${label}, matches`, matching, [...runThrough(matchesOf(side, ask))].map(placeOf));
    same(`${label}, is ${one} drawn`, draws(expected, one), runThrough(drawsElement(side, ask, nodes[one]!)));
    if (depth !== null && Number.isInteger(depth) && depth > 0) same(`${label}, pins for ${one}`, expectedPins(doc, scope, depth, expansion, one), runThrough(pinsFor(side, ask, nodes[one]!)).map(toPlaces));
    if (ids.length > 0) { const id = pick(ids); same(`${label}, above ${id}`, ancestorsOf(info, id), runThrough(ancestorsIn(side, nodeOf(scope), toNodes(id))).map(toPlaces)); }
    const center = int(graph.length), next = elementsToDraw({ doc, scope, graphStyle: style, center, filter, depth, expansion });
    same(`${name}: neighbors of ${center}`, next, placed(neighborsOf(side, nodes[center]!).elements));
  }
}
