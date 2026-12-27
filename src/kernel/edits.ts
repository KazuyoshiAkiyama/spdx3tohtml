// The edits of the table and the details panel, made by the TypeScript of src/model/ on the few elements that they read. Removing an element is in the kernel, because any number of elements can name the removed one.
import { cellEditor, type CellEditor } from '../model/cell-edit.ts';
import type { CellSource } from '../model/cell.ts';
import { isReadOnly, primaryType } from '../model/classify.ts';
import { graphOf, parseDocument, type SpdxDocument } from '../model/document.ts';
import { changesReadOnly, createElement, removeProperty, setProperty } from '../model/edit.ts';
import { referenceIds } from '../model/integrity.ts';
import type { Json } from '../model/json.ts';
import type { Candidate } from '../model/suggest.ts';
import { candidatesOf } from './details.ts';
import { operationsArgument, type Kernel, type Operation } from './kernel.ts';
import { findingsAfter, type Findings, type Given } from './rows.ts';
import { defined, elementsJson } from './view.ts';

function frame({ calls }: Kernel): number[] {
  calls.call('frame');
  return [...calls.words()];
}

// JSON.stringify writes a lone surrogate, and nothing else, as \ud800 to \udfff.
const HALF = /(?<!\\)(?:\\\\)*\\ud[89a-f]/g;
const halvesOf = ({ do: name, key = '', text = '' }: Operation): number => [JSON.stringify(key), name === 'rename' ? JSON.stringify(text) : text].join().match(HALF)?.length ?? 0;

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
// `replaced` is told how many lone surrogates of an edit became U+FFFD.
export function editing(side: Kernel, first: Findings, replaced?: (count: number) => void) {
  const findings = perVersion<Findings>(side);
  findings.set(first);
  const now = (): Findings => {
    const found = findings.get();
    if (!found) throw new Error('The version has no findings');
    return found;
  };
  // `ids` are defined in the document, outside of the nodes.
  const partOf = (nodes: Iterable<number>, ids: readonly string[] = []): SpdxDocument => {
    const known = elementsJson(side, nodes).slice(1, -1), stubs = ids.map((spdxId) => JSON.stringify({ spdxId }));
    return parseDocument(`{"@graph":[${[known, ...stubs].filter((text) => text !== '').join()}]}`);
  };
  const isTaken = (id: string, node: number): boolean => defined(side, id).nodes.some((other) => other !== node);
  // The lists of the shown version, because the fields of the next element offer the same ones.
  let lists = { version: -1, of: new Map<string, readonly Candidate[]>() };
  const candidates = (type: string, key: string): readonly Candidate[] => {
    const { version } = side.facts(), mark = `${type}\0${key}`;
    if (lists.version !== version) lists = { version, of: new Map() };
    const list = lists.of.get(mark) ?? candidatesOf(side, type, key);
    lists.of.set(mark, list);
    return list;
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

  function withFindings<T>(edit: () => T): T {
    const before = now(), result = edit();
    findings.set(findingsAfter(side, before));
    return result;
  }

  // Gives the nodes that the operations were for.
  function make(operations: readonly Operation[]): Uint32Array {
    const nodes = withFindings(() => change(side, operations)), halves = operations.reduce((sum, operation) => sum + halvesOf(operation), 0);
    if (halves > 0) replaced?.(halves);
    return nodes;
  }

  function apply(nodes: readonly number[], before: SpdxDocument, after: SpdxDocument, at: number): boolean {
    if (changesReadOnly(before, after, at)) return false;
    make(operationsOf(nodes, before, after));
    return true;
  }

  return {
    given: (): Given => now().given,
    editor({ index, key }: CellSource): CellEditor {
      const part = partOf([index]), editor = cellEditor(part, { index: 0, key });
      return editor.kind === 'text' ? { ...editor, candidates: () => candidates(primaryType(graphOf(part)[0]!), key) } : editor;
    },

    isTaken,
    candidates,

    // set, unset and remove give false for what is read-only.
    set({ index, key }: CellSource, value: Json): boolean {
      const element = elementOf(index), former = element[key], { document } = side.facts();
      if (key === (typeof element['spdxId'] === 'string' ? 'spdxId' : '@id') && typeof former === 'string' && typeof value === 'string' && former !== value && !isReadOnly(element) && !isTaken(former, index)) {
        make([{ do: 'rename', node: index, text: value }]);
        return true;
      }
      // The SpdxDocument can name every element, so it is read only for a value with references, whose unknown ids it must import.
      const named = referenceIds(key, value), nodes = [...new Set([index, named.length > 0 ? document ?? index : index])].sort((a, b) => a - b), at = nodes.indexOf(index);
      const before = partOf(nodes, named.filter((id) => defined(side, id).isDefined));
      return apply(nodes, before, setProperty(before, at, key, value), at);
    },
    unset(node: number, key: string): boolean {
      const before = partOf([node]);
      return apply([node], before, removeProperty(before, 0, key), 0);
    },
    // Gives the node of the new element.
    add(type: string, name: string, newId?: () => string): number {
      const nodes = frame(side), before = partOf(nodes);
      return make(operationsOf(nodes, before, createElement(before, { type, name }, newId))).at(-1)!;
    },
    remove(node: number): boolean {
      if (isReadOnly(elementOf(node))) return false;
      withFindings(() => removeNode(side, node));
      return true;
    },
  };
}
