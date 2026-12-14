import { toTsv } from '../model/tsv.ts';
import { icon } from './icons.ts';
import { TabulatorFull, type TabulatorCell, type TabulatorRow } from 'tabulator-tables';

export interface GridColumn {
  id: string;
  width: number;
  numeric: boolean;
  level: string;
  align?: 'left' | 'center' | 'right';
  minWidth?: number;
  maxWidth?: number;
  monospace: boolean;
  wrap: boolean;
  collapsed: boolean;
}

export interface GridSpec {
  pinned: boolean;
  columns: readonly GridColumn[];
  scrollLeft: number;
}

export const STRIP_WIDTH = 6;

export interface GridRow {
  key: string;
  index: number | null;
  marked: boolean;
}

export interface GridPoint {
  x: number;
  y: number;
}

export interface GridHandlers<R extends GridRow> {
  select(row: R): void;
  sort(column: string): void;
  menu(row: R, at: GridPoint): void;
  filter(column: string, at: GridPoint, anchor: HTMLElement): void;
  columnMenu(column: string, at: GridPoint, anchor: HTMLElement): void;
  expand(column: string): void;
  cell(row: R, column: string): Node;
  edit(row: R, column: string, holder: HTMLElement): void;
  text(row: R, column: string): string;
}

export interface GridModel<R extends GridRow> {
  rows: readonly R[];
  selected: number | null;
  // The key of the one row to mark, where several rows share an element or a row has none.
  entry: string | null;
  sort: { column: string; direction: 'asc' | 'desc' } | null;
  titles: Readonly<Record<string, string>>;
  hints: Readonly<Record<string, string>>;
  filtered: ReadonlySet<string>;
  filterTitles: Readonly<Record<string, string>>;
  stripTitles: Readonly<Record<string, string>>;
  menuLabel: string;
}

export interface Grid<R extends GridRow> {
  update(model: GridModel<R>): void;
  reveal(key: string, focus?: boolean): void;
  redraw(): void;
  selectColumn(column: string): void;
  destroy(): void;
}

const LONG_PRESS = 550;
const MENU_WIDTH = 40;
const FIELD_PREFIX = 'c-';

export function canMountTabulator(view: Window | null): boolean {
  return typeof view?.getComputedStyle === 'function';
}

function isMarked<R extends GridRow>(model: GridModel<R> | null, row: R): boolean {
  if (!model) return false;
  return model.entry === null ? row.index !== null && row.index === model.selected : row.key === model.entry;
}

function headTitle<R extends GridRow>(model: GridModel<R>, column: string): string {
  const mark = model.sort?.column === column ? (model.sort.direction === 'asc' ? ' ↑' : ' ↓') : '';
  return `${model.titles[column] ?? column}${mark}`;
}

interface Head {
  title: HTMLElement;
  funnel: HTMLButtonElement;
  level: string;
}

function funnelButton<R extends GridRow>(owner: Document, column: string, handlers: GridHandlers<R>): HTMLButtonElement {
  const funnel = owner.createElement('button');
  funnel.type = 'button';
  funnel.className = 'column-filter';
  funnel.dataset['role'] = 'column-filter';
  funnel.dataset['filterColumn'] = column;
  funnel.setAttribute('aria-haspopup', 'dialog');
  funnel.append(icon(owner, 'funnel'));
  funnel.addEventListener('click', (event) => {
    event.stopPropagation();
    const box = funnel.getBoundingClientRect();
    handlers.filter(column, { x: box.left, y: box.bottom }, funnel);
  });
  return funnel;
}

function stripButton<R extends GridRow>(owner: Document, column: string, handlers: GridHandlers<R>): HTMLButtonElement {
  const strip = owner.createElement('button');
  strip.type = 'button';
  strip.className = 'column-strip';
  strip.dataset['role'] = 'column-strip';
  strip.dataset['strip'] = column;
  strip.addEventListener('click', (event) => {
    event.stopPropagation();
    handlers.expand(column);
  });
  return strip;
}

