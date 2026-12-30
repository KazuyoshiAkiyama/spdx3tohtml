// The rows of a view as the table page reads them. Cells are made when they are drawn.
import { propertyCell, type Cell, type CellKind, type Chip } from '../model/cell.ts';
import { elementId, graphOf, parseDocument, refIds, type SpdxDocument } from '../model/document.ts';
import { documentIndex } from '../model/index.ts';
import type { DocumentSide } from '../model/diff-findings.ts';
import { cellOfRemovedRow, changeCell, changeOf } from '../model/diff-rows.ts';
import type { Json, JsonObject } from '../model/json.ts';
import { cellText, documentSections, TAB_CELL_KINDS, wholeText, withoutSource, type Cells, type DocumentSection, type KnownColumnId, type Row } from '../model/tables.ts';
import { displayName, gridTabFor, type GridTab, type TabId } from '../model/tabs.ts';
import { NO_VEX, NO_JUDGED_IDS, detailsOfClaim, groupLabel, overriddenClaims, SPDX_SOURCE, vexFindings, type Finding, type Statement, type VexStatement } from '../model/vex.ts';
import { LINK_PROPERTIES, webAddress } from '../model/web-address.ts';
import { NONE, utf8, word, type Column, type Kernel } from './kernel.ts';
import { changeInRow, classesOf, elementAt, giveCells, IDENTIFIER, keyOf, REMOVED, tableView, type GivenCell, type RowBatch, type TableView } from './view.ts';

interface Part {
  text: string;
  second: string;
  number: number;
}

// The cells that TypeScript computes: two columns of the packages, by element, and those of a finding, by its number. A finding has no product here if the product is a link to an element.
export type Given = Readonly<Record<'vex' | 'vulnerabilities', (index: number) => Cell>> & { finding(at: number): Cells; readonly flaws: ReadonlyMap<number, readonly Flaw[]>; readonly groups: ReadonlyMap<string, VulnerabilityGroup> };
// A vulnerability, also of no element: its elements, and the id by which the document names one that it does not have.
export interface VulnerabilityGroup { label: string; nodes: readonly number[]; outsideId: string | null }
// A finding of an element. `key` names its row, `group` the vulnerability, and `label` is the name of the vulnerability. `said` is the claim that counts, and `assessments` are the nodes that a judgment changes: all assessments with a status if they agree, and else the last one. Null if one of them is also about another vulnerability.
export interface Flaw { key: string; group: string; label: string; said?: Statement; assessments: readonly number[] | null }

const SUMMARY_KEYS = ['summary', 'statement', 'description', 'comment'];
export const SCOPE_TABS: readonly TabId[] = ['packages', 'files', 'licenses'];

const HASH_SHOWN = 12;

const firstLine = (text: string): string => text.split(/\r?\n/, 1)[0] ?? '';

function withAddress(cell: Cell): Cell {
  const href = cell.kind === 'text' ? webAddress(wholeText(cell)) : null;
  return cell.kind === 'text' && href !== null ? { ...cell, href } : cell;
}
const chipOf = ({ text, second, number }: Part): Chip => ({ index: number === NONE ? null : number, id: second, label: text });

function cellOf({ name: id, property, fact }: Column, kind: CellKind | undefined, index: number, parts: readonly Part[]): Cell {
  const source = property === '' ? {} : { source: { index, key: property } };
  const [{ text, second, number } = { text: '', second: '', number: 0 }] = parts;
  // The first part of the column of a property is the JSON of its value, and the others are what it names.
  if (kind === undefined) {
    const cell = propertyCell(parts.length === 0 ? {} : { [property]: JSON.parse(text) as Json }, index, property, fact, (_, source) => ({ kind: 'chips', chips: parts.slice(1).map(chipOf), withoutPackage: false, source }));
    return LINK_PROPERTIES.has(property) ? withAddress(cell) : cell;
  }
  if (kind === 'number') return { kind, value: number };
  if (kind === 'chips') return { kind, chips: parts.map(chipOf), withoutPackage: id === 'package' && parts.length === 0, ...source };
  if (id === 'notice') return { kind: 'overflow', first: firstLine(text), values: parts.map((part) => part.text) };
  if (id === 'hashes') return { kind: 'overflow', first: text.length > number + HASH_SHOWN ? `${text.slice(0, number + HASH_SHOWN)}…` : text, values: parts.map((part) => part.text), ...source };
  if (id === 'id') return { kind: 'text', text, identifier: true, ...(number === 0 ? {} : { source: { index, key: number === 1 ? 'spdxId' : '@id' } }) };
  if (id === 'name') return { ...(kind === 'link' ? { kind } : { kind: 'text', source: { index, key: 'name' } }), text, ...(number === NONE && { identifier: true }) };
  if (id === 'product') return { kind: 'link', text, ...(text === second && { identifier: true }), target: number };
  if (id === 'summary') return { kind: 'text', text, ...(text !== '' && { source: { index, key: SUMMARY_KEYS[number]! } }) };
  if (id === 'copyright' || id === 'comment') { const cut = firstLine(text); return { kind: 'text', text: cut, ...(cut === text ? {} : { whole: text }), ...source }; }
  const cell: Cell = { kind: 'text', text, ...source };
  return LINK_PROPERTIES.has(property) ? withAddress(cell) : cell;
}

