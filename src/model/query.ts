import { elementId, graphOf, isRelationship, endpoints, refIds, type SpdxDocument } from './document.ts';
import { documentIndex } from './index.ts';
import { isJsonObject, type Json, type JsonObject } from './json.ts';

export interface Filter {
  query: string;
  type: string;
}

export type SortColumn = 'type' | 'id' | 'name' | 'relationshipType';

export interface Sort {
  column: SortColumn;
  direction: 'asc' | 'desc';
}

export interface GraphEdgeRef {
  index: number;
  source: number;
  target: number;
}

const CELL_ORDER = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

export function objectMatches(obj: JsonObject, filter: Filter): boolean {
  if (filter.type !== '' && !typeNames(obj).includes(filter.type)) return false;
  const needle = filter.query.trim().toLowerCase();
  if (needle === '') return true;
  return containsText(obj, needle);
}

export function orderedIndexes(doc: SpdxDocument, filter: Filter, sort: Sort): number[] {
  const graph = graphOf(doc);
  const indexes = graph.flatMap((obj, index) => objectMatches(obj, filter) ? [index] : []);
  const cells = new Map<number, string>();
  for (const index of indexes) {
    const obj = graph[index];
    cells.set(index, obj ? cellText(obj, sort.column) : '');
  }
  indexes.sort((left, right) => {
    const compared = compareCell(cells.get(left) ?? '', cells.get(right) ?? '', sort.direction);
    if (compared !== 0) return compared;
    return left - right;
  });
  return indexes;
}

export function cellText(obj: JsonObject, column: SortColumn): string {
  switch (column) {
    case 'type':
      return typeNames(obj).join(', ');
    case 'id':
      return elementId(obj) ?? '';
    case 'name':
      return typeof obj['name'] === 'string' ? obj['name'] : '';
    case 'relationshipType':
      return typeof obj['relationshipType'] === 'string' ? obj['relationshipType'] : '';
    default: {
      const exhaustive: never = column;
      return exhaustive;
    }
  }
}

export interface GraphLinkRef {
  key: string;
  source: number;
  target: number;
}

export interface VisibleGraph {
  nodes: number[];
  edges: GraphEdgeRef[];
  links: GraphLinkRef[];
}

const HUMAN_LINK_KEYS = ['rootElement', 'subject'] as const;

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
  if (isJsonObject(value)) {
    return Object.keys(value).some((key) => {
      const child = value[key];
      return child !== undefined && containsText(child, needle);
    });
  }
  return false;
}

function compareCell(left: string, right: string, direction: 'asc' | 'desc'): number {
  if (left === '' && right === '') return 0;
  if (left === '') return 1;
  if (right === '') return -1;
  const compared = CELL_ORDER.compare(left, right);
  return direction === 'asc' ? compared : -compared;
}