function writeStrip<R extends GridRow>(strip: HTMLButtonElement, model: GridModel<R>, column: string): void {
  const label = model.stripTitles[column] ?? column;
  strip.title = label;
  strip.setAttribute('aria-label', label);
  strip.closest('th, .tabulator-col')?.classList.toggle('column-filtered', model.filtered.has(column));
}

function cellClasses(column: GridColumn): string[] {
  return [...(column.monospace ? ['cell-mono'] : []), ...(column.wrap ? ['cell-wrap'] : [])];
}

function aligned(node: Node, column: GridColumn): Node {
  if (column.align && node instanceof HTMLElement) node.style.textAlign = column.align;
  return node;
}

function writeHead<R extends GridRow>(head: Head, model: GridModel<R>, column: string): void {
  head.title.textContent = headTitle(model, column);
  const active = model.filtered.has(column);
  const label = model.filterTitles[column] ?? column;
  head.funnel.title = label;
  head.funnel.setAttribute('aria-label', label);
  head.funnel.setAttribute('aria-pressed', active ? 'true' : 'false');
  head.title.title = model.hints[column] ?? '';
  const cell = head.funnel.closest('th, .tabulator-col');
  cell?.classList.toggle('column-filtered', active);
  if (head.level !== '') cell?.setAttribute('data-level', head.level);
}

function wireRow<R extends GridRow>(element: HTMLElement, current: () => R | undefined, handlers: GridHandlers<R>): void {
  element.tabIndex = 0;
  let pressed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const choose = (): void => {
    const row = current();
    if (row) handlers.select(row);
  };
  const openMenu = (at: GridPoint): void => {
    const row = current();
    if (row) handlers.menu(row, at);
  };
  const release = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  element.addEventListener('click', () => {
    if (pressed) {
      pressed = false;
      return;
    }
    choose();
  });
  element.addEventListener('focus', choose);
  element.addEventListener('keydown', (event) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      choose();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? element.nextElementSibling : element.previousElementSibling;
      if (next instanceof HTMLElement) next.focus();
      return;
    }
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      event.preventDefault();
      const box = element.getBoundingClientRect();
      openMenu({ x: box.left + MENU_WIDTH, y: box.bottom });
    }
  });
  element.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    openMenu({ x: event.clientX, y: event.clientY });
  });
  element.addEventListener('touchstart', (event) => {
    release();
    const touch = event.touches[0];
    if (!touch) return;
    const at = { x: touch.clientX, y: touch.clientY };
    timer = setTimeout(() => {
      timer = null;
      pressed = true;
      openMenu(at);
    }, LONG_PRESS);
  }, { passive: true });
  for (const type of ['touchend', 'touchmove', 'touchcancel'] as const) element.addEventListener(type, release, { passive: true });
}

function menuButton<R extends GridRow>(owner: Document, label: string, current: () => R | undefined, handlers: GridHandlers<R>): HTMLButtonElement {
  const open = owner.createElement('button');
  open.type = 'button';
  open.className = 'row-menu-open';
  open.dataset['role'] = 'row-menu-open';
  open.textContent = '…';
  open.setAttribute('aria-label', label);
  open.addEventListener('click', (event) => {
    event.stopPropagation();
    const row = current();
    if (!row) return;
    const box = open.getBoundingClientRect();
    handlers.menu(row, { x: box.left, y: box.bottom });
  });
  return open;
}

