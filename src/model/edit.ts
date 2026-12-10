import { DocumentError, elementId, endpoints, graphOf, isRelatable, isRelationship, refIds, withGraph, type SpdxDocument } from './document.ts';
import { requiredSkeleton } from './catalog.ts';
import { isKindOf, primaryType } from './classify.ts';
import { documentIndex } from './index.ts';
import { declareProfiles, listInDocument, mapExternal, MEMBER_KEYS, referenceIds, withKey, withoutMember } from './integrity.ts';
import { bareObject, cloneJson, isJsonObject, type Json, type JsonObject } from './json.ts';

export type EditFailure = 'empty-type' | 'empty-from' | 'empty-to' | 'empty-relationship-type';

const EDIT_FAILURE_MESSAGE: Record<EditFailure, string> = {
  'empty-type': 'type is empty',
  'empty-from': 'from is empty',
  'empty-to': 'to is empty',
  'empty-relationship-type': 'relationshipType is empty',
};

export class EditError extends DocumentError {
  readonly failure: EditFailure;

  constructor(failure: EditFailure) {
    super(EDIT_FAILURE_MESSAGE[failure]);
    this.name = 'EditError';
    this.failure = failure;
  }
}

export function setProperty(doc: SpdxDocument, index: number, key: string, value: Json): SpdxDocument {
  const graph = graphOf(doc);
  const current = graph[index];
  if (!current) return doc;
  const next = bareObject();
  let replaced = false;
  for (const existing of Object.keys(current)) {
    if (existing === key) {
      next[existing] = cloneJson(value);
      replaced = true;
    } else {
      const kept = current[existing];
      if (kept !== undefined) next[existing] = kept;
    }
  }
  if (!replaced) next[key] = cloneJson(value);
  const copied = graph.slice();
  copied[index] = next;
  // A reference that the edit brings in may name an element of another document.
  const before = referenceIds(key, current[key]);
  const arisen = referenceIds(key, value).filter((id) => !before.includes(id));
  return mapExternal(withGraph(doc, copied), arisen);
}

export function removeProperty(doc: SpdxDocument, index: number, key: string): SpdxDocument {
  const graph = graphOf(doc);
  const current = graph[index];
  if (!current || !Object.hasOwn(current, key)) return doc;
  const next = bareObject();
  for (const existing of Object.keys(current)) {
    if (existing === key) continue;
    const kept = current[existing];
    if (kept !== undefined) next[existing] = kept;
  }
  const copied = graph.slice();
  copied[index] = next;
  return withGraph(doc, copied);
}

export function removeElement(doc: SpdxDocument, index: number): SpdxDocument {
  const graph = graphOf(doc);
  if (index < 0 || index >= graph.length) return doc;
  return withGraph(doc, graph.filter((_, item) => item !== index));
}

export interface DeleteImpact {
  // Relationships that are removed with the object, and relationships that
  // lose an end and stay.
  removed: number;
  changed: number;
  // Properties of other objects that name a removed object and stay.
  properties: number;
  // Collections whose `element` or `rootElement` list loses a removed object.
  listed: number;
}

// An object that names a removed object in a property other than `from`,
// `to`, `element` and `rootElement`, with the properties that name it.
export interface DeleteReferrer {
  index: number;
  keys: string[];
}

interface DeletePlan {
  drop: Set<number>;
  rewrite: Map<number, JsonObject>;
  impact: DeleteImpact;
  // The objects that are removed because a property of theirs names a
  // removed object, with those properties.
  named: Map<number, Set<string>>;
}

export function deleteImpact(doc: SpdxDocument, index: number): DeleteImpact {
  return planDelete(doc, index, false).impact;
}

