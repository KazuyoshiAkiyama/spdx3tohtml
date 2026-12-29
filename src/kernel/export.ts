// What an export changes in an edited document: withNewCreationInfo of src/model/edited-export.ts as operations, from what kernel/src/edited_export.rs answers.
import { exportedParts, NO_NEW_INFO, specVersionIn, type ExportClock, type ExportedEdits } from '../model/edited-export.ts';
import type { Kernel, Operation } from './kernel.ts';
import { elementAt, elementsJson, idOfNode, nodesOfId, renameOperations } from './view.ts';
import type { JsonObject } from '../model/json.ts';
import { NOT_JUDGED } from '../model/vex.ts';

interface Facts { document: number | null; firstId: string | null; info: number | null; verified: boolean; references: number }

// Null if the document has the content that was read. `judged` has the ids of the assessments that the user judged.
export function newCreationInfo(kernel: Kernel, clock: ExportClock, judged = NOT_JUDGED): { operations: Operation[]; edits: ExportedEdits } | null {
  const { call, list, text } = kernel.calls;
  if (call('edited') === 0) return null;
  const named = list(0), created = list(1), { document, firstId, info, verified, references } = JSON.parse(text()) as Facts;
  const made = [...created, ...[...judged].flatMap((id) => nodesOfId(kernel, id)[0] ?? [])];
  if (document === null && made.length === 0) return { operations: [], edits: { ...NO_NEW_INFO, verified, references } };
  const formerId = document === null ? null : idOfNode(kernel, document), holder = shortElement(kernel, document ?? info), fresh = new Set<string>();
  const { names, documentId, infoId, added, listed } = exportedParts({
    formerId,
    firstId,
    renamed: document === null ? [] : [...named].flatMap((node) => idOfNode(kernel, node) ?? []),
    specVersion: specVersionIn(holder, (id) => [...nodesOfId(kernel, id)].map((node) => elementAt(kernel, node)).find((element) => element['@id'] === id)),
    taken: { has: (id) => fresh.has(id) || nodesOfId(kernel, id).length > 0, add: (id) => fresh.add(id) },
  }, clock);
  const takers = new Set(document === null ? made : [document, ...made]), lister = Array.isArray(holder?.['element']) ? document : null;
  return {
    operations: [
      ...Array.from(takers, (node): Operation => ({ do: 'set', node, key: 'creationInfo', text: JSON.stringify(infoId) })),
      ...Array.from(names).flatMap(([id, name]) => renameOperations(kernel, nodesOfId(kernel, id)[0]!, id, name)),
      ...(lister === null ? [] : listed.map((id): Operation => ({ do: 'insert', node: lister, key: 'element', text: JSON.stringify(id) }))),
      ...added.map((element): Operation => ({ do: 'append', text: JSON.stringify(element) })),
    ],
    edits: { newInfo: document === null ? 'created' : 'document', documentId, verified, references },
  };
}

// An SpdxDocument can list every element, so it comes without the items of its `element`.
function shortElement(kernel: Kernel, node: number | null): JsonObject | undefined {
  return node === null ? undefined : (JSON.parse(elementsJson(kernel, [node], true)) as JsonObject[])[0];
}
