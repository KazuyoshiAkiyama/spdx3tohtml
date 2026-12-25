// The rows of a view as the table page reads them. Cells are made when they are drawn.
import type { Cell, CellKind } from '../src/model/cell.ts';
import { parseDocument } from '../src/model/document.ts';
import { documentIndex } from '../src/model/index.ts';
import type { Cells } from '../src/model/table-cells.ts';
import { TAB_CELL_KINDS, type KnownColumnId, type Row } from '../src/model/tables.ts';
import { vexFindings, type VexFindings } from '../src/model/vex.ts';
import { webAddress } from '../src/model/web-address.ts';
import { NONE, turn, word, type GivenCell, type Kernel, type RowBatch } from './kernel.ts';

export type KernelTab = 'packages' | 'files';

interface Part {
  text: string;
  second: string;
  number: number;
}

// The cells of the two columns that TypeScript computes, by element.
export type Given = Readonly<Record<'vex' | 'vulnerabilities', (index: number) => Cell>>;

const utf8 = new TextDecoder('utf-8', { ignoreBOM: true });

// The columns of kernel/src/columns.rs, each with the property that it shows.
const PROPERTY = {
  name: '', id: '', type: '', version: 'software_packageVersion', supplier: 'suppliedBy', originator: 'originatedBy', download: 'software_downloadLocation', hashes: 'verifiedUsing',
  homePage: 'software_homePage', concluded: '', declared: '', copyright: 'software_copyrightText', purl: '', cpe: '', notice: '', comment: 'comment', purpose: 'software_primaryPurpose',
  files: '', dependencyCount: '', dependencies: '', vex: '', vulnerabilities: '', kind: '', package: '', fromFile: 'software_snippetFromFile', contentType: 'contentType',
} satisfies Partial<Record<KnownColumnId, string>>;
type KernelColumn = keyof typeof PROPERTY;
const HASH_SHOWN = 12;

const firstLine = (text: string): string => text.split(/\r?\n/, 1)[0] ?? '';

function cellOf(id: KernelColumn, kind: CellKind, index: number, parts: readonly Part[]): Cell {
  const key = PROPERTY[id], source = key === '' ? {} : { source: { index, key } };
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

export function rowsOf(side: Kernel, tab: KernelTab, from: number, count: number, given: Given): Row[] {
  const { words, bytes }: RowBatch = side.rows(from, count), kinds = TAB_CELL_KINDS[tab];
  const ids = side.columnsOf(tab) as readonly KernelColumn[], ends = words.subarray(count * 3, count * (3 + ids.length)), parts = words.subarray(count * (3 + ids.length));
  const partAt = (at: number): Part => {
    const start = at === 0 ? 0 : word(parts, at * 3 - 2), text = word(parts, at * 3), second = word(parts, at * 3 + 1), number = word(parts, at * 3 + 2);
    return { text: utf8.decode(bytes.subarray(start, text)), second: utf8.decode(bytes.subarray(text, second)), number };
  };
  return Array.from({ length: count }, (_, row) => {
    const index = word(words, row * 3);
    let made: Cells | undefined;
    const make = (): Cells => Object.fromEntries(ids.map((id, column) => {
      if (id === 'vex' || id === 'vulnerabilities') return [id, given[id](index)];
      const at = row * ids.length + column, from = at === 0 ? 0 : word(ends, at - 1);
      return [id, cellOf(id, kinds[id]!, index, Array.from({ length: word(ends, at) - from }, (_, i) => partAt(from + i)))];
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

// The rule of today runs on the part of the document that it reads. A turn stands between its steps, which vexFindings alone cannot have inside.
export async function readFindings(side: Kernel): Promise<Findings> {
  const { nodes, graph } = side.security();
  await turn();
  const document = parseDocument(`{"@graph":${graph}}`);
  await turn();
  documentIndex(document);
  await turn();
  const found = vexFindings(document);
  await turn();
  const findings = findingsOf(nodes, graph, found);
  side.give(findings.cells);
  return findings;
}

// The findings after an edit. Most edits leave them as they were.
export function findingsAfter(side: Kernel, before: Findings): Findings {
  const { nodes, graph } = side.security();
  if (graph === before.graph && nodes.join() === before.nodes.join()) return before;
  const findings = findingsOf(nodes, graph, vexFindings(parseDocument(`{"@graph":${graph}}`)));
  side.give(findings.cells);
  return findings;
}
