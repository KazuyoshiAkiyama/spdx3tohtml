import { DocumentError, elementId, endpoints, graphOf, isRelatable, isRelationship, refIds, withGraph, type SpdxDocument } from './document.ts';
import { requiredSkeleton } from './catalog.ts';
import { CREATABLE_SECURITY_CLASS, isKindOf, isReadOnly, isReadOnlyClass, primaryType } from './classify.ts';
import { documentIndex } from './index.ts';
import { declareProfiles, renameReferences, listInDocument, addExternalMaps, MEMBER_KEYS, referenceIds, withKey, withoutMember } from './integrity.ts';
import { bareObject, cloneJson, isNode, type Json, type JsonObject } from './json.ts';
import { eachReferrer, relationshipsOf } from './links.ts';
import type { Renames } from './edited-export.ts';
import { nodeLabel } from './tabs.ts';

type EditFailure = 'read-only' | 'empty-type' | 'empty-name' | 'empty-from' | 'empty-to' | 'empty-relationship-type';

const EDIT_FAILURE_MESSAGE: Record<EditFailure, string> = {
  'read-only': 'elements of the Security profile are read-only',
  'empty-type': 'type is empty',
  'empty-name': 'name is empty',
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
  const copied = graph.slice();
  copied[index] = withKey(current, key, cloneJson(value));
  const before = referenceIds(key, current[key]);
  const arisen = referenceIds(key, value).filter((id) => !before.includes(id));
  return addExternalMaps(withGraph(doc, copied), arisen);
}

export function renameElement(doc: SpdxDocument, index: number, key: 'spdxId' | '@id', id: string, renames: Renames): { document: SpdxDocument; renames: Renames } {
  const former = graphOf(doc)[index]?.[key];
  const changed = setProperty(doc, index, key, id);
  if (typeof former !== 'string' || former === id) return { document: changed, renames };
  const stillCarried = (documentIndex(doc).byId.get(former) ?? []).some((at) => at !== index);
  const document = stillCarried ? changed : renameReferences(changed, new Map([[former, id]]));
  const origin = renames.get(former) ?? former;
  const next = new Map(renames);
  next.delete(former);
  if (origin !== id) next.set(id, origin);
  return { document, renames: next };
}

// An element can also stand inline in a property of another one.
function readOnlyText(value: Json): string {
  if (Array.isArray(value)) return value.map(readOnlyText).join('');
  if (!isNode(value)) return '';
  return isReadOnly(value) ? JSON.stringify(value) : readOnlyText(Object.values(value));
}

