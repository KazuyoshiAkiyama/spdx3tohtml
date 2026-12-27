// The tables of the page on the kernel: their questions, what the user does in them, and how the page shows a row.
import type { copyCommands } from './clipboard.ts';
import { text } from './i18n.ts';
import { kernelRows, type Question } from './kernel-rows.ts';
import type { PageState } from './page-state.ts';
import type { Screen, ScreenEvent } from './screen.ts';
import { searchField } from './search-field.ts';
import { createTablePage, type TablePage } from './table-page.ts';
import { PAGE_ROWS } from './table-pager.ts';
import type { Grid, GridMount, SelectHow } from './table.ts';
import type { Lang } from '../html/page.ts';
import { PROTECTED } from '../model/cell-edit.ts';
import type { CellSource } from '../model/cell.ts';
import { ADD_ROW, activeColumns, NO_FILTERS, withFilter, type ColumnFilters, type Row, type TableLayout, type TableSort } from '../model/tables.ts';
import { displayName, gridTabFor, type GridTab, type TabId } from '../model/tabs.ts';
import { countIn, documentTab, elementAt, tableView, type editing, type Kernel } from '../kernel/index.ts';

type Action = <A extends unknown[]>(action: (...args: A) => void) => (...args: A) => void;

// What the parts of the page get from it.
export interface PageContext {
  side: Kernel;
  edits: ReturnType<typeof editing>;
  state: PageState;
  layout: TableLayout;
  searchDelay: number;
  copies: ReturnType<typeof copyCommands>;
  lang(): Lang;
  screen(): Screen;
  send(event: ScreenEvent): void;
  render(): void;
  // Draws the page after an action. That of `user` is also a step that the browser can go back over.
  drawing: Action;
  user: Action;
  // Runs once after the next drawing.
  afterDrawing(work: () => void): void;
  notify(message: string): void;
  notHere(): void;
  // Shows the property in the details panel.
  inspect(source: CellSource): void;
  // False in View mode, where the user then sees how to start editing.
  allowEdit(): boolean;
}

type Wanted = { node: number } | { key: string };
type ByTab<T> = Partial<Record<TabId, T>>;

