import { gzipped } from '../parts/index.ts';
import { primaryType } from './classify.ts';
import { elementId, endpoints, isRelationship } from './document.ts';
import { propertyRefs } from './index.ts';
import type { JsonObject } from './json.ts';
import { REFERENCE_KEYS } from './schema-facts.generated.ts';
import { displayName, TAB_IDS, tabFor } from './tables.ts';

// The codes of type and kind are local to the part. Every element has 2 words of idHash, and every link 2 words of linkHash.
export interface PartDigest {
  tab: Uint8Array;
  type: Uint16Array;
  typeNames: string[];
  kind: Uint8Array;
  kindNames: string[];
  idHash: Uint32Array;
  linkCount: Uint32Array;
  linkKey: Uint8Array;
  linkHash: Uint32Array;
  labels: Uint8Array<ArrayBuffer>;
}

export const LINK_KEYS: readonly string[] = REFERENCE_KEYS;
const LINK_KEY = new Map(LINK_KEYS.map((key, at) => [key, at]));

// cyrb53 without its last truncation: two 32-bit halves that mix into each other.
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
  // 0 in both words means no id.
  into[at] = h1 >>> 0 || 1;
  into[at + 1] = h2 >>> 0;
}

// Names past the size of their array share code 0, the empty name. The catalogue knows far fewer types, so such a type counts as Other either way.
export function coder(names: string[], limit: number): (name: string) => number {
  const known = new Map(names.map((name, code) => [name, code]));
  return (name) => {
    let code = known.get(name);
    if (code === undefined) {
      if (names.length >= limit) return 0;
      code = names.push(name) - 1;
      known.set(name, code);
    }
    return code;
  };
}

export const TYPE_CODES = 0x10000;
export const KIND_CODES = 0x100;

export function linksOf(obj: JsonObject): { key: number; id: string }[] {
  const links: { key: number; id: string }[] = [];
  if (isRelationship(obj)) {
    const ends = endpoints(obj);
    for (const id of ends.from) links.push({ key: LINK_KEY.get('from') ?? 0, id });
    for (const id of ends.to) links.push({ key: LINK_KEY.get('to') ?? 0, id });
  }
  for (const ref of propertyRefs(obj)) links.push({ key: LINK_KEY.get(ref.key) ?? 0, id: ref.id });
  return links;
}

export async function digestPart(elements: readonly JsonObject[]): Promise<PartDigest> {
  const count = elements.length;
  const digest: Omit<PartDigest, 'linkKey' | 'linkHash' | 'labels'> = {
    tab: new Uint8Array(count),
    type: new Uint16Array(count),
    typeNames: [''],
    kind: new Uint8Array(count),
    kindNames: [''],
    idHash: new Uint32Array(count * 2),
    linkCount: new Uint32Array(count),
  };
  const typeCode = coder(digest.typeNames, TYPE_CODES);
  const kindCode = coder(digest.kindNames, KIND_CODES);
  const keys: number[] = [];
  const ids: string[] = [];
  const labels: string[] = [];
  elements.forEach((obj, at) => {
    digest.tab[at] = TAB_IDS.indexOf(tabFor(obj, true));
    digest.type[at] = typeCode(primaryType(obj));
    const kind = obj['relationshipType'];
    if (isRelationship(obj) && typeof kind === 'string') digest.kind[at] = kindCode(kind);
    const id = elementId(obj);
    if (id !== undefined) hashId(id, digest.idHash, at * 2);
    const links = linksOf(obj);
    digest.linkCount[at] = links.length;
    for (const link of links) {
      keys.push(link.key);
      ids.push(link.id);
    }
    labels.push(displayName(obj));
  });
  const linkHash = new Uint32Array(ids.length * 2);
  ids.forEach((id, at) => hashId(id, linkHash, at * 2));
  return { ...digest, linkKey: Uint8Array.from(keys), linkHash, labels: await gzipped(new TextEncoder().encode(JSON.stringify(labels))) };
}

export const digestBuffers = (digest: PartDigest): ArrayBuffer[] =>
  [digest.tab, digest.type, digest.kind, digest.idHash, digest.linkCount, digest.linkKey, digest.linkHash, digest.labels].map((array) => array.buffer as ArrayBuffer);