// A finding has the comment, the id and the properties of its vulnerability, without a source, because its cells are not edited.
const findingCells = (own: Cells, finding: Cells): Cells => ({ ...Object.fromEntries(Object.entries(own).map(([id, cell]) => [id, cell && withoutSource(cell)])), ...finding });

// The rows whose cells are made together. The grid draws about 40 of the 1000 rows of a page.
const DRAWN = 50;

export function rowsOf(side: Kernel, view: TableView<GridTab>, from: number, count: number, given: Given, scope: number | null = null, givenOlder = given): Row[] {
  const { tab } = view, { made } = side.facts(), changes = side.changes();
  const kinds = TAB_CELL_KINDS[tab], columns = side.columnsOf(tab), first = view.rows(from, count, DRAWN), { rows, changes: codes } = first;
  const batches = [cellsIn(first)];

  const partners = { get(node: number): number | undefined { const found = side.calls.call('partner', node) >>> 0; return found === NONE ? undefined : found; } };

  function cellsIn({ rows: [nodes], changes: codes, ends, firstEnds, secondEnds, numbers, bytes }: RowBatch) {
    const isGone = (row: number): boolean => changeInRow(codes, row) === 'removed';
    const startAt = (list: Uint32Array, at: number): number => (at === 0 ? 0 : word(list, at - 1));
    const partAt = (at: number): Part => {
      const middle = word(firstEnds, at);
      return { text: utf8.decode(bytes.subarray(startAt(secondEnds, at), middle)), second: utf8.decode(bytes.subarray(middle, word(secondEnds, at))), number: word(numbers, at) };
    };
    // Rows of one node share its cells of properties, which can name thousands of elements. The kernel gives their parts with the first of them in a batch.
    const shared = new Map<number, Cell>();
    const cellAt = (row: number, i: number, node: number): Cell => {
      const at = row * columns.length + i, start = startAt(ends, at), column = columns[i]!;
      return cellOf(column, kinds[column.name as KnownColumnId], node, Array.from({ length: word(ends, at) - start }, (_, i) => partAt(start + i)));
    };
    return (row: number): Cells => Object.fromEntries(columns.filter(({ name }) => name !== 'change').map((column, i) => {
      const id = column.name as KnownColumnId, node = word(nodes, row);
      if (id === 'vex' || id === 'vulnerabilities') return [id, (isGone(row) ? givenOlder : given)[id](node)];
      if (kinds[id] !== undefined) return [id, cellAt(row, i, node)];
      let first = row;
      while (first > 0 && word(nodes, first - 1) === node && isGone(first - 1) === isGone(row)) first -= 1;
      const at = first * columns.length + i, cell = shared.get(at) ?? cellAt(first, i, node);
      shared.set(at, cell);
      return [id, cell];
    }));
  }
  function ownCells(row: number): Cells {
    const at = Math.floor(row / DRAWN);
    if (!batches[at] && side.facts().made !== made) throw new Error('The cells of these rows were not read before the document changed');
    const own = (batches[at] ??= cellsIn(view.rows(from + at * DRAWN, DRAWN, DRAWN)))(row % DRAWN);
    return tab === 'vulnerabilities' ? findingCells(own, (changeInRow(codes, row) === 'removed' ? givenOlder : given).finding(word(rows[1], row))) : own;
  }
  function make(row: number, { key, index, change }: Pick<Row, 'key' | 'index' | 'change'>): Cells {
    const own = ownCells(row);
    if (change === undefined) return own;
    if (change !== 'removed') return { ...own, change: changeCell(changeOf(changes!, tab, { key, index })!) };
    return { ...Object.fromEntries(Object.entries(own).map(([id, cell]) => [id, cell && cellOfRemovedRow(cell, partners)])), change: changeCell({ kind: change }) };
  }

  return Array.from({ length: count }, (_, row) => {
    const node = word(rows[0], row), change = changeInRow(codes, row), isGone = change === 'removed', index = node === NONE || isGone ? null : node;
    const known = { key: (isGone ? REMOVED : '') + keyOf(tab, node, word(rows[1], row), word(rows[2], row)), index, ...(change && { change }) };
    let made: Cells | undefined;
    return { ...known, marked: index !== null && index === scope && SCOPE_TABS.includes(tab), cells: () => (made ??= make(row, known)) };
  });
}

