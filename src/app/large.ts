import { elementId, renderUntilHeld, type ReadElement, type StoredDocument } from '../model/document.ts';
import { positionsOf, relationshipRowCount, typeCounts } from '../model/facts.ts';
import type { NodeLookup } from '../model/index.ts';
import { needsWholeDocument, otherOrder } from '../model/rows.ts';
import { layoutPropertyKeys, panelOf, rowsOf, type PanelSection, type Row, type TableLayout } from '../model/tables.ts';
import { GRID_TABS, TAB_IDS, type GridTab, type TabId } from '../model/tabs.ts';
import type { Lang } from '../html/page.ts';
import { copyClip, copyText } from './clipboard.ts';
import { text } from './i18n.ts';
import { canMountTabulator } from './table.ts';
import { columnTitle, createTablePage, VULNERABILITIES_ABSENT, type TabCounts, type TablePage, type TablePageModel } from './table-page.ts';
import type { RowList } from './table-pager.ts';

type StoredTab = Exclude<GridTab, 'vulnerabilities'>;

function storedLookup(doc: StoredDocument, read: ReadElement): NodeLookup {
  return {
    at: read,
    first: (id) => positionsOf(doc.facts, id).find((position) => {
      const obj = read(position);
      return obj !== undefined && elementId(obj) === id;
    }),
  };
}

function firstRelationshipEndingAfter(ends: Float64Array, row: number): number {
  let low = 0;
  for (let high = ends.length; low < high;) {
    const middle = (low + high) >> 1;
    if ((ends[middle] ?? 0) <= row) low = middle + 1;
    else high = middle;
  }
  return low;
}

function rowsBetween(doc: StoredDocument, tab: StoredTab, order: Uint32Array, keys: readonly string[], start: number, end: number, read: ReadElement): Row[] {
  const lookup = storedLookup(doc, read);
  if (tab !== 'relationships') return [...order.subarray(start, end)].flatMap((position) => rowsOf(lookup, null, tab, position, keys, null, null));
  const ends = doc.facts.relationshipRowEnds;
  const rows: Row[] = [];
  for (let at = firstRelationshipEndingAfter(ends, start); at < ends.length && (ends[at - 1] ?? 0) < end; at += 1) {
    const first = ends[at - 1] ?? 0;
    rows.push(...rowsOf(lookup, null, tab, order[at] ?? 0, keys, null, null).slice(Math.max(0, start - first), end - first));
  }
  return rows;
}

interface Range {
  start: number;
  end: number;
}

const sameRange = (range: Range | null, start: number, end: number): boolean => range?.start === start && range.end === end;

// shortcut: a row past the heap guard is never revealed, because no view that selects one is there yet (U4).
const findsNoRow = (): number => -1;

interface HeldRows extends RowList {
  readonly failed: boolean;
  release(): void;
}

function heldPageRows(doc: StoredDocument, tab: StoredTab, keys: readonly string[], onChange: () => void): HeldRows {
  const { facts } = doc;
  const order = tab === 'other' ? otherOrder(facts.tabRows.other, (position) => facts.typeNames[facts.type[position] ?? 0] ?? '') : facts.tabRows[tab];
  let held: (Range & { rows: readonly Row[]; hold: { release(): void } }) | null = null;
  let asked: Range | null = null;
  let failed: Range | null = null;
  const release = (): void => {
    held?.hold.release();
    held = null;
  };
  return {
    get failed() {
      return failed !== null;
    },
    length: tab === 'relationships' ? relationshipRowCount(facts) : order.length,
    findIndex: findsNoRow,
    slice(start, end) {
      if (sameRange(failed, start, end)) return [];
      if (sameRange(asked, start, end)) return null;
      asked = null;
      failed = null;
      if (held !== null && sameRange(held, start, end)) return held.rows;
      const range = { start, end };
      asked = range;
      renderUntilHeld(doc, (read) => rowsBetween(doc, tab, order, keys, start, end, read)).then(({ value, hold }) => {
        if (asked !== range) return hold.release();
        release();
        held = { ...range, rows: value, hold };
        asked = null;
        onChange();
      }, (error: unknown) => {
        console.error(error);
        if (asked !== range) return;
        release();
        asked = null;
        failed = range;
        onChange();
      });
      return null;
    },
    release() {
      release();
      asked = null;
      failed = null;
    },
  };
}

