import { elementId } from '../../src/model/document.ts';
import type { DocumentIndex } from '../../src/model/index.ts';
import type { JsonObject } from '../../src/model/json.ts';
import { FROM, LINK_KEYS, targetOf, TO, type LinkCode, type Links, type NamedLinks } from '../../src/model/links.ts';

export function edgesFrom(links: Links, position: number): { start: number; end: number } {
  return { start: links.start[position]!, end: links.start[position + 1]! };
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
