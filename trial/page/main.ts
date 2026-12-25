// The page on the kernel: the tabs Packages and Files with the table, the header and the dialogs of today's page.
import { createApp } from 'vue';
import App from '../../src/app/App.vue';
import { buildClipStatus, copyCommands } from '../../src/app/clipboard.ts';
import { el } from '../../src/app/dom.ts';
import { download } from '../../src/app/download.ts';
import { focusIsLost, rememberFocusTarget, restoreFocus } from '../../src/app/focus.ts';
import { initialLang, text } from '../../src/app/i18n.ts';
import { buildLicenseDialog } from '../../src/app/license-dialog.ts';
import { decodeNav } from '../../src/app/nav-history.ts';
import { nextScreen, startScreen, type ScreenEvent } from '../../src/app/screen.ts';
import { searchField } from '../../src/app/search-field.ts';
import type { ShellCommands, ShellHandle } from '../../src/app/shell.ts';
import { columnCheck, createTablePage, type TabCounts, type TablePage, type TablePageModel } from '../../src/app/table-page.ts';
import type { PagedRows } from '../../src/app/table-pager.ts';
import { mountTabulator, type Grid } from '../../src/app/table.ts';
import { DEFAULT_LAYOUT } from '../../src/config/columns.ts';
import type { Lang } from '../../src/html/page.ts';
import { ADD_ROW, activeColumns, NO_FILTERS, withFilter, type ColumnFilters, type Row, type TableSort } from '../../src/model/tables.ts';
import type { GridTab, TabId } from '../../src/model/tabs.ts';
import { parseNotices } from '../../src/notice/notices.ts';
import { base64Bytes, inflated } from '../../src/parts/codec.ts';
import { fromBase64, open, turn, type Kernel } from '../kernel.ts';
import { editing } from '../edits.ts';
import { readFindings, rowsOf, type Findings } from '../rows.ts';

const SEARCH_DELAY = 200;
const VERSIONS_DRAWN = 10;
const PAGE_ROWS = 1000; // As in src/app/table-pager.ts, which does not export it.
const NOT_HERE: Record<Lang, string> = { en: 'Not part of this trial page', ja: 'この試作ページには含まれていません' };
const TABS_HERE: readonly TabId[] = ['packages', 'files'];

function takeText(id: string): { text: string; length: number } {
  const script = document.getElementById(id)!;
  script.remove();
  return { text: script.textContent, length: Number(script.dataset.length) };
}

async function openKernel(onTrap: (error: unknown) => void): Promise<Kernel> {
  const { instance } = await WebAssembly.instantiate(await inflated(base64Bytes(takeText('kernel').text))), { text, length } = takeText('image');
  return open(instance, fromBase64(instance, text, { onTrap }).pipeThrough(new DecompressionStream('gzip')), length, { onTrap });
}

// The rule of fileStem in src/app/export-as.ts, which it does not export.
function fileStem(title: string): string {
  return title.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80) || 'spdx3tohtml';
}