export function tablePart(host: HTMLElement, mountGrid: GridMount, page: PageContext) {
  const { side, edits, state, layout, drawing, user, notHere } = page;
  let sorts: ByTab<TableSort> = {}, filters: ByTab<ColumnFilters> = {}, within: ByTab<string> = {};
  let grid: Pick<Grid<Row>, 'scrollToElement'> | null = null;
  const field = searchField(page.searchDelay), shownRows = kernelRows(side, edits.given);
  const setFilters = (tab: TabId, next: ColumnFilters): void => { filters = { ...filters, [tab]: next }; };
  const setWithin = (tab: TabId, query: string): void => { within = { ...within, [tab]: query }; };

  const everyRow = (tab: GridTab, scope = state.scope()): Question => ({ tab, scope, type: '', sort: null, query: '', within: '', filters: NO_FILTERS });
  const question = (tab: GridTab, scope = state.scope()): Question => {
    const { type, query } = state.view();
    return { tab, scope, type, sort: sorts[tab] ?? null, query, within: within[tab] ?? '', filters: filters[tab] ?? NO_FILTERS };
  };
  const rowIn = (asked: Question, wanted: Wanted) => tableView(side, asked).find(wanted);

  // Turns the table to a row. The pager finds no row in PagedRows, so the page is turned with its field, which a table of one page does not have.
  function showRow(wanted: Wanted, focus: boolean): void {
    const { tab } = page.screen(), row = tab === 'document' ? null : rowIn(question(tab), wanted);
    if (!row) return;
    const number = host.querySelector<HTMLInputElement>('[data-role="page-number"]'), wantedPage = String(Math.floor(row.at / PAGE_ROWS) + 1);
    if (number && number.value !== wantedPage) {
      number.value = wantedPage;
      number.dispatchEvent(new Event('change'));
    }
    grid?.scrollToElement(row.key, focus);
  }

  // As clearFiltersThatHide of page-commands.ts.
  function clearFiltersThatHide(tab: GridTab, wanted: Wanted): void {
    const isIn = (more: Partial<Question>): boolean => rowIn({ ...everyRow(tab), ...more }, wanted) !== null;
    if (state.scope() !== null && !isIn({})) state.setScope(null);
    if (!isIn({})) return;
    const { query, type, within, filters } = question(tab), isHidden = (): boolean => rowIn(question(tab), wanted) === null;
    if (!isIn({ within })) setWithin(tab, '');
    if (!isIn({ filters })) setFilters(tab, NO_FILTERS);
    if (!isIn({ query, type })) state.change({ query: '', type: '' });
    // Each of them alone can leave another row of the same relationship.
    if (isHidden()) setWithin(tab, '');
    if (isHidden()) setFilters(tab, NO_FILTERS);
  }

  const selectRow = ({ index, key }: Pick<Row, 'index' | 'key'>): void => state.show({ selected: index, selectedRow: { tab: page.screen().tab, key } });

  function openFinding(key: string, scope: number | null): void {
    const tab = 'vulnerabilities', row = rowIn(everyRow(tab, null), { key }), { query, type } = state.view();
    if (!row) return;
    if (scope !== null) {
      state.setScope(scope);
      setWithin(tab, '');
      setFilters(tab, NO_FILTERS);
      if (query !== '' || type !== '') state.change({ query: '', type: '' });
    }
    page.send({ type: 'tab', tab });
    clearFiltersThatHide(tab, { key });
    selectRow(row);
    page.afterDrawing(() => showRow({ key }, true));
  }

  function goTo(node: number): void {
    state.asOneStep(() => {
      state.select(node);
      const tab = side.facts().document === node ? 'document' : gridTabFor(elementAt(side, node));
      page.send({ type: 'tab', tab });
      if (tab !== 'document') clearFiltersThatHide(tab, { node });
    });
    page.afterDrawing(() => showRow({ node }, false));
  }

  function remove(): void {
    const { selected } = state.view();
    if (selected !== null && page.allowEdit() && state.edit(() => edits.remove(selected))) state.select(null);
  }

  function add(tab: GridTab): void {
    const add = ADD_ROW[tab];
    if (add.kind !== 'create') return notHere();
    const name = text(page.lang(), 'newElementName', { type: add.type });
    let node = 0;
    if (!state.edit(() => { node = edits.add(add.type, name); })) return;
    state.select(node);
    clearFiltersThatHide(tab, { node });
    page.afterDrawing(() => showRow({ node }, true));
  }

  const search = (query: string): void => {
    const { tab } = page.screen();
    if ((within[tab] ?? '') === query) return;
    setWithin(tab, query);
    page.render();
  };
  const isEditing = (): boolean => page.screen().mode.kind === 'edit';
  // Moving over rows with the keys makes no steps in the browser.
  const chosen = <T>(select: (what: T) => void) => (what: T, how?: SelectHow): void => (how === 'arrow-key' ? drawing : user)(select)(what);
  const table: TablePage = createTablePage(host, (...args) => (grid = mountGrid(...args)), layout, {
    tab: user((tab: TabId) => page.send({ type: 'tab', tab })),
    select: chosen<number>(state.select),
    selectRow: chosen<Row>(selectRow),
    sort: drawing((column) => {
      const { tab } = page.screen(), sort = sorts[tab];
      sorts = { ...sorts, [tab]: { column, direction: sort?.column === column && sort.direction === 'asc' ? 'desc' : 'asc' } };
    }),
    filter: user((column, filter) => {
      const { tab } = page.screen(), next = withFilter(filters[tab] ?? NO_FILTERS, column, filter);
      setFilters(tab, activeColumns(next).length > 0 ? next : NO_FILTERS);
    }),
    clearFilters: user(() => setFilters(page.screen().tab, NO_FILTERS)),
    search: (query) => field.type(query, search),
    searchNow: (query) => field.now(query, search),
    ...page.copies,
    notify: page.notify,
    editing: isEditing,
    canEdit() {
      const isAllowed = page.allowEdit();
      if (!isAllowed) document.querySelector<HTMLElement>('[data-role="notice-edit"]')?.focus();
      return isAllowed;
    },
    paste: () => Promise.resolve(null),
    rowCountOfElement(node) {
      const { tab } = page.screen();
      return tab === 'document' ? 0 : rowIn(everyRow(tab), { node })?.rowCount ?? 0;
    },
    edit: (source, value) => {
      if (PROTECTED.has(source.key) && (typeof value !== 'string' || value.trim() === '' || edits.isTaken(value, source.index))) return false;
      const isDone = state.edit(() => edits.set(source, value));
      page.render();
      return isDone;
    },
    add: user(add),
    remove: user(remove),
    finding: user(openFinding), scope: drawing(state.setScope), clearScope: drawing(() => state.setScope(null)), inspect: user(page.inspect),
  });

  return {
    goTo,
    remove,
    flush: field.flush,
    stop: field.stop,
    redraw: table.redraw,
    dismiss: table.dismiss,
    filters: () => filters,
    // What an address of the page names.
    open(nextFilters: ByTab<ColumnFilters>, key: string | null, node: number | null): void {
      filters = nextFilters;
      const { tab } = page.screen(), row = key === null || tab === 'document' ? null : rowIn(everyRow(tab), { key });
      if (row) selectRow(row);
      else state.select(node);
      if (row) page.afterDrawing(() => showRow({ key: row.key }, true));
      else if (node !== null) page.afterDrawing(() => showRow({ node }, false));
    },
    draw(scope: number | null): void {
      const { tab } = page.screen(), { counts: all, document } = side.facts(), { query, type, selected, selectedRow } = state.view();
      const counts = scope === null ? all : { ...all, vulnerabilities: countIn(side, 'vulnerabilities', scope), files: countIn(side, 'files', scope), relationships: countIn(side, 'relationships', scope) };
      const asked = tab === 'document' ? null : question(tab, scope), shown = asked && shownRows(asked);
      table.update({
        lang: page.lang(), tab, counts, sort: asked?.sort ?? null, filters: asked?.filters ?? NO_FILTERS, selected,
        rows: shown?.rows ?? [],
        total: asked ? counts[tab] : 0,
        search: asked ? field.pending() ?? asked.within : '',
        facets: (column) => shown?.facets(column) ?? [],
        editor: edits.editor,
        selectedRowKey: selectedRow?.tab === tab ? selectedRow.key : null,
        scope: scope === null ? null : displayName(elementAt(side, scope)),
        graphFilter: { query, type },
        panel: asked ? [] : documentTab(side), document, diff: null,
      });
    },
  };
}
