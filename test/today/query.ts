import { endpoints, isRelationship, refIds, type SpdxDocument } from '../../src/model/document.ts';
import { documentIndex } from '../../src/model/index.ts';
import type { JsonObject } from '../../src/model/json.ts';
import { objectMatches, type Filter } from '../../src/model/query.ts';

interface GraphEdgeRef {
  index: number;
  source: number;
  target: number;
}

interface GraphLinkRef {
  key: string;
  source: number;
  target: number;
}

interface VisibleGraph {
  nodes: number[];
  edges: GraphEdgeRef[];
  links: GraphLinkRef[];
}

export const EDGE_PROPERTY_KEYS = ['rootElement', 'subject'] as const;

export function visibleGraph(doc: SpdxDocument, filter: Filter): VisibleGraph {
  const { graph, byId, relationships } = documentIndex(doc);
  const matched = new Set<number>();
  const seed = new Set<number>();
  graph.forEach((obj, index) => {
    if (!objectMatches(obj, filter)) return;
    matched.add(index);
    if (!isRelationship(obj)) seed.add(index);
  });

  const edges: GraphEdgeRef[] = [];
  const visible = new Set(seed);
  for (const index of relationships) {
    const obj = graph[index];
    if (!obj) continue;
    const ends = endpoints(obj);
    const sources = resolveElements(graph, byId, ends.from);
    const targets = resolveElements(graph, byId, ends.to);
    const relMatches = matched.has(index);
    for (const source of sources) {
      for (const target of targets) {
        if (relMatches || seed.has(source) || seed.has(target)) {
          edges.push({ index, source, target });
          visible.add(source);
          visible.add(target);
        }
      }
    }
  }

  const links: GraphLinkRef[] = [];
  graph.forEach((obj, source) => {
    if (isRelationship(obj)) return;
    for (const key of EDGE_PROPERTY_KEYS) {
      const value = obj[key];
      if (value === undefined) continue;
      for (const target of resolveElements(graph, byId, refIds(value))) {
        if (target === source || (!seed.has(source) && !seed.has(target))) continue;
        links.push({ key, source, target });
        visible.add(source);
        visible.add(target);
      }
    }
  });

  return { nodes: [...visible].sort((a, b) => a - b), edges, links };
}

function resolveElements(
  graph: readonly JsonObject[],
  byId: ReadonlyMap<string, readonly number[]>,
  ids: readonly string[],
): number[] {
  const found = new Set<number>();
  for (const id of ids) {
    for (const index of byId.get(id) ?? []) {
      const obj = graph[index];
      if (obj && !isRelationship(obj)) found.add(index);
    }
  }
  return [...found];
}
