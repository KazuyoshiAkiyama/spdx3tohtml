import { isRelationship, endpoints, refIds, type SpdxDocument } from './document.ts';
import { documentIndex } from './index.ts';
import { isNode, type Json, type JsonObject } from './json.ts';

export interface Filter {
  query: string;
  type: string;
}

interface GraphEdgeRef {
  index: number;
  source: number;
  target: number;
}

export function needleOf(query: string): string {
  return query.trim().toLowerCase();
}

export function objectMatches(obj: JsonObject, filter: Filter): boolean {
  if (filter.type !== '' && !typeNames(obj).includes(filter.type)) return false;
  const needle = needleOf(filter.query);
  if (needle === '') return true;
  return containsText(obj, needle);
}

interface GraphLinkRef {
  key: string;
  source: number;
  target: number;
}

export interface VisibleGraph {
  nodes: number[];
  edges: GraphEdgeRef[];
  links: GraphLinkRef[];
}

export const HUMAN_LINK_KEYS = ['rootElement', 'subject'] as const;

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
    for (const key of HUMAN_LINK_KEYS) {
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

function typeNames(obj: JsonObject): string[] {
  const type = obj['type'];
  if (typeof type === 'string') return [type];
  if (!Array.isArray(type)) return [];
  return type.filter((item): item is string => typeof item === 'string');
}

function containsText(value: Json, needle: string): boolean {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value).toLowerCase().includes(needle);
  }
  if (Array.isArray(value)) return value.some((item) => containsText(item, needle));
  if (isNode(value)) {
    return Object.keys(value).some((key) => {
      const child = value[key];
      return child !== undefined && containsText(child, needle);
    });
  }
  return false;
}
