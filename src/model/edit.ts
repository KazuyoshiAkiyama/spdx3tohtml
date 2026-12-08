import { DocumentError, graphOf, type SpdxDocument } from './document.ts';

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
import { bareObject, cloneJson, type Json, type JsonObject } from './json.ts';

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
  return replaceGraph(doc, copied);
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
  return replaceGraph(doc, copied);
}

export function removeElement(doc: SpdxDocument, index: number): SpdxDocument {
  const graph = graphOf(doc);
  if (index < 0 || index >= graph.length) return doc;
  return replaceGraph(doc, graph.filter((_, item) => item !== index));
}

export function createElement(
  doc: SpdxDocument,
  input: { type: string; name?: string },
  newId: () => string = newSpdxId,
): SpdxDocument {
  const type = input.type.trim();
  if (type === '') throw new EditError('empty-type');
  const obj = bareObject();
  obj['type'] = type;
  obj['spdxId'] = newId();
  const name = input.name?.trim();
  if (name) obj['name'] = name;
  const info = creationInfoId(doc);
  if (info) obj['creationInfo'] = info;
  return append(doc, obj);
}

export function createRelationship(
  doc: SpdxDocument,
  input: { from: string; to: string[]; relationshipType: string },
  newId: () => string = newSpdxId,
): SpdxDocument {
  if (input.from.trim() === '') throw new EditError('empty-from');
  if (input.to.length === 0 || input.to.some((id) => id.trim() === '')) {
    throw new EditError('empty-to');
  }
  if (input.relationshipType.trim() === '') throw new EditError('empty-relationship-type');
  const obj = bareObject();
  obj['type'] = 'Relationship';
  obj['spdxId'] = newId();
  obj['from'] = input.from;
  obj['to'] = [...input.to];
  obj['relationshipType'] = input.relationshipType;
  const info = creationInfoId(doc);
  if (info) obj['creationInfo'] = info;
  return append(doc, obj);
}

function creationInfoId(doc: SpdxDocument): string | undefined {
  for (const obj of graphOf(doc)) {
    if (obj['type'] === 'CreationInfo' && typeof obj['@id'] === 'string') return obj['@id'];
  }
  return undefined;
}

function append(doc: SpdxDocument, obj: JsonObject): SpdxDocument {
  return replaceGraph(doc, [...graphOf(doc), obj]);
}

function replaceGraph(doc: SpdxDocument, graph: JsonObject[]): SpdxDocument {
  const root = bareObject();
  for (const key of Object.keys(doc.root)) {
    if (key === '@graph') {
      root[key] = graph;
      continue;
    }
    const value = doc.root[key];
    if (value !== undefined) root[key] = value;
  }
  return { root };
}

function newSpdxId(): string {
  return `urn:spdx:spdx3tohtml:${crypto.randomUUID()}`;
}