export function mountTabulator<R extends GridRow>(host: HTMLElement, { pinned, columns, scrollLeft }: GridSpec, handlers: GridHandlers<R>): Grid<R> {
  const owner = host.ownerDocument;
  const strips = new Map<string, HTMLButtonElement>();
  let restore: number | null = scrollLeft > 0 ? scrollLeft : null;
  const byKey = new Map<string, R>();
  const heads = new Map<string, Head>();
  let ready = false;
  let pending: GridModel<R> | null = null;
  let shown: readonly R[] | null = null;
  let loading = false;
  let wanted: { key: string; focus: boolean } | null = null;
  let menuLabel = '';
  let lit: string[] = [];
  const shownColumns = new Set(columns.filter((column) => !column.collapsed).map((column) => column.id));
  const rowOf = (row: TabulatorRow): R | undefined => {
    const key = row.getData().key;
    return typeof key === 'string' ? byKey.get(key) : undefined;
  };
  const table = new TabulatorFull(host, {
    index: 'key',
    height: '100%',
    layout: 'fitData',
    renderVertical: 'virtual',
    renderHorizontal: 'basic',
    selectableRange: 1,
    selectableRangeRows: true,
    selectableRangeAutoFocus: false,
    keybindings: { navNext: false, navPrev: false },
    autoColumns: false,
    reactiveData: false,
    debugInvalidOptions: false,
    data: [],
    rowFormatter(row: TabulatorRow) {
      const element = row.getElement();
      const source = rowOf(row);
      element.classList.toggle('row-marked', source?.marked === true);
      if (source && isMarked(pending, source)) element.setAttribute('aria-selected', 'true');
      else element.removeAttribute('aria-selected');
      if (element.tabIndex === 0) return;
      wireRow(element, () => rowOf(row), handlers);
    },
    columns: [
      {
        field: 'key',
        title: '',
        width: MENU_WIDTH,
        frozen: true,
        headerSort: false,
        resizable: false,
        cssClass: 'menu-cell',
        formatter(cell: TabulatorCell) {
          return menuButton(owner, menuLabel, () => rowOf(cell.getRow()), handlers);
        },
      },
      ...columns.map((column, place) => (column.collapsed ? {
        field: `${FIELD_PREFIX}${column.id}`,
        title: column.id,
        width: STRIP_WIDTH,
        minWidth: STRIP_WIDTH,
        maxWidth: STRIP_WIDTH,
        headerSort: false,
        resizable: false,
        cssClass: 'column-collapsed',
        titleFormatter() {
          const strip = stripButton(owner, column.id, handlers);
          strips.set(column.id, strip);
          if (pending) writeStrip(strip, pending, column.id);
          return strip;
        },
        formatter: () => '',
      } : {
        field: `${FIELD_PREFIX}${column.id}`,
        title: column.id,
        width: column.width,
        ...(column.minWidth === undefined ? {} : { minWidth: column.minWidth }),
        ...(column.maxWidth === undefined ? {} : { maxWidth: column.maxWidth }),
        frozen: pinned && place === 0,
        cssClass: cellClasses(column).join(' '),
        headerSort: false,
        hozAlign: column.align ?? (column.numeric ? 'right' : 'left'),
        titleFormatter() {
          const holder = owner.createElement('span');
          holder.className = 'column-head';
          const title = owner.createElement('span');
          title.className = 'column-title';
          title.dataset['column'] = column.id;
          const head = { title, funnel: funnelButton(owner, column.id, handlers), level: column.level };
          holder.append(title, head.funnel);
          heads.set(column.id, head);
          if (pending) writeHead(head, pending, column.id);
          return holder;
        },
        formatter(cell: TabulatorCell) {
          const row = rowOf(cell.getRow());
          return row ? aligned(handlers.cell(row, column.id), column) : '';
        },
        cellDblClick(_event: Event, cell: TabulatorCell) {
          const row = rowOf(cell.getRow());
          if (row) handlers.edit(row, column.id, cell.getElement());
        },
        headerClick() {
          handlers.sort(column.id);
        },
        headerContext(event: MouseEvent) {
          const funnel = heads.get(column.id)?.funnel;
          if (!funnel) return;
          event.preventDefault();
          handlers.columnMenu(column.id, { x: event.clientX, y: event.clientY }, funnel);
        },
      })),
    ],
  });

  function mark(): void {
    if (!pending) return;
    const model = pending;
    const keys = model.rows.filter((row) => isMarked(model, row)).map((row) => row.key);
    for (const key of lit) flag(key, false);
    for (const key of keys) flag(key, true);
    lit = keys;
  }

  function flag(key: string, on: boolean): void {
    const row = table.getRow(key);
    if (!row) return;
    if (on) row.getElement().setAttribute('aria-selected', 'true');
    else row.getElement().removeAttribute('aria-selected');
  }

  function copied(): string | null {
    const [range] = table.getRanges();
    if (!range) return null;
    const ids: string[] = [];
    for (const column of range.getColumns()) {
      const field = column.getField();
      const id = field.startsWith(FIELD_PREFIX) ? field.slice(FIELD_PREFIX.length) : '';
      if (shownColumns.has(id)) ids.push(id);
    }
    const lines: string[][] = [];
    for (const row of range.getRows()) {
      const source = rowOf(row);
      if (source) lines.push(ids.map((id) => handlers.text(source, id)));
    }
    return ids.length === 0 || lines.length === 0 ? null : toTsv(lines);
  }

  function selectsTextElsewhere(): boolean {
    const selection = owner.getSelection();
    if (!selection || selection.isCollapsed) return false;
    return !(selection.anchorNode && host.contains(selection.anchorNode));
  }

  function spansCells(): boolean {
    const [range] = table.getRanges();
    return range !== undefined && range.getRows().length * range.getColumns().length > 1;
  }

  const onCopy = (event: ClipboardEvent): void => {
    if (!(event.target instanceof Element) || event.target.closest('input, textarea, dialog')) return;
    if (host.getClientRects().length === 0) return;
    if (!host.contains(owner.activeElement) && (selectsTextElsewhere() || !spansCells())) return;
    const text = copied();
    if (text === null || !event.clipboardData) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', text);
  };
  owner.addEventListener('copy', onCopy);

  async function focusInspected(key: string): Promise<void> {
    const rendered = host.querySelector<HTMLElement>('.tabulator-row[aria-selected="true"]');
    if (rendered) {
      rendered.focus();
      return;
    }
    await table.scrollToRow(key, 'center', false);
    const row = table.getRow(key);
    if (row) row.getElement().focus();
  }

  host.addEventListener('keydown', (event) => {
    if (!(event.target instanceof HTMLElement) || !event.target.classList.contains('tabulator-tableholder')) return;
    if (event.key === 'Tab' && !event.shiftKey) {
      const [key] = lit;
      if (key === undefined) return;
      event.preventDefault();
      void focusInspected(key);
      return;
    }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    event.stopPropagation();
    const [range] = table.getRanges();
    const first = range?.getRows()[0];
    const source = first ? rowOf(first) : undefined;
    if (source) handlers.select(source);
  }, true);

  function scroll(): void {
    if (wanted === null || loading || !byKey.has(wanted.key)) return;
    const { key, focus } = wanted;
    wanted = null;
    void Promise.resolve(table.scrollToRow(key, 'center', false)).then(() => {
      const row = focus ? table.getRow(key) : false;
      if (row) row.getElement().focus();
    }).catch(() => undefined);
  }

  function write(): void {
    if (!pending) return;
    const model = pending;
    menuLabel = model.menuLabel;
    for (const [id, head] of heads) writeHead(head, model, id);
    for (const [id, strip] of strips) writeStrip(strip, model, id);
    if (model.rows === shown) {
      mark();
      scroll();
      return;
    }
    shown = model.rows;
    byKey.clear();
    for (const row of model.rows) byKey.set(row.key, row);
    loading = true;
    void Promise.resolve(table.setData(model.rows.map((row) => ({ key: row.key })))).then(() => {
      loading = false;
      const holder = host.querySelector('.tabulator-tableholder');
      if (restore !== null && holder) holder.scrollLeft = restore;
      restore = null;
      mark();
      scroll();
    });
  }

  table.on('tableBuilt', () => {
    // Tabulator's Enter handler throws for a column without a Tabulator editor.
    host.querySelector<HTMLElement>('.tabulator-table')?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') event.stopPropagation();
    });
    ready = true;
    write();
  });

  return {
    update(model) {
      pending = model;
      if (ready) write();
    },
    reveal(key, focus = false) {
      wanted = { key, focus };
      if (ready) scroll();
    },
    redraw() {
      if (ready) table.redraw(true);
    },
    selectColumn(column) {
      const rows = table.getRows();
      const first = rows[0]?.getCell(`${FIELD_PREFIX}${column}`);
      const last = rows[rows.length - 1]?.getCell(`${FIELD_PREFIX}${column}`);
      const [range] = table.getRanges();
      if (!first || !last || !range) return;
      range.setBounds(first, last);
      host.querySelector<HTMLElement>('.tabulator-tableholder')?.focus();
    },
    destroy() {
      owner.removeEventListener('copy', onCopy);
      table.destroy();
    },
  };
}