// The cells of the first row of an element in its tab.
export function cellsOf(side: Kernel, node: number, given: Given): Cells {
  const view = tableView(side, { tab: gridTabFor(elementAt(side, node)) }), { at } = view.find({ node })!;
  return rowsOf(side, view, at, 1, given)[0]!.cells();
}

// What the kernel gives of the document for vexFindings, and the cells that come from it.
export interface Findings {
  statements: readonly VexStatement[];
  // The ids of the assessments that the user judged since the page opened.
  judgedIds: ReadonlySet<string>;
  nodes: Uint32Array;
  graph: string;
  given: Given;
}

const listCell = (values: readonly string[], first = values[0] ?? ''): Cell => ({ kind: 'overflow', first, values });

// The cells of vulnerabilityRows of src/model/tables.ts that do not come from the element. A product in no tab with a scope is no link.
const cellsOfFinding = (elements: readonly JsonObject[]) => (finding: Finding): Cells => {
  const { vulnerability, product, claims, assessments } = finding, last = claims.at(-1), details = last ? detailsOfClaim(last) : [], overridden = overriddenClaims(finding);
  const productCell = (): Cells => {
    if (product === null) return { product: { kind: 'text', text: '' } };
    if (product.kind === 'unmatched') return { product: { kind: 'link', text: product.label, target: null } };
    if (product.kind === 'external') return { product: { kind: 'text', text: product.id, identifier: true } };
    const element = elements[product.index]!, name = displayName(element);
    return SCOPE_TABS.includes(gridTabFor(element)) ? {} : { product: { kind: 'text', text: name, ...(name === elementId(element) && { identifier: true }) } };
  };
  return {
    vulnerability: { kind: 'text', text: vulnerability },
    status: { kind: 'statuses', statuses: last ? [{ status: last.status }] : [] },
    conflict: listCell(overridden, overridden.length === 0 ? '' : `⚠ ${overridden[0]}`),
    ...productCell(),
    justification: { kind: 'text', text: last?.justification ?? '' },
    details: listCell(details, firstLine(details[0] ?? '')),
    assessments: listCell(assessments),
    source: { kind: 'text', text: last ? last.source ?? SPDX_SOURCE : '' },
  };
};

