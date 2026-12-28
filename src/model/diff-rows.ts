import type { Change, ChangesAt, Detail, DocumentDiff, DiffLine } from './diff.ts';
import { cellText, withoutSource, type Row, type TableLayout } from './tables.ts';
import { GRID_TABS, type GridTab } from './tabs.ts';
import type { Cell } from './cell.ts';

const CHANGE_WIDTH = 420;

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

export function changeLines({ elements }: Pick<ChangesAt, 'elements'>, index: number): readonly DiffLine[] {
  const change = elements.get(index);
  return change?.kind === 'changed' ? change.details.flatMap(detailLines) : [];
}
