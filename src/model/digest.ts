import { primaryType } from './classify.ts';
import { elementId, endpoints, isRelationship } from './document.ts';
import { propertyRefs } from './index.ts';
import type { JsonObject } from './json.ts';
import { REFERENCE_KEYS } from './schema-facts.generated.ts';
import { TAB_IDS, tabFor } from './tabs.ts';

// The type codes are local to the part.
export interface PartDigest {
  tab: Uint8Array;
  type: Uint16Array;
  typeNames: string[];
  idHash: Uint32Array;
  linkCount: Uint32Array;
  linkKey: Uint8Array;
  linkHash: Uint32Array;
}

export const LINK_KEYS: readonly string[] = REFERENCE_KEYS;
const LINK_KEY = new Map(LINK_KEYS.map((key, at) => [key, at]));
export const FROM = LINK_KEY.get('from') ?? 0;
export const TO = LINK_KEY.get('to') ?? 0;

// No hash has this low word, so it marks an element without an id.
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

// Code 0 is '', and names past limit share it.
export function coder(limit: number): { names: string[]; code(name: string): number } {
  const names = [''];
  const known = new Map([['', 0]]);
  return {
    names,
    code(name) {
      let code = known.get(name);
      if (code === undefined) {
        if (names.length >= limit) return 0;
        code = names.push(name) - 1;
        known.set(name, code);
      }
      return code;
    },
  };
}

export const TYPE_CODES = 0x10000;

export function linksOf(obj: JsonObject): { key: number; id: string }[] {
  const links: { key: number; id: string }[] = [];
  if (isRelationship(obj)) {
    const ends = endpoints(obj);
    for (const id of ends.from) links.push({ key: FROM, id });
    for (const id of ends.to) links.push({ key: TO, id });
  }
  for (const ref of propertyRefs(obj)) links.push({ key: LINK_KEY.get(ref.key) ?? 0, id: ref.id });
  return links;
}

export function digestPart(elements: readonly JsonObject[]): PartDigest {
  const count = elements.length;
  const tab = new Uint8Array(count);
  const type = new Uint16Array(count);
  const idHash = new Uint32Array(count * 2);
  const linkCount = new Uint32Array(count);
  const types = coder(TYPE_CODES);
  const keys: number[] = [];
  const ids: string[] = [];
  elements.forEach((obj, at) => {
    tab[at] = TAB_IDS.indexOf(tabFor(obj, true));
    type[at] = types.code(primaryType(obj));
    const id = elementId(obj);
    if (id !== undefined) hashId(id, idHash, at * 2);
    const links = linksOf(obj);
    linkCount[at] = links.length;
    for (const link of links) {
      keys.push(link.key);
      ids.push(link.id);
    }
  });
  const linkHash = new Uint32Array(ids.length * 2);
  ids.forEach((id, at) => hashId(id, linkHash, at * 2));
  return { tab, type, typeNames: types.names, idHash, linkCount, linkKey: Uint8Array.from(keys), linkHash };
}

export const digestBuffers = (digest: PartDigest): ArrayBuffer[] =>
  [digest.tab, digest.type, digest.idHash, digest.linkCount, digest.linkKey, digest.linkHash].map((array) => array.buffer as ArrayBuffer);
