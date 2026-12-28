import { diffDocuments, type Change, type ChangesAt, type Detail, type DocumentDiff, type DiffLine } from './diff.ts';
import type { SpdxDocument } from './document.ts';
import { documentIndex } from './index.ts';
import type { Cells } from './table-cells.ts';
import { cellText, tabCounts, tabRows, withoutSource, type PropertyKeys, type Row, type TableLayout } from './tables.ts';
import { tabAt, tableIndexOf } from './table-index.ts';
import { GRID_TABS, type GridTab, type TabId } from './tabs.ts';
import type { Cell } from './cell.ts';
import type { VexStatement } from './vex.ts';

export interface DiffBase {
  name: string;
  doc: SpdxDocument;
}

const CHANGE_WIDTH = 420;
const SCOPED: ReadonlySet<GridTab> = new Set<GridTab>(['files', 'relationships', 'vulnerabilities']);

export function withChangeColumn(layout: TableLayout): TableLayout {
  return Object.fromEntries(GRID_TABS.map((tab) => {
    const [first, ...rest] = layout[tab].columns;
    const change = { id: 'change', kind: 'change', width: CHANGE_WIDTH } as const;
    return [tab, { ...layout[tab], columns: first ? [first, change, ...rest] : [change] }];
  })) as unknown as TableLayout;
}

export function detailLines(detail: Detail): readonly DiffLine[] {
  switch (detail.kind) {
    case 'relationship':
      return [{ sign: detail.change === 'added' ? '+' : '-', text: `${detail.type} ${detail.target}` }];
    case 'vex':
      return stepLines(detail.vulnerability, detail.before ?? '', detail.after ?? '');
    case 'property':
      return stepLines(detail.key, detail.before.join(', '), detail.after.join(', '));
    default: {
      const exhaustive: never = detail;
      return exhaustive;
    }
  }
}

function stepLines(name: string, before: string, after: string): readonly DiffLine[] {
  return [
    ...(before === '' ? [] : [{ sign: '-', text: `${name}: ${before}` } as const]),
    ...(after === '' ? [] : [{ sign: '+', text: `${name}: ${after}` } as const]),
  ];
}

export function changeOf(side: ChangesAt, tab: GridTab, row: Pick<Row, 'index' | 'key'>): Change | undefined {
  const element = row.index === null ? undefined : side.elements.get(row.index);
  if (tab === 'relationships') return side.edges.get(row.key);
  if (tab !== 'vulnerabilities') return element;
  const finding = side.findings.get(row.key);
  if (element?.kind !== 'changed' || finding?.kind === 'added' || finding?.kind === 'removed') return finding;
  return { ...element, details: [...element.details, ...(finding?.kind === 'changed' ? finding.details : [])] };
}

export function changeCell(change: Change): Cell {
  return {
    kind: 'change',
    change: change.kind,
    matchedBy: 'matchedBy' in change ? change.matchedBy : null,
    details: change.kind === 'changed' ? change.details.map(detailLines) : [],
  };
}

export function cellOfRemovedRow(cell: Cell, match: Pick<DocumentDiff['newPositionOf'], 'get'>): Cell {
  switch (cell.kind) {
    case 'chips':
      return { kind: 'chips', withoutPackage: cell.withoutPackage, chips: cell.chips.map((chip) => ({ ...chip, index: chip.index === null ? null : match.get(chip.index) ?? null })) };
    case 'findings':
      return { kind: 'findings', findings: cell.findings.map((finding) => ({ ...finding, key: null })) };
    case 'link':
    case 'statuses':
      return { kind: 'text', text: cellText(cell), ...(cell.kind === 'link' && cell.identifier ? { identifier: true as const } : {}) };
    default:
      return withoutSource(cell);
  }
}

const rowsByBase = new WeakMap<DiffBase, WeakMap<readonly Row[], readonly Row[]>>();

export function diffRows(base: DiffBase, doc: SpdxDocument, tab: GridTab, scope: number | null, keys: readonly string[], vex: readonly VexStatement[]): readonly Row[] {
  const rows = tabRows(doc, tab, scope, keys, vex);
  const cache = rowsByBase.get(base) ?? new WeakMap<readonly Row[], readonly Row[]>();
  rowsByBase.set(base, cache);
  const known = cache.get(rows);
  if (known) return known;
  const diff = diffDocuments(base.doc, doc, vex);
  const { graph } = documentIndex(base.doc);
  const mergedByCells = new WeakMap<Cells, Cells>();
  const shown = rows.map((row): Row => {
    const change = changeOf(diff.after, tab, row);
    if (!change) return row;
    const cell = changeCell(change);
    return {
      ...row,
      change: change.kind,
      cells: () => {
        const own = row.cells();
        let cells = mergedByCells.get(own);
        if (!cells) mergedByCells.set(own, (cells = { ...own, change: cell }));
        return cells;
      },
    };
  });
  const oldScope = scope === null || !SCOPED.has(tab) ? null : [...diff.newPositionOf].find(([, at]) => at === scope)?.[0];
  const gone = oldScope === undefined ? [] : tabRows(base.doc, tab, oldScope, keys, vex).filter((row) => changeOf(diff.before, tab, row)?.kind === 'removed');
  const removedRows = gone.map((row): Row => {
    const old = row.index === null ? undefined : graph[row.index];
    const cells = { ...Object.fromEntries(Object.entries(row.cells()).map(([id, cell]) => [id, cell && cellOfRemovedRow(cell, diff.newPositionOf)])), change: changeCell({ kind: 'removed' }) };
    return {
      key: `old:${row.key}`,
      index: null,
      marked: false,
      change: 'removed',
      ...(old ? { removedElement: old } : {}),
      cells: () => cells,
    };
  });
  const built = [...shown, ...removedRows];
  cache.set(rows, built);
  return built;
}

export function diffCounts(base: DiffBase, doc: SpdxDocument, scope: number | null, keys: PropertyKeys, vex: readonly VexStatement[]): Readonly<Record<TabId, number>> {
  const counts = { ...tabCounts(doc, scope, keys, vex) };
  const { before } = diffDocuments(base.doc, doc, vex);
  const tableIndex = tableIndexOf(base.doc);
  for (const at of before.elements.keys()) {
    const tab = tabAt(tableIndex, at);
    if (tab !== undefined && tab !== 'vulnerabilities' && tab !== 'relationships' && !(tab === 'files' && scope !== null)) counts[tab] += 1;
  }
  const rowCount = (tab: GridTab): number => diffRows(base, doc, tab, scope, keys[tab], vex).length;
  if (scope === null) return { ...counts, vulnerabilities: counts.vulnerabilities + before.findings.size, relationships: counts.relationships + before.edges.size };
  return { ...counts, files: rowCount('files'), vulnerabilities: rowCount('vulnerabilities'), relationships: rowCount('relationships') };
}

export function changeCounts(rows: readonly Row[]): Readonly<Record<'added' | 'removed' | 'changed', number>> {
  const counts = { added: 0, removed: 0, changed: 0 };
  for (const { change } of rows) if (change !== undefined && change !== 'same') counts[change] += 1;
  return counts;
}

export function elementChange(base: DiffBase, doc: SpdxDocument, vex: readonly VexStatement[], index: number): readonly DiffLine[] {
  return changeLines(diffDocuments(base.doc, doc, vex).after, index);
}

export function changeLines({ elements }: Pick<ChangesAt, 'elements'>, index: number): readonly DiffLine[] {
  const change = elements.get(index);
  return change?.kind === 'changed' ? change.details.flatMap(detailLines) : [];
}
