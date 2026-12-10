import { elementId, endpoints, type SpdxDocument } from './document.ts';
import { documentIndex } from './index.ts';
import type { GraphElements } from './presentation.ts';
import { tableFacts } from './tables.ts';

// The elements that the graph of a scope draws. The scope is a package, a
// file, or a license, and the comments call it the package: the package, its own
// contents, every package reached from it along dependsOn at any distance,
// and every element one relationship away from it in either direction.
export function scopeMembers(doc: SpdxDocument, scope: number): ReadonlySet<number> {
  const index = documentIndex(doc);
  const facts = tableFacts(doc);
  const members = new Set<number>([scope, ...(facts.contents.get(scope) ?? [])]);
  const queue = [scope];
  const walked = new Set<number>();
  while (queue.length > 0) {
    const at = queue.shift();
    if (at === undefined || walked.has(at)) continue;
    walked.add(at);
    members.add(at);
    queue.push(...(facts.dependencies.get(at) ?? []));
  }
  const obj = index.graph[scope];
  const id = obj ? elementId(obj) : undefined;
  if (id === undefined) return members;
  for (const at of index.relationshipsById.get(id) ?? []) {
    const relationship = index.graph[at];
    if (!relationship) continue;
    // The other side of the relationship. The ends that stand beside the
    // package, such as the other files of one contains, are not neighbors.
    const ends = endpoints(relationship);
    const across = [...(ends.from.includes(id) ? ends.to : []), ...(ends.to.includes(id) ? ends.from : [])];
    for (const end of across) {
      const found = index.byId.get(end)?.[0];
      if (found !== undefined) members.add(found);
    }
  }
  return members;
}

// Reduces graph elements to a package scope and makes the package the root
// at depth 0, in the place of the SpdxDocument. The pure graph view draws a
// relationship as a node, so a relationship element stays when its from and
// at least one of its to are in the scope. A node that stands for no object
// of the document stays when an edge joins it to a node that stays.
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
