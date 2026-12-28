import { isKindOf, primaryType } from '../../src/model/classify.ts';
import { elementId, graphOf, withGraph, type SpdxDocument } from '../../src/model/document.ts';
import { exportedParts, NO_NEW_INFO, specVersionIn, type ExportClock, type ExportedEdits, type Renames } from '../../src/model/edited-export.ts';
import { documentIndex } from '../../src/model/index.ts';
import { renameReferences, withKey } from '../../src/model/integrity.ts';
import type { JsonObject } from '../../src/model/json.ts';
import { relationshipsOf } from '../../src/model/links.ts';
import { rootJson } from './document.ts';
import { eachReferrer } from './links.ts';

interface EditedExportInput extends ExportClock {
  renames: Renames;
}

export interface EditedExport {
  document: SpdxDocument;
  edits: ExportedEdits;
}

export function sameDocument(initial: SpdxDocument, current: SpdxDocument): boolean {
  if (initial === current) return true;
  const [before, after] = [graphOf(initial), graphOf(current)];
  return before.length === after.length && rootJson(initial, []) === rootJson(current, []) && before.every((obj, at) => obj === after[at] || JSON.stringify(obj) === JSON.stringify(after[at]));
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
