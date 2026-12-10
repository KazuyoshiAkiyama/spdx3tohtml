import { isKindOf, primaryType } from './classify.ts';
import { elementId, graphOf, serializeDocument, withGraph, type SpdxDocument } from './document.ts';
import { bareObject, isJsonObject, type Json, type JsonObject } from './json.ts';
import { saveStem } from './save-name.ts';

export const TOOL_NAME = 'spdx3tohtml';

export interface StampInput {
  now: Date;
  version: string;
}

export interface Stamp {
  document: SpdxDocument;
  formerId: string;
  documentId: string;
  verified: boolean;
}

export function sameDocument(initial: SpdxDocument, current: SpdxDocument): boolean {
  return initial === current || serializeDocument(initial) === serializeDocument(current);
}

function free(wanted: string, taken: Set<string>, bump: (name: string, attempt: number) => string): string {
  let name = wanted;
  for (let attempt = 2; taken.has(name); attempt += 1) name = bump(name, attempt);
  taken.add(name);
  return name;
}

function editedId(id: string, taken: Set<string>): string {
  return free(saveStem(id, true), taken, (name) => saveStem(name, true));
}

function addedId(wanted: string, taken: Set<string>): string {
  return free(wanted, taken, (_name, attempt) => `${wanted}-${attempt}`);
}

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

function specVersionOf(graph: readonly JsonObject[], holder: JsonObject): string {
  const named = holder['creationInfo'];
  const info = isJsonObject(named) ? named : graph.find((obj) => typeof named === 'string' && obj['@id'] === named);
  const version = info?.['specVersion'];
  return typeof version === 'string' && version !== '' ? version : '3.0.1';
}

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
  // createdBy takes an Agent, and a Tool is not one, so the tool is written
  // as both.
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

  const stamped = next[documentAt];
  const listed = stamped?.['element'];
  if (stamped && Array.isArray(listed)) stamped['element'] = [...listed, agentId, toolId];

  const verified = graph.some((obj) => obj['verifiedUsing'] !== undefined);
  return { document: withGraph(current, [...next, info, agent, tool]), formerId, documentId, verified };
}