// The objects that a delete of one object leaves with a reference to
// nothing, in the order of the graph: each names the object, or an object
// that goes with it, in a property that the delete does not correct. The set
// is closed: an object that names one of the set is in it too, and so is one
// that names a relationship that loses an end with one of the set.
export function deleteReferrers(doc: SpdxDocument, index: number): DeleteReferrer[] {
  const alone = planDelete(doc, index, false);
  const full = planDelete(doc, index, true);
  return [...full.named]
    .filter(([position]) => !alone.drop.has(position))
    .sort(([left], [right]) => left - right)
    .map(([position, keys]) => ({ index: position, keys: [...keys] }));
}

export interface DeleteResult {
  document: SpdxDocument;
  impact: DeleteImpact;
  // How many objects were removed because a property of theirs named a
  // removed object: none unless the delete was asked to take them.
  referrers: number;
  // The collections, by their place in the graph that is left, whose
  // `rootElement` the delete emptied while their `element` still lists
  // members. No root is put in: which member is the root is not known.
  rootless: number[];
}

// Removes one object and what hangs on it. With `withReferrers`, every
// object of deleteReferrers goes too, and what hangs on each of them.
export function removeElementCascade(doc: SpdxDocument, index: number, withReferrers = false): DeleteResult {
  const graph = graphOf(doc);
  if (index < 0 || index >= graph.length) return { document: doc, impact: { removed: 0, changed: 0, properties: 0, listed: 0 }, referrers: 0, rootless: [] };
  const plan = planDelete(doc, index, withReferrers);
  const next: JsonObject[] = [];
  const rootless: number[] = [];
  graph.forEach((obj, position) => {
    if (plan.drop.has(position)) return;
    const rewritten = plan.rewrite.get(position);
    if (rewritten && lostRoots(obj, rewritten)) rootless.push(next.length);
    next.push(rewritten ?? obj);
  });
  return { document: withGraph(doc, next), impact: plan.impact, referrers: plan.named.size, rootless };
}

function lostRoots(before: JsonObject, after: JsonObject): boolean {
  return refIds(before['rootElement']).length > 0 && refIds(after['rootElement']).length === 0 && refIds(after['element']).length > 0;
}

function planDelete(doc: SpdxDocument, index: number, withReferrers: boolean): DeletePlan {
  const found = documentIndex(doc);
  const plan: DeletePlan = { drop: new Set([index]), rewrite: new Map(), impact: { removed: 0, changed: 0, properties: 0, listed: 0 }, named: new Map() };
  const cascaded: string[] = [];
  const queue = [index];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const target = found.graph[next];
    const id = target ? elementId(target) : undefined;
    // While two objects carry the identifier, its references stay in place.
    if (id === undefined || (found.byId.get(id)?.length ?? 0) > 1) continue;
    cascaded.push(id);
    for (const position of found.relationshipsById.get(id) ?? []) {
      if (plan.drop.has(position)) continue;
      const rewritten = plan.rewrite.get(position);
      const relationship = rewritten ?? found.graph[position];
      if (!relationship) continue;
      const from = withoutId(relationship['from'], id);
      const to = withoutId(relationship['to'], id);
      if (from.left === 0 || to.left === 0) {
        plan.drop.add(position);
        plan.impact.removed += 1;
        if (rewritten) {
          plan.rewrite.delete(position);
          plan.impact.changed -= 1;
        }
        queue.push(position);
        continue;
      }
      // An end written inline is not a reference, so nothing changes.
      if (!from.removed && !to.removed) continue;
      const trimmed = bareObject();
      for (const key of Object.keys(relationship)) {
        const kept = key === 'from' ? from.value : key === 'to' ? to.value : relationship[key];
        if (kept !== undefined) trimmed[key] = kept;
      }
      plan.rewrite.set(position, trimmed);
      if (!rewritten) plan.impact.changed += 1;
    }
    if (!withReferrers) continue;
    // An object that names the removed one in another property goes with it,
    // and the rule repeats for it. A member list is corrected below instead.
    for (const referrer of found.referrersById.get(id) ?? []) {
      if (MEMBER_KEYS.has(referrer.key)) continue;
      if (plan.drop.has(referrer.index)) {
        plan.named.get(referrer.index)?.add(referrer.key);
        continue;
      }
      plan.drop.add(referrer.index);
      plan.named.set(referrer.index, new Set([referrer.key]));
      if (plan.rewrite.delete(referrer.index)) plan.impact.changed -= 1;
      queue.push(referrer.index);
    }
  }
  // A removed object leaves the member lists of every collection. Any other
  // property that names it stays as it is and is counted.
  const trimmed = new Set<number>();
  for (const id of cascaded) {
    for (const referrer of found.referrersById.get(id) ?? []) {
      if (plan.drop.has(referrer.index)) continue;
      const holder = plan.rewrite.get(referrer.index) ?? found.graph[referrer.index];
      const left = MEMBER_KEYS.has(referrer.key) && holder ? withoutMember(holder[referrer.key], id) : undefined;
      if (!holder || left === undefined || left === holder[referrer.key]) {
        plan.impact.properties += 1;
        continue;
      }
      plan.rewrite.set(referrer.index, withKey(holder, referrer.key, left));
      trimmed.add(referrer.index);
    }
  }
  plan.impact.listed = trimmed.size;
  return plan;
}

