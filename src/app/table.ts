import { arrowStops, focusIsFree } from './focus.ts';
import { clipOf } from '../model/tsv.ts';
import { icon } from './icons.ts';
import {
  AccessorModule,
  ClipboardModule,
  ColumnCalcsModule,
  EditModule,
  FilterModule,
  FormatModule,
  FrozenColumnsModule,
  FrozenRowsModule,
  GroupRowsModule,
  HtmlTableImportModule,
  InteractionModule,
  KeybindingsModule,
  MenuModule,
  MutatorModule,
  PopupModule,
  ResizeColumnsModule,
  ResizeTableModule,
  SelectRangeModule,
  SelectRowModule,
  SortModule,
  TooltipModule,
  ValidateModule,
  Tabulator,
  type TabulatorCell,
  type TabulatorRow,
} from 'tabulator-tables';

// The modules of TabulatorFull less those that act only on an option this table never sets, in its order, which is the order they start in.
Tabulator.registerModule([AccessorModule, ClipboardModule, ColumnCalcsModule, EditModule, FilterModule, FormatModule, FrozenColumnsModule, FrozenRowsModule, GroupRowsModule, HtmlTableImportModule, InteractionModule, KeybindingsModule, MenuModule, MutatorModule, PopupModule, ResizeColumnsModule, ResizeTableModule, SelectRangeModule, SelectRowModule, SortModule, TooltipModule, ValidateModule]);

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

const STRIP_WIDTH = 6;

export interface GridRow {
  key: string;
  index: number | null;
  marked: boolean;
  change?: string;
}

export interface GridPoint {
  x: number;
  y: number;
}

export type SelectHow = 'press' | 'walk';

export interface GridHandlers<R extends GridRow> {
  select(row: R, how: SelectHow): void;
  walkPast(step: 1 | -1, column?: string): void;
  sort(column: string): void;
  menu(row: R, at: GridPoint, column?: string): void;
  filter(column: string, at: GridPoint, anchor: HTMLElement): void;
  columnMenu(column: string, at: GridPoint, anchor: HTMLElement): void;
  expand(column: string): void;
  cell(row: R, column: string): Node;
  edit(row: R, column: string, holder: HTMLElement): void;
  text(row: R, column: string): string;
}

interface GridModel<R extends GridRow> {
  rows: readonly R[];
  wholeColumnRows: readonly R[] | null;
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
  reveal(key: string, focus?: boolean, column?: string): void;
  redraw(): void;
  focusHead(column: string): void;
  selectColumn(column: string): void;
  rangeLinesAround(key: string, column: string): string[][] | null;
  destroy(): void;
}

const LONG_PRESS = 500;
const GRID_PRESS_EVENTS = ['mousedown', 'touchstart'];
const MENU_WIDTH = 40;
const ACTIVE_CELL = 'grid-active-cell';
let gridCount = 0;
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
  const sorted = model.sort?.column === column ? model.sort.direction : null;
  cell?.setAttribute('aria-sort', sorted === null ? 'none' : sorted === 'asc' ? 'ascending' : 'descending');
  cell?.classList.toggle('column-filtered', active);
  if (head.level !== '') cell?.setAttribute('data-level', head.level);
}

function opensMenu(event: KeyboardEvent): boolean {
  return event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey);
}

function columnOf(target: EventTarget | null): string | undefined {
  const cell = target instanceof Element ? target.closest('[tabulator-field], td[data-column]') : null;
  const field = cell?.getAttribute('tabulator-field');
  if (field === null || field === undefined) return cell?.getAttribute('data-column') ?? undefined;
  return field.startsWith(FIELD_PREFIX) ? field.slice(FIELD_PREFIX.length) : undefined;
}

// A row that takes the focus from an arrow key or a reveal selects as a walk, not as a press.
interface Walk {
  walking: boolean;
}

function walkTo(walk: Walk, row: HTMLElement): void {
  walk.walking = true;
  try {
    row.focus();
  } finally {
    walk.walking = false;
  }
}

