import { elementId, graphOf, isRelationship, endpoints, type SpdxDocument } from './document.ts';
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

export function objectMatches(obj: JsonObject, filter: Filter): boolean {
  if (filter.type !== '' && !typeNames(obj).includes(filter.type)) return false;
  const needle = filter.query.trim().toLowerCase();
  if (needle === '') return true;
  return containsText(obj, needle);
}

export function orderedIndexes(doc: SpdxDocument, filter: Filter, sort: Sort): number[] {
  const graph = graphOf(doc);
  const indexes = graph.flatMap((obj, index) => objectMatches(obj, filter) ? [index] : []);
  indexes.sort((left, right) => {
    const leftObj = graph[left];
    const rightObj = graph[right];
    const compared = compareCell(
      leftObj ? cellText(leftObj, sort.column) : '',
      rightObj ? cellText(rightObj, sort.column) : '',
      sort.direction,
    );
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

export function visibleGraph(doc: SpdxDocument, filter: Filter): { nodes: number[]; edges: GraphEdgeRef[] } {
  const graph = graphOf(doc);
  const ids = new Map<string, number[]>();
  graph.forEach((obj, index) => {
    if (isRelationship(obj)) return;
    const id = elementId(obj);
    if (!id) return;
    const list = ids.get(id);
    if (list) list.push(index);
    else ids.set(id, [index]);
  });

  const matched = new Set(graph.flatMap((obj, index) => objectMatches(obj, filter) ? [index] : []));
  const seed = new Set<number>();
  for (const index of matched) {
    const obj = graph[index];
    if (obj && !isRelationship(obj)) seed.add(index);
  }

  const edges: GraphEdgeRef[] = [];
  const visible = new Set(seed);
  graph.forEach((obj, index) => {
    if (!isRelationship(obj)) return;
    const ends = endpoints(obj);
    const sources = ends.from.flatMap((id) => ids.get(id) ?? []);
    const targets = ends.to.flatMap((id) => ids.get(id) ?? []);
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
  });

  return { nodes: [...visible].sort((a, b) => a - b), edges };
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
  const compared = left.localeCompare(right, 'en', { sensitivity: 'base', numeric: true });
  return direction === 'asc' ? compared : -compared;
}