function withoutId(value: Json | undefined, id: string): { value: Json | undefined; left: number; removed: boolean } {
  if (Array.isArray(value)) {
    const kept = value.filter((item) => item !== id);
    return { value: kept, left: kept.length, removed: kept.length < value.length };
  }
  if (value === id || value === undefined) return { value, left: 0, removed: value === id };
  return { value, left: 1, removed: false };
}

export interface ElementInput {
  type: string;
  name?: string;
  // Graph index of the element the new one is about, usually the selected
  // one. A required reference of a fitting class points at it.
  about?: number;
  now?: string;
}

export function createElement(
  doc: SpdxDocument,
  input: ElementInput,
  newId: () => string = newSpdxId,
): SpdxDocument {
  const type = input.type.trim();
  if (type === '') throw new EditError('empty-type');
  const obj = bareObject();
  obj['type'] = type;
  obj['spdxId'] = newId();
  const name = input.name?.trim();
  if (name) obj['name'] = name;
  const about = input.about === undefined ? undefined : graphOf(doc)[input.about];
  const aboutId = about && isRelatable(about) ? elementId(about) : undefined;
  const aboutType = about ? primaryType(about) : '';
  const required = requiredSkeleton(type, {
    refer: (cls) => (aboutId !== undefined && isKindOf(aboutType, cls) ? aboutId : undefined),
    ...(input.now === undefined ? {} : { now: input.now }),
  });
  for (const key of Object.keys(required)) {
    const value = required[key];
    if (value !== undefined && !Object.hasOwn(obj, key)) obj[key] = value;
  }
  const info = creationInfoValue(doc);
  if (info !== undefined) obj['creationInfo'] = info;
  return created(withGraph(doc, [...graphOf(doc), obj]), [obj]);
}

export interface RelationshipInput {
  from: string;
  to: string[];
  relationshipType: string;
  // The relationship class to create; Relationship when left out.
  type?: string;
}

export function createRelationship(
  doc: SpdxDocument,
  input: RelationshipInput,
  newId: () => string = newSpdxId,
): SpdxDocument {
  const obj = relationshipObject(input, creationInfoValue(doc), newId);
  return created(withGraph(doc, [...graphOf(doc), obj]), [obj]);
}

const RELATIONSHIP_ENDS = ['from', 'to', 'relationshipType'];