export function mountPlainGrid<R extends GridRow>(host: HTMLElement, { pinned, columns, scrollLeft }: GridSpec, handlers: GridHandlers<R>): Grid<R> {
  const owner = host.ownerDocument;
  const strips = new Map<string, HTMLButtonElement>();
  const table = owner.createElement('table');
  table.dataset['pinned'] = String(pinned);
  const head = owner.createElement('tr');
  head.append(owner.createElement('th'));
  const heads = new Map<string, Head>();
  for (const column of columns) {
    const cell = owner.createElement('th');
    if (column.collapsed) {
      const strip = stripButton(owner, column.id, handlers);
      strips.set(column.id, strip);
      cell.className = 'column-collapsed';
      cell.append(strip);
      head.append(cell);
      continue;
    }
    const sort = owner.createElement('button');
    sort.type = 'button';
    sort.dataset['column'] = column.id;
    sort.addEventListener('click', () => handlers.sort(column.id));
    const funnel = funnelButton(owner, column.id, handlers);
    cell.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      handlers.columnMenu(column.id, { x: event.clientX, y: event.clientY }, funnel);
    });
    heads.set(column.id, { title: sort, funnel, level: column.level });
    cell.append(sort, funnel);
    head.append(cell);
  }
  const thead = owner.createElement('thead');
  thead.append(head);
  const body = owner.createElement('tbody');
  table.append(thead, body);
  host.append(table);
  const scroller = host.closest('.table-body');
  if (scroller && scrollLeft > 0) scroller.scrollLeft = scrollLeft;
  let shown: readonly R[] | null = null;
  let drawn: { row: R; element: HTMLTableRowElement }[] = [];

  function draw(model: GridModel<R>): void {
    body.replaceChildren();
    drawn = model.rows.map((row) => {
      const element = owner.createElement('tr');
      element.dataset['key'] = row.key;
      if (row.marked) element.className = 'row-marked';
      const menu = owner.createElement('td');
      menu.className = 'menu-cell';
      menu.append(menuButton(owner, model.menuLabel, () => row, handlers));
      element.append(menu);
      for (const column of columns) {
        const cell = owner.createElement('td');
        cell.dataset['column'] = column.id;
        element.append(cell);
        if (column.collapsed) {
          cell.className = 'column-collapsed';
          continue;
        }
        cell.classList.add(...cellClasses(column));
        cell.append(aligned(handlers.cell(row, column.id), column));
        if (column.align) cell.style.textAlign = column.align;
        cell.addEventListener('dblclick', () => handlers.edit(row, column.id, cell));
      }
      wireRow(element, () => row, handlers);
      body.append(element);
      return { row, element };
    });
  }

  return {
    update(model) {
      for (const [id, entry] of heads) writeHead(entry, model, id);
      for (const [id, strip] of strips) writeStrip(strip, model, id);
      if (model.rows !== shown) {
        shown = model.rows;
        draw(model);
      }
      for (const { row, element } of drawn) {
        if (isMarked(model, row)) element.setAttribute('aria-selected', 'true');
        else element.removeAttribute('aria-selected');
      }
    },
    reveal(key, focus = false) {
      const found = drawn.find((entry) => entry.row.key === key)?.element;
      if (focus) found?.focus();
      if (found && typeof found.scrollIntoView === 'function') found.scrollIntoView({ block: 'center' });
    },
    redraw() {},
    selectColumn() {},
    destroy() {
      table.remove();
    },
  };
}