function wireRow<R extends GridRow>(element: HTMLElement, current: () => R | undefined, handlers: GridHandlers<R>, walk: Walk, pastRendered: (step: 1 | -1) => void): void {
  let pressed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const choose = (): void => {
    const row = current();
    if (row) handlers.select(row, walk.walking ? 'walk' : 'press');
  };
  const openMenu = (at: GridPoint, column?: string): void => {
    const row = current();
    if (row) handlers.menu(row, at, column);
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
      // Tabulator's range keys would also move the active cell, and its scroll to that cell draws the rows anew, which drops the focus.
      event.stopPropagation();
      const next = event.key === 'ArrowDown' ? element.nextElementSibling : element.previousElementSibling;
      if (next instanceof HTMLElement) walkTo(walk, next);
      else pastRendered(event.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (opensMenu(event)) {
      event.preventDefault();
      const box = element.getBoundingClientRect();
      openMenu({ x: box.left + MENU_WIDTH, y: box.bottom });
    }
  });
  element.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    openMenu({ x: event.clientX, y: event.clientY }, columnOf(event.target));
  });
  element.addEventListener('touchstart', (event) => {
    release();
    const touch = event.touches[0];
    if (!touch) return;
    const at = { x: touch.clientX, y: touch.clientY };
    const column = columnOf(event.target);
    timer = setTimeout(() => {
      timer = null;
      pressed = true;
      openMenu(at, column);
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
  let wanted: { key: string; focus: boolean; column: string | undefined } | null = null;
  let menuLabel = '';
  let menuHead: HTMLElement | null = null;
  let lit: string[] = [];
  const wired = new WeakSet<HTMLElement>();
  const walk: Walk = { walking: false };
  let tabRow: HTMLElement | null = null;
  const shownColumns = new Set(columns.filter((column) => !column.collapsed).map((column) => column.id));
  const handle = owner.createElement('span');
  handle.className = 'grip';
  handle.dataset['role'] = 'cell-handle';
  handle.setAttribute('aria-hidden', 'true');
  let corner: { key: string; field: string } | null = null;
  let drag: { anchor: TabulatorCell; pointer: number; over: Element | null } | null = null;
  const rowOf = (row: TabulatorRow): R | undefined => {
    const key = row.getData().key;
    return typeof key === 'string' ? byKey.get(key) : undefined;
  };
  const table = new Tabulator(host, {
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
      if (source?.change !== undefined) element.dataset['change'] = source.change;
      if (source && isMarked(pending, source)) element.setAttribute('aria-selected', 'true');
      else element.removeAttribute('aria-selected');
      setStops(element, element === tabRow ? 0 : -1);
      // Row.initialize made new cell elements, so the handle goes back into its corner cell.
      const cornerCell = corner && row.getData().key === corner.key ? row.getCell(corner.field) : false;
      if (cornerCell) cornerCell.getElement().append(handle);
      if (wired.has(element)) return;
      wired.add(element);
      element.dataset['key'] = String(row.getData().key);
      wireRow(element, () => rowOf(row), handlers, walk, (step) => {
        const next = neighbourOf(row, step);
        if (next) void focusRow(String(next.getData().key));
        else handlers.walkPast(step);
      });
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
        titleFormatter() {
          const name = owner.createElement('span');
          name.className = 'sr-only';
          name.textContent = menuLabel;
          menuHead = name;
          return name;
        },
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
          const title = owner.createElement('button');
          title.type = 'button';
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

  // Tabulator warns in the console for a key it does not hold, such as a key of the page before a turn.
  const shownRow = (key: unknown): TabulatorRow | false => typeof key === 'string' && byKey.has(key) && table.getRow(key);

  function flag(key: string, on: boolean): void {
    const row = shownRow(key);
    if (!row) return;
    if (on) row.getElement().setAttribute('aria-selected', 'true');
    else row.getElement().removeAttribute('aria-selected');
  }

  let wholeColumn = false;

  function copied(): string[][] | null {
    const [range] = table.getRanges();
    if (!range) return null;
    const ids: string[] = [];
    for (const column of range.getColumns()) {
      const field = column.getField();
      const id = field.startsWith(FIELD_PREFIX) ? field.slice(FIELD_PREFIX.length) : '';
      if (shownColumns.has(id)) ids.push(id);
    }
    const sources = wholeColumn && pending?.wholeColumnRows ? pending.wholeColumnRows : range.getRows().flatMap((row) => rowOf(row) ?? []);
    const lines = sources.map((source) => ids.map((id) => handlers.text(source, id)));
    return ids.length === 0 || lines.length === 0 ? null : lines;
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
    const lines = copied();
    if (lines === null || !event.clipboardData) return;
    event.preventDefault();
    const clip = clipOf(lines);
    event.clipboardData.setData('text/plain', clip.text);
    if (clip.html !== undefined) event.clipboardData.setData('text/html', clip.html);
  };
  owner.addEventListener('copy', onCopy);

  function setStops(row: HTMLElement | null, to: 0 | -1): void {
    if (!row) return;
    row.tabIndex = to;
    for (const control of row.querySelectorAll<HTMLElement>('button, a[href]')) control.tabIndex = to;
  }

  function activeCell(): { row: TabulatorRow; cell: TabulatorCell; column: string } | null {
    const [range] = table.getRanges();
    const row = range?.getRows()[0];
    const field = range?.getColumns()[0]?.getField();
    const cell = row && field !== undefined ? row.getCell(field) : false;
    return row && cell && field !== undefined ? { row, cell, column: field.startsWith(FIELD_PREFIX) ? field.slice(FIELD_PREFIX.length) : '' } : null;
  }

  function nameActiveCell(): void {
    const holder = host.querySelector('.tabulator-tableholder');
    const element = activeCell()?.cell.getElement();
    if (!holder || !element) return;
    host.querySelector(`#${ACTIVE_CELL}`)?.removeAttribute('id');
    element.id = ACTIVE_CELL;
    holder.setAttribute('aria-activedescendant', ACTIVE_CELL);
  }

  // New data replaces every row, so the focus and the active cell are put back by their keys.
  function keepPlace(): () => void {
    const holder = host.querySelector<HTMLElement>('.tabulator-tableholder');
    const active = owner.activeElement;
    if (!holder || !active || !holder.contains(active)) return () => {};
    const key = active.closest<HTMLElement>('.tabulator-row')?.dataset['key'];
    const at = activeCell();
    const cellKey = at?.row.getData().key;
    const field = at?.cell.getField() ?? '';
    const { scrollLeft, scrollTop } = holder;
    return () => {
      holder.scrollTop = scrollTop;
      holder.scrollLeft = scrollLeft;
      const row = shownRow(key);
      const cellRow = shownRow(cellKey);
      const cell = cellRow && cellRow.getCell(field);
      if (cell) table.getRanges()[0]?.setBounds(cell, cell);
      if (!focusIsFree(holder)) return;
      holder.focus({ preventScroll: true });
      const target = row || cellRow;
      if (!target) return;
      // The new data can have another order, and then the row is out of view.
      // Tabulator counts a row at an edge as out of view too, and its scroll moves the table to the left end.
      const box = target.getElement().getBoundingClientRect();
      const top = holder.getBoundingClientRect().top;
      const seen = target.getElement().isConnected && box.bottom > top && box.top < top + holder.clientHeight;
      void Promise.resolve(seen ? undefined : table.scrollToRow(target, 'center', false)).catch(() => undefined).then(() => {
        nameActiveCell();
        if (row && owner.activeElement === holder) row.getElement().focus({ preventScroll: true });
      });
    };
  }

  async function focusRow(key: string): Promise<void> {
    const rendered = [...host.querySelectorAll<HTMLElement>('.tabulator-tableholder .tabulator-row')].find((row) => row.dataset['key'] === key);
    if (rendered) {
      walkTo(walk, rendered);
      return;
    }
    await table.scrollToRow(key, 'center', false);
    const row = table.getRow(key);
    if (row) walkTo(walk, row.getElement());
  }

  host.addEventListener('keydown', (event) => {
    if (!(event.target instanceof HTMLElement) || !event.target.classList.contains('tabulator-tableholder')) return;
    const at = activeCell();
    const source = at ? rowOf(at.row) : undefined;
    if (event.key === 'Tab' && !event.shiftKey) {
      const key = lit[0] ?? source?.key;
      if (key === undefined) return;
      event.preventDefault();
      void focusRow(key);
      return;
    }
    const act = source && at ? cellAction(event, source, at) ?? pastPage(event, at) : undefined;
    if (!act) return;
    event.preventDefault();
    event.stopPropagation();
    act();
  }, true);

  function cellAction(event: KeyboardEvent, row: R, { cell, column }: { cell: TabulatorCell; column: string }): (() => void) | undefined {
    if (event.key === 'Enter') return () => handlers.select(row, 'press');
    if (event.key === 'F2' && shownColumns.has(column)) return () => handlers.edit(row, column, cell.getElement());
    if (!opensMenu(event)) return undefined;
    const box = cell.getElement().getBoundingClientRect();
    return () => handlers.menu(row, { x: box.left, y: box.bottom }, column);
  }

  function neighbourOf(row: TabulatorRow, step: 1 | -1): TabulatorRow | undefined {
    const rows = table.getRows();
    return rows[rows.indexOf(row) + step];
  }

  function pastPage(event: KeyboardEvent, { row, column }: { row: TabulatorRow; column: string }): (() => void) | undefined {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0 || event.shiftKey || event.ctrlKey || event.metaKey || neighbourOf(row, step)) return undefined;
    return () => handlers.walkPast(step, column);
  }

  host.addEventListener('focusin', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const row = target.closest<HTMLElement>('.tabulator-tableholder .tabulator-row');
    if (row) {
      if (row === tabRow) return;
      setStops(tabRow, -1);
      setStops(row, 0);
      tabRow = row;
      return;
    }
    // The browser scrolls the headings alone to show a focused one. A press of the
    // mouse must not move the heading away before its click.
    if (!target.matches(':focus-visible')) return;
    const head = target.closest<HTMLElement>('.tabulator-col');
    const field = head?.getAttribute('tabulator-field');
    const holder = host.querySelector('.tabulator-tableholder');
    const strip = host.querySelector('.tabulator-header-contents');
    if (!field || !holder || !strip) return;
    void Promise.resolve(head?.classList.contains('tabulator-frozen') ? undefined : table.scrollToColumn(field, 'middle', false))
      .catch(() => undefined)
      .then(() => {
        strip.scrollLeft = holder.scrollLeft;
      });
  });

  function adoptRoles(): void {
    const holder = host.querySelector<HTMLElement>('.tabulator-tableholder');
    const header = host.querySelector<HTMLElement>('.tabulator-header');
    if (!holder || !header) return;
    // The element that takes the focus is the grid. Tabulator names the box around it.
    host.removeAttribute('role');
    host.removeAttribute('aria-owns');
    gridCount += 1;
    header.id = `grid-headings-${gridCount}`;
    holder.setAttribute('role', 'grid');
    holder.setAttribute('aria-owns', header.id);
    header.removeAttribute('tabindex');
    arrowStops(header, '.column-title, .column-filter, .column-strip', 'row');
    header.addEventListener('keydown', (event) => {
      if (!opensMenu(event) || !(event.target instanceof Element)) return;
      const field = event.target.closest('.tabulator-col')?.getAttribute('tabulator-field') ?? '';
      const column = field.slice(FIELD_PREFIX.length);
      const funnel = heads.get(column)?.funnel;
      if (!funnel) return;
      event.preventDefault();
      event.stopPropagation();
      const box = funnel.getBoundingClientRect();
      handlers.columnMenu(column, { x: box.left, y: box.bottom }, event.target instanceof HTMLElement ? event.target : funnel);
    });
  }

  function scroll(): void {
    if (wanted === null || loading || !byKey.has(wanted.key)) return;
    const { key, focus, column } = wanted;
    wanted = null;
    void Promise.resolve(table.scrollToRow(key, 'center', false)).then(() => {
      const row = focus ? table.getRow(key) : false;
      const cell = row && column !== undefined ? row.getCell(`${FIELD_PREFIX}${column}`) : false;
      if (cell) {
        table.getRanges()[0]?.setBounds(cell, cell);
        host.querySelector<HTMLElement>('.tabulator-tableholder')?.focus({ preventScroll: true });
      } else if (row) walkTo(walk, row.getElement());
    }).catch(() => undefined);
  }

  function write(): void {
    if (!pending) return;
    const model = pending;
    menuLabel = model.menuLabel;
    if (menuHead) menuHead.textContent = menuLabel;
    for (const [id, head] of heads) writeHead(head, model, id);
    for (const [id, strip] of strips) writeStrip(strip, model, id);
    if (model.rows === shown) {
      mark();
      scroll();
      return;
    }
    shown = model.rows;
    const back = keepPlace();
    byKey.clear();
    for (const row of model.rows) byKey.set(row.key, row);
    tabRow = null;
    loading = true;
    void Promise.resolve(table.setData(model.rows.map((row) => ({ key: row.key })))).then(() => {
      loading = false;
      const holder = host.querySelector('.tabulator-tableholder');
      if (restore !== null && holder) holder.scrollLeft = restore;
      restore = null;
      // Tabulator takes the sort off every heading when it loads rows.
      for (const [id, head] of heads) writeHead(head, model, id);
      mark();
      back();
      nameActiveCell();
      scroll();
    });
  }

  table.on('tableBuilt', () => {
    // Tabulator's Enter handler throws for a column without a Tabulator editor.
    host.querySelector<HTMLElement>('.tabulator-table')?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') event.stopPropagation();
    });
    adoptRoles();
    ready = true;
    write();
    if (headToFocus !== null) focusHead(headToFocus);
  });

  function placeHandle(): void {
    const [range] = table.getRanges();
    const row = range?.getRows().at(-1);
    const field = range?.getColumns().at(-1)?.getField();
    const key = row?.getData().key;
    const cell = row && field !== undefined ? row.getCell(field) : false;
    corner = cell && typeof key === 'string' && field !== undefined ? { key, field } : null;
    if (cell) cell.getElement().append(handle);
    else handle.remove();
  }
  for (const event of ['rangeAdded', 'rangeChanged']) {
    table.on(event, nameActiveCell);
    table.on(event, placeHandle);
    table.on(event, () => {
      wholeColumn = false;
    });
  }

  function cellAt(x: number, y: number): TabulatorCell | undefined {
    const element = owner.elementFromPoint(x, y)?.closest<HTMLElement>('.tabulator-cell');
    const key = element?.closest<HTMLElement>('.tabulator-row')?.dataset['key'];
    const field = element?.getAttribute('tabulator-field');
    if (!element || !host.contains(element) || key === undefined || !field) return undefined;
    const row = table.getRow(key);
    return row ? row.getCell(field) || undefined : undefined;
  }

  for (const type of GRID_PRESS_EVENTS) handle.addEventListener(type, (event) => event.stopPropagation());
  handle.addEventListener('pointerdown', (event) => {
    const anchor = activeCell()?.cell;
    if (!anchor || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.preventDefault();
    host.querySelector<HTMLElement>('.tabulator-tableholder')?.focus({ preventScroll: true });
    drag = { anchor, pointer: event.pointerId, over: handle.parentElement };
  });
  host.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.pointer) return;
    // A release outside the host before the capture began never reaches it.
    if (event.buttons === 0) { drag = null; return; }
    const cell = cellAt(event.clientX, event.clientY);
    const element = cell?.getElement() ?? null;
    if (!cell || element === drag.over) return;
    // A press that stays in the corner cell is a plain click, so the capture waits for the first other cell. The host keeps it: the handle changes parent with every move of the corner, and a moved element loses it.
    if (!host.hasPointerCapture(event.pointerId)) host.setPointerCapture(event.pointerId);
    drag.over = element;
    table.getRanges()[0]?.setBounds(drag.anchor, cell);
  });
  // Android may fire a contextmenu on a held touch; a drag must not open the row menu.
  host.addEventListener('contextmenu', (event) => {
    if (!drag) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    host.addEventListener(type, (event) => {
      // A finger is captured by the handle at first, and the move of the capture to the host fires lostpointercapture at the handle.
      if (drag && event.pointerId === drag.pointer && (event.type !== 'lostpointercapture' || event.target === host)) drag = null;
    });
  }

  let headToFocus: string | null = null;
  function focusHead(column: string): void {
    headToFocus = null;
    (strips.get(column) ?? heads.get(column)?.title)?.focus();
  }

  return {
    update(model) {
      pending = model;
      if (ready) write();
    },
    reveal(key, focus = false, column) {
      wanted = { key, focus, column };
      if (ready) scroll();
    },
    redraw() {
      if (ready) table.redraw(true);
    },
    focusHead(column) {
      if (ready) focusHead(column);
      else headToFocus = column;
    },
    selectColumn(column) {
      const rows = table.getRows();
      const first = rows[0]?.getCell(`${FIELD_PREFIX}${column}`);
      const last = rows[rows.length - 1]?.getCell(`${FIELD_PREFIX}${column}`);
      const [range] = table.getRanges();
      if (!first || !last || !range) return;
      range.setBounds(first, last);
      // Tabulator fires rangeChanged inside setBounds, and that clears wholeColumn, so it is set after.
      wholeColumn = true;
      host.querySelector<HTMLElement>('.tabulator-tableholder')?.focus();
    },
    rangeLinesAround(key, column) {
      const [range] = table.getRanges();
      const lines = copied();
      const holds = range?.getRows().some((row) => row.getData().key === key) && range.getColumns().some((entry) => entry.getField() === `${FIELD_PREFIX}${column}`);
      return lines && (lines.length > 1 || (lines[0]?.length ?? 0) > 1) && holds ? lines : null;
    },
    destroy() {
      owner.removeEventListener('copy', onCopy);
      table.destroy();
    },
  };
}

export function mountPlainGrid<R extends GridRow>(host: HTMLElement, { pinned, columns, scrollLeft }: GridSpec, handlers: GridHandlers<R>): Grid<R> {
  const owner = host.ownerDocument;
  const walk: Walk = { walking: false };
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
      if (row.change !== undefined) element.dataset['change'] = row.change;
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
      element.tabIndex = 0;
      wireRow(element, () => row, handlers, walk, (step) => handlers.walkPast(step));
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
      if (focus && found) walkTo(walk, found);
      if (found && typeof found.scrollIntoView === 'function') found.scrollIntoView({ block: 'center' });
    },
    redraw() {},
    focusHead(column) {
      (strips.get(column) ?? heads.get(column)?.title)?.focus();
    },
    selectColumn() {},
    rangeLinesAround: () => null,
    destroy() {
      table.remove();
    },
  };
}
