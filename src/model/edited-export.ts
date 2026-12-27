import { isKindOf, primaryType } from './classify.ts';
import { elementId, graphOf, rootJson, withGraph, type SpdxDocument } from './document.ts';
import { documentIndex } from './index.ts';
import { renameReferences, withKey } from './integrity.ts';
import { eachReferrer, relationshipsOf } from './links.ts';
import { bareObject, isNode, type JsonObject } from './json.ts';
import { editedStem } from './export-name.ts';

export const TOOL_NAME = 'spdx3tohtml';

const FALLBACK_SPEC_VERSION = '3.0.1';

type PageId = string;
type FileId = string;
export type Renames = ReadonlyMap<PageId, FileId>;

export interface ExportClock {
  now: Date;
  version: string;
}

interface EditedExportInput extends ExportClock {
  renames: Renames;
}

// What the notice after an export says of an edited document.
export interface ExportedEdits {
  newInfo: 'document' | 'created' | 'none';
  documentId: string | null;
  verified: boolean;
  references: number;
}

export interface EditedExport {
  document: SpdxDocument;
  edits: ExportedEdits;
}

export const NO_NEW_INFO = { newInfo: 'none', documentId: null } as const;

export function sameDocument(initial: SpdxDocument, current: SpdxDocument): boolean {
  if (initial === current) return true;
  const [before, after] = [graphOf(initial), graphOf(current)];
  return before.length === after.length && rootJson(initial, []) === rootJson(current, []) && before.every((obj, at) => obj === after[at] || JSON.stringify(obj) === JSON.stringify(after[at]));
}

interface TakenIds {
  has(id: string): boolean;
  add(id: string): unknown;
}

function free(wanted: string, taken: TakenIds, bump: (name: string, attempt: number) => string): string {
  let name = wanted;
  for (let attempt = 2; taken.has(name); attempt += 1) name = bump(name, attempt);
  taken.add(name);
  return name;
}

function editedId(id: string, taken: TakenIds): string {
  return free(editedStem(id, true), taken, (name) => editedStem(name, true));
}

function addedId(wanted: string, taken: TakenIds): string {
  return free(wanted, taken, (_name, attempt) => `${wanted}-${attempt}`);
}

// `holder` is the element whose CreationInfo tells the version. `infoOf` gives an element by its @id.
export function specVersionIn(holder: JsonObject | undefined, infoOf: (id: string) => JsonObject | undefined): string {
  const named = holder?.['creationInfo'];
  const info = isNode(named) ? named : typeof named === 'string' ? infoOf(named) : undefined;
  const version = info?.['specVersion'];
  return typeof version === 'string' && version !== '' ? version : FALLBACK_SPEC_VERSION;
}

interface EditedFacts {
  // The id of the SpdxDocument, or null, and the one that it had first.
  formerId: string | null;
  firstId: string | null;
  // The ids of the SpdxDocument and of each Sbom, in the order of the document. None without an SpdxDocument.
  renamed: readonly string[];
  specVersion: string;
  taken: TakenIds;
}

interface ExportedParts {
  // The new id of each of `renamed`.
  names: ReadonlyMap<string, string>;
  documentId: string | null;
  infoId: string;
  added: readonly JsonObject[];
  // Those of `added` that the SpdxDocument lists.
  listed: readonly string[];
}

