import { elementId, renderUntilHeld, type ReadElement, type StoredDocument } from '../model/document.ts';
import { positionsOf, relationshipRowCount, typeCounts } from '../model/facts.ts';
import { layoutPropertyKeys, otherOrder, ownRows, panelOf, RELATED_COLUMNS, type PanelSection, type Row, type RowLookup, type TableLayout, type TableSpec } from '../model/tables.ts';
import { TAB_IDS, type GridTab, type TabId } from '../model/tabs.ts';
import type { Lang } from '../html/page.ts';
import { copyClip, copyText } from './clipboard.ts';
import { text } from './i18n.ts';
import { canMountTabulator } from './table.ts';
import { columnTitle, createTablePage, type RowList, type TablePage, type TablePageModel } from './table-page.ts';

type StoredTab = Exclude<GridTab, 'vulnerabilities'>;

type PageState = 'reading' | 'read' | 'failed';

function storedLookup(doc: StoredDocument, read: ReadElement): RowLookup {
  const first = (id: string): number | undefined => positionsOf(doc.facts, id).find((position) => {
    const obj = read(position);
    return obj !== undefined && elementId(obj) === id;
  });
  return {
    at: read,
    first,
    node(id) {
      const position = first(id);
      return position === undefined ? undefined : read(position);
    },
  };
}

// The rows from start to end, in the order of the tab. A relationship gives a row for each pair of its ends.
function rowsBetween(doc: StoredDocument, tab: StoredTab, order: Uint32Array, keys: readonly string[], start: number, end: number, read: ReadElement): Row[] {
  const lookup = storedLookup(doc, read);
  if (tab !== 'relationships') return [...order.subarray(start, end)].flatMap((position) => ownRows(lookup, tab, position, keys));
  const ends = doc.facts.relationshipRowEnds;
  let low = 0;
  for (let high = ends.length; low < high;) {
    const middle = (low + high) >> 1;
    if ((ends[middle] ?? 0) <= start) low = middle + 1;
    else high = middle;
  }
  const rows: Row[] = [];
  for (let at = low; at < ends.length && (ends[at - 1] ?? 0) < end; at += 1) {
    const first = ends[at - 1] ?? 0;
    rows.push(...ownRows(lookup, tab, order[at] ?? 0, keys).slice(Math.max(0, start - first), end - first));
  }
  return rows;
}

// Holds the parts of the page it shows. slice gives null until they are read.
function storedRows(doc: StoredDocument, tab: StoredTab, keys: readonly string[], onState: (state: PageState) => void): RowList {
  const { facts } = doc;
  const order = tab === 'other' ? otherOrder(facts.tabRows.other, (position) => facts.typeNames[facts.type[position] ?? 0] ?? '') : facts.tabRows[tab];
  let shown: { start: number; end: number; rows: readonly Row[]; release(): void } | null = null;
  let asked = '';
  return {
    length: tab === 'relationships' ? relationshipRowCount(facts) : order.length,
    // shortcut: a row past the heap guard is never revealed, because no view that selects one is there yet (U4).
    findIndex: () => -1,
    slice(start, end) {
      if (shown?.start === start && shown.end === end) return shown.rows;
      const wanted = `${start}:${end}`;
      if (asked === wanted) return null;
      asked = wanted;
      onState('reading');
      renderUntilHeld(doc, (read) => rowsBetween(doc, tab, order, keys, start, end, read)).then(({ value, hold }) => {
        if (asked !== wanted) return hold.release();
        shown?.release();
        shown = { start, end, rows: value, release: () => hold.release() };
        asked = '';
        onState('read');
      }, (error: unknown) => {
        console.error(error);
        if (asked === wanted) asked = '';
        onState('failed');
      });
      return null;
    },
  };
}

