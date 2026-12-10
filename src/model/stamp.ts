import { isKindOf, primaryType } from './classify.ts';
import { elementId, graphOf, serializeDocument, withGraph, type SpdxDocument } from './document.ts';
import { bareObject, isJsonObject, type Json, type JsonObject } from './json.ts';
import { saveStem } from './save-name.ts';

// What an edited document says about itself when it is written out.
//
// A document that was edited in the page is no longer the document that its
// creation information describes. When such a document is saved, the copy
// that is written gets a new identity. The document in the page is not
// changed, and a document that was not edited is written as it was read.

export const TOOL_NAME = 'spdx3tohtml';

export interface StampInput {
  // The time of the save.
  now: Date;
  // The version of the tool that writes the document.
  version: string;
}

export interface Stamp {
  document: SpdxDocument;
  // The identifier of the SpdxDocument as it was read, and as it is written.
  formerId: string;
  documentId: string;
  // The document holds a verifiedUsing: a hash or a package verification
  // code that the edit may have made untrue. The save leaves them as they
  // are and says so.
  verified: boolean;
}

// True when the document is the one that was read. Undo brings back the
// same object, and an edit that was typed back gives the same text.
export function sameDocument(initial: SpdxDocument, current: SpdxDocument): boolean {
  return initial === current || serializeDocument(initial) === serializeDocument(current);
}

// The first name from `wanted` on that is not taken. `bump` gives the name
// to try after one that is taken.
function free(wanted: string, taken: Set<string>, bump: (name: string, attempt: number) => string): string {
  let name = wanted;
  for (let attempt = 2; taken.has(name); attempt += 1) name = bump(name, attempt);
  taken.add(name);
  return name;
}

// The former identifier with `.edited`, or with the next number.
function editedId(id: string, taken: Set<string>): string {
  return free(saveStem(id, true), taken, (name) => saveStem(name, true));
}

// An identifier of an object that the stamp adds.
function addedId(wanted: string, taken: Set<string>): string {
  return free(wanted, taken, (_name, attempt) => `${wanted}-${attempt}`);
}

// Every string that equals a renamed identifier, at any depth.
function renamed(value: Json, names: ReadonlyMap<string, string>): Json {
  if (typeof value === 'string') return names.get(value) ?? value;
  if (Array.isArray(value)) return value.map((item) => renamed(item, names));
  if (!isJsonObject(value)) return value;
  const copy = bareObject();
  for (const key of Object.keys(value)) {
    const child = value[key];
    if (child !== undefined) copy[key] = renamed(child, names);
  }
  return copy;
}

// The specVersion of the creation information that an element names.
function specVersionOf(graph: readonly JsonObject[], holder: JsonObject): string {
  const named = holder['creationInfo'];
  const info = isJsonObject(named) ? named : graph.find((obj) => typeof named === 'string' && obj['@id'] === named);
  const version = info?.['specVersion'];
  return typeof version === 'string' && version !== '' ? version : '3.0.1';
}

// The copy of an edited document that a save writes, or null when the
// document is the one that was read or holds no SpdxDocument to restate.
//
// - The SpdxDocument names a new CreationInfo: created at the time of the
//   save, by a SoftwareAgent and with a Tool that both stand for this tool.
//   createdBy takes an Agent, and a Tool is not one, so the tool is written
//   as both. specVersion stays, and the comment records the former
//   identifier of the document.
// - The SpdxDocument and every Sbom get a new identifier, the former one
//   with `.edited` or the next number, and every string of the document that
//   was the former identifier follows.
// - An element that was created in the page names the new CreationInfo. It
//   is told by an identifier that the document as read does not hold. Every
//   other element keeps its creationInfo.
// - No verifiedUsing is changed: a hash or a package verification code is
//   written as it was read, although the edit may have made it untrue. The
//   stamp tells whether the document holds one, so that the page can say so.
export function stampEdited(initial: SpdxDocument, current: SpdxDocument, input: StampInput): Stamp | null {
  if (sameDocument(initial, current)) return null;
  const graph = graphOf(current);
  const documentAt = graph.findIndex((obj) => isKindOf(primaryType(obj), 'SpdxDocument'));
  const former = graph[documentAt];
  const formerId = former ? elementId(former) : undefined;
  if (!former || formerId === undefined) return null;

  const taken = new Set<string>();
  for (const obj of graph) {
    const id = elementId(obj);
    if (id !== undefined) taken.add(id);
  }
  const known = new Set<string>();
  for (const obj of graphOf(initial)) {
    const id = elementId(obj);
    if (id !== undefined) known.add(id);
  }
  const names = new Map<string, string>();
  graph.forEach((obj, at) => {
    const id = elementId(obj);
    if (id === undefined || names.has(id)) return;
    if (at === documentAt || isKindOf(primaryType(obj), 'software_Sbom')) names.set(id, editedId(id, taken));
  });
  const documentId = names.get(formerId) ?? formerId;
  const infoId = addedId('_:spdx3tohtmlCreationInfo', taken);
  const agentId = addedId(`${documentId}-${TOOL_NAME}-agent`, taken);
  const toolId = addedId(`${documentId}-${TOOL_NAME}-tool`, taken);

  const next = graph.map((obj, at) => {
    const id = elementId(obj);
    const created = typeof obj['spdxId'] === 'string' && id !== undefined && !known.has(id);
    const copy = bareObject();
    for (const key of Object.keys(obj)) {
      const value = obj[key];
      if (value === undefined) continue;
      copy[key] = (at === documentAt || created) && key === 'creationInfo' ? infoId : renamed(value, names);
    }
    if (at === documentAt || created) copy['creationInfo'] = infoId;
    return copy;
  });

  const info = bareObject();
  info['type'] = 'CreationInfo';
  info['@id'] = infoId;
  info['created'] = input.now.toISOString().replace(/\.\d+Z$/, 'Z');
  info['createdBy'] = [agentId];
  info['createdUsing'] = [toolId];
  info['specVersion'] = specVersionOf(graph, former);
  info['comment'] = `Edited with ${TOOL_NAME} ${input.version}. Original document: ${formerId}`;
  const agent = bareObject();
  agent['type'] = 'SoftwareAgent';
  agent['spdxId'] = agentId;
  agent['creationInfo'] = infoId;
  agent['name'] = TOOL_NAME;
  const tool = bareObject();
  tool['type'] = 'Tool';
  tool['spdxId'] = toolId;
  tool['creationInfo'] = infoId;
  tool['name'] = `${TOOL_NAME} ${input.version}`;

  // The agent and the tool are elements of the document, so a document that
  // lists its elements lists them too. The CreationInfo is not an element.
  const stamped = next[documentAt];
  const listed = stamped?.['element'];
  if (stamped && Array.isArray(listed)) stamped['element'] = [...listed, agentId, toolId];

  const verified = graph.some((obj) => obj['verifiedUsing'] !== undefined);
  return { document: withGraph(current, [...next, info, agent, tool]), formerId, documentId, verified };
}
