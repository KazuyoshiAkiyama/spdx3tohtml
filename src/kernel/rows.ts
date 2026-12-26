// The rows of a view as the table page reads them. Cells are made when they are drawn.
import type { Cell, CellKind } from '../model/cell.ts';
import { parseDocument } from '../model/document.ts';
import { documentIndex } from '../model/index.ts';
import type { Cells } from '../model/table-cells.ts';
import { TAB_CELL_KINDS, type KnownColumnId, type Row } from '../model/tables.ts';
import type { GridTab } from '../model/tabs.ts';
import { vexFindings, type VexFindings } from '../model/vex.ts';
import { webAddress } from '../model/web-address.ts';
import { NONE, utf8, word, type Column, type Kernel } from './kernel.ts';
import { giveCells, rowBatch, type GivenCell } from './view.ts';

interface Part {
  text: string;
  second: string;
  number: number;
}

// The cells of the two columns that TypeScript computes, by element.
export type Given = Readonly<Record<'vex' | 'vulnerabilities', (index: number) => Cell>>;

const HASH_SHOWN = 12;

const firstLine = (text: string): string => text.split(/\r?\n/, 1)[0] ?? '';

function cellOf({ name: id, property }: Column, kind: CellKind, index: number, parts: readonly Part[]): Cell {
  const source = property === '' ? {} : { source: { index, key: property } };
  const [{ text, number } = { text: '', number: 0 }] = parts;
  if (kind === 'number') return { kind, value: number };
  if (kind === 'chips') return { kind, chips: parts.map((part) => ({ index: part.number === NONE ? null : part.number, id: part.second, label: part.text })), withoutPackage: id === 'package' && parts.length === 0, ...source };
  if (id === 'notice') return { kind: 'overflow', first: firstLine(text), values: parts.map((part) => part.text) };
  if (id === 'hashes') return { kind: 'overflow', first: text.length > number + HASH_SHOWN ? `${text.slice(0, number + HASH_SHOWN)}…` : text, values: parts.map((part) => part.text), ...source };
  if (id === 'id') return { kind: 'text', text, identifier: true, ...(number === 0 ? {} : { source: { index, key: number === 1 ? 'spdxId' : '@id' } }) };
  if (id === 'name') return number === 1 ? { kind: 'link', text, identifier: true } : { kind: 'link', text };
  if (id === 'copyright' || id === 'comment') { const cut = firstLine(text); return { kind: 'text', text: cut, ...(cut === text ? {} : { whole: text }), ...source }; }
  if (id === 'download') { const href = webAddress(text); return { kind: 'text', text, ...(href === null ? {} : { href }), ...source }; }
  return { kind: 'text', text, ...source };
}

export function rowsOf(side: Kernel, tab: GridTab, from: number, count: number, given: Given): Row[] {
  const { rows, ends, firstEnds, secondEnds, numbers, bytes } = rowBatch(side, from, count), kinds = TAB_CELL_KINDS[tab], columns = side.columnsOf(tab);
  const startAt = (list: Uint32Array, at: number): number => (at === 0 ? 0 : word(list, at - 1));
  const partAt = (at: number): Part => {
    const middle = word(firstEnds, at);
    return { text: utf8.decode(bytes.subarray(startAt(secondEnds, at), middle)), second: utf8.decode(bytes.subarray(middle, word(secondEnds, at))), number: word(numbers, at) };
  };
  return Array.from({ length: count }, (_, row) => {
    const index = word(rows, row);
    let made: Cells | undefined;
    const make = (): Cells => Object.fromEntries(columns.map((column, i) => {
      const id = column.name as KnownColumnId;
      if (id === 'vex' || id === 'vulnerabilities') return [id, given[id](index)];
      const at = row * columns.length + i, from = startAt(ends, at);
      return [id, cellOf(column, kinds[id]!, index, Array.from({ length: word(ends, at) - from }, (_, i) => partAt(from + i)))];
    }));
    return { key: String(index), index, marked: false, cells: () => (made ??= make()) };
  });
}

// What the kernel gives of the document for vexFindings, and the cells that come from it.
export interface Findings {
  nodes: Uint32Array;
  graph: string;
  cells: GivenCell[];
  given: Given;
}

function findingsOf(nodes: Uint32Array, graph: string, found: VexFindings): Findings {
  const inWhole = <T>(map: ReadonlyMap<number, T>): Map<number, T> => new Map(Array.from(map, ([at, value]) => [word(nodes, at), value]));
  const badges = inWhole(found.badges), byProduct = inWhole(found.byProduct);
  const labels = (index: number) => (byProduct.get(index) ?? []).map(({ key, vulnerability, claims }) => {
    const status = claims.at(-1)?.status;
    return { key, label: vulnerability, ...(status === undefined ? {} : { status }) };
  });
  const cells: GivenCell[] = [
    ...Array.from(badges, ([element, statuses]) => ({ tab: 'packages' as const, column: 'vex', element, items: statuses.map(({ status, count }) => ({ value: status, shown: `${status} ${count}` })) })),
    ...Array.from(byProduct.keys(), (element) => ({ tab: 'packages' as const, column: 'vulnerabilities', element, items: labels(element).map(({ label, status }) => ({ value: label, shown: status === undefined ? label : `${label} ${status}` })) })),
  ];
  return { nodes, graph, cells, given: { vex: (index) => ({ kind: 'statuses', statuses: badges.get(index) ?? [] }), vulnerabilities: (index) => ({ kind: 'findings', findings: labels(index) }) } };
}

// The elements that the findings about vulnerabilities come from, as nodes and as the JSON of a graph.
function security({ calls }: Kernel): { nodes: Uint32Array; graph: string } {
  calls.call('security');
  return { nodes: calls.words(), graph: calls.text() };
}

// The rule of src/model/vex.ts runs on the part of the document that it reads. A caller can end the task between the steps, but not inside vexFindings.
export function* readFindings(side: Kernel): Generator<void, Findings> {
  const { nodes, graph } = security(side);
  yield;
  const document = parseDocument(`{"@graph":${graph}}`);
  yield;
  documentIndex(document);
  yield;
  const found = vexFindings(document);
  yield;
  const findings = findingsOf(nodes, graph, found);
  giveCells(side, findings.cells);
  return findings;
}

// The findings after an edit.
export function findingsAfter(side: Kernel, before: Findings): Findings {
  const { nodes, graph } = security(side);
  if (graph === before.graph && nodes.join() === before.nodes.join()) return before;
  const findings = findingsOf(nodes, graph, vexFindings(parseDocument(`{"@graph":${graph}}`)));
  giveCells(side, findings.cells);
  return findings;
}
