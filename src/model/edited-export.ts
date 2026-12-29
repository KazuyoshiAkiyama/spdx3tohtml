import { bareObject, isNode, type JsonObject } from './json.ts';
import { editedStem } from './export-name.ts';

export const TOOL_NAME = 'spdx3tohtml';
// Begins the comment of each CreationInfo that an export writes.
export const EDITED_WITH = `Edited with ${TOOL_NAME} `;

const FALLBACK_SPEC_VERSION = '3.0.1';

type PageId = string;
type FileId = string;
export type Renames = ReadonlyMap<PageId, FileId>;

export interface ExportClock {
  now: Date;
  version: string;
}

// What the notice after an export says of an edited document.
export interface ExportedEdits {
  newInfo: 'document' | 'created' | 'none';
  documentId: string | null;
  verified: boolean;
  references: number;
}

export const NO_NEW_INFO = { newInfo: 'none', documentId: null } as const;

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
  info['comment'] = `${EDITED_WITH}${version}.${firstId === null ? '' : ` Original document: ${firstId}`}`;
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
