import type { SpdxDocument } from './document.ts';
import { documentIndex } from './index.ts';
import type { JsonObject } from './json.ts';
import { needleOf, objectMatches, type Filter } from './query.ts';
import type { Cell } from './cell.ts';
import { activeColumns, cellText, showsIdentifier, type ColumnFilters, type ColumnId, type Facet, type Row, type TableSort } from './tables.ts';

const CELL_ORDER = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

const UNTESTED = 0;
const MATCHES = 1;
const MISSES = 2;

export function shownRows(doc: SpdxDocument, rows: readonly Row[], filter: Filter, sort: TableSort | null): readonly Row[] {
  const graph = documentIndex(doc).graph;
  const needle = needleOf(filter.query);
  let kept = rows;
  if (needle !== '' || filter.type !== '') {
    const typed = { query: '', type: filter.type };
    const query = { query: needle, type: '' };
    let tested: Uint8Array | undefined;
    const matches = (row: Row, obj: JsonObject): boolean => {
      if (row.index === null) return objectMatches(obj, query);
      tested ??= new Uint8Array(graph.length);
      if (tested[row.index] === UNTESTED) tested[row.index] = objectMatches(obj, query) ? MATCHES : MISSES;
      return tested[row.index] === MATCHES;
    };
    kept = rows.filter((row) => {
      const obj = row.index === null ? row.removedElement : graph[row.index];
      if (obj ? !objectMatches(obj, typed) : filter.type !== '') return false;
      if (needle === '' || (obj && matches(row, obj))) return true;
      return Object.values(row.cells).some((cell) => cellText(cell).toLowerCase().includes(needle));
    });
  }
  if (sort === null) return kept;
  const flip = sort.direction === 'asc' ? 1 : -1;
  const keyed = kept.map((row, at) => ({ row, at, cell: row.cells[sort.column], text: cellText(row.cells[sort.column]) }));
  return keyed.sort((left, right) => {
    const a = left.cell;
    const b = right.cell;
    let compared: number;
    if (a?.kind === 'number' && b?.kind === 'number') compared = (a.value - b.value) * flip;
    else if (left.text === '' || right.text === '') compared = left.text === right.text ? 0 : left.text === '' ? 1 : -1;
    else compared = CELL_ORDER.compare(left.text, right.text) * flip;
    return compared || left.at - right.at;
  }).map(({ row }) => row);
}

function filterValues(cell: Cell | undefined): readonly string[] {
  if (cell?.kind === 'chips') {
    const labels = cell.unowned ? [] : [...new Set(cell.chips.map((chip) => chip.label))];
    return labels.length > 0 ? labels : [''];
  }
  if (cell?.kind === 'statuses') return cell.statuses.length > 0 ? cell.statuses.map(({ status }) => status) : [''];
  if (cell?.kind === 'change') return [cell.change];
  if (cell?.kind === 'findings') return cell.findings.length > 0 ? [...new Set(cell.findings.map(({ label }) => label))] : [''];
  return [cellText(cell)];
}

function identifierValues(cell: Cell | undefined): readonly string[] {
  if (cell?.kind === 'chips') return cell.chips.filter(showsIdentifier).map((chip) => chip.label);
  return (cell?.kind === 'text' || cell?.kind === 'jump') && cell.identifier ? [cell.text] : [];
}

export function filterRows(rows: readonly Row[], filters: ColumnFilters, except?: ColumnId): readonly Row[] {
  const tests = activeColumns(filters).filter((column) => column !== except).map((column) => {
    const filter = filters[column];
    const needle = filter?.contains.trim().toLowerCase() ?? '';
    const allowed = filter?.values ? new Set(filter.values) : null;
    return (row: Row): boolean => {
      const cell = row.cells[column];
      if (needle !== '' && !cellText(cell).toLowerCase().includes(needle)) return false;
      return allowed === null || filterValues(cell).some((value) => allowed.has(value));
    };
  });
  if (tests.length === 0) return rows;
  return rows.filter((row) => tests.every((test) => test(row)));
}

export function searchRows(rows: readonly Row[], query: string): readonly Row[] {
  const needle = needleOf(query);
  if (needle === '') return rows;
  return rows.filter((row) => Object.values(row.cells).some((cell) => cellText(cell).toLowerCase().includes(needle)));
}

export function columnFacets(rows: readonly Row[], column: ColumnId): readonly Facet[] {
  const tally = new Map<string, number>();
  const identifiers = new Set<string>();
  for (const row of rows) {
    const cell = row.cells[column];
    for (const value of filterValues(cell)) tally.set(value, (tally.get(value) ?? 0) + 1);
    for (const value of identifierValues(cell)) identifiers.add(value);
  }
  return [...tally]
    .map(([value, count]): Facet => (identifiers.has(value) ? { value, count, identifier: true } : { value, count }))
    .sort((left, right) => (left.value === '' ? 1 : 0) - (right.value === '' ? 1 : 0) || CELL_ORDER.compare(left.value, right.value));
}

const narrows = (before: string, after: string): boolean => needleOf(after).includes(needleOf(before));

interface Stage<P> {
  from: readonly Row[];
  by: P;
  rows: readonly Row[];
}

// A stage runs again only when its rows or its setting changed, and on the rows it kept last when the new setting narrows the old one.
function stage<P>(was: Stage<P> | undefined, from: readonly Row[], by: P, run: (rows: readonly Row[], by: P) => readonly Row[], narrowing: (before: P, after: P) => boolean = () => false): Stage<P> {
  if (was?.from !== from) return { from, by, rows: run(from, by) };
  if (was.by === by) return was;
  return { from, by, rows: run(narrowing(was.by, by) ? was.rows : from, by) };
}

export interface TableView {
  query: string;
  type: string;
  sort: TableSort | null;
  within: string;
  filters: ColumnFilters;
}

interface Stages {
  typed: Stage<string>;
  found: Stage<string>;
  sorted: Stage<TableSort | null>;
  searched: Stage<string>;
  shown: Stage<ColumnFilters>;
}

// Keyed by the rows of a tab, so the stages go when the document that built those rows goes.
const stagesOf = new WeakMap<readonly Row[], Stages>();

export function viewRows(doc: SpdxDocument, all: readonly Row[], view: TableView): { searched: readonly Row[]; rows: readonly Row[] } {
  const was = stagesOf.get(all);
  // The header query narrows the rows before the sort, so that the sort always gets the rows in the order of the tab.
  const typed = stage(was?.typed, all, view.type, (rows, type) => shownRows(doc, rows, { query: '', type }, null));
  const found = stage(was?.found, typed.rows, view.query, (rows, query) => shownRows(doc, rows, { query, type: '' }, null), narrows);
  const sorted = stage(was?.sorted, found.rows, view.sort, (rows, sort) => shownRows(doc, rows, { query: '', type: '' }, sort));
  const searched = stage(was?.searched, sorted.rows, view.within, searchRows, narrows);
  const shown = stage(was?.shown, searched.rows, view.filters, filterRows);
  stagesOf.set(all, { typed, found, sorted, searched, shown });
  return { searched: searched.rows, rows: shown.rows };
}