export function exportedParts({ formerId, firstId, renamed, specVersion, taken }: EditedFacts, { now, version }: ExportClock): ExportedParts {
  const names = new Map<string, string>();
  for (const id of renamed) if (!names.has(id)) names.set(id, editedId(id, taken));
  const documentId = formerId === null ? null : names.get(formerId) ?? formerId;
  const created = now.toISOString().replace(/\.\d+Z$/, 'Z');
  const base = documentId ?? `urn:spdx:${TOOL_NAME}:edit:${created}`;
  const infoId = addedId('_:spdx3tohtmlCreationInfo', taken);
  const agentId = addedId(`${base}-${TOOL_NAME}-agent`, taken);
  const toolId = addedId(`${base}-${TOOL_NAME}-tool`, taken);
  const info = bareObject();
  info['type'] = 'CreationInfo';
  info['@id'] = infoId;
  info['created'] = created;
  // createdBy takes an Agent, and a Tool is not one, so the tool is written
  // as both.
  info['createdBy'] = [agentId];
  info['createdUsing'] = [toolId];
  info['specVersion'] = specVersion;
  info['comment'] = `Edited with ${TOOL_NAME} ${version}.${firstId === null ? '' : ` Original document: ${firstId}`}`;
  const agent = bareObject();
  agent['type'] = 'SoftwareAgent';
  agent['spdxId'] = agentId;
  agent['creationInfo'] = infoId;
  agent['name'] = TOOL_NAME;
  const tool = bareObject();
  tool['type'] = 'Tool';
  tool['spdxId'] = toolId;
  tool['creationInfo'] = infoId;
  tool['name'] = `${TOOL_NAME} ${version}`;
  return { names, documentId, infoId, added: [info, agent, tool], listed: [agentId, toolId] };
}

function referencesTo(doc: SpdxDocument, ids: Iterable<string>): number {
  const index = documentIndex(doc);
  let count = 0;
  for (const id of ids) {
    count += relationshipsOf(index, id).length;
    eachReferrer(index, id, () => {
      count += 1;
    });
  }
  return count;
}

export function withNewCreationInfo(initial: SpdxDocument, current: SpdxDocument, input: EditedExportInput): EditedExport | null {
  if (sameDocument(initial, current)) return null;
  const graph = graphOf(current);
  const documentAt = graph.findIndex((obj) => isKindOf(primaryType(obj), 'SpdxDocument'));
  const holder = graph[documentAt];
  const formerId = (holder && elementId(holder)) ?? null;
  const verified = graph.some((obj) => obj['verifiedUsing'] !== undefined);
  const references = input.renames.size === 0 ? 0 : referencesTo(current, input.renames.keys());

  const known = new Set<string>();
  for (const obj of graphOf(initial)) {
    const id = elementId(obj);
    if (id !== undefined) known.add(id);
  }
  const originOf = (id: string): string => input.renames.get(id) ?? id;
  const takesInfo = (obj: JsonObject, at: number): boolean => at === documentAt || (typeof obj['spdxId'] === 'string' && !known.has(originOf(obj['spdxId'])));
  if (!holder && !graph.some(takesInfo)) return { document: current, edits: { ...NO_NEW_INFO, verified, references } };

  const taken = new Set<string>();
  for (const obj of graph) {
    const id = elementId(obj);
    if (id !== undefined) taken.add(id);
  }
  const renamed = holder ? graph.filter((obj, at) => at === documentAt || isKindOf(primaryType(obj), 'software_Sbom')).flatMap((obj) => elementId(obj) ?? []) : [];
  const { names, documentId, infoId, added, listed } = exportedParts({
    formerId,
    firstId: formerId === null ? null : originOf(formerId),
    renamed,
    specVersion: specVersionIn(holder ?? graph.find((obj) => obj['creationInfo'] !== undefined), (id) => graph.find((obj) => obj['@id'] === id)),
    taken,
  }, input);

  const graphWithNewCreationInfo = graphOf(renameReferences(withGraph(current, graph.map((obj, at) => {
    const id = elementId(obj);
    const name = id === undefined ? undefined : names.get(id);
    let copy = takesInfo(obj, at) ? withKey(obj, 'creationInfo', infoId) : obj;
    if (name !== undefined) copy = withKey(copy, typeof obj['spdxId'] === 'string' ? 'spdxId' : '@id', name);
    return copy;
  })), names)).slice();

  const documentObject = graphWithNewCreationInfo[documentAt];
  const elements = documentObject?.['element'];
  if (documentObject && Array.isArray(elements)) graphWithNewCreationInfo[documentAt] = withKey(documentObject, 'element', [...elements, ...listed]);

  return { document: withGraph(current, [...graphWithNewCreationInfo, ...added]), edits: { newInfo: holder ? 'document' : 'created', documentId, verified, references } };
}