async function storedPanel(doc: StoredDocument): Promise<readonly PanelSection[]> {
  const at = doc.facts.tabRows.document[0];
  const { value, hold } = await renderUntilHeld(doc, (read) => panelOf({ root: doc.root, document: at === undefined ? undefined : read(at), lookup: storedLookup(doc, read), typeCounts: typeCounts(doc.facts) }));
  hold.release();
  return value;
}

const NO_ROWS: RowList = [];
const NO_FILTERS = {};
const NO_GRAPH_FILTER = { query: '', type: '' };

export async function mountLarge(root: HTMLElement, doc: StoredDocument, options: { lang: Lang; diff: boolean; layout: TableLayout }): Promise<void> {
  const { lang } = options;
  const owner = root.ownerDocument;
  const layout = Object.fromEntries(GRID_TABS.map((tab) => [tab, { ...options.layout[tab], columns: options.layout[tab].columns.filter((column) => !needsWholeDocument(tab, column.id)) }])) as unknown as TableLayout;
  const keys = layoutPropertyKeys(layout);
  // shortcut: no VEX past the heap guard, so no Vulnerabilities tab, until U8.
  const counts: TabCounts = { ...(Object.fromEntries(TAB_IDS.map((id) => [id, doc.facts.tabRows[id].length])) as Record<TabId, number>), relationships: relationshipRowCount(doc.facts), vulnerabilities: VULNERABILITIES_ABSENT };
  const panel = await storedPanel(doc).catch((error: unknown) => {
    console.error(error);
    return null;
  });
  const notice = owner.createElement('div');
  notice.className = 'table-status large-notice';
  notice.setAttribute('role', 'status');
  const host = owner.createElement('div');
  host.className = 'table-host';
  const view = owner.createElement('div');
  view.className = 'large-view';
  view.append(notice, host);
  root.replaceChildren(view);

  let current: TabId = 'document';
  const lists = new Map<StoredTab, HeldRows>();
  const rowListOf = (id: TabId): RowList => {
    if (id === 'document' || id === 'vulnerabilities') return NO_ROWS;
    const known = lists.get(id);
    if (known) return known;
    const made = heldPageRows(doc, id, keys[id], () => {
      if (id === current) draw();
    });
    lists.set(id, made);
    return made;
  };
  const tooLarge = (): void => {
    notice.textContent = text(lang, 'tooLargeYet');
  };
  const page: TablePage = createTablePage(host, canMountTabulator(owner.defaultView), layout, {
    tab(id) {
      if (current !== id && current !== 'document' && current !== 'vulnerabilities') lists.get(current)?.release();
      current = id;
      draw();
    },
    select: tooLarge,
    entry: tooLarge,
    finding: tooLarge,
    editing: () => false,
    sort: tooLarge,
    filter: tooLarge,
    clearFilters() {},
    search: tooLarge,
    scope: tooLarge,
    clearScope() {},
    canEdit: () => false,
    edit: () => false,
    copy: (value) => copyText(owner, value, owner.defaultView?.navigator.clipboard),
    copyClip: (clip) => copyClip(owner, clip, owner.defaultView?.navigator.clipboard),
    notify(message) {
      notice.textContent = message;
    },
    paste: () => Promise.resolve(null),
    inspect: tooLarge,
    add: tooLarge,
    rowsBehind: () => 0,
    remove: tooLarge,
  });

  function notes(): string[] {
    const shown: string[] = options.diff ? [text(lang, 'diffTooLargeYet')] : [];
    const tab = current;
    if (tab === 'document') return panel === null ? [...shown, text(lang, 'panelFailed')] : shown;
    if (tab === 'vulnerabilities') return [...shown, text(lang, 'tooLargeYet')];
    if (lists.get(tab)?.failed === true) shown.push(text(lang, 'pageFailed'));
    shown.push(text(lang, 'scansTooLargeYet'));
    const related = options.layout[tab].columns.filter((column) => needsWholeDocument(tab, column.id)).map((column) => column.id);
    if (related.length > 0) shown.push(text(lang, 'relatedTooLargeYet', { columns: related.map((id) => columnTitle(lang, id)).join(', ') }));
    return shown;
  }

  function model(): TablePageModel {
    const rows = rowListOf(current);
    return { lang, tab: current, counts, rows, total: rows.length, filters: NO_FILTERS, search: '', facets: () => [], editor: () => ({ kind: 'inspector' }), sort: null, selected: null, entry: null, scope: null, graphFilter: NO_GRAPH_FILTER, panel: panel ?? [], document: null, diff: null };
  }

  function draw(): void {
    page.update(model());
    notice.textContent = notes().join(' ');
  }

  draw();
}