export function changesReadOnly(before: SpdxDocument, after: SpdxDocument, index: number): boolean {
  const [held, next] = [graphOf(before)[index], graphOf(after)[index]];
  return held !== undefined && next !== undefined && readOnlyText(held) !== readOnlyText(next);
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

export interface DeleteImpact {
  removed: number;
  changed: number;
  properties: number;
  listed: number;
}

interface DeleteReferrer {
  index: number;
  keys: string[];
}

interface DeletePlan {
  drop: Set<number>;
  rewrite: Map<number, JsonObject>;
  impact: DeleteImpact;
  named: Map<number, Set<string>>;
}

export function deleteImpact(doc: SpdxDocument, index: number): DeleteImpact {
  return planDelete(doc, index, false).impact;
}

export function deleteReferrers(doc: SpdxDocument, index: number): DeleteReferrer[] {
  const alone = planDelete(doc, index, false);
  const full = planDelete(doc, index, true);
  return [...full.named]
    .filter(([position]) => !alone.drop.has(position))
    .sort(([left], [right]) => left - right)
    .map(([position, keys]) => ({ index: position, keys: [...keys] }));
}

interface DeleteResult {
  document: SpdxDocument;
  impact: DeleteImpact;
  referrers: number;
  withoutRootElement: number[];
}

export function removeElementCascade(doc: SpdxDocument, index: number, withReferrers = false): DeleteResult {
  const graph = graphOf(doc);
  if (index < 0 || index >= graph.length) return { document: doc, impact: { removed: 0, changed: 0, properties: 0, listed: 0 }, referrers: 0, withoutRootElement: [] };
  const plan = planDelete(doc, index, withReferrers);
  const next: JsonObject[] = [];
  const withoutRootElement: number[] = [];
  graph.forEach((obj, position) => {
    if (plan.drop.has(position)) return;
    const rewritten = plan.rewrite.get(position);
    if (rewritten && collectionsWithoutRootElement(obj, rewritten)) withoutRootElement.push(next.length);
    next.push(rewritten ?? obj);
  });
  return { document: withGraph(doc, next), impact: plan.impact, referrers: plan.named.size, withoutRootElement };
}

function collectionsWithoutRootElement(before: JsonObject, after: JsonObject): boolean {
  return refIds(before['rootElement']).length > 0 && refIds(after['rootElement']).length === 0 && refIds(after['element']).length > 0;
}

function isSharedId(found: { byId: ReadonlyMap<string, readonly number[]> }, id: string): boolean {
  return (found.byId.get(id)?.length ?? 0) > 1;
}

function planDelete(doc: SpdxDocument, index: number, withReferrers: boolean): DeletePlan {
  const found = documentIndex(doc);
  const plan: DeletePlan = { drop: new Set([index]), rewrite: new Map(), impact: { removed: 0, changed: 0, properties: 0, listed: 0 }, named: new Map() };
  const cascaded: string[] = [];
  const queue = [index];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const target = found.graph[next];
    const id = target ? elementId(target) : undefined;
    if (id === undefined || isSharedId(found, id)) continue;
    cascaded.push(id);
    for (const position of relationshipsOf(found, id)) {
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
    eachReferrer(found, id, (source, key) => {
      if (MEMBER_KEYS.has(key)) return;
      if (plan.drop.has(source)) {
        plan.named.get(source)?.add(key);
        return;
      }
      plan.drop.add(source);
      plan.named.set(source, new Set([key]));
      if (plan.rewrite.delete(source)) plan.impact.changed -= 1;
      queue.push(source);
    });
  }
  const trimmed = new Set<number>();
  for (const id of cascaded) {
    eachReferrer(found, id, (source, key) => {
      if (plan.drop.has(source)) return;
      const holder = plan.rewrite.get(source) ?? found.graph[source];
      const left = MEMBER_KEYS.has(key) && holder ? withoutMember(holder[key], id) : undefined;
      if (!holder || left === undefined || left === holder[key]) {
        plan.impact.properties += 1;
        return;
      }
      plan.rewrite.set(source, withKey(holder, key, left));
      trimmed.add(source);
    });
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

interface ElementInput {
  type: string;
  name?: string;
  about?: number;
  now?: string;
}

export function createElement(
  doc: SpdxDocument,
  input: ElementInput,
  newId: () => string = () => newSpdxId(doc),
): SpdxDocument {
  const type = input.type.trim();
  if (type === '') throw new EditError('empty-type');
  if (isReadOnlyClass(type) && type !== CREATABLE_SECURITY_CLASS) throw new EditError('read-only');
  const name = input.name?.trim();
  if (type === CREATABLE_SECURITY_CLASS && !name) throw new EditError('empty-name');
  const obj = bareObject();
  obj['type'] = type;
  obj['spdxId'] = newId();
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
  type?: string;
}

export function createRelationship(
  doc: SpdxDocument,
  input: RelationshipInput,
  newId: () => string = () => newSpdxId(doc),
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

type AssignmentDirection = 'out' | 'in';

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
  newId: () => string = () => newSpdxId(doc),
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

export function created(doc: SpdxDocument, objects: readonly JsonObject[]): SpdxDocument {
  const ids = objects.map((obj) => elementId(obj)).filter((id): id is string => id !== undefined);
  const referred = objects.flatMap((obj) => Object.keys(obj).flatMap((key) => referenceIds(key, obj[key])));
  return addExternalMaps(declareProfiles(listInDocument(doc, ids), objects), referred);
}

function pairKey(from: string, to: string): string {
  return `${from}\0${to}`;
}

export function creationInfoValue(doc: SpdxDocument): Json | undefined {
  const graph = graphOf(doc);
  for (const obj of graph) {
    if (obj['type'] === 'CreationInfo' && typeof obj['@id'] === 'string') return obj['@id'];
  }
  let inline: JsonObject | undefined;
  for (const obj of graph) {
    const value = obj['creationInfo'];
    if (isNode(value)) {
      inline = value;
      break;
    }
  }
  if (inline === undefined) return undefined;
  if (typeof inline['@id'] === 'string') return inline['@id'];
  return inline;
}

export function newSpdxId(doc: SpdxDocument): string {
  const namespace = documentNamespace(doc);
  return namespace === null ? `urn:spdx:spdx3tohtml:${randomUuid()}` : `${namespace}spdx3tohtml-${randomUuid()}`;
}

const SCHEME_HOST_PATH = /^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/?#]+\//;
const SCHEME_BODY_END = /^[A-Za-z][A-Za-z0-9+.-]*:(?!\/)[^#]+[/#]/;

function documentNamespace(doc: SpdxDocument): string | null {
  const holder = graphOf(doc).find((obj) => isKindOf(primaryType(obj), 'SpdxDocument'));
  const own = holder ? elementId(holder) : undefined;
  if (!holder || !own) return null;
  let prefix = own;
  for (const id of refIds(holder['rootElement'])) {
    let length = 0;
    while (length < prefix.length && prefix[length] === id[length]) length += 1;
    prefix = prefix.slice(0, length);
  }
  const namespace = prefix.slice(0, Math.max(prefix.lastIndexOf('/'), prefix.lastIndexOf('#')) + 1);
  return SCHEME_HOST_PATH.test(namespace) || SCHEME_BODY_END.test(namespace) ? namespace : null;
}

export function randomUuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface RelationshipEnd {
  index: number;
  id: string;
  type: string;
  name: string;
}

// What the dialogs offer to relate. Elements with the same identifier are each there.
export function relationshipEnds(doc: SpdxDocument): RelationshipEnd[] {
  return graphOf(doc).flatMap((obj, index) => {
    const id = obj['spdxId'];
    return typeof id === 'string' && id !== '' ? [{ index, id, type: primaryType(obj), name: nodeLabel(obj) }] : [];
  });
}

export interface RootCandidate {
  id: string;
  type: string;
  name: string;
}

export function rootCandidates(doc: SpdxDocument, collection: JsonObject): RootCandidate[] {
  const found = documentIndex(doc);
  const candidates: RootCandidate[] = [];
  for (const id of new Set(refIds(collection['element']))) {
    const place = found.byId.get(id)?.[0];
    const member = place === undefined ? undefined : found.graph[place];
    if (!member) {
      candidates.push({ id, type: '', name: id });
      continue;
    }
    const type = primaryType(member);
    // The model does not let an SpdxDocument be a root.
    if (!isKindOf(type, 'SpdxDocument')) candidates.push({ id, type, name: nodeLabel(member) });
  }
  return candidates;
}
