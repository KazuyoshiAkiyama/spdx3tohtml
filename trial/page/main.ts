// The page on the kernel: the tabs Packages and Files with the table, the header and the dialogs of today's page.
import { createApp } from 'vue';
import App from '../../src/app/App.vue';
import { buildClipStatus, copyCommands } from '../../src/app/clipboard.ts';
import { el } from '../../src/app/dom.ts';
import { blobInBatches, download } from '../../src/app/download.ts';
import { focusIsLost, rememberFocusTarget, restoreFocus } from '../../src/app/focus.ts';
import { initialLang, text } from '../../src/app/i18n.ts';
import { buildLicenseDialog } from '../../src/app/license-dialog.ts';
import { decodeNav } from '../../src/app/nav-history.ts';
import { nextScreen, startScreen, type ScreenEvent } from '../../src/app/screen.ts';
import { searchField } from '../../src/app/search-field.ts';
import type { ShellCommands, ShellHandle } from '../../src/app/shell.ts';
import { columnCheck, createTablePage, type TabCounts, type TablePage, type TablePageModel } from '../../src/app/table-page.ts';
import type { PagedRows } from '../../src/app/table-pager.ts';
import { mountTabulator } from '../../src/app/table.ts';
import { DEFAULT_LAYOUT } from '../../src/config/columns.ts';
import type { Lang } from '../../src/html/page.ts';
import { activeColumns, NO_FILTERS, withFilter, type ColumnFilters, type Row, type TableSort } from '../../src/model/tables.ts';
import { TAB_IDS, type TabId } from '../../src/model/tabs.ts';
import { parseNotices } from '../../src/notice/notices.ts';
import { base64Bytes, inflated } from '../../src/parts/codec.ts';
import { fromBase64, open, turn, type Kernel } from '../kernel.ts';
import { COLUMNS, givenCells, rowsOf, type Given } from '../rows.ts';
import { wholeExport } from '../whole-export.mjs';

const SEARCH_DELAY = 200;
const NOT_HERE: Record<Lang, string> = { en: 'Not part of this trial page', ja: 'この試作ページには含まれていません' };
const TABS_HERE: readonly TabId[] = ['packages', 'files'];

function takeText(id: string): string {
  const script = document.getElementById(id)!;
  script.remove();
  return script.textContent;
}

async function openKernel(onTrap: (error: unknown) => void): Promise<Kernel> {
  const { instance } = await WebAssembly.instantiate(await inflated(base64Bytes(takeText('kernel'))));
  return open(instance, fromBase64(instance, takeText('packed'), { onTrap }).pipeThrough(new DecompressionStream('gzip')), { onTrap });
}

// The rule of fileStem in src/app/export-as.ts, which it does not export.
function fileStem(title: string): string {
  return title.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80) || 'spdx3tohtml';
}

