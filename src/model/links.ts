import { elementId, endpoints, isRelationship } from './document.ts';
import type { DocumentIndex } from './index.ts';
import { isNode, type Json, type JsonObject } from './json.ts';
import { REFERENCE_KEYS } from './schema-facts.generated.ts';

export const FROM = 0;
export const TO = 1;
const LINK_KEYS: readonly string[] = REFERENCE_KEYS.filter((key) => key !== 'from' && key !== 'to');
const CODE_OF_KEY = new Map(LINK_KEYS.map((key, at) => [key, 2 + at]));

export type LinkCode = number;

interface PropertyRef {
  key: string;
  id: string;
}

// The edges of the element at p are start[p] to start[p + 1] - 1, the relationship ends first and then the property references.
interface Edges {
  readonly start: Uint32Array;
  readonly target: Uint32Array;
  readonly code: Uint8Array;
}

// A target is the position of the first element with the id, or n + k for an id that no element has.
export interface Links extends Edges {
  // The edges into t are at incomingStart[t] to incomingStart[t + 1] - 1: relationship ends, then property references, each in document order.
  readonly incomingStart: Uint32Array;
  readonly incoming: Uint32Array;
  readonly incomingCode: Uint8Array;
}

// unknown[k] is the id of the target n + k.
export interface NamedLinks extends Links {
  readonly unknown: readonly string[];
  readonly unknownAt: ReadonlyMap<string, number>;
}

export function buildLinks(graph: readonly JsonObject[], byId: ReadonlyMap<string, readonly number[]>): NamedLinks {
  const unknown: string[] = [];
  const unknownAt = new Map<string, number>();
  const edges = edgesOf(graph, (id) => {
    let at = byId.get(id)?.[0] ?? unknownAt.get(id);
    if (at === undefined) {
      at = graph.length + unknown.length;
      unknownAt.set(id, at);
      unknown.push(id);
    }
    return at;
  });
  return { ...withIncoming(edges, graph.length + unknown.length), unknown, unknownAt };
}

// resolve gives each id its target, a different one for each id.
function edgesOf(elements: readonly JsonObject[], resolve: (id: string) => number): Edges {
  const start = new Uint32Array(elements.length + 1);
  const target: number[] = [];
  const code: number[] = [];
  const add = (at: number, linkCode: LinkCode): void => {
    target.push(at);
    code.push(linkCode);
  };
  // shortcut: a Set holds 16,777,216 marks, so an element that names more distinct ids does not open. Real ids are too long for that.
  const seen = new Set<number>();
  elements.forEach((obj, position) => {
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
  return { start, target: Uint32Array.from(target), code: Uint8Array.from(code) };
}

function withIncoming({ start, target, code }: Edges, targets: number): Links {
  const incomingStart = new Uint32Array(targets + 2);
  for (const at of target) incomingStart[at + 1]!++;
  for (let at = 1; at < incomingStart.length; at++) incomingStart[at]! += incomingStart[at - 1]!;
  const next = incomingStart.slice();
  const incoming = new Uint32Array(target.length);
  const incomingCode = new Uint8Array(target.length);
  for (const ends of [true, false]) {
    for (let source = 0; source < start.length - 1; source++) {
      for (let edge = start[source]!; edge < start[source + 1]!; edge++) {
        if (code[edge]! <= TO !== ends) continue;
        const at = next[target[edge]!]!++;
        incoming[at] = source;
        incomingCode[at] = code[edge]!;
      }
    }
  }
  return { start, target, code, incomingStart, incoming, incomingCode };
}

export function edgesFrom(links: Links, position: number): { start: number; end: number } {
  return { start: links.start[position]!, end: links.start[position + 1]! };
}

// The last target, which no edge enters, stands for an id that nothing names.
function targetOf({ first, links }: Pick<DocumentIndex, 'first' | 'links'>, id: string): number {
  return first(id) ?? links.unknownAt.get(id) ?? links.incomingStart.length - 2;
}

// incoming is in document order, so the edges of a relationship that names id several times are next to each other.
export function relationshipsOf(source: Pick<DocumentIndex, 'first' | 'links'>, id: string): number[] {
  const { links } = source;
  const target = targetOf(source, id);
  const found: number[] = [];
  for (let at = links.incomingStart[target]!; at < links.incomingStart[target + 1]! && links.incomingCode[at]! <= TO; at++) {
    if (found.at(-1) !== links.incoming[at]) found.push(links.incoming[at]!);
  }
  return found;
}

// The property references to id, one for each element and key, in document order and then in the order of propertyRefs.
// A visit and not a list, because every element of a document may refer to one id.
export function eachReferrer(source: Pick<DocumentIndex, 'first' | 'links'>, id: string, visit: (at: number, key: string) => void): void {
  const { links } = source;
  const target = targetOf(source, id);
  for (let at = links.incomingStart[target]!; at < links.incomingStart[target + 1]!; at++) {
    if (links.incomingCode[at]! > TO) visit(links.incoming[at]!, keyOf(links.incomingCode[at]!));
  }
}

export function eachEnd(links: Links, relationship: number, end: typeof FROM | typeof TO, visit: (target: number) => void): void {
  for (let edge = links.start[relationship]!; edge < links.start[relationship + 1]! && links.code[edge]! <= end; edge++) {
    if (links.code[edge] === end) visit(links.target[edge]!);
  }
}

export function idOf(links: NamedLinks, graph: readonly JsonObject[], target: number): string | undefined {
  const n = links.start.length - 1;
  return target < n ? elementId(graph[target]!) : links.unknown[target - n];
}

export function keyOf(code: LinkCode): string {
  return code === FROM ? 'from' : code === TO ? 'to' : LINK_KEYS[code - 2]!;
}

export function propertyRefs(obj: JsonObject): PropertyRef[] {
  const found: PropertyRef[] = [];
  collectObjectRefs(obj, found);
  return found;
}

function collectObjectRefs(obj: JsonObject, found: PropertyRef[]): void {
  for (const key of Object.keys(obj)) {
    if (!CODE_OF_KEY.has(key)) continue;
    const value = obj[key];
    if (value !== undefined) collectValueRefs(value, key, found);
  }
}

function collectValueRefs(value: Json, key: string, found: PropertyRef[]): void {
  if (typeof value === 'string') {
    found.push({ key, id: value });
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectValueRefs(item, key, found);
    return;
  }
  if (!isNode(value)) return;
  const id = elementId(value);
  if (id !== undefined) found.push({ key, id });
  collectObjectRefs(value, found);
}
