import { primaryType } from './classify.ts';
import { elementId, endpoints, isRelationship } from './document.ts';
import type { JsonObject } from './json.ts';
import { edgesOf, type Edges } from './links.ts';
import { TAB_IDS, tabFor } from './tabs.ts';

export interface PartIndex {
  tab: Uint8Array;
  type: Uint16Array;
  partTypeNames: string[];
  idHashPairs: Uint32Array;
  relationshipRows: Uint32Array;
  // A target of edges is an id that the part names: its hash is namedHashPairs[target * 2] and the word after it.
  edges: Edges;
  namedHashPairs: Uint32Array;
}

export const NO_ID = 0;

// cyrb53, keeping all 64 bits.
export function hashId(id: string, into: Uint32Array, at: number): void {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let char = 0; char < id.length; char += 1) {
    const code = id.charCodeAt(char);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const low = h1 >>> 0;
  into[at] = low === NO_ID ? NO_ID + 1 : low;
  into[at + 1] = h2 >>> 0;
}

export const OVERFLOW_CODE = 0;

export function coder(limit: number): { names: string[]; code(name: string): number } {
  const names = [''];
  const known = new Map([['', OVERFLOW_CODE]]);
  return {
    names,
    code(name) {
      let code = known.get(name);
      if (code === undefined) {
        if (names.length >= limit) return OVERFLOW_CODE;
        code = names.push(name) - 1;
        known.set(name, code);
      }
      return code;
    },
  };
}

export const TYPE_CODES = 0x10000;

export function relationshipRowsOf(obj: JsonObject): number {
  if (!isRelationship(obj)) return 0;
  const ends = endpoints(obj);
  return Math.max(1, ends.from.length) * Math.max(1, ends.to.length);
}

export function indexPart(elements: readonly JsonObject[]): PartIndex {
  const count = elements.length;
  const tab = new Uint8Array(count);
  const type = new Uint16Array(count);
  const idHashPairs = new Uint32Array(count * 2);
  const relationshipRows = new Uint32Array(count);
  const types = coder(TYPE_CODES);
  elements.forEach((obj, at) => {
    tab[at] = TAB_IDS.indexOf(tabFor(obj, true));
    type[at] = types.code(primaryType(obj));
    const id = elementId(obj);
    if (id !== undefined) hashId(id, idHashPairs, at * 2);
    relationshipRows[at] = relationshipRowsOf(obj);
  });
  const named = new Map<string, number>();
  const edges = edgesOf(elements, (id) => {
    const known = named.get(id) ?? named.size;
    named.set(id, known);
    return known;
  });
  const namedHashPairs = new Uint32Array(named.size * 2);
  for (const [id, at] of named) hashId(id, namedHashPairs, at * 2);
  return { tab, type, partTypeNames: types.names, idHashPairs, relationshipRows, edges, namedHashPairs };
}

export const partIndexBuffers = (partIndex: PartIndex): ArrayBuffer[] =>
  [partIndex.tab, partIndex.type, partIndex.idHashPairs, partIndex.relationshipRows, partIndex.edges.start, partIndex.edges.target, partIndex.edges.code, partIndex.namedHashPairs].map((array) => array.buffer as ArrayBuffer);