function mount(root: HTMLElement, side: Kernel, findings: Findings): void {
  const edits = editing(side, findings);
  const state = {
    lang: initialLang(document),
    // Of the state in the URL only the tab counts here.
    screen: nextScreen(startScreen('view', 'table', 'table'), { type: 'tab', tab: decodeNav(location.hash, columnCheck(DEFAULT_LAYOUT)).tab }),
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

  const isEditing = (): boolean => state.screen.mode.kind === 'edit';
  const send = (event: ScreenEvent): void => {
    state.screen = nextScreen(state.screen, event);
    shell?.show(state.screen);
  };
  const showQuery = (): void => { root.querySelector<HTMLInputElement>('input[data-role="search"]')!.value = state.query; };
  // Undo and redo bring back what each version was left with, as the snapshots of src/app/page-commands.ts do.
  const left = new Map<number, { query: string; selected: number | null }>();
  function leaving(change: () => void): void {
    left.set(side.facts().version, { query: state.query, selected: state.selected });
    change();
  }
  const step = (go: () => void) => user(() => {
    leaving(go);
    Object.assign(state, left.get(side.facts().version));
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

  const ask = (tab: 'packages' | 'files', sort: TableSort | null, query: string, within: string, filters: ColumnFilters): { shown: number } => side.view({
    tab,
    sort: sort && { column: sort.column, descending: sort.direction === 'desc' },
    query: query.trim().toLowerCase(),
    within: within.trim().toLowerCase(),
    filters: activeColumns(filters).map((id) => ({ column: id, contains: filters[id]!.contains.trim().toLowerCase(), values: filters[id]!.values })),
  });

  // The last question to what the kernel made of each version, and its rows, which stay the same object until the question changes. Undo comes back to them.
  const answers = new Map<number, { question: readonly unknown[]; rows: PagedRows }>();
  function shownRows(tab: 'packages' | 'files', sort: TableSort | null, within: string, filters: ColumnFilters): PagedRows {
    const question = [tab, sort, state.query, within, filters], { made } = side.facts(), known = answers.get(made);
    if (known && question.every((part, i) => part === known.question[i])) return known.rows;
    const { shown } = ask(tab, sort, state.query, within, filters);
    let page: { start: number; rows: readonly Row[] } | null = null;
    const rows: PagedRows = {
      length: shown,
      slice(start, end) {
        if (page?.start !== start) {
          const count = Math.min(end, shown) - start;
          page = { start, rows: rowsOf(side, tab, start, count, edits.given()) };
        }
        return page.rows;
      },
    };
    answers.set(made, { question, rows });
    if (answers.size > VERSIONS_DRAWN) answers.delete(answers.keys().next().value!);
    return rows;
  }

  function model(): TablePageModel {
    const { tab } = state.screen, facts = side.facts(), counts: TabCounts = { ...facts.counts, vulnerabilities: null };
    const sort = state.sorts[tab] ?? null, within = state.within[tab] ?? '', filters = state.filters[tab] ?? NO_FILTERS;
    return {
      lang: state.lang, tab, counts, sort, filters, selected: state.selected,
      rows: tab === 'packages' || tab === 'files' ? shownRows(tab, sort, within, filters) : [],
      total: counts[tab] ?? 0,
      search: tableField.pending() ?? within,
      facets: (column) => side.facets(column),
      editor: edits.editor,
      selectedRowKey: null, scope: null, graphFilter: { query: state.query, type: '' }, panel: [], document: facts.document, diff: null,
    };
  }

  // showNewElement of src/app/page-commands.ts: what hides the element goes, and the table turns to its row.
  function showNewElement(tab: 'packages' | 'files', node: number): void {
    const isHidden = (query: string, within: string, filters: ColumnFilters): boolean => {
      ask(tab, null, query, within, filters);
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
    notice.textContent = TABS_HERE.includes(state.screen.tab) ? '' : NOT_HERE[state.lang];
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
        download(document, `${fileStem(document.title)}.json`, new Blob(pieces, { type: 'application/ld+json' }));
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
    table = createTablePage(tableHost, (...args) => (grid = mountTabulator(...args)), DEFAULT_LAYOUT, {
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
        if (add.kind !== 'create' || (tab !== 'packages' && tab !== 'files')) return;
        headerField.flush();
        tableField.flush();
        const name = text(state.lang, 'newElementName', { type: add.type });
        leaving(() => { state.selected = edits.add(add.type, name); });
        showNewElement(tab, state.selected!);
      },
      remove: user(() => leaving(() => { if (state.selected !== null && edits.remove(state.selected)) state.selected = null; })),
      finding: notHere, scope: notHere, clearScope: notHere, inspect: notHere,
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
    // The task that compiles this script has little time left for more.
    await turn();
    const side = await openKernel(say), findings = await readFindings(side);
    await turn();
    mount(root, side, findings);
  } catch (error) {
    console.error(error);
    say(error);
  }
}

void start(document.getElementById('app')!);