function relationshipObject(
  input: RelationshipInput,
  info: Json | undefined,
  newId: () => string,
): JsonObject {
  if (input.from.trim() === '') throw new EditError('empty-from');
  if (input.to.length === 0 || input.to.some((id) => id.trim() === '')) {
    throw new EditError('empty-to');
  }
  if (input.relationshipType.trim() === '') throw new EditError('empty-relationship-type');
  const obj = bareObject();
  const type = input.type ?? 'Relationship';
  obj['type'] = type;
  obj['spdxId'] = newId();
  obj['from'] = input.from;
  obj['to'] = [...new Set(input.to)];
  obj['relationshipType'] = input.relationshipType;
  const required = requiredSkeleton(type, { skip: RELATIONSHIP_ENDS });
  for (const key of Object.keys(required)) {
    const value = required[key];
    if (value !== undefined) obj[key] = value;
  }
  if (info !== undefined) obj['creationInfo'] = cloneJson(info);
  return obj;
}

export type AssignmentDirection = 'out' | 'in';

export interface AssignmentRequest {
  selected: readonly number[];
  target: number;
  relationshipType: string;
  direction: AssignmentDirection;
}

export interface AssignmentResult {
  document: SpdxDocument;
  created: number;
  skipped: number;
}

export function assignRelationships(
  doc: SpdxDocument,
  request: AssignmentRequest,
  newId: () => string = newSpdxId,
): AssignmentResult {
  const relationshipType = request.relationshipType.trim();
  if (relationshipType === '') throw new EditError('empty-relationship-type');
  const graph = graphOf(doc);
  const targetObj = graph[request.target];
  const targetId = targetObj && isRelatable(targetObj) ? elementId(targetObj) : undefined;
  const chosen = [...new Set(request.selected)].filter((index) => index >= 0).sort((left, right) => left - right);
  if (!targetId) return { document: doc, created: 0, skipped: chosen.length };
  const existing = new Set<string>();
  for (const obj of graph) {
    if (!isRelationship(obj) || obj['relationshipType'] !== relationshipType) continue;
    const ends = endpoints(obj);
    for (const from of ends.from) {
      for (const to of ends.to) existing.add(pairKey(from, to));
    }
  }
  const info = creationInfoValue(doc);
  const added: JsonObject[] = [];
  let skipped = 0;
  for (const index of chosen) {
    const obj = graph[index];
    const id = obj && isRelatable(obj) ? elementId(obj) : undefined;
    if (!id || id === targetId) {
      skipped += 1;
      continue;
    }
    const from = request.direction === 'out' ? id : targetId;
    const to = request.direction === 'out' ? targetId : id;
    const key = pairKey(from, to);
    if (existing.has(key)) {
      skipped += 1;
      continue;
    }
    existing.add(key);
    added.push(relationshipObject({ from, to: [to], relationshipType }, info, newId));
  }
  if (added.length === 0) return { document: doc, created: 0, skipped };
  return { document: created(withGraph(doc, [...graph, ...added]), added), created: added.length, skipped };
}

// What every creation does to the rest of the document, after the objects
// are in the graph.
function created(doc: SpdxDocument, objects: readonly JsonObject[]): SpdxDocument {
  const ids = objects.map((obj) => elementId(obj)).filter((id): id is string => id !== undefined);
  const referred = objects.flatMap((obj) => Object.keys(obj).flatMap((key) => referenceIds(key, obj[key])));
  return mapExternal(declareProfiles(listInDocument(doc, ids), objects), referred);
}

function pairKey(from: string, to: string): string {
  return `${from}\0${to}`;
}

function creationInfoValue(doc: SpdxDocument): Json | undefined {
  const graph = graphOf(doc);
  for (const obj of graph) {
    if (obj['type'] === 'CreationInfo' && typeof obj['@id'] === 'string') return obj['@id'];
  }
  let inline: JsonObject | undefined;
  for (const obj of graph) {
    const value = obj['creationInfo'];
    if (isJsonObject(value)) {
      inline = value;
      break;
    }
  }
  if (inline === undefined) return undefined;
  if (typeof inline['@id'] === 'string') return inline['@id'];
  return inline;
}

function newSpdxId(): string {
  return `urn:spdx:spdx3tohtml:${randomUuid()}`;
}

function randomUuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
