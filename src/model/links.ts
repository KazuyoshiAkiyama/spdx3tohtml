import { elementId, endpoints, isRelationship } from './document.ts';
import type { JsonObject } from './json.ts';
import { propertyRefs, type DocumentIndex } from './index.ts';
import { REFERENCE_KEYS } from './schema-facts.generated.ts';

export const FROM = 0;
export const TO = 1;
const LINK_KEYS: readonly string[] = REFERENCE_KEYS.filter((key) => key !== 'from' && key !== 'to');
const CODE_OF_KEY = new Map(LINK_KEYS.map((key, at) => [key, 2 + at]));

export type LinkCode = number;

// The edges of p are start[p] to start[p + 1] - 1. target names the first carrier of a duplicate spdxId, so a consumer
// expands it to every carrier through byId. An id that no element carries is n + k, with unknown[k] its id.
export interface Links {
  readonly start: Uint32Array;
  readonly target: Uint32Array;
  readonly code: Uint8Array;
  readonly unknown: readonly string[];
}

const built = new WeakMap<DocumentIndex, Links>();

export function linksOf(index: DocumentIndex): Links {
  const known = built.get(index);
  if (known) return known;
  const links = buildLinks(index.graph, index.byId);
  built.set(index, links);
  return links;
}

export function buildLinks(graph: readonly JsonObject[], byId: ReadonlyMap<string, readonly number[]>): Links {
  const n = graph.length;
  const start = new Uint32Array(n + 1);
  const target: number[] = [];
  const code: number[] = [];
  const unknown: string[] = [];
  const pseudo = new Map<string, number>();
  const add = (id: string, linkCode: LinkCode): void => {
    let at = byId.get(id)?.[0] ?? pseudo.get(id);
    if (at === undefined) {
      at = n + unknown.length;
      pseudo.set(id, at);
      unknown.push(id);
    }
    target.push(at);
    code.push(linkCode);
  };
  graph.forEach((obj, position) => {
    if (isRelationship(obj)) {
      const ends = endpoints(obj);
      for (const id of ends.from) add(id, FROM);
      for (const id of ends.to) add(id, TO);
    }
    const seen = new Set<string>();
    for (const ref of propertyRefs(obj)) {
      const mark = `${ref.key}\0${ref.id}`;
      if (seen.has(mark)) continue;
      seen.add(mark);
      add(ref.id, CODE_OF_KEY.get(ref.key)!);
    }
    start[position + 1] = target.length;
  });
  return { start, target: Uint32Array.from(target), code: Uint8Array.from(code), unknown };
}

export function edgesFrom(links: Links, position: number): { start: number; end: number } {
  return { start: links.start[position]!, end: links.start[position + 1]! };
}

// O(edges) for each call.
export function* edgesTo(links: Links, position: number): Generator<number> {
  for (let edge = 0; edge < links.target.length; edge++) if (links.target[edge] === position) yield edge;
}

export function sourceOf(links: Links, edge: number): number {
  let low = 0;
  let high = links.start.length - 2;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (links.start[middle]! <= edge) low = middle;
    else high = middle - 1;
  }
  return low;
}

export function idOf(links: Links, graph: readonly JsonObject[], target: number): string | undefined {
  const n = links.start.length - 1;
  return target < n ? elementId(graph[target]!) : links.unknown[target - n];
}

export function keyOf(code: LinkCode): string {
  return code === FROM ? 'from' : code === TO ? 'to' : LINK_KEYS[code - 2]!;
}