function mount(root: HTMLElement, side: Kernel, given: Given): void {
  const counts = { ...Object.fromEntries(TAB_IDS.map((id, i) => [id, side.counts[i]])), vulnerabilities: null } as TabCounts;
  const state = {
    lang: initialLang(document),
    // Of the state in the URL only the tab counts here.
    screen: nextScreen(startScreen('viewOnly', 'table', 'table'), { type: 'tab', tab: decodeNav(location.hash, columnCheck(DEFAULT_LAYOUT)).tab }),
    selected: null as number | null,
    query: '',
    sorts: {} as Partial<Record<TabId, TableSort>>,
    filters: {} as Partial<Record<TabId, ColumnFilters>>,
    within: {} as Partial<Record<TabId, string>>,
  };
  let shell: ShellHandle | null = null;
  let table: TablePage | null = null;
  const headerField = searchField(SEARCH_DELAY);
  const tableField = searchField(SEARCH_DELAY);
  const notice = el(document, 'div', { className: 'table-status large-notice' });
  notice.setAttribute('role', 'status');
  const clip = buildClipStatus(document);
  const copies = copyCommands(document, clip, () => navigator.clipboard, () => state.lang);
  const licenses = buildLicenseDialog(document, () => state.lang, parseNotices(document.getElementById('license-notices')!.textContent));
  const notHere = (): void => clip.notify(NOT_HERE[state.lang]);

  function user<A extends unknown[]>(action: (...args: A) => void): (...args: A) => void {
    return (...args) => {
      headerField.flush();
      tableField.flush();
      action(...args);
      render();
    };
  }

  const send = (event: ScreenEvent): void => {
    state.screen = nextScreen(state.screen, event);
    shell?.show(state.screen);
  };
  const setQuery = (query: string): void => {
    state.query = query;
    render();
  };
  const searchTable = (tab: TabId) => (query: string): void => {
    state.within = { ...state.within, [tab]: query };
    render();
  };

  let asked: readonly unknown[] = [];
  let rows: PagedRows = { length: 0, slice: () => [] };
  // The rows stay the same object until the question changes.
  function shownRows(tab: 'packages' | 'files', sort: TableSort | null, within: string, filters: ColumnFilters): PagedRows {
    const question = [tab, sort, state.query, within, filters];
    if (question.every((part, i) => part === asked[i])) return rows;
    const { shown } = side.view({
      tab: TAB_IDS.indexOf(tab),
      sort: sort && { column: COLUMNS.indexOf(sort.column), descending: sort.direction === 'desc' },
      query: state.query.trim().toLowerCase(),
      within: within.trim().toLowerCase(),
      filters: activeColumns(filters).map((id) => ({ column: COLUMNS.indexOf(id), contains: filters[id]!.contains.trim().toLowerCase(), values: filters[id]!.values })),
    });
    let page: { start: number; rows: readonly Row[] } | null = null;
    asked = question;
    rows = {
      length: shown,
      slice(start, end) {
        if (page?.start !== start) {
          const count = Math.min(end, shown) - start;
          page = { start, rows: rowsOf(tab, side.rows(start, count), count, given) };
        }
        return page.rows;
      },
    };
    return rows;
  }

  function model(): TablePageModel {
    const { tab } = state.screen;
    const sort = state.sorts[tab] ?? null, within = state.within[tab] ?? '', filters = state.filters[tab] ?? NO_FILTERS;
    return {
      lang: state.lang, tab, counts, sort, filters, selected: state.selected,
      rows: tab === 'packages' || tab === 'files' ? shownRows(tab, sort, within, filters) : [],
      total: counts[tab] ?? 0,
      search: tableField.pending() ?? within,
      facets: (column) => side.facets(COLUMNS.indexOf(column)),
      editor: () => ({ kind: 'detailsPanel' }),
      selectedRowKey: null, scope: null, graphFilter: { query: state.query, type: '' }, panel: [], document: side.document, diff: null,
    };
  }

  function render(): void {
    if (!shell || !table) return;
    const active = document.activeElement;
    const find = active instanceof HTMLElement && active !== document.body ? rememberFocusTarget(active) : null;
    notice.textContent = TABS_HERE.includes(state.screen.tab) ? '' : NOT_HERE[state.lang];
    notice.hidden = notice.textContent === '';
    table.update(model());
    shell.detailsPanel.textContent = `${text(state.lang, 'details')}: ${NOT_HERE[state.lang]}`;
    shell.validation.textContent = `${text(state.lang, 'validation')}: ${NOT_HERE[state.lang]}`;
    shell.update({
      counts: '', backHidden: true, detailsLabel: text(state.lang, 'details'), undoDisabled: true, redoDisabled: true, bulkStatus: '', boxSelect: false, bulkDisabled: true,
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
    menu: (open) => send({ type: 'menu', open }),
    licenses: licenses.open,
    exportJson() {
      // blobInBatches only counts and joins its pieces, so bytes do as well as strings.
      const pieces = wholeExport(side) as Iterable<unknown> as Iterable<string>;
      download(document, `${fileStem(document.title)}.json`, blobInBatches(pieces, 'application/ld+json'));
    },
    validation: () => shell?.validation.scrollIntoView({ block: 'start' }),
    layout: notHere, boxSelect: notHere, graphStyle: notHere, mode: notHere, page: notHere, exportHtml: notHere, exportAs: notHere, openElement: notHere, openRelationship: notHere,
    bulk: notHere, copy: notHere, paste: notHere, back: notHere, zoom: notHere, palette: notHere, show: notHere, detailsPanel: notHere, undo: notHere, redo: notHere,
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
    table = createTablePage(tableHost, mountTabulator, DEFAULT_LAYOUT, {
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
      editing: () => false, canEdit: () => false, edit: () => false, paste: () => Promise.resolve(null), rowCountOfElement: () => 0,
      finding: notHere, scope: notHere, clearScope: notHere, inspect: notHere, add: notHere, remove: notHere,
    });
    api.dialogHost.append(clip.element, licenses.dialog);
    document.addEventListener('keydown', ({ key }) => { if (key === 'Escape' && !licenses.dialog.open) table?.dismiss(); });
    licenses.apply();
    render();
  }

  root.replaceChildren();
  createApp(App, {
    initialLang: state.lang, initialScreen: state.screen, title: document.title, icon: document.querySelector('link[rel="icon"]')?.getAttribute('href') ?? '', exportable: true, commands, onReady: wire,
  }).mount(root);
}

async function start(root: HTMLElement): Promise<void> {
  // A browser of before the content security policy knew WebAssembly refuses the module as a CompileError.
  const say = (error: unknown): void => { root.textContent = text(initialLang(document), error instanceof WebAssembly.CompileError ? 'oldBrowser' : 'unreadable'); };
  if (typeof DecompressionStream === 'undefined' || typeof WebAssembly === 'undefined') {
    root.textContent = text(initialLang(document), 'oldBrowser');
    return;
  }
  try {
    const side = await openKernel(say), { cells, given } = await givenCells(side);
    side.give(cells);
    await turn();
    mount(root, side, given);
  } catch (error) {
    console.error(error);
    say(error);
  }
}

void start(document.getElementById('app')!);