// Gives the kernel the cells for its order and its searches.
function findingsOf(side: Kernel, part: SecurityPart, document: SpdxDocument, of: DocumentSide = 'after', judgedIds: ReadonlySet<string> = NO_JUDGED_IDS): Findings {
  const { statements, nodes } = part;
  const found = vexFindings(document, statements, judgedIds);
  const inWhole = <T>(map: ReadonlyMap<number, T>): Map<number, T> => new Map(Array.from(map, ([at, value]) => [word(nodes, at), value]));
  const badges = inWhole(found.badges), byProduct = inWhole(found.byProduct);
  const isShared = graphOf(document).map((element) => refIds(element['from']).length > 1);
  const flaws = new Map(Array.from(byProduct, ([index, own]) => [index, own.map(({ key, group, vulnerability, claims }): Flaw => {
    const last = claims.at(-1), own = claims.filter(({ at }) => at !== null), agree = own.every(({ status }) => status === own[0]!.status), judged = (agree ? own : own.slice(-1)).map(({ at }) => at!);
    return { key, group, label: vulnerability, ...(last && { said: last }), assessments: judged.some((at) => isShared[at]) ? null : [...new Set(judged.map((at) => word(nodes, at)))] };
  })]));
  const labels = (index: number) => (flaws.get(index) ?? []).map(({ key, label, said }) => ({ key, label, ...(said && { status: said.status }) }));
  const groups = new Map<string, VulnerabilityGroup & { nodes: number[] }>();
  for (const { group, element, outsideId } of found.findings) {
    const known = groups.get(group) ?? { label: groupLabel(group), nodes: [], outsideId };
    groups.set(group, known);
    if (element !== null && !known.nodes.includes(word(nodes, element))) known.nodes.push(word(nodes, element));
  }
  const pairs = found.findings.map(({ element, product }) => [element === null ? NONE : word(nodes, element), product?.kind === 'element' ? word(nodes, product.index) : NONE] as const);
  // `given` is kept for each version, and would keep all elements if a function in here named them.
  const rows = found.findings.map(cellsOfFinding(graphOf(document)));
  // A row of the older document shows its statuses as one text.
  const itemsOf = (statuses: readonly { status: string; count: number }[]): GivenCell['items'] => {
    const items = statuses.map(({ status, count }) => ({ value: status, shown: `${status} ${count}` })), shown = items.map((item) => item.shown).join(', ');
    return of === 'after' ? items : [{ value: shown, shown }];
  };
  const cells: GivenCell[] = [
    ...Array.from(badges, ([element, statuses]) => ({ tab: 'packages' as const, column: 'vex', element, items: itemsOf(statuses) })),
    ...Array.from(byProduct.keys(), (element) => ({ tab: 'packages' as const, column: 'vulnerabilities', element, items: labels(element).map(({ label, status }) => ({ value: label, shown: status === undefined ? label : `${label} ${status}` })) })),
    ...rows.flatMap((cells, element) => Object.entries(cells).flatMap(([column, cell]) => {
      const shown = cellText(cell), isIdentifier = cell?.kind === 'text' && cell.identifier;
      return shown === '' && !isIdentifier ? [] : [{ tab: 'vulnerabilities' as const, column, element, items: [{ shown, value: shown, ...(isIdentifier && { textKind: IDENTIFIER }) }] }];
    })),
  ];
  giveCells(side, pairs, cells, of);
  return { ...part, judgedIds, given: { vex: (index) => ({ kind: 'statuses', statuses: badges.get(index) ?? [] }), vulnerabilities: (index) => ({ kind: 'findings', findings: labels(index) }), finding: (at) => rows[at]!, flaws, groups } };
}

// The elements that the findings about vulnerabilities come from, as nodes and as the JSON of a graph. Only statements need the packages.
type SecurityPart = Omit<Findings, 'given' | 'judgedIds'>;
export function security({ calls }: Kernel, statements: readonly VexStatement[], side: DocumentSide = 'after'): SecurityPart {
  calls.call('security', Number(statements.length > 0), Number(side === 'before'));
  return { statements, nodes: calls.words(), graph: calls.text() };
}

// The rule of src/model/vex.ts runs on the part of the document that it reads. A caller can end the task between the steps, but not inside vexFindings.
export function* readFindings(side: Kernel, statements: readonly VexStatement[] = NO_VEX, of: DocumentSide = 'after'): Generator<void, Findings> {
  const part = security(side, statements, of);
  yield;
  const document = parseDocument(`{"@graph":${part.graph}}`);
  yield;
  documentIndex(document);
  yield;
  vexFindings(document, statements);
  yield;
  return findingsOf(side, part, document, of);
}

// The findings after an edit.
export function findingsAfter(side: Kernel, before: Findings, judgedIds = before.judgedIds): Findings {
  const part = security(side, before.statements);
  if (judgedIds === before.judgedIds && part.graph === before.graph && part.nodes.join() === before.nodes.join()) return before;
  return findingsOf(side, part, parseDocument(`{"@graph":${part.graph}}`), 'after', judgedIds);
}

// The tab Document. The rules of documentSections run on the elements that it names.
export function documentTab(side: Kernel): readonly DocumentSection[] {
  const { calls: { call, words, text } } = side;
  call('document');
  const nodes = words(), { graph, root, context } = JSON.parse(text()) as { graph: JsonObject[]; root: JsonObject | null; context: Json };
  const elements = new Map(graph.map((element, i) => [word(nodes, i), element])), byId = new Map([...elements].reverse().map(([node, element]) => [elementId(element), node]));
  const { classes, counts } = classesOf(side), { document } = side.facts(), typeCounts = new Map<string, number>();
  classes.forEach((name, at) => typeCounts.set(name, (typeCounts.get(name) ?? 0) + word(counts, at)));
  return documentSections({
    root: { ...root, ...(context !== null && { '@context': context }) },
    document: document === null ? undefined : elements.get(document),
    lookup: { at: (node) => elements.get(node), first: (id) => byId.get(id) },
    typeCounts,
  });
}
