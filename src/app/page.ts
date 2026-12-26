// The page on the kernel: the tabs Packages and Files with the table, the header and the dialogs of today's page.
import { createApp } from 'vue';
import App from './App.vue';
import { buildClipStatus, copyCommands, type ClipboardApi } from './clipboard.ts';
import { el } from './dom.ts';
import { download } from './download.ts';
import { focusIsLost, rememberFocusTarget, restoreFocus } from './focus.ts';
import { text } from './i18n.ts';
import { buildLicenseDialog } from './license-dialog.ts';
import { decodeNav } from './nav-history.ts';
import { nextScreen, startScreen, type InteractionMode, type ScreenEvent } from './screen.ts';
import { searchField } from './search-field.ts';
import type { ShellCommands, ShellHandle } from './shell.ts';
import { columnCheck, createTablePage, type TabCounts, type TablePage, type TablePageModel } from './table-page.ts';
import type { Grid, GridMount } from './table.ts';
import { DEFAULT_LAYOUT } from '../config/columns.ts';
import type { Lang } from '../html/page.ts';
import { ADD_ROW, activeColumns, NO_FILTERS, withFilter, type ColumnFilters, type Row, type TableSort } from '../model/tables.ts';
import type { GridTab, TabId } from '../model/tabs.ts';
import type { Notices } from '../notice/notices.ts';
import { editing, perVersion, Refused, type Findings, type Kernel } from '../kernel/index.ts';
import { kernelRows } from './kernel-rows.ts';
import { turn } from './open-kernel.ts';

const SEARCH_DELAY = 200;
const PAGE_ROWS = 1000; // As in table-pager.ts, which does not export it.
const NOT_HERE: Record<Lang, string> = { en: 'Not part of this page yet', ja: 'このページにはまだ含まれていません' };
const REFUSED: Record<Lang, string> = { en: 'The change was refused', ja: '変更できませんでした' };

// The rule of fileStem in export-as.ts, which it does not export.
function fileStem(title: string): string {
  return title.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80) || 'spdx3tohtml';
}

export interface PageOptions {
  root: HTMLElement;
  side: Kernel;
  findings: Findings;
  title: string;
  notices: Notices;
  lang: Lang;
  mode?: InteractionMode;
  grid: GridMount;
  clipboard: () => ClipboardApi | undefined;
  hash?: string;
  searchDelay?: number;
}

