// The edits of the table, made by the TypeScript of src/model/ on the few elements that they read. Removing is in the kernel, because any number of elements can name the removed one.
import { cellEditor, PROTECTED, type CellEditor, type CellValue } from '../model/cell-edit.ts';
import type { CellSource } from '../model/cell.ts';
import { isReadOnly } from '../model/classify.ts';
import { graphOf, parseDocument, type SpdxDocument } from '../model/document.ts';
import { changesReadOnly, createElement, setProperty } from '../model/edit.ts';
import { referenceIds } from '../model/integrity.ts';
import { argument, wordsAsBytes, type Bytes, type Kernel } from './kernel.ts';
import { findingsAfter, type Findings, type Given } from './rows.ts';

// The names have the order of `change_of` in kernel/src/edits.rs. `text` is JSON, or the id of a rename.
const OPERATIONS = ['append', 'set', 'unset', 'rename'] as const;
export interface Operation {
  do: typeof OPERATIONS[number];
  node?: number;
  key?: string;
  text?: string;
}

function elements({ calls }: Kernel, nodes: Iterable<number>): string {
  calls.put(wordsAsBytes(nodes));
  calls.call('elements');
  return calls.text();
}

function frame({ calls }: Kernel): number[] {
  calls.call('frame');
  return [...calls.words()];
}

// The nodes that have the id, and whether those or an object inside a node have it.
function defined({ calls }: Kernel, id: string): { nodes: Uint32Array; isDefined: boolean } {
  calls.put(new TextEncoder().encode(id));
  return { isDefined: calls.call('defined') === 1, nodes: calls.words() };
}

export const operationsArgument = (operations: readonly Operation[]): Bytes => argument(operations.flatMap(({ do: name, node = 0, key = '', text = '' }) => [OPERATIONS.indexOf(name), node, key, text]));

// Gives the nodes that the operations were for.
export function change({ calls }: Kernel, operations: readonly Operation[]): Uint32Array {
  calls.put(operationsArgument(operations));
  calls.accepted(calls.call('edit'));
  return calls.words();
}

export function removeNode({ calls }: Kernel, node: number): void {
  calls.accepted(calls.call('remove_node', node));
}

// What is kept for each version, as long as the kernel has the version. get and set are for the shown one.
export function perVersion<T>(side: Kernel, kept = new Map<number, T>()) {
  return {
    get: (): T | undefined => kept.get(side.facts().version),
    set(value: T): void {
      const { version, versions } = side.facts();
      for (const old of kept.keys()) if (!versions.includes(old)) kept.delete(old);
      kept.set(version, value);
    },
  };
}

// shortcut: a document that lists its elements in `element` crosses as a whole with each new one, until the kernel offers Change::insert of spdx3-rs.
export function editing(side: Kernel, first: Findings) {
  const findings = perVersion<Findings>(side);
  findings.set(first);
  const now = (): Findings => {
    const found = findings.get();
    if (!found) throw new Error('The version has no findings');
    return found;
  };
  // `ids` are defined in the document, outside of the nodes.
  const partOf = (nodes: Iterable<number>, ids: readonly string[] = []): SpdxDocument => {
    const known = elements(side, nodes).slice(1, -1), stubs = ids.map((spdxId) => JSON.stringify({ spdxId }));
    return parseDocument(`{"@graph":[${[known, ...stubs].filter((text) => text !== '').join()}]}`);
  };
  const elementOf = (node: number) => graphOf(partOf([node]))[0]!;

  function operationsOf(nodes: readonly number[], before: SpdxDocument, after: SpdxDocument): Operation[] {
    const old = graphOf(before);
    return graphOf(after).flatMap((element, at): Operation[] => {
      const former = old[at];
      if (!former) return [{ do: 'append', text: JSON.stringify(element) }];
      if (former === element) return [];
      const node = nodes[at]!, keys = new Set([...Object.keys(former), ...Object.keys(element)]);
      return [...keys].filter((key) => former[key] !== element[key]).map((key) => (element[key] === undefined ? { do: 'unset', node, key } : { do: 'set', node, key, text: JSON.stringify(element[key]) }));
    });
  }

  function make(edit: () => void): void {
    const before = now();
    edit();
    findings.set(findingsAfter(side, before));
  }

  return {
    given: (): Given => now().given,
    editor: ({ index, key }: CellSource): CellEditor => cellEditor(partOf([index]), { index: 0, key }),

    // False if the value is refused, as editCell of src/app/edit-commands.ts.
    set({ index, key }: CellSource, value: CellValue): boolean {
      const isId = key === 'spdxId' || key === '@id';
      const others = isId && typeof value === 'string' && defined(side, value).nodes.some((node) => node !== index);
      if (PROTECTED.has(key) && (typeof value !== 'string' || value.trim() === '' || others)) return false;
      const element = elementOf(index), former = element[key], { document } = side.facts();
      if (isId && typeof former === 'string' && former !== value && !isReadOnly(element) && defined(side, former).nodes.length === 1) {
        make(() => change(side, [{ do: 'rename', node: index, text: String(value) }]));
        return true;
      }
      const nodes = [...new Set([index, document ?? index])].sort((a, b) => a - b), at = nodes.indexOf(index);
      const ids = referenceIds(key, value).filter((id) => defined(side, id).isDefined);
      const before = partOf(nodes, ids), after = setProperty(before, at, key, value);
      if (changesReadOnly(before, after, at)) return false;
      make(() => change(side, operationsOf(nodes, before, after)));
      return true;
    },
    // Gives the node of the new element.
    add(type: string, name: string, newId?: () => string): number {
      const nodes = frame(side), before = partOf(nodes);
      let node = 0;
      make(() => { node = change(side, operationsOf(nodes, before, createElement(before, { type, name }, newId))).at(-1)!; });
      return node;
    },
    // False for an element that cannot be edited.
    remove(node: number): boolean {
      if (isReadOnly(elementOf(node))) return false;
      make(() => removeNode(side, node));
      return true;
    },
    undo: () => side.step(false),
    redo: () => side.step(true),
  };
}
