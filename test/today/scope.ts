import { askGraph, type Kernel } from '../../src/kernel/index.ts';
import { openText, runThrough } from '../../src/kernel/node.ts';
import { elementId, endpoints, graphOf, isRelationship, type SpdxDocument } from '../../src/model/document.ts';
import { documentIndex } from '../../src/model/index.ts';
import { relationshipsOf } from '../../src/model/links.ts';
import type { GraphElements } from '../../src/model/presentation.ts';
import { itemsOf, tableIndexOf } from './table-index.ts';

type Below = (scope: number) => readonly number[];
const belowIn = new WeakMap<SpdxDocument, Below>();

// What is below an element in the package tree comes from the kernel, and test/kernel-graph.test.ts compares it with the tree. `nodes` are the numbers of the elements in the kernel.
export function takeBelowFrom(doc: SpdxDocument, side: Kernel, nodes: readonly number[]): Below {
  const graph = graphOf(doc), places = new Map(nodes.map((node, at) => [node, at])), known = new Map<number, number[]>();
  const below = (scope: number): readonly number[] => {
    const found = known.get(scope) ?? runThrough(askGraph(side, { style: 'full', scope: nodes[scope]! })).elements.nodes.flatMap(({ data: { index } }) => {
      const at = places.get(index);
      return at === undefined || isRelationship(graph[at]!) ? [] : [at];
    });
    known.set(scope, found);
    return found;
  };
  belowIn.set(doc, below);
  return below;
}
const ownBelow = (doc: SpdxDocument): Below => takeBelowFrom(doc, openText(JSON.stringify(doc.root)), graphOf(doc).map((_, at) => at));

export function scopeMembers(doc: SpdxDocument, scope: number): ReadonlySet<number> {
  const index = documentIndex(doc);
  const members = new Set<number>([scope, ...itemsOf(tableIndexOf(doc).contents, scope), ...(belowIn.get(doc) ?? ownBelow(doc))(scope)]);
  const obj = index.graph[scope];
  const id = obj ? elementId(obj) : undefined;
  if (id === undefined) return members;
  for (const at of relationshipsOf(index, id)) {
    const relationship = index.graph[at];
    if (!relationship) continue;
    const ends = endpoints(relationship);
    const across = [...(ends.from.includes(id) ? ends.to : []), ...(ends.to.includes(id) ? ends.from : [])];
    for (const end of across) {
      const found = index.byId.get(end)?.[0];
      if (found !== undefined) members.add(found);
    }
  }
  return members;
}

export function scopeElements(doc: SpdxDocument, elements: GraphElements, scope: number): GraphElements {
  const index = documentIndex(doc);
  const members = scopeMembers(doc, scope);
  const inScope = (ids: readonly string[], every: boolean): boolean => {
    const held = ids.map((id) => {
      const at = index.byId.get(id)?.[0];
      return at !== undefined && members.has(at);
    });
    return held.length > 0 && (every ? held.every(Boolean) : held.some(Boolean));
  };
  const relationships = new Set<number>();
  for (const at of index.relationships) {
    const obj = index.graph[at];
    if (!obj) continue;
    const ends = endpoints(obj);
    if (inScope(ends.from, true) && inScope(ends.to, false)) relationships.add(at);
  }
  const kept = new Set<string>();
  for (const node of elements.nodes) {
    const at = node.data.index;
    if (at >= 0 && (members.has(at) || relationships.has(at))) kept.add(node.data.id);
  }
  const outside = new Set(elements.nodes.filter((node) => node.data.index < 0).map((node) => node.data.id));
  const inside = new Set(kept);
  for (const edge of elements.edges) {
    const { source, target } = edge.data;
    if (inside.has(source) && outside.has(target)) kept.add(target);
    if (inside.has(target) && outside.has(source)) kept.add(source);
  }
  const nodes = elements.nodes.flatMap((node) => {
    if (!kept.has(node.data.id)) return [];
    const order = node.data.index === scope ? 0 : node.data.order === 0 ? node.data.index + 1 : node.data.order;
    return [order === node.data.order ? node : { data: { ...node.data, order } }];
  });
  const edges = elements.edges.filter((edge) => kept.has(edge.data.source) && kept.has(edge.data.target));
  return { nodes, edges };
}