// Gives what takes the page away.
export function mount({ root, side, findings, title, notices, lang, mode = 'view', grid: mountGrid, clipboard, hash = '', searchDelay = SEARCH_DELAY }: PageOptions): () => void {
  const edits = editing(side, findings);
  const state = {
    lang,
    // Of the state in the URL only the tab counts here yet.
    screen: nextScreen(startScreen(mode, 'table', 'table'), { type: 'tab', tab: decodeNav(hash, columnCheck(DEFAULT_LAYOUT)).tab }),
    selected: null as number | null,
    query: '',
    sorts: {} as Partial<Record<TabId, TableSort>>,
    filters: {} as Partial<Record<TabId, ColumnFilters>>,
    within: {} as Partial<Record<TabId, string>>,
  };
  let shell: ShellHandle | null = null;
  let table: TablePage | null = null;
  let grid: Pick<Grid<Row>, 'scrollToElement'> | null = null;
  let isExporting = false;
  const closed = new AbortController();
  const headerField = searchField(searchDelay);
  const tableField = searchField(searchDelay);
  const notice = el(document, 'div', { className: 'table-status large-notice' });
  notice.setAttribute('role', 'status');
  const clip = buildClipStatus(document);
  const copies = copyCommands(document, clip, clipboard, () => state.lang);
  const licenses = buildLicenseDialog(document, () => state.lang, notices);
  const notHere = (): void => clip.notify(NOT_HERE[state.lang]);

  function user<A extends unknown[]>(action: (...args: A) => void): (...args: A) => void {
    return (...args) => {
      headerField.flush();
      tableField.flush();
      action(...args);
      render();
    };
  }

  const isEditing = (): boolean => state.screen.mode.kind === 'edit';
  const send = (event: ScreenEvent): void => {
    state.screen = nextScreen(state.screen, event);
    shell?.show(state.screen);
  };
  const showQuery = (): void => { root.querySelector<HTMLInputElement>('input[data-role="search"]')!.value = state.query; };
  // Undo and redo bring back what each version was left with, as the snapshots of page-commands.ts do.
  const left = perVersion<{ query: string; selected: number | null }>(side);
  // A change that the kernel refuses changes nothing, and the user reads why.
  function leaving(change: () => void): void {
    left.set({ query: state.query, selected: state.selected });
    try {
      change();
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      clip.notify(`${REFUSED[state.lang]}: ${error.message}`);
    }
  }
  const step = (go: () => void) => user(() => {
    leaving(go);
    Object.assign(state, left.get());
    showQuery();
  });
  const setQuery = (query: string): void => {
    state.query = query;
    render();
  };
  const searchTable = (tab: TabId) => (query: string): void => {
    state.within = { ...state.within, [tab]: query };
    render();
  };

  const rowsFor = kernelRows(side, edits.given);
  const isHere = (tab: TabId): tab is GridTab => side.columnsOf(tab).length > 0;

  function model(): TablePageModel {
    const { tab } = state.screen, facts = side.facts(), counts: TabCounts = { ...facts.counts, vulnerabilities: null };
    const sort = state.sorts[tab] ?? null, within = state.within[tab] ?? '', filters = state.filters[tab] ?? NO_FILTERS;
    return {
      lang: state.lang, tab, counts, sort, filters, selected: state.selected,
      rows: isHere(tab) ? rowsFor({ tab, sort, query: state.query, within, filters }) : [],
      total: counts[tab] ?? 0,
      search: tableField.pending() ?? within,
      facets: (column) => side.facets(tab, column),
      editor: edits.editor,
      selectedRowKey: null, scope: null, graphFilter: { query: state.query, type: '' }, panel: [], document: facts.document, diff: null,
    };
  }

  // showNewElement of page-commands.ts: what hides the element goes, and the table turns to its row.
  function showNewElement(tab: GridTab, node: number): void {
    const isHidden = (query: string, within: string, filters: ColumnFilters): boolean => {
      side.view({ tab, query, within, filters });
      return !side.shown().includes(node);
    };
    const within = state.within[tab] ?? '', filters = state.filters[tab] ?? NO_FILTERS;
    if (within !== '' && isHidden('', within, NO_FILTERS)) state.within = { ...state.within, [tab]: '' };
    if (filters !== NO_FILTERS && isHidden('', '', filters)) state.filters = { ...state.filters, [tab]: NO_FILTERS };
    if (state.query !== '' && isHidden(state.query, '', NO_FILTERS)) {
      state.query = '';
      showQuery();
    }
    render();
    // The pager finds no row in PagedRows, so the page is turned with its field.
    const field = root.querySelector<HTMLInputElement>('[data-role="page-number"]')!, page = String(Math.floor(side.shown().indexOf(node) / PAGE_ROWS) + 1);
    if (field.value !== page) {
      field.value = page;
      field.dispatchEvent(new Event('change'));
    }
    grid?.scrollToElement(String(node), true);
  }

  function render(): void {
    if (!shell || !table) return;
    const active = document.activeElement;
    const find = active instanceof HTMLElement && active !== document.body ? rememberFocusTarget(active) : null;
    notice.textContent = isHere(state.screen.tab) ? '' : NOT_HERE[state.lang];
    notice.hidden = notice.textContent === '';
    table.update(model());
    shell.detailsPanel.textContent = `${text(state.lang, 'details')}: ${NOT_HERE[state.lang]}`;
    shell.validation.textContent = `${text(state.lang, 'validation')}: ${NOT_HERE[state.lang]}`;
    const { canUndo, canRedo } = side.facts();
    shell.update({
      counts: '', backHidden: true, detailsLabel: text(state.lang, 'details'), undoDisabled: !canUndo, redoDisabled: !canRedo, bulkStatus: '', boxSelect: false, bulkDisabled: true,
      graphStyle: 'simplified', notExported: false, exportNotice: { text: '', unconfirmed: false }, layout: 'dagre',
    });
    if (find && focusIsLost(document)) restoreFocus(find() ?? root.querySelector<HTMLElement>('[data-role="tab"][aria-selected="true"]'));
  }

  const openTab = user((tab: TabId) => send({ type: 'tab', tab }));
  const commands: ShellCommands = {
    search: (value) => headerField.type(value, setQuery),
    searchNext: (value) => headerField.now(value, setQuery),
    lang(next) {
      state.lang = next;
      document.documentElement.lang = next;
      shell?.setLang(next);
      licenses.apply();
      render();
    },
    tab: openTab,
    collapse(collapsed) {
      send({ type: 'panelCollapsed', collapsed });
      table?.redraw();
    },
    collapseHeader(collapsed) {
      send({ type: 'headerCollapsed', collapsed });
      table?.redraw();
    },
    mode(mode) {
      send({ type: 'mode', mode });
      render();
    },
    undo: step(edits.undo),
    redo: step(edits.redo),
    menu: (open) => send({ type: 'menu', open }),
    licenses: licenses.open,
    async exportJson() {
      if (isExporting) return;
      isExporting = true;
      try {
        // Each piece goes to the browser as a blob, which can lie on the disk, and a turn lets the page answer.
        const pieces: Blob[] = [];
        for (const piece of side.exportPieces()) {
          pieces.push(new Blob([piece]));
          await turn();
        }
        download(document, `${fileStem(title)}.json`, new Blob(pieces, { type: 'application/ld+json' }));
      } finally {
        isExporting = false;
      }
    },
    validation: () => shell?.validation.scrollIntoView({ block: 'start' }),
    layout: notHere, boxSelect: notHere, graphStyle: notHere, page: notHere, exportHtml: notHere, exportAs: notHere, openElement: notHere, openRelationship: notHere,
    bulk: notHere, copy: notHere, paste: notHere, back: notHere, zoom: notHere, palette: notHere, show: notHere, detailsPanel: notHere,
    closeEditNotice: notHere, dismissExportNotice: notHere, exportReceived: notHere,
  };

  function wire(api: ShellHandle): void {
    shell = api;
    const types = el(document, 'select', { dataRole: 'type-filter' });
    types.disabled = true;
    api.typeHost.append(types);
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-role="export-as"], [data-role="export-html"], [data-role="menu-export-html"]')) {
      button.disabled = true;
      button.style.opacity = '0.4';
    }
    const { tableHost } = api.table!;
    tableHost.append(notice);
    table = createTablePage(tableHost, (...args) => (grid = mountGrid(...args)), DEFAULT_LAYOUT, {
      tab: openTab,
      select: user((index: number) => { state.selected = index; }),
      selectRow: user((row: Row) => { state.selected = row.index; }),
      sort: user((column) => {
        const { tab } = state.screen, sort = state.sorts[tab];
        state.sorts = { ...state.sorts, [tab]: { column, direction: sort?.column === column && sort.direction === 'asc' ? 'desc' : 'asc' } };
      }),
      filter: user((column, filter) => {
        const { tab } = state.screen, next = withFilter(state.filters[tab] ?? NO_FILTERS, column, filter);
        state.filters = { ...state.filters, [tab]: activeColumns(next).length > 0 ? next : NO_FILTERS };
      }),
      clearFilters: user(() => { state.filters = { ...state.filters, [state.screen.tab]: NO_FILTERS }; }),
      search: (query) => tableField.type(query, searchTable(state.screen.tab)),
      searchNow: (query) => tableField.now(query, searchTable(state.screen.tab)),
      ...copies,
      notify: clip.notify,
      editing: isEditing, canEdit: isEditing, paste: () => Promise.resolve(null), rowCountOfElement: () => 1,
      edit(source, value) {
        let isDone = false;
        leaving(() => { isDone = edits.set(source, value); });
        render();
        return isDone;
      },
      add(tab: GridTab) {
        const add = ADD_ROW[tab];
        if (add.kind !== 'create' || !isHere(tab)) return;
        headerField.flush();
        tableField.flush();
        const name = text(state.lang, 'newElementName', { type: add.type });
        leaving(() => {
          state.selected = edits.add(add.type, name);
          showNewElement(tab, state.selected);
        });
      },
      remove: user(() => leaving(() => { if (state.selected !== null && edits.remove(state.selected)) state.selected = null; })),
      finding: notHere, scope: notHere, clearScope: notHere, inspect: notHere,
    });
    api.dialogHost.append(clip.element, licenses.dialog);
    document.addEventListener('keydown', ({ key }) => { if (key === 'Escape' && !licenses.dialog.open) table?.dismiss(); }, { signal: closed.signal });
    licenses.apply();
    render();
  }

  root.replaceChildren();
  const app = createApp(App, {
    initialLang: state.lang, initialScreen: state.screen, title, icon: document.querySelector('link[rel="icon"]')?.getAttribute('href') ?? '', exportable: true, commands, onReady: wire,
  });
  app.mount(root);
  return () => {
    closed.abort();
    app.unmount();
  };
}
