// The page on the kernel: the tables, in the shell of the page of the command.
import { createApp } from 'vue';
import App from './App.vue';
import { buildClipStatus, copyCommands, type ClipboardApi } from './clipboard.ts';
import { el } from './dom.ts';
import { download } from './download.ts';
import { fileStem } from './export-as.ts';
import { focusIsLost, rememberFocusTarget, restoreFocus } from './focus.ts';
import { text } from './i18n.ts';
import { buildLicenseDialog } from './license-dialog.ts';
import { decodeNav, navHostOf, navSync, type Nav, type NavHost } from './nav-history.ts';
import { nextScreen, startScreen, type InteractionMode, type ScreenEvent } from './screen.ts';
import { searchField } from './search-field.ts';
import type { ShellCommands, ShellHandle } from './shell.ts';
import { columnCheck, createTablePage, type TablePage, type TablePageModel } from './table-page.ts';
import { PAGE_ROWS } from './table-pager.ts';
import type { Grid, GridMount, SelectHow } from './table.ts';
import { DEFAULT_LAYOUT } from '../config/columns.ts';
import type { Lang } from '../html/page.ts';
import { elementId } from '../model/document.ts';
import { ADD_ROW, activeColumns, layoutPropertyKeys, NO_FILTERS, withFilter, type ColumnFilters, type Row, type TableLayout, type TableSort } from '../model/tables.ts';
import { displayName, gridTabFor, type GridTab, type TabId } from '../model/tabs.ts';
import type { Notices } from '../notice/notices.ts';
import { classesOf, countIn, documentTab, editing, elementAt, exportPieces, facetsOf, findRow, nodeOfId, Refused, SCOPE_TABS, shownNodes, type Findings, type Kernel } from '../kernel/index.ts';
import { kernelRows, type Question } from './kernel-rows.ts';
import { turn } from './open-kernel.ts';

const SEARCH_DELAY = 200;
const HISTORY_LIMIT = 100;
const NOT_HERE: Record<Lang, string> = { en: 'Not part of this page yet', ja: 'このページにはまだ含まれていません' };
const REFUSED: Record<Lang, string> = { en: 'The change was refused', ja: '変更できませんでした' };

// What undo gives back beside the document, as the snapshots of page-commands.ts.
interface View {
  query: string;
  type: string;
  scope: string | null;
  selected: number | null;
  // The chosen row where an element has several. It counts only while the selection stays.
  selectedRow: { tab: TabId; key: string } | null;
}
type Snapshot = View & { version: number };

export interface PageOptions {
  root: HTMLElement;
  side: Kernel;
  findings: Findings;
  title: string;
  notices: Notices;
  lang: Lang;
  mode?: InteractionMode | 'viewOnly';
  grid: GridMount;
  clipboard: () => ClipboardApi | undefined;
  layout?: TableLayout;
  nav?: NavHost | null;
  searchDelay?: number;
}

