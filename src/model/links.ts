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
// The edges into t are intoStart[t] to intoStart[t + 1] - 1 of into, which holds the source of each, and of intoCode, which
// holds its code. t is one of the n positions, then an unknown id, then one last target that no edge enters, for an id that
// nothing names. The relationship ends come first and then the property references, each in edge order, which is document order.
// So a self-relationship is an edge into itself, and a relationship that names t in several slots has several edges into t.
export interface Links {
  readonly start: Uint32Array;
  readonly target: Uint32Array;
  readonly code: Uint8Array;
  readonly unknown: readonly string[];
  readonly unknownAt: ReadonlyMap<string, number>;
  readonly intoStart: Uint32Array;
  readonly into: Uint32Array;
  readonly intoCode: Uint8Array;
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
  const resolve = (id: string): number => {
    let at = byId.get(id)?.[0] ?? unknownAt.get(id);
    if (at === undefined) {
      at = n + unknown.length;
      unknownAt.set(id, at);
      unknown.push(id);
    }
    return at;
  };
  const add = (at: number, linkCode: LinkCode): void => {
    target.push(at);
    code.push(linkCode);
  };
  const seen = new Set<number>();
  graph.forEach((obj, position) => {
    if (isRelationship(obj)) {
      const ends = endpoints(obj);
      for (const id of ends.from) add(resolve(id), FROM);
      for (const id of ends.to) add(resolve(id), TO);
    }
    seen.clear();
    for (const ref of propertyRefs(obj)) {
      const at = resolve(ref.id);
      const linkCode = CODE_OF_KEY.get(ref.key)!;
      // One reference for each key and id of an element: a code is a byte, so this number is one target and one code.
      const mark = at * 256 + linkCode;
      if (seen.has(mark)) continue;
      seen.add(mark);
      add(at, linkCode);
    }
    start[position + 1] = target.length;
  });
  const intoStart = new Uint32Array(n + unknown.length + 2);
  for (const at of target) intoStart[at + 1]!++;
  for (let at = 1; at < intoStart.length; at++) intoStart[at]! += intoStart[at - 1]!;
  const next = intoStart.slice();
  const into = new Uint32Array(target.length);
  const intoCode = new Uint8Array(target.length);
  for (const ends of [true, false]) {
    for (let source = 0; source < n; source++) {
      for (let edge = start[source]!; edge < start[source + 1]!; edge++) {
        if (code[edge]! <= TO !== ends) continue;
        const at = next[target[edge]!]!++;
        into[at] = source;
        intoCode[at] = code[edge]!;
      }
    }
  }
  return { start, target: Uint32Array.from(target), code: Uint8Array.from(code), unknown, unknownAt, intoStart, into, intoCode };
}

export function edgesFrom(links: Links, position: number): { start: number; end: number } {
  return { start: links.start[position]!, end: links.start[position + 1]! };
}

// The target that stands for id: its first carrier, its unknown id, or the last one, which no edge enters.
function targetOf(index: DocumentIndex, links: Links, id: string): number {
  return index.first(id) ?? links.unknownAt.get(id) ?? links.intoStart.length - 2;
}

// The relationships that name id at an end, each once, in document order. An id that several elements carry is one target.
export function relationshipsOf(index: DocumentIndex, id: string): number[] {
  const links = linksOf(index);
  const target = targetOf(index, links, id);
  const found: number[] = [];
  for (let at = links.intoStart[target]!; at < links.intoStart[target + 1]! && links.intoCode[at]! <= TO; at++) {
    if (found.at(-1) !== links.into[at]) found.push(links.into[at]!);
  }
  return found;
}

// The property references to id, one for each element and key, in document order and then in the order of propertyRefs.
// A visit and not a list, because every element of a document may refer to one id.
export function eachReferrer(index: DocumentIndex, id: string, visit: (source: number, key: string) => void): void {
  const links = linksOf(index);
  const target = targetOf(index, links, id);
  for (let at = links.intoStart[target]!; at < links.intoStart[target + 1]!; at++) {
    if (links.intoCode[at]! > TO) visit(links.into[at]!, keyOf(links.intoCode[at]!));
  }
}

export function eachEnd(links: Links, relationship: number, end: typeof FROM | typeof TO, visit: (target: number) => void): void {
  for (let edge = links.start[relationship]!; edge < links.start[relationship + 1]! && links.code[edge]! <= end; edge++) {
    if (links.code[edge] === end) visit(links.target[edge]!);
  }
}

export function idOf(links: Links, graph: readonly JsonObject[], target: number): string | undefined {
  const n = links.start.length - 1;
  return target < n ? elementId(graph[target]!) : links.unknown[target - n];
}

export function keyOf(code: LinkCode): string {
  return code === FROM ? 'from' : code === TO ? 'to' : LINK_KEYS[code - 2]!;
}
