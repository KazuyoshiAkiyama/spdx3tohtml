import { isKindOf, primaryType } from './classify.ts';
import { elementId, endpoints, graphOf, isRelationship, type SpdxDocument } from './document.ts';
import { isJsonObject, isNode, type Json, type JsonObject } from './json.ts';
import { REFERENCE_KEYS } from './schema-facts.generated.ts';

export interface PropertyRef {
  key: string;
  id: string;
}

interface Referrer {
  index: number;
  key: string;
}

export interface NodeLookup {
  at(position: number): JsonObject | undefined;
  first(id: string): number | undefined;
}

export function firstNode(lookup: NodeLookup, id: string): JsonObject | undefined {
  const position = lookup.first(id);
  return position === undefined ? undefined : lookup.at(position);
}

export interface DocumentIndex extends NodeLookup {
  graph: JsonObject[];
  byId: ReadonlyMap<string, readonly number[]>;
  relationships: readonly number[];
  relationshipsById: ReadonlyMap<string, readonly number[]>;
  referrersById: ReadonlyMap<string, readonly Referrer[]>;
  valuesByKey: ReadonlyMap<string, ReadonlyMap<string, number>>;
  inlineObjects: number;
}

const ENDPOINT_KEYS = new Set(['from', 'to']);
const PROPERTY_REFERENCE_KEYS = new Set(REFERENCE_KEYS.filter((key) => !ENDPOINT_KEYS.has(key)));
const indexes = new WeakMap<JsonObject, DocumentIndex>();

export function documentIndex(doc: SpdxDocument): DocumentIndex {
  const known = indexes.get(doc.root);
  if (known) return known;
  const built = buildIndex(graphOf(doc));
  indexes.set(doc.root, built);
  return built;
}

export function propertyRefs(obj: JsonObject): PropertyRef[] {
  const found: PropertyRef[] = [];
  collectObjectRefs(obj, found);
  return found;
}

export function firstById(index: DocumentIndex, id: string): JsonObject | undefined {
  const position = index.byId.get(id)?.[0];
  return position === undefined ? undefined : index.graph[position];
}

export function verificationCodeFiles(index: DocumentIndex, packageId: string): JsonObject[] {
  const seen = new Set<string>();
  const files: JsonObject[] = [];
  const holders = [packageId];
  for (let next = 0; next < holders.length; next += 1) {
    const holder = holders[next] ?? '';
    for (const at of index.relationshipsById.get(holder) ?? []) {
      const relationship = index.graph[at];
      if (relationship?.['relationshipType'] !== 'contains' || !endpoints(relationship).from.includes(holder)) continue;
      for (const id of endpoints(relationship).to) {
        const target = firstById(index, id);
        if (seen.has(id) || !target || !isKindOf(primaryType(target), 'software_File')) continue;
        seen.add(id);
        if (target['software_fileKind'] === 'directory') holders.push(id);
        else files.push(target);
      }
    }
  }
  return files;
}

// JSON-LD writes a reference as a string or as an object that holds only `@id`.
export function referenceOf(value: Json): string | undefined {
  if (typeof value === 'string') return value;
  return isNode(value) && Object.keys(value).length === 1 && typeof value['@id'] === 'string' ? value['@id'] : undefined;
}

// A blank node has no identity outside its document, and a class such as ExternalIdentifier is a value of its element, also when it has an id.
export function valueNode(lookup: NodeLookup, id: string): JsonObject | undefined {
  const node = firstNode(lookup, id);
  return node && (id.startsWith('_:') || !isKindOf(primaryType(node), 'Element')) ? node : undefined;
}

export function inlineOrReferencedNodes(lookup: NodeLookup, value: Json | undefined): JsonObject[] {
  return (Array.isArray(value) ? value : value === undefined ? [] : [value]).flatMap((item) => {
    const id = referenceOf(item);
    const node = id === undefined ? item : valueNode(lookup, id);
    return isNode(node) ? [node] : [];
  });
}

// Some tools, such as sbom-tool, write the non-SPDX type purl for a package URL.
export const PACKAGE_URL_TYPES: readonly string[] = ['packageUrl', 'purl'];

export function identifiersOf(lookup: NodeLookup, value: Json | undefined, types: readonly string[]): string[] {
  return inlineOrReferencedNodes(lookup, value).flatMap(({ externalIdentifierType: type, identifier }) => (typeof type === 'string' && types.includes(type) && typeof identifier === 'string' && identifier !== '' ? [identifier] : []));
}

function buildIndex(graph: JsonObject[]): DocumentIndex {
  const byId = new Map<string, number[]>();
  const relationships: number[] = [];
  const relationshipsById = new Map<string, number[]>();
  const referrersById = new Map<string, Referrer[]>();
  const valuesByKey = new Map<string, Map<string, number>>();
  let inlineObjects = 0;
  graph.forEach((obj, index) => {
    countValues(obj, valuesByKey);
    const id = elementId(obj);
    if (id !== undefined) push(byId, id, index);
    if (isRelationship(obj)) {
      relationships.push(index);
      const ends = endpoints(obj);
      for (const end of new Set([...ends.from, ...ends.to])) push(relationshipsById, end, index);
    }
    const seen = new Set<string>();
    for (const ref of propertyRefs(obj)) {
      const mark = `${ref.key}\0${ref.id}`;
      if (seen.has(mark)) continue;
      seen.add(mark);
      push(referrersById, ref.id, { index, key: ref.key });
    }
    inlineObjects += countInline(obj, true);
  });
  return { graph, byId, at: (position) => graph[position], first: (id) => byId.get(id)?.[0], relationships, relationshipsById, referrersById, valuesByKey, inlineObjects };
}

function countValues(obj: JsonObject, valuesByKey: Map<string, Map<string, number>>): void {
  for (const key of Object.keys(obj)) {
    const value = obj[key];
    const items = Array.isArray(value) ? value : [value];
    for (const item of items) {
      if (typeof item !== 'string') continue;
      let counts = valuesByKey.get(key);
      if (!counts) {
        counts = new Map();
        valuesByKey.set(key, counts);
      }
      counts.set(item, (counts.get(item) ?? 0) + 1);
    }
  }
}

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function collectObjectRefs(obj: JsonObject, found: PropertyRef[]): void {
  for (const key of Object.keys(obj)) {
    if (!PROPERTY_REFERENCE_KEYS.has(key)) continue;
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
  if (!isJsonObject(value)) return;
  const id = elementId(value);
  if (id !== undefined) found.push({ key, id });
  collectObjectRefs(value, found);
}

function countInline(value: Json, top: boolean): number {
  if (Array.isArray(value)) {
    let total = 0;
    for (const item of value) total += countInline(item, false);
    return total;
  }
  if (!isJsonObject(value)) return 0;
  let total = !top && isInlineNode(value) ? 1 : 0;
  for (const key of Object.keys(value)) {
    const child = value[key];
    if (child !== undefined && typeof child === 'object') total += countInline(child, false);
  }
  return total;
}

function isInlineNode(obj: JsonObject): boolean {
  return typeof obj['spdxId'] === 'string' || obj['type'] === 'CreationInfo';
}
