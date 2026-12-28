import { cellOfRemovedRow, changeCell, changeLines, changeOf } from '../../src/model/diff-rows.ts';
import type { DiffLine } from '../../src/model/diff.ts';
import type { SpdxDocument } from '../../src/model/document.ts';
import { documentIndex } from '../../src/model/index.ts';
import type { Cells, PropertyKeys, Row } from '../../src/model/tables.ts';
import type { GridTab, TabId } from '../../src/model/tabs.ts';
import type { VexStatement } from '../../src/model/vex.ts';
import { diffDocuments } from './diff.ts';
import { tabAt, tableIndexOf } from './table-index.ts';
import { tabCounts, tabRows } from './tables.ts';

export interface DiffBase {
  name: string;
  doc: SpdxDocument;
}
const SCOPED: ReadonlySet<GridTab> = new Set<GridTab>(['files', 'relationships', 'vulnerabilities']);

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
