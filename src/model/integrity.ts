import { TODO_IRI } from './catalog.ts';
import { classAssignment, isKindOf, primaryType, type ProfileId } from './classify.ts';
import { elementId, graphOf, withGraph, type SpdxDocument } from './document.ts';
import { documentIndex } from './index.ts';
import { bareObject, isJsonObject, type Json, type JsonObject } from './json.ts';
import { CLASS_PROPERTIES } from './schema-facts.generated.ts';

// The references that an edit can fill without a guess are filled here, so
// that the document that is saved does not fall behind its own edits.

// The properties of an ElementCollection that list its members and its roots.
export const MEMBER_KEYS: ReadonlySet<string> = new Set(['element', 'rootElement']);

// The position of the SpdxDocument that the edits keep up, or -1. It is the
// first one, as the stamp of a saved document reads it.
export function documentAt(graph: readonly JsonObject[]): number {
  return graph.findIndex((obj) => isKindOf(primaryType(obj), 'SpdxDocument'));
}

// A copy of an object with one key set, in the place of the key or at the end.
export function withKey(obj: JsonObject, key: string, value: Json): JsonObject {
  const copy = bareObject();
  for (const existing of Object.keys(obj)) {
    const kept = existing === key ? value : obj[existing];
    if (kept !== undefined) copy[existing] = kept;
  }
  if (!Object.hasOwn(obj, key)) copy[key] = value;
  return copy;
}

// The list of a member key without an identifier. A list that does not hold
// it is returned as it is.
export function withoutMember(value: Json | undefined, id: string): Json | undefined {
  if (Array.isArray(value)) return value.includes(id) ? value.filter((item) => item !== id) : value;
  return value === id ? [] : value;
}

// Adds the identifiers of created elements to the `element` list of the
// SpdxDocument, where the document has that list. A document without the
// list gets none: its members are then the objects of the graph. The
// SpdxDocument itself is never a member. The lists of an Sbom, a Bom and a
// Bundle are left alone, because no edit says which of them a new element
// belongs to.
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

// A profile as `profileConformance` spells it. The class names spell the two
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

// The profile that a created object uses, as `profileConformance` spells it.
// It is the profile of the class. A class that the schema does not know has
// none, and `lite` is never told from a class.
export function conformanceOf(obj: JsonObject): string | undefined {
  const profile = classAssignment(primaryType(obj))?.profile;
  return profile === undefined ? undefined : CONFORMANCE_NAME[profile];
}

// Adds the profiles of created objects to the `profileConformance` of the
// SpdxDocument, where the declaration lacks them. Nothing is ever taken out
// of a declaration: it states what the author intends. A document without
// the declaration conforms to core, so it gets one only when a created
// object is of another profile, and that one names core too.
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

// The properties whose value the schema makes a reference to an Element.
const ELEMENT_REFERENCE_KEYS: ReadonlySet<string> = new Set(
  CLASS_PROPERTIES.flatMap(([, facts]) => facts.filter((fact) => fact.kind === 'ref').map((fact) => fact.key)),
);

// The identifiers that a property of an object refers to: the strings of a
// reference property, alone or in a list. An element that is written inline
// is a definition and not a reference.
export function referenceIds(key: string, value: Json | undefined): string[] {
  if (!ELEMENT_REFERENCE_KEYS.has(key)) return [];
  const items = Array.isArray(value) ? value : [value];
  return items.filter((item): item is string => typeof item === 'string');
}

// The individuals of the specification, which a document names and does not
// define: the short names, and every IRI of the terms of the specification.
const INDIVIDUAL_NAMES: ReadonlySet<string> = new Set([
  'NoAssertionElement',
  'NoneElement',
  'SpdxOrganization',
  'expandedlicensing_NoAssertionLicense',
  'expandedlicensing_NoneLicense',
]);
const SPECIFICATION_TERM = /^https?:\/\/spdx\.org\/rdf\/[^/]+\/terms\//;

// An identifier that says of itself that no other document defines it: an
// empty text, a blank node, a placeholder of this tool, and an individual.
function needsNoMap(id: string): boolean {
  if (id.trim() === '' || id.startsWith('_:')) return true;
  if (id === TODO_IRI || id.startsWith(`${TODO_IRI}:`)) return true;
  return INDIVIDUAL_NAMES.has(id) || SPECIFICATION_TERM.test(id);
}

// True when one of the objects, or an object inside one, carries the identifier.
function definedInside(value: Json, id: string): boolean {
  if (Array.isArray(value)) return value.some((item) => definedInside(item, id));
  if (!isJsonObject(value)) return false;
  if (value['spdxId'] === id) return true;
  return Object.keys(value).some((key) => {
    const child = value[key];
    return child !== undefined && typeof child === 'object' && definedInside(child, id);
  });
}

// Adds an ExternalMap to the `import` of the SpdxDocument for each of the
// identifiers that the document refers to and does not define. The map has
// the one property that it must have, externalSpdxId: where the element is
// defined is not known, and it is not guessed. An identifier that `import`
// already maps gets no second map.
export function mapExternal(doc: SpdxDocument, ids: readonly string[]): SpdxDocument {
  const candidates = [...new Set(ids)].filter((id) => !needsNoMap(id));
  if (candidates.length === 0) return doc;
  const graph = graphOf(doc);
  const at = documentAt(graph);
  const holder = graph[at];
  if (!holder) return doc;
  const imports = holder['import'];
  if (imports !== undefined && !Array.isArray(imports)) return doc;
  const mapped = new Set((imports ?? []).map((entry) => (isJsonObject(entry) ? entry['externalSpdxId'] : undefined)));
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
