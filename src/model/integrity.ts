import { TODO_IRI } from './catalog.ts';
import { classAssignment, isKindOf, primaryType, type ProfileId } from './classify.ts';
import { elementId, graphOf, withGraph, type SpdxDocument } from './document.ts';
import { documentIndex } from './index.ts';
import { bareObject, isNode, type Json, type JsonObject } from './json.ts';
import { CLASS_PROPERTIES, REFERENCE_KEYS } from './schema-facts.generated.ts';

export const MEMBER_KEYS: ReadonlySet<string> = new Set(['element', 'rootElement']);

function documentAt(graph: readonly JsonObject[]): number {
  return graph.findIndex((obj) => isKindOf(primaryType(obj), 'SpdxDocument'));
}

export function withKey(obj: JsonObject, key: string, value: Json): JsonObject {
  const copy = bareObject();
  for (const existing of Object.keys(obj)) {
    const kept = existing === key ? value : obj[existing];
    if (kept !== undefined) copy[existing] = kept;
  }
  if (!Object.hasOwn(obj, key)) copy[key] = value;
  return copy;
}

export function withoutMember(value: Json | undefined, id: string): Json | undefined {
  if (Array.isArray(value)) return value.includes(id) ? value.filter((item) => item !== id) : value;
  return value === id ? [] : value;
}

export function listInDocument(doc: SpdxDocument, ids: readonly string[]): SpdxDocument {
  const graph = graphOf(doc);
  const at = documentAt(graph);
  const holder = graph[at];
  const listed = holder?.['element'];
  if (!holder || !Array.isArray(listed)) return doc;
  const own = elementId(holder);
  const added = [...new Set(ids)].filter((id) => id !== own && !listed.includes(id));
  if (added.length === 0) return doc;
  const next = graph.slice();
  next[at] = withKey(holder, 'element', [...listed, ...added]);
  return withGraph(doc, next);
}

// The class names spell the two
// licensing profiles in lower case, and the enumeration does not.
const CONFORMANCE_NAME: Record<ProfileId, string> = {
  ai: 'ai',
  build: 'build',
  core: 'core',
  dataset: 'dataset',
  expandedlicensing: 'expandedLicensing',
  extension: 'extension',
  security: 'security',
  simplelicensing: 'simpleLicensing',
  software: 'software',
};

function conformanceOf(obj: JsonObject): string | undefined {
  const profile = classAssignment(primaryType(obj))?.profile;
  return profile === undefined ? undefined : CONFORMANCE_NAME[profile];
}

export function declareProfiles(doc: SpdxDocument, objects: readonly JsonObject[]): SpdxDocument {
  const graph = graphOf(doc);
  const at = documentAt(graph);
  const holder = graph[at];
  if (!holder) return doc;
  const declared = holder['profileConformance'];
  if (declared !== undefined && !Array.isArray(declared)) return doc;
  const used = [...new Set(objects.map(conformanceOf))].filter((name): name is string => name !== undefined);
  const added = declared ? used.filter((name) => !declared.includes(name)) : used.filter((name) => name !== 'core');
  if (added.length === 0) return doc;
  const next = graph.slice();
  next[at] = withKey(holder, 'profileConformance', declared ? [...declared, ...added] : ['core', ...added]);
  return withGraph(doc, next);
}

export const ELEMENT_REFERENCE_KEYS: ReadonlySet<string> = new Set(
  CLASS_PROPERTIES.flatMap(([, facts]) => facts.filter((fact) => fact.kind === 'ref').map((fact) => fact.key)),
);

export const NODE_REFERENCE_KEYS: ReadonlySet<string> = new Set(REFERENCE_KEYS);

export function referenceIds(key: string, value: Json | undefined): string[] {
  if (!ELEMENT_REFERENCE_KEYS.has(key)) return [];
  const items = Array.isArray(value) ? value : [value];
  return items.filter((item): item is string => typeof item === 'string');
}

export function renameReferences(doc: SpdxDocument, names: ReadonlyMap<string, string>): SpdxDocument {
  const follow = (value: Json, reference: boolean): Json => {
    if (typeof value === 'string') return (reference ? names.get(value) : undefined) ?? value;
    if (Array.isArray(value)) {
      const items = value.map((item) => follow(item, reference));
      return items.some((item, at) => item !== value[at]) ? items : value;
    }
    if (!isNode(value)) return value;
    let copy: JsonObject | undefined;
    for (const key of Object.keys(value)) {
      const child = value[key];
      if (child === undefined) continue;
      const next = follow(child, NODE_REFERENCE_KEYS.has(key));
      if (next !== child) copy = withKey(copy ?? value, key, next);
    }
    return copy ?? value;
  };
  const graph = graphOf(doc);
  const next = graph.map((obj) => follow(obj, false) as JsonObject);
  return next.some((obj, at) => obj !== graph[at]) ? withGraph(doc, next) : doc;
}

const INDIVIDUAL_NAMES: ReadonlySet<string> = new Set([
  'NoAssertionElement',
  'NoneElement',
  'SpdxOrganization',
  'expandedlicensing_NoAssertionLicense',
  'expandedlicensing_NoneLicense',
]);
const SPECIFICATION_TERM = /^https?:\/\/spdx\.org\/rdf\/[^/]+\/terms\//;

export function needsNoExternalMap(id: string): boolean {
  if (id.trim() === '' || id.startsWith('_:')) return true;
  if (id === TODO_IRI || id.startsWith(`${TODO_IRI}:`)) return true;
  return INDIVIDUAL_NAMES.has(id) || SPECIFICATION_TERM.test(id);
}

function definedInside(value: Json, id: string): boolean {
  if (Array.isArray(value)) return value.some((item) => definedInside(item, id));
  if (!isNode(value)) return false;
  if (value['spdxId'] === id) return true;
  return Object.keys(value).some((key) => {
    const child = value[key];
    return child !== undefined && typeof child === 'object' && definedInside(child, id);
  });
}

export function addExternalMaps(doc: SpdxDocument, ids: readonly string[]): SpdxDocument {
  const candidates = [...new Set(ids)].filter((id) => !needsNoExternalMap(id));
  if (candidates.length === 0) return doc;
  const graph = graphOf(doc);
  const at = documentAt(graph);
  const holder = graph[at];
  if (!holder) return doc;
  const imports = holder['import'];
  if (imports !== undefined && !Array.isArray(imports)) return doc;
  const mapped = new Set((imports ?? []).map((entry) => (isNode(entry) ? entry['externalSpdxId'] : undefined)));
  const defined = documentIndex(doc).byId;
  const added = candidates.filter((id) => !mapped.has(id) && !defined.has(id) && !definedInside(graph, id));
  if (added.length === 0) return doc;
  const maps = added.map((id) => {
    const map = bareObject();
    map['type'] = 'ExternalMap';
    map['externalSpdxId'] = id;
    return map;
  });
  const next = graph.slice();
  next[at] = withKey(holder, 'import', [...(imports ?? []), ...maps]);
  return withGraph(doc, next);
}
