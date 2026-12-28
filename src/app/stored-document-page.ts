import { primaryType } from '../model/classify.ts';
import { elementId, renderWithPinnedParts, type ReadElement, type StoredDocument } from '../model/document.ts';
import { positionsOf, relationshipRowCount, typeCounts } from '../model/element-columns.ts';
import { hasLinks, type NodeLookup } from '../model/index.ts';
import { inspect, type Inspected } from '../model/inspect.ts';
import type { LicenseTexts } from '../model/license-texts.ts';
import { relatedOf } from '../model/popup.ts';
import { needsWholeDocument, otherOrder } from '../model/tab-rules.ts';
import { layoutPropertyKeys, documentSections, rowsOf, type DocumentSection, type Row, type TableLayout, type TableSpec } from '../model/tables.ts';
import { GRID_TABS, nodeLabel, TAB_IDS, type GridTab, type TabId } from '../model/tabs.ts';
import type { Lang } from '../html/page.ts';
import { buildClipStatus, copyCommands } from './clipboard.ts';
import { el } from './dom.ts';
import { focusIsLost, restoreFocus, rememberFocusTarget } from './focus.ts';
import { text, type CopyKey } from './i18n.ts';
import { iconButton } from './icons.ts';
import { focusField, renderDetails } from './details-panel.ts';
import { NO_NODE_ACTIONS, NO_RELATED, type RelatedElements } from './node-actions.ts';
import type { GridMount } from './table.ts';
import { columnTitle, createTablePage, type TabCounts, type TablePage, type TablePageModel } from './table-page.ts';
import type { PagedRows, RowList } from './table-pager.ts';

type StoredTab = Exclude<GridTab, 'vulnerabilities'>;

