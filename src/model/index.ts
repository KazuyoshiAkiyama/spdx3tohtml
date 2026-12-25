import { isKindOf, primaryType } from './classify.ts';
import { elementId, graphOf, isRelationship, type SpdxDocument } from './document.ts';
import { isNode, type Json, type JsonObject } from './json.ts';
import { buildLinks, type Links, type NamedLinks } from './links.ts';

export interface NodeLookup {
  at(position: number): JsonObject | undefined;
  first(id: string): number | undefined;
}

export function firstNode(lookup: NodeLookup, id: string): JsonObject | undefined {
  const position = lookup.first(id);
  return position === undefined ? undefined : lookup.at(position);
}

// What a view of one element reads. unknownAt is absent where the strings of the ids are not in memory (see ElementColumns.links), and
// the links of an id that no element has then read as none: ask only for the id of an element.
export interface ElementSource extends NodeLookup {
  readonly links: Links & Partial<Pick<NamedLinks, 'unknownAt'>>;
}

// links is null for a document whose links did not fit in memory (see ElementColumns.links).
export type StoredSource = NodeLookup & { readonly links: ElementSource['links'] | null };

export const hasLinks = (source: StoredSource): source is ElementSource => source.links !== null;

export interface DocumentIndex extends ElementSource {
  readonly links: NamedLinks;
  graph: JsonObject[];
  byId: ReadonlyMap<string, readonly number[]>;
  relationships: readonly number[];
  inlineObjects: number;
}

const indexes = new WeakMap<JsonObject, DocumentIndex>();

export function documentIndex(doc: SpdxDocument): DocumentIndex {
  const known = indexes.get(doc.root);
  if (known) return known;
  const built = buildIndex(graphOf(doc));
  indexes.set(doc.root, built);
  return built;
}

export function firstById(index: DocumentIndex, id: string): JsonObject | undefined {
  const position = index.byId.get(id)?.[0];
  return position === undefined ? undefined : index.graph[position];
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
  let inlineObjects = 0;
  graph.forEach((obj, index) => {
    const id = elementId(obj);
    if (id !== undefined) push(byId, id, index);
    if (isRelationship(obj)) relationships.push(index);
    inlineObjects += countInline(obj, true);
  });
  let links: NamedLinks | undefined;
  return {
    graph,
    byId,
    at: (position) => graph[position],
    first: (id) => byId.get(id)?.[0],
    get links() {
      return (links ??= buildLinks(graph, byId));
    },
    relationships,
    inlineObjects,
  };
}

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function countInline(value: Json, top: boolean): number {
  if (Array.isArray(value)) {
    let total = 0;
    for (const item of value) total += countInline(item, false);
    return total;
  }
  if (!isNode(value)) return 0;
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
