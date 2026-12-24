import { elementId, endpoints, isRelationship } from './document.ts';
import type { JsonObject } from './json.ts';
import { propertyRefs, type DocumentIndex } from './index.ts';
import { REFERENCE_KEYS } from './schema-facts.generated.ts';

export const FROM = 0;
export const TO = 1;
const LINK_KEYS: readonly string[] = REFERENCE_KEYS.filter((key) => key !== 'from' && key !== 'to');
const CODE_OF_KEY = new Map(LINK_KEYS.map((key, at) => [key, 2 + at]));

export type LinkCode = number;

export interface Referrer {
  index: number;
  key: string;
}

// The edges of p are start[p] to start[p + 1] - 1. target names the first carrier of a duplicate spdxId, so a consumer
// expands it to every carrier through byId. An id that no element carries is n + k, with unknown[k] its id.
// The edges into t are into[intoStart[t]] to into[intoStart[t + 1] - 1], for the n positions and then the unknown ids:
// the relationship ends first and then the property references, each in ascending edge order, which is document order.
// So a self-relationship is an edge into itself, and a relationship that names t in several slots has several edges into t.
export interface Links {
  readonly start: Uint32Array;
  readonly target: Uint32Array;
  readonly code: Uint8Array;
  readonly unknown: readonly string[];
  readonly unknownAt: ReadonlyMap<string, number>;
  readonly intoStart: Uint32Array;
  readonly into: Uint32Array;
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
  const unknownAt = new Map<string, number>();
  const add = (id: string, linkCode: LinkCode): void => {
    let at = byId.get(id)?.[0] ?? unknownAt.get(id);
    if (at === undefined) {
      at = n + unknown.length;
      unknownAt.set(id, at);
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
  const intoStart = new Uint32Array(n + unknown.length + 1);
  for (const at of target) intoStart[at + 1]!++;
  for (let at = 1; at < intoStart.length; at++) intoStart[at]! += intoStart[at - 1]!;
  const next = intoStart.slice();
  const into = new Uint32Array(target.length);
  for (const ends of [true, false]) {
    target.forEach((at, edge) => {
      if (code[edge]! <= TO === ends) into[next[at]!++] = edge;
    });
  }
  return { start, target: Uint32Array.from(target), code: Uint8Array.from(code), unknown, unknownAt, intoStart, into };
}

export function edgesFrom(links: Links, position: number): { start: number; end: number } {
  return { start: links.start[position]!, end: links.start[position + 1]! };
}

export function edgesTo(links: Links, position: number): Uint32Array {
  return links.into.subarray(links.intoStart[position], links.intoStart[position + 1]);
}

const NO_EDGES = new Uint32Array(0);

function edgesToId(index: DocumentIndex, links: Links, id: string): Uint32Array {
  const position = index.first(id) ?? links.unknownAt.get(id);
  return position === undefined ? NO_EDGES : edgesTo(links, position);
}

// The relationships that name id at an end, each once, in document order. An id that several elements carry is one target.
export function relationshipsOf(index: DocumentIndex, id: string): number[] {
  const links = linksOf(index);
  const found: number[] = [];
  for (const edge of edgesToId(index, links, id)) {
    if (links.code[edge]! > TO) break;
    const source = sourceOf(links, edge);
    if (found.at(-1) !== source) found.push(source);
  }
  return found;
}

// The property references to id, one for each element and key, in document order and then in the order of propertyRefs.
export function referrersOf(index: DocumentIndex, id: string): Referrer[] {
  const links = linksOf(index);
  const found: Referrer[] = [];
  for (const edge of edgesToId(index, links, id)) {
    const code = links.code[edge]!;
    if (code > TO) found.push({ index: sourceOf(links, edge), key: keyOf(code) });
  }
  return found;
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