function storedLookup(doc: StoredDocument, read: ReadElement): NodeLookup {
  return {
    at: read,
    first: (id) => positionsOf(doc.columns, id).find((position) => {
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
  if (tab !== 'relationships') return [...order.subarray(start, end)].flatMap((position) => rowsOf(lookup, tab, position, keys));
  const ends = doc.columns.relationshipRowEnds;
  const rows: Row[] = [];
  for (let at = firstRelationshipEndingAfter(ends, start); at < ends.length && (ends[at - 1] ?? 0) < end; at += 1) {
    const first = ends[at - 1] ?? 0;
    rows.push(...rowsOf(lookup, tab, order[at] ?? 0, keys).slice(Math.max(0, start - first), end - first));
  }
  return rows;
}

interface Range {
  start: number;
  end: number;
}

const sameRange = (range: Range | null, start: number, end: number): boolean => range?.start === start && range.end === end;

interface PinnedRows extends PagedRows {
  release(): void;
}

function pinnedPageRows(doc: StoredDocument, tab: StoredTab, keys: readonly string[]): PinnedRows {
  const { columns } = doc;
  const order = tab === 'other' ? otherOrder(columns.tabRows.other, (position) => columns.typeNames[columns.type[position] ?? 0] ?? '') : columns.tabRows[tab];
  let shownRows: (Range & { rows: readonly Row[]; pin: { release(): void } }) | null = null;
  let asked: Range | null = null;
  let failed: Range | null = null;
  const release = (): void => {
    shownRows?.pin.release();
    shownRows = null;
  };
  return {
    length: tab === 'relationships' ? relationshipRowCount(columns) : order.length,
    slice(start, end, changed) {
      if (sameRange(failed, start, end)) return 'failed';
      if (sameRange(asked, start, end)) return 'reading';
      asked = null;
      failed = null;
      if (shownRows !== null && sameRange(shownRows, start, end)) return shownRows.rows;
      const range = { start, end };
      asked = range;
      renderWithPinnedParts(doc, (read) => rowsBetween(doc, tab, order, keys, start, end, read)).then(({ value, pin }) => {
        if (asked !== range) return pin.release();
        release();
        shownRows = { ...range, rows: value, pin };
        asked = null;
        changed();
      }, (error: unknown) => {
        console.error(error);
        if (asked !== range) return;
        release();
        asked = null;
        failed = range;
        changed();
      });
      return 'reading';
    },
    release() {
      release();
      asked = null;
      failed = null;
    },
  };
}

async function storedDocumentSections(doc: StoredDocument): Promise<readonly DocumentSection[]> {
  const at = doc.columns.tabRows.document[0];
  const { value, pin } = await renderWithPinnedParts(doc, (read) => documentSections({ root: doc.root, document: at === undefined ? undefined : read(at), lookup: storedLookup(doc, read), typeCounts: typeCounts(doc.columns) }));
  pin.release();
  return value;
}

interface Details {
  shown: Inspected | null;
  related: RelatedElements;
}

const NO_DETAILS: Details = { shown: null, related: NO_RELATED };

// shortcut: the relationships of an element are not shown when its details need more than 64 parts, because the page reads each relationship for its type (60 parts take 0.6 s and 900 MB). Upgrade when the links hold the type of each relationship.
const DETAILS_PARTS = 64;

async function storedDetails(doc: StoredDocument, index: number, licenseTexts: LicenseTexts | null, signal: AbortSignal): Promise<Details> {
  const { value, pin } = await renderWithPinnedParts(doc, (read, whole) => {
    signal.throwIfAborted();
    const source = { ...storedLookup(doc, read), links: whole ? doc.columns.links : null };
    return {
      shown: inspect(source, index, licenseTexts),
      related: hasLinks(source) ? { referencedBy: relatedOf(source, index, 'referencedBy'), references: relatedOf(source, index, 'references') } : NO_RELATED,
    };
  }, DETAILS_PARTS);
  pin.release();
  return value;
}

const READING_SHOWN_AFTER = 300;
const NO_EXTRAS = { changes: [], warning: () => '', taken: () => false, candidates: () => undefined };
const NO_EDITS = { set() {}, removeKey() {}, removeObject() {}, attempt() {} };

const NO_ROWS: RowList = [];
const NO_FILTERS = {};
const NO_GRAPH_FILTER = { query: '', type: '' };

export async function mountStoredDocument(root: HTMLElement, doc: StoredDocument, options: { lang: Lang; diff: boolean; layout: TableLayout; licenseTexts?: LicenseTexts; grid: GridMount }): Promise<void> {
  const { lang } = options;
  const owner = root.ownerDocument;
  const layout = Object.fromEntries<TableSpec>(GRID_TABS.map((tab) => [tab, { ...options.layout[tab], columns: options.layout[tab].columns.filter((column) => !needsWholeDocument(tab, column.id)) }])) as TableLayout;
  const keys = layoutPropertyKeys(layout);
  // shortcut: no VEX for a StoredDocument, so no Vulnerabilities tab, until VEX reads a StoredDocument.
  const counts: TabCounts = { ...(Object.fromEntries(TAB_IDS.map((id) => [id, doc.columns.tabRows[id].length])) as Record<TabId, number>), relationships: relationshipRowCount(doc.columns), vulnerabilities: null };
  const panel = await storedDocumentSections(doc).catch((error: unknown) => {
    console.error(error);
    return null;
  });
  const notice = el(owner, 'div', { className: 'table-status large-notice' });
  notice.setAttribute('role', 'status');
  const host = el(owner, 'div', { className: 'table-host' });
  const tableView = el(owner, 'div');
  tableView.id = 'table-view';
  tableView.append(host);
  const detailsPanel = el(owner, 'div');
  detailsPanel.id = 'details-panel';
  // One status in the page whose text changes, because a screen reader may not read out a status that comes with its text.
  const note = el(owner, 'p', { dataRole: 'details-note' });
  note.setAttribute('role', 'status');
  const details = el(owner, 'div');
  details.append(detailsPanel, note);
  const detailsLabel = el(owner, 'span', { className: 'details-panel-label', dataRole: 'details-panel-label' });
  const collapse = iconButton(owner, 'collapse', '');
  collapse.dataset['role'] = 'details-panel-collapse';
  collapse.setAttribute('aria-controls', 'side');
  collapse.addEventListener('click', () => setCollapsed(view.dataset['collapsed'] !== 'on'));
  const detailsBar = el(owner, 'div', { className: 'details-panel-bar', dataRole: 'details-panel-bar' });
  detailsBar.append(collapse, detailsLabel);
  const side = el(owner, 'aside');
  side.id = 'side';
  side.append(detailsBar, details);
  const workspace = el(owner, 'main');
  workspace.id = 'workspace';
  workspace.append(tableView, side);
  const view = el(owner, 'div', { className: 'shell large-view' });
  Object.assign(view.dataset, { shownView: 'table', side: 'on' });
  const clip = buildClipStatus(owner);
  view.append(notice, workspace, clip.element);
  root.replaceChildren(view);

  let current: TabId = 'document';
  let selected: number | null = null;
  let reading = new AbortController();
  let lastRead: Promise<unknown> = Promise.resolve();
  const lists = new Map<TabId, PinnedRows>();
  const rowListOf = (id: TabId): RowList => {
    if (id === 'document' || id === 'vulnerabilities') return NO_ROWS;
    const known = lists.get(id);
    if (known) return known;
    const made = pinnedPageRows(doc, id, keys[id]);
    lists.set(id, made);
    return made;
  };
  const tooLarge = (): void => {
    notice.textContent = text(lang, 'tooLargeYet');
  };
  const commands = copyCommands(owner, clip, () => owner.defaultView?.navigator.clipboard, () => lang);

  function setCollapsed(collapsed: boolean): void {
    const label = text(lang, collapsed ? 'expandPanel' : 'collapsePanel');
    view.dataset['collapsed'] = collapsed ? 'on' : 'off';
    collapse.setAttribute('aria-expanded', String(!collapsed));
    collapse.setAttribute('aria-label', label);
    collapse.title = label;
  }

  function show({ shown, related }: Details): void {
    note.textContent = '';
    detailsLabel.textContent = shown ? `${nodeLabel(shown.element)} · ${primaryType(shown.element)}` : text(lang, 'noneSelected');
    renderDetails(detailsPanel, shown, NO_NODE_ACTIONS, related, NO_EXTRAS, lang, 'viewOnly', { ...NO_EDITS, copy: commands.copy, select, related: select });
  }

  function showNote(key: CopyKey): void {
    note.textContent = text(lang, key);
    detailsLabel.textContent = note.textContent;
    const heading = el(owner, 'h2', { text: text(lang, 'details') });
    // The focus of a control that the note replaces comes here.
    heading.tabIndex = -1;
    detailsPanel.replaceChildren(heading);
  }

  async function select(index: number): Promise<void> {
    const focused = owner.activeElement;
    const findFocus = focused instanceof HTMLElement && focused !== owner.body ? rememberFocusTarget(focused) : null;
    reading.abort();
    reading = new AbortController();
    const { signal } = reading;
    selected = index;
    draw();
    const late = setTimeout(() => {
      if (!signal.aborted) showNote('readingDetails');
    }, READING_SHOWN_AFTER);
    // One read at a time, so that quick clicks do not hold the parts of every row that they pass.
    const read = lastRead.catch(() => {}).then(() => storedDetails(doc, index, options.licenseTexts ?? null, signal));
    lastRead = read;
    try {
      show(await read);
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      showNote('detailsFailed');
    } finally {
      clearTimeout(late);
    }
    if (findFocus && focusIsLost(owner)) restoreFocus(findFocus());
  }

  const page: TablePage = createTablePage(host, options.grid, layout, {
    tab(id) {
      if (current !== id) lists.get(current)?.release();
      current = id;
      draw();
    },
    select,
    selectRow: tooLarge,
    finding: tooLarge,
    editing: () => false,
    sort: tooLarge,
    filter: tooLarge,
    clearFilters() {},
    search: tooLarge,
    searchNow: tooLarge,
    scope: tooLarge,
    clearScope() {},
    canEdit: () => false,
    edit: () => false,
    ...commands,
    notify(message) {
      notice.textContent = message;
    },
    paste: () => Promise.resolve(null),
    async inspect(source) {
      setCollapsed(false);
      await select(source.index);
      if (selected === source.index && page.focusIsFree()) focusField(detailsPanel, source.key);
    },
    add: tooLarge,
    rowCountOfElement: () => 0,
    remove: tooLarge,
  });

  function notes(): string[] {
    const shown: string[] = options.diff ? [text(lang, 'diffTooLargeYet')] : [];
    const tab = current;
    if (tab === 'document') return panel === null ? [...shown, text(lang, 'documentTabFailed')] : shown;
    if (tab === 'vulnerabilities') return [...shown, text(lang, 'tooLargeYet')];
    shown.push(text(lang, 'scansTooLargeYet'));
    const related = options.layout[tab].columns.filter((column) => needsWholeDocument(tab, column.id)).map((column) => column.id);
    if (related.length > 0) shown.push(text(lang, 'relatedTooLargeYet', { columns: related.map((id) => columnTitle(lang, id)).join(', ') }));
    return shown;
  }

  function model(): TablePageModel {
    const rows = rowListOf(current);
    return { lang, tab: current, counts, rows, total: rows.length, filters: NO_FILTERS, search: '', facets: () => [], editor: () => ({ kind: 'detailsPanel' }), sort: null, selected, selectedRowKey: null, scope: null, graphFilter: NO_GRAPH_FILTER, panel: panel ?? [], document: doc.columns.tabRows.document[0] ?? null, scopeAt: null, diff: null };
  }

  function draw(): void {
    page.update(model());
    const said = notes().join(' ');
    // A screen reader reads a status out again when its text is set again.
    if (notice.textContent !== said) notice.textContent = said;
  }

  setCollapsed(false);
  show(NO_DETAILS);
  draw();
}