async function storedPanel(doc: StoredDocument): Promise<readonly PanelSection[]> {
  const at = doc.facts.tabRows.document[0];
  const { value, hold } = await renderUntilHeld(doc, (read) => {
    const lookup = storedLookup(doc, read);
    return panelOf({
      root: doc.root,
      document: at === undefined ? undefined : read(at),
      firstById(id) {
        const position = lookup.first(id);
        const obj = position === undefined ? undefined : read(position);
        return position === undefined || obj === undefined ? undefined : { at: position, obj };
      },
      typeCounts: typeCounts(doc.facts),
    });
  });
  hold.release();
  return value;
}

const NO_ROWS: RowList = [];
const NO_FILTERS = {};

// A document past the heap guard: its tables in pages read from the store, and its Document panel.
export async function mountLarge(root: HTMLElement, doc: StoredDocument, options: { lang: Lang; diff: boolean; layout: TableLayout }): Promise<void> {
  const { lang } = options;
  const owner = root.ownerDocument;
  const own = (tab: GridTab): TableSpec => ({ ...options.layout[tab], columns: options.layout[tab].columns.filter((column) => !RELATED_COLUMNS[tab].some((id) => id === column.id)) });
  const layout: TableLayout = { packages: own('packages'), vulnerabilities: own('vulnerabilities'), files: own('files'), licenses: own('licenses'), relationships: own('relationships'), other: own('other') };
  const keys = layoutPropertyKeys(layout);
  // The Vulnerabilities tab comes from VEX, which a document past the guard does not read yet (U8).
  const counts: Partial<Record<TabId, number>> = { ...Object.fromEntries(TAB_IDS.map((id) => [id, doc.facts.tabRows[id].length])), relationships: relationshipRowCount(doc.facts), vulnerabilities: undefined };
  const panel = await storedPanel(doc).catch((error: unknown) => {
    console.error(error);
    return null;
  });
  const notice = owner.createElement('p');
  notice.className = 'table-status large-notice';
  notice.setAttribute('role', 'status');
  const host = owner.createElement('div');
  host.className = 'table-host';
  const view = owner.createElement('div');
  view.className = 'large-view';
  view.append(notice, host);
  root.replaceChildren(view);

  let current: TabId = 'document';
  let state: PageState = 'read';
  const lists = new Map<StoredTab, RowList>();
  const rowsOf = (id: TabId): RowList => {
    if (id === 'document' || id === 'vulnerabilities') return NO_ROWS;
    const known = lists.get(id);
    if (known) return known;
    const made = storedRows(doc, id, keys[id], (next) => {
      state = next;
      // The table page asks for the rows while it draws, so it draws again only once they are read.
      if (next === 'reading') writeNotice();
      else draw();
    });
    lists.set(id, made);
    return made;
  };
  const tooLarge = (): void => {
    notice.textContent = text(lang, 'tooLargeYet');
  };
  const page: TablePage = createTablePage(host, canMountTabulator(owner.defaultView), layout, {
    tab(id) {
      current = id;
      state = 'read';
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
    if (state !== 'read') shown.push(text(lang, state === 'reading' ? 'readingRows' : 'pageFailed'));
    shown.push(text(lang, 'scansTooLargeYet'));
    const related = RELATED_COLUMNS[tab].filter((id) => options.layout[tab].columns.some((column) => column.id === id));
    if (related.length > 0) shown.push(text(lang, 'relatedTooLargeYet', { columns: related.map((id) => columnTitle(lang, id)).join(', ') }));
    return shown;
  }

  function model(): TablePageModel {
    const rows = rowsOf(current);
    return { lang, tab: current, counts, rows, total: rows.length, filters: NO_FILTERS, search: '', facets: () => [], editor: () => ({ kind: 'inspector' }), sort: null, selected: null, entry: null, scope: null, panel: panel ?? [], document: null, diff: null };
  }

  function writeNotice(): void {
    notice.textContent = notes().join(' ');
  }

  function draw(): void {
    page.update(model());
    writeNotice();
  }

  draw();
}