export function mount({ root, side, findings, title, notices, lang, mode = 'view', grid: mountGrid, clipboard, layout = DEFAULT_LAYOUT, nav: navHost, searchDelay = SEARCH_DELAY }: PageOptions): { unmount: () => void } {
  const edits = editing(side, findings);
  side.showProperties(layoutPropertyKeys(layout));
  const state = {
    query: '', type: '', scope: null, selected: null, selectedRow: null,
    lang,
    screen: startScreen(mode, 'table', 'table'),
    sorts: {} as Partial<Record<TabId, TableSort>>,
    filters: {} as Partial<Record<TabId, ColumnFilters>>,
    within: {} as Partial<Record<TabId, string>>,
  } as View & { lang: Lang; screen: ReturnType<typeof startScreen>; sorts: Partial<Record<TabId, TableSort>>; filters: Partial<Record<TabId, ColumnFilters>>; within: Partial<Record<TabId, string>> };
  let undoStack: Snapshot[] = [], redoStack: Snapshot[] = [];
  let shell: ShellHandle | null = null;
  let table: TablePage | null = null;
  let grid: Pick<Grid<Row>, 'scrollToElement'> | null = null;
  let isExporting = false;
  // Runs after the next drawing.
  let reveal: (() => void) | null = null;
  const closed = new AbortController();
  const headerField = searchField(searchDelay);
  const tableField = searchField(searchDelay);
  const types = el(document, 'select', { dataRole: 'type-filter' });
  const clip = buildClipStatus(document);
  const copies = copyCommands(document, clip, clipboard, () => state.lang);
  const licenses = buildLicenseDialog(document, () => state.lang, notices);
  const notHere = (): void => clip.notify(NOT_HERE[state.lang]);

  const flush = (): void => {
    headerField.flush();
    tableField.flush();
  };
  const isColumn = columnCheck(layout);
  const nav = navSync(navHostOf(navHost, window), currentNav, (hash) => {
    const want = decodeNav(hash, isColumn);
    flush();
    if (document.activeElement instanceof HTMLElement && root.contains(document.activeElement)) document.activeElement.blur();
    if (licenses.dialog.open) licenses.dialog.close();
    applyNav(want);
  });
  const drawing = <A extends unknown[]>(action: (...args: A) => void) => (...args: A): void => {
    action(...args);
    render();
  };
  // A step of the user, which the browser can go back over.
  const user = <A extends unknown[]>(action: (...args: A) => void) => (...args: A): void => nav.navigate(() => {
    flush();
    drawing(action)(...args);
  });

  const isEditing = (): boolean => state.screen.mode.kind === 'edit';
  const send = (event: ScreenEvent): void => {
    state.screen = nextScreen(state.screen, event);
    shell?.show(state.screen);
  };
  const showQuery = (): void => { root.querySelector<HTMLInputElement>('input[data-role="search"]')!.value = state.query; };
  const snapshot = (): Snapshot => {
    const { query, type, scope, selected, selectedRow } = state;
    return { query, type, scope, selected, selectedRow, version: side.facts().version };
  };
  function record(before = snapshot()): void {
    undoStack = [...undoStack, before].slice(-HISTORY_LIMIT);
    redoStack = [];
  }
  // A change that the kernel refuses changes nothing, and the user reads why.
  function changing(change: () => boolean | void): boolean {
    const before = snapshot();
    try {
      if (change() === false) return false;
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      clip.notify(`${REFUSED[state.lang]}: ${error.message}`);
      return false;
    }
    record(before);
    state.selectedRow = null;
    return true;
  }
  const step = (isForward: boolean) => (): void => {
    flush();
    const [from, to] = isForward ? [redoStack, undoStack] : [undoStack, redoStack], saved = from.pop();
    if (!saved) return;
    to.push(snapshot());
    const { version, ...view } = saved;
    while (side.facts().version !== version) side.step(isForward);
    Object.assign(state, view);
    showQuery();
    render();
  };
  const setQuery = (query: string): void => {
    if (query === state.query) return;
    record();
    state.query = query;
    render();
  };
  const searchTable = (tab: TabId) => (query: string): void => {
    if ((state.within[tab] ?? '') === query) return;
    state.within = { ...state.within, [tab]: query };
    render();
  };
  const clearFilter = (): void => {
    record();
    state.query = '';
    state.type = '';
    showQuery();
  };
  const clearFilters = (tab: TabId): void => { state.filters = { ...state.filters, [tab]: NO_FILTERS }; };
  const clearWithin = (tab: TabId): void => { state.within = { ...state.within, [tab]: '' }; };

  const { ask, rowsFor } = kernelRows(side, edits.given);
  const idAt = (node: number | null): string | null => (node === null ? null : elementId(elementAt(side, node)) ?? null);
  function scopeOf(id: string | null): number | null {
    const node = nodeOfId(side, id);
    return node !== null && SCOPE_TABS.includes(gridTabFor(elementAt(side, node))) ? node : null;
  }
  const scopeAt = (): number | null => scopeOf(state.scope);
  function setScope(node: number | null): void {
    const id = idAt(node);
    if (scopeOf(id) === scopeAt()) return;
    record();
    state.scope = id;
  }
  const select = (node: number | null): void => {
    state.selected = node;
    state.selectedRow = null;
  };
  const selectRow = ({ index, key }: Pick<Row, 'index' | 'key'>): void => {
    state.selected = index;
    state.selectedRow = { tab: state.screen.tab, key };
  };

  const everyRow = (tab: GridTab, scope = scopeAt()): Question => ({ tab, scope, type: '', sort: null, query: '', within: '', filters: NO_FILTERS });
  const question = (tab: GridTab): Question => ({
    tab, scope: scopeAt(), type: state.type, sort: state.sorts[tab] ?? null, query: state.query, within: state.within[tab] ?? '', filters: state.filters[tab] ?? NO_FILTERS,
  });
  // The first row of the element, or the one with the key.
  function rowIn(asked: Question, wanted: { node: number } | { key: string }): { at: number; index: number | null; key: string } | null {
    ask(asked);
    return findRow(side, asked.tab, wanted);
  }

  function currentNav(): Nav {
    const { screen: { tab }, selected, selectedRow, scope, type, filters } = state;
    return { page: 'table', tab, element: idAt(selected), row: selectedRow?.tab === tab ? selectedRow.key : null, scope, breadcrumb: [], type, filters, graphReturnsToTable: false };
  }

  function applyNav(want: Nav): void {
    const stacks = [undoStack, redoStack] as const;
    send({ type: 'tab', tab: want.tab });
    state.type = want.type;
    state.filters = want.filters;
    setScope(nodeOfId(side, want.scope));
    // Going back in the browser is no step of undo.
    [undoStack, redoStack] = stacks;
    const row = want.row === null || want.tab === 'document' ? null : rowIn(everyRow(want.tab), { key: want.row });
    if (row) selectRow(row);
    else select(nodeOfId(side, want.element));
    const { selected } = state;
    if (row) reveal = () => showRow(row, true);
    else if (selected !== null) reveal = () => showRow({ node: selected }, false);
    render();
  }

  // Turns the table to a row. The pager finds no row in PagedRows, so the page is turned with its field, which a table of one page does not have.
  function showRow(wanted: { node: number } | { key: string }, focus: boolean): void {
    const { tab } = state.screen, row = tab === 'document' ? null : rowIn(question(tab), wanted);
    if (!row) return;
    const field = root.querySelector<HTMLInputElement>('[data-role="page-number"]'), page = String(Math.floor(row.at / PAGE_ROWS) + 1);
    if (field && field.value !== page) {
      field.value = page;
      field.dispatchEvent(new Event('change'));
    }
    grid?.scrollToElement(row.key, focus);
  }

  function model(): TablePageModel {
    const { tab } = state.screen, scope = scopeAt(), { counts: all, document } = side.facts();
    const counts = scope === null ? all : { ...all, vulnerabilities: countIn(side, 'vulnerabilities', scope), files: countIn(side, 'files', scope), relationships: countIn(side, 'relationships', scope) };
    const asked = tab === 'document' ? null : question(tab);
    return {
      lang: state.lang, tab, counts, sort: asked?.sort ?? null, filters: asked?.filters ?? NO_FILTERS, selected: state.selected,
      rows: asked ? rowsFor(asked) : [],
      total: asked ? counts[tab] : 0,
      search: asked ? tableField.pending() ?? asked.within : '',
      facets(column) {
        if (!asked) return [];
        ask(asked);
        return facetsOf(side, asked.tab, column);
      },
      editor: edits.editor,
      selectedRowKey: state.selectedRow?.tab === tab ? state.selectedRow.key : null,
      scope: scope === null ? null : displayName(elementAt(side, scope)),
      graphFilter: { query: state.query, type: state.type },
      panel: asked ? [] : documentTab(side), document, diff: null,
    };
  }

  // clearFiltersThatHide of page-commands.ts: what hides the row goes.
  function clearFiltersThatHide(tab: GridTab, wanted: { node: number } | { key: string }): void {
    const isIn = (more: Partial<Question>): boolean => rowIn({ ...everyRow(tab), ...more }, wanted) !== null;
    if (scopeAt() !== null && !isIn({})) setScope(null);
    if (!isIn({})) return;
    const { within, filters } = question(tab), isHidden = (): boolean => { const { query, type, within, filters } = question(tab); return !isIn({ query, type, within, filters }); };
    if (!isIn({ within })) clearWithin(tab);
    if (!isIn({ filters })) clearFilters(tab);
    if (!isIn({ query: state.query, type: state.type })) clearFilter();
    // Each of them alone can leave another row of the same relationship.
    if (isHidden()) clearWithin(tab);
    if (isHidden()) clearFilters(tab);
  }

  function openFinding(key: string, within: number | null): void {
    const tab = 'vulnerabilities', row = rowIn(everyRow(tab, null), { key });
    if (!row) return;
    if (within !== null) {
      setScope(within);
      clearWithin(tab);
      clearFilters(tab);
      if (state.query !== '' || state.type !== '') clearFilter();
    }
    send({ type: 'tab', tab });
    clearFiltersThatHide(tab, { key });
    selectRow(row);
    reveal = () => showRow({ key }, true);
  }

  let known: { version: number; types: string[] } | null = null;
  // fillTypeFilter of graph-chrome.ts.
  function fillTypes(): void {
    const { version } = side.facts();
    if (known?.version !== version) {
      const { classes, listed } = classesOf(side);
      known = { version, types: [...new Set([...classes, ...listed])].filter((type) => type !== '').sort((a, b) => a.localeCompare(b)) };
    }
    if (!known.types.includes(state.type)) state.type = '';
    types.replaceChildren(...['', ...known.types].map((type) => {
      const option = el(document, 'option', { text: type === '' ? text(state.lang, 'allTypes') : type });
      option.value = type;
      option.selected = type === state.type;
      return option;
    }));
  }

  function render(): void {
    if (!shell || !table) return;
    const active = document.activeElement;
    const find = active instanceof HTMLElement && active !== document.body ? rememberFocusTarget(active) : null;
    fillTypes();
    if (scopeAt() === null) state.scope = null;
    table.update(model());
    shell.detailsPanel.textContent = `${text(state.lang, 'details')}: ${NOT_HERE[state.lang]}`;
    shell.validation.textContent = `${text(state.lang, 'validation')}: ${NOT_HERE[state.lang]}`;
    shell.update({
      counts: '', backHidden: true, detailsLabel: text(state.lang, 'details'), undoDisabled: undoStack.length === 0, redoDisabled: redoStack.length === 0, bulkStatus: '', boxSelect: false, bulkDisabled: true,
      graphStyle: 'simplified', notExported: false, exportNotice: { text: '', unconfirmed: false }, layout: 'dagre',
    });
    nav.drawn();
    if (find && focusIsLost(document)) restoreFocus(find() ?? root.querySelector<HTMLElement>('[data-role="tab"][aria-selected="true"]'));
    const after = reveal;
    reveal = null;
    after?.();
  }

  function applyLabels(): void {
    types.setAttribute('aria-label', text(state.lang, 'typeFilter'));
    licenses.apply();
  }

  const openTab = user((tab: TabId) => send({ type: 'tab', tab }));
  const commands: ShellCommands = {
    search: (value) => headerField.type(value, setQuery),
    searchNext: (value) => headerField.now(value, setQuery),
    lang(next) {
      state.lang = next;
      document.documentElement.lang = next;
      shell?.setLang(next);
      applyLabels();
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
    undo: step(false),
    redo: step(true),
    menu: (open) => send({ type: 'menu', open }),
    licenses: licenses.open,
    async exportJson() {
      if (isExporting) return;
      isExporting = true;
      try {
        // Each piece goes to the browser as a blob, which can lie on the disk, and a turn lets the page answer.
        const pieces: Blob[] = [];
        for (const piece of exportPieces(side)) {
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
    api.typeHost.append(types);
    // The value is read here: a typed search that user() applies first redraws the options.
    types.addEventListener('change', () => user((type: string) => {
      record();
      state.type = type;
    })(types.value));
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-role="export-as"], [data-role="export-html"], [data-role="menu-export-html"]')) {
      button.disabled = true;
      button.style.opacity = '0.4';
    }
    const { tableHost } = api.table!;
    table = createTablePage(tableHost, (...args) => (grid = mountGrid(...args)), layout, {
      tab: openTab,
      select: (index: number, how?: SelectHow) => (how === 'arrow-key' ? drawing : user)(select)(index),
      selectRow: (row: Row, how?: SelectHow) => (how === 'arrow-key' ? drawing : user)(selectRow)(row),
      sort: drawing((column) => {
        const { tab } = state.screen, sort = state.sorts[tab];
        state.sorts = { ...state.sorts, [tab]: { column, direction: sort?.column === column && sort.direction === 'asc' ? 'desc' : 'asc' } };
      }),
      filter: user((column, filter) => {
        const { tab } = state.screen, next = withFilter(state.filters[tab] ?? NO_FILTERS, column, filter);
        state.filters = { ...state.filters, [tab]: activeColumns(next).length > 0 ? next : NO_FILTERS };
      }),
      clearFilters: user(() => clearFilters(state.screen.tab)),
      search: (query) => tableField.type(query, searchTable(state.screen.tab)),
      searchNow: (query) => tableField.now(query, searchTable(state.screen.tab)),
      ...copies,
      notify: clip.notify,
      editing: isEditing, canEdit: isEditing, paste: () => Promise.resolve(null),
      rowCountOfElement(index) {
        const { tab } = state.screen;
        if (tab === 'document') return 0;
        ask(everyRow(tab));
        return shownNodes(side).reduce((sum, node) => sum + Number(node === index), 0);
      },
      edit: (source, value) => {
        const isDone = changing(() => edits.set(source, value));
        render();
        return isDone;
      },
      add: user((tab: GridTab) => {
        const add = ADD_ROW[tab];
        if (add.kind !== 'create') return notHere();
        const name = text(state.lang, 'newElementName', { type: add.type });
        let node = 0;
        if (!changing(() => { node = edits.add(add.type, name); })) return;
        select(node);
        clearFiltersThatHide(tab, { node });
        reveal = () => showRow({ node }, true);
      }),
      remove: user(() => { if (state.selected !== null && changing(() => edits.remove(state.selected!))) state.selected = null; }),
      finding: user(openFinding), scope: drawing(setScope), clearScope: drawing(() => setScope(null)), inspect: notHere,
    });
    api.dialogHost.append(clip.element, licenses.dialog);
    document.addEventListener('keydown', ({ key }) => { if (key === 'Escape' && !licenses.dialog.open) table?.dismiss(); }, { signal: closed.signal });
    applyLabels();
    if (!nav.start()) render();
  }

  root.replaceChildren();
  const app = createApp(App, {
    initialLang: state.lang, initialScreen: state.screen, title, icon: document.querySelector('link[rel="icon"]')?.getAttribute('href') ?? '', exportable: true, commands, onReady: wire,
  });
  app.mount(root);
  return {
    unmount() {
      closed.abort();
      nav.stop();
      headerField.stop();
      tableField.stop();
      app.unmount();
    },
  };
}
