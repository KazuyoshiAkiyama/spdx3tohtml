import { classAssignment, isKindOf, primaryType, type ProfileId } from './classify.ts';
import { elementId, graphOf, withGraph, type SpdxDocument } from './document.ts';
import { bareObject, type Json, type JsonObject } from './json.ts';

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
