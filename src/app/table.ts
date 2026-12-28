import { arrowKeyStops, focusIsFree, isRestoringFocus, restoreFocus } from './focus.ts';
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

export type SelectHow = 'press' | 'arrow-key';

export interface GridHandlers<R extends GridRow> {
  select(row: R, how: SelectHow): void;
  focusBeyondPage(step: 1 | -1, column?: string): void;
  sort(column: string): void;
  menu(row: R, at: GridPoint, column?: string): void;
  filter(column: string, at: GridPoint, anchor: HTMLElement): void;
  columnMenu(column: string, at: GridPoint, anchor: HTMLElement): void;
  expand(column: string): void;
  cell(row: R, column: string): Node;
  edit(row: R, column: string, holder: HTMLElement): void;
  text(row: R, column: string): string;
}

export interface GridModel<R extends GridRow> {
  rows: readonly R[];
  // The texts of a column in the rows of all pages, or null if not all of them are there.
  wholeColumn(column: string): readonly string[];
  // The rows answer the same question as the ones before, so an edit or its undo changed them.
  keepsPlace: boolean;
  selected: number | null;
  // The key of the one row to mark, where several rows share an element or a row has none.
  selectedRowKey: string | null;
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
  scrollToElement(key: string, focus?: boolean, column?: string): void;
  redraw(): void;
  focusHead(column: string): void;
  selectColumn(column: string): void;
  rangeLinesAround(key: string, column: string): string[][] | null;
  // How far the table is scrolled from its left edge. Until Tabulator has drawn, that is the place it was mounted with.
  scrollLeft(): number;
  destroy(): void;
}

export type GridMount = <R extends GridRow>(host: HTMLElement, spec: GridSpec, handlers: GridHandlers<R>) => Grid<R>;

const LONG_PRESS = 500;
const GRID_PRESS_EVENTS = ['mousedown', 'touchstart'];
const MENU_WIDTH = 40;
const ACTIVE_CELL = 'grid-active-cell';
let gridCount = 0;
const FIELD_PREFIX = 'c-';

export function isMarked<R extends GridRow>(model: GridModel<R> | null, row: R): boolean {
  if (!model) return false;
  return model.selectedRowKey === null ? row.index !== null && row.index === model.selected : row.key === model.selectedRowKey;
}

function headTitle<R extends GridRow>(model: GridModel<R>, column: string): string {
  const mark = model.sort?.column === column ? (model.sort.direction === 'asc' ? ' ↑' : ' ↓') : '';
  return `${model.titles[column] ?? column}${mark}`;
}

export interface Head {
  title: HTMLElement;
  funnel: HTMLButtonElement;
  level: string;
}

export function funnelButton<R extends GridRow>(owner: Document, column: string, handlers: GridHandlers<R>): HTMLButtonElement {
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

export function stripButton<R extends GridRow>(owner: Document, column: string, handlers: GridHandlers<R>): HTMLButtonElement {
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

export function writeStrip<R extends GridRow>(strip: HTMLButtonElement, model: GridModel<R>, column: string): void {
  const label = model.stripTitles[column] ?? column;
  strip.title = label;
  strip.setAttribute('aria-label', label);
  strip.closest('.tabulator-col')?.classList.toggle('column-filtered', model.filtered.has(column));
}

export function cellClasses(column: GridColumn): string[] {
  return [...(column.monospace ? ['cell-mono'] : []), ...(column.wrap ? ['cell-wrap'] : [])];
}

export function aligned(node: Node, column: GridColumn): Node {
  if (column.align && node instanceof HTMLElement) node.style.textAlign = column.align;
  return node;
}

export function writeHead<R extends GridRow>(head: Head, model: GridModel<R>, column: string): void {
  head.title.textContent = headTitle(model, column);
  const active = model.filtered.has(column);
  const label = model.filterTitles[column] ?? column;
  head.funnel.title = label;
  head.funnel.setAttribute('aria-label', label);
  head.funnel.setAttribute('aria-pressed', active ? 'true' : 'false');
  head.title.title = model.hints[column] ?? '';
  const cell = head.funnel.closest('.tabulator-col');
  const sorted = model.sort?.column === column ? model.sort.direction : null;
  cell?.setAttribute('aria-sort', sorted === null ? 'none' : sorted === 'asc' ? 'ascending' : 'descending');
  cell?.classList.toggle('column-filtered', active);
  if (head.level !== '') cell?.setAttribute('data-level', head.level);
}

function opensMenu(event: KeyboardEvent): boolean {
  return event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey);
}

function columnOf(target: EventTarget | null): string | undefined {
  const field = target instanceof Element ? target.closest('[tabulator-field]')?.getAttribute('tabulator-field') : null;
  return field?.startsWith(FIELD_PREFIX) ? field.slice(FIELD_PREFIX.length) : undefined;
}

export interface FocusCause {
  how: SelectHow;
}

export function focusRowElement(cause: FocusCause, row: HTMLElement): void {
  cause.how = 'arrow-key';
  try {
    row.focus();
  } finally {
    cause.how = 'press';
  }
}

// Opens a menu once for a finger that rests: iOS Safari sends no contextmenu for it, and Android sends one.
export function onLongPress(element: HTMLElement, open: (at: GridPoint, target: EventTarget | null) => void): void {
  const page = element.ownerDocument;
  let isOpened = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const release = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    page.removeEventListener('touchstart', endAtPinch, true);
  };
  // The second finger can land anywhere on the page.
  const endAtPinch = (event: TouchEvent): void => {
    if (event.touches.length > 1) release();
  };
  element.addEventListener('contextmenu', (event) => {
    if (isOpened) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    if (timer !== null) isOpened = true;
    release();
  }, true);
  element.addEventListener('touchstart', (event) => {
    release();
    const touch = event.touches[0];
    if (!touch || event.touches.length > 1) return;
    page.addEventListener('touchstart', endAtPinch, { capture: true, passive: true });
    const at = { x: touch.clientX, y: touch.clientY }, { target } = event;
    timer = setTimeout(() => {
      release();
      isOpened = true;
      open(at, target);
    }, LONG_PRESS);
  }, { passive: true });
  element.addEventListener('touchmove', release, { passive: true });
  for (const type of ['touchend', 'touchcancel'] as const) {
    element.addEventListener(type, (event) => {
      release();
      // The menu can be under the finger, and without this the browser clicks what is there.
      if (isOpened && event.cancelable) event.preventDefault();
      isOpened = false;
    }, { passive: false });
  }
}

export function wireRow<R extends GridRow>(element: HTMLElement, current: () => R | undefined, handlers: GridHandlers<R>, cause: FocusCause, pastRendered: (step: 1 | -1) => void): void {
  const choose = (): void => {
    const row = current();
    if (row) handlers.select(row, cause.how);
  };
  const openMenu = (at: GridPoint, column?: string): void => {
    const row = current();
    if (row) handlers.menu(row, at, column);
  };
  onLongPress(element, (at, target) => openMenu(at, columnOf(target)));
  element.addEventListener('click', choose);
  element.addEventListener('focus', () => { if (!isRestoringFocus()) choose(); });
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
      if (next instanceof HTMLElement) focusRowElement(cause, next);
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
}

export function menuButton<R extends GridRow>(owner: Document, label: string, current: () => R | undefined, handlers: GridHandlers<R>): HTMLButtonElement {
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

// Puts a row and its controls in the order of the Tab key, or takes them out of it.
export function setStops(row: HTMLElement | null, to: 0 | -1): void {
  if (!row) return;
  row.tabIndex = to;
  for (const control of row.querySelectorAll<HTMLElement>('button, a[href]')) control.tabIndex = to;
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
  const cause: FocusCause = { how: 'press' };
  let tabRow: HTMLElement | null = null;
  const shownColumns = new Set(columns.filter((column) => !column.collapsed).map((column) => column.id));
  const handle = owner.createElement('span');
  handle.className = 'cell-handle';
  handle.dataset['role'] = 'cell-handle';
  handle.setAttribute('aria-hidden', 'true');
  let corner: { key: string; field: string } | null = null;
  let drag: { anchor: TabulatorCell; pointer: number; over: Element | null } | null = null;
  const tableHolder = (): HTMLElement | null => host.querySelector<HTMLElement>('.tabulator-tableholder');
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
      wireRow(element, () => rowOf(row), handlers, cause, (step) => {
        const next = neighbourOf(row, step);
        if (next) void focusRow(String(next.getData().key));
        else handlers.focusBeyondPage(step);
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
    if (wholeColumn && pending && ids[0] !== undefined) return pending.wholeColumn(ids[0]).map((text) => [text]);
    const lines = range.getRows().flatMap((row) => rowOf(row) ?? []).map((source) => ids.map((id) => handlers.text(source, id)));
    return ids.length === 0 || lines.length === 0 ? null : lines;
  }

  function selectsTextElsewhere(): boolean {
    const selection = owner.getSelection();
    if (!selection || selection.isCollapsed) return false;
    return ![selection.anchorNode, selection.focusNode].every((end) => host.contains(end));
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
    if (!event.clipboardData || table.getRanges().length === 0) return;
    if (lines === null && selectsTextElsewhere()) return;
    event.preventDefault();
    if (lines === null) return;
    const clip = clipOf(lines);
    event.clipboardData.setData('text/plain', clip.text);
    if (clip.html !== undefined) event.clipboardData.setData('text/html', clip.html);
  };
  owner.addEventListener('copy', onCopy);

  function activeCell(): { row: TabulatorRow; cell: TabulatorCell; column: string } | null {
    const [range] = table.getRanges();
    const row = range?.getRows()[0];
    const field = range?.getColumns()[0]?.getField();
    const cell = row && field !== undefined ? row.getCell(field) : false;
    return row && cell && field !== undefined ? { row, cell, column: field.startsWith(FIELD_PREFIX) ? field.slice(FIELD_PREFIX.length) : '' } : null;
  }

  function nameActiveCell(): void {
    const holder = tableHolder();
    const element = activeCell()?.cell.getElement();
    if (!holder || !element) return;
    host.querySelector(`#${ACTIVE_CELL}`)?.removeAttribute('id');
    element.id = ACTIVE_CELL;
    holder.setAttribute('aria-activedescendant', ACTIVE_CELL);
  }

  function isRowSeen(holder: HTMLElement, row: TabulatorRow): boolean {
    const box = row.getElement().getBoundingClientRect(), top = holder.getBoundingClientRect().top;
    return row.getElement().isConnected && box.bottom > top && box.top < top + holder.clientHeight;
  }

  // The table can be scrolled away from the active cell, and the keys would then start out of view.
  async function showActiveCell(holder: HTMLElement): Promise<void> {
    const at = activeCell();
    if (!at) return;
    const element = at.cell.getElement(), view = holder.getBoundingClientRect();
    if (!isRowSeen(holder, at.row)) await table.scrollToRow(at.row, 'center', false);
    const cell = element.getBoundingClientRect();
    const frozen = at.row.getElement().querySelectorAll('.tabulator-frozen');
    const left = Math.max(view.left, ...[...frozen].map((one) => one.getBoundingClientRect().right));
    // Without the last argument Tabulator takes a column near the left end as shown, however far the table is scrolled.
    if (!element.classList.contains('tabulator-frozen') && (cell.right <= left || cell.left >= view.left + holder.clientWidth)) await table.scrollToColumn(at.cell.getField(), 'middle', true);
    nameActiveCell();
  }

  // New data replaces every row, so the focus and the active cell are put back by their keys.
  function keepPlace(keepsScroll: boolean): () => void {
    const holder = tableHolder();
    const active = owner.activeElement;
    if (!holder) return () => {};
    const { scrollLeft, scrollTop } = holder;
    const isInside = active !== null && holder.contains(active);
    if (!isInside && !keepsScroll) return () => {};
    const key = isInside ? active.closest<HTMLElement>('.tabulator-row')?.dataset['key'] : undefined;
    const at = activeCell();
    const focused = shownRow(key) || at?.row;
    const wasSeen = focused !== undefined && isRowSeen(holder, focused);
    const place = at ? table.getRows().indexOf(at.row) : -1;
    const cellKey = at?.row.getData().key;
    const field = at?.cell.getField() ?? '';
    return () => {
      holder.scrollTop = scrollTop;
      // Tabulator guesses the height of the rows that it has not drawn, and a guess that is too low stops the scroll above the last row.
      if (holder.scrollTop < scrollTop) holder.addEventListener('scroll', () => { holder.scrollTop = scrollTop; }, { once: true });
      holder.scrollLeft = scrollLeft;
      const row = shownRow(key);
      // Without its row, the active cell goes to the one that took its place, and not out of view to the first.
      const cellRow = shownRow(cellKey) || (at !== null && keepsScroll && table.getRows().at(Math.min(place, byKey.size - 1)));
      const cell = cellRow && cellRow.getCell(field);
      if (cell) table.getRanges()[0]?.setBounds(cell, cell);
      if (!isInside || !focusIsFree(holder)) return;
      holder.focus({ preventScroll: true });
      const target = row || cellRow;
      if (!target) return;
      // The new data can have another order, and then the row is out of view.
      // Tabulator counts a row at an edge as out of view too, and its scroll moves the table to the left end.
      // A row that was out of view before stays so: the user had scrolled away from it.
      const stays = isRowSeen(holder, target) || (keepsScroll && !wasSeen);
      void Promise.resolve(stays ? undefined : table.scrollToRow(target, 'center', false)).catch(() => undefined).then(() => {
        nameActiveCell();
        if (row && owner.activeElement === holder) row.getElement().focus({ preventScroll: true });
      });
    };
  }

  async function focusRow(key: string): Promise<void> {
    const rendered = [...host.querySelectorAll<HTMLElement>('.tabulator-tableholder .tabulator-row')].find((row) => row.dataset['key'] === key);
    if (rendered) {
      focusRowElement(cause, rendered);
      return;
    }
    await table.scrollToRow(key, 'center', false);
    const row = table.getRow(key);
    if (row) focusRowElement(cause, row.getElement());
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
    return () => handlers.focusBeyondPage(step, column);
  }

  // Focus also comes back from a dialog, a menu, or another window, and the table must stay where it is then.
  let isTabbing = false;
  const onTab = (event: KeyboardEvent): void => {
    if (event.key !== 'Tab') return;
    isTabbing = true;
    setTimeout(() => { isTabbing = false; });
  };
  owner.addEventListener('keydown', onTab, true);

  host.addEventListener('focusin', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target === tableHolder()) {
      if (isTabbing) void showActiveCell(target).catch(() => undefined);
      return;
    }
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
    const holder = tableHolder();
    const strip = host.querySelector('.tabulator-header-contents');
    if (!field || !holder || !strip) return;
    void Promise.resolve(head?.classList.contains('tabulator-frozen') ? undefined : table.scrollToColumn(field, 'middle', false))
      .catch(() => undefined)
      .then(() => {
        strip.scrollLeft = holder.scrollLeft;
      });
  });

  function adoptRoles(): void {
    const holder = tableHolder();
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
    arrowKeyStops(header, '.column-title, .column-filter, .column-strip', 'row');
    for (const [id, { funnel }] of heads) {
      const heading = funnel.closest<HTMLElement>('.tabulator-col');
      if (heading) onLongPress(heading, (at) => handlers.columnMenu(id, at, funnel));
    }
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
      const row = table.getRow(key);
      if (!row) return;
      // The active cell comes along, or the grid would take the focus out of view.
      const cell = row.getCell(column === undefined ? activeCell()?.cell.getField() ?? '' : `${FIELD_PREFIX}${column}`);
      // Several selected cells stay selected, for a copy.
      const range = table.getRanges()[0];
      if (cell && (column !== undefined || !range || range.getRows().length * range.getColumns().length < 2)) range?.setBounds(cell, cell);
      nameActiveCell();
      if (!focus) return;
      if (cell && column !== undefined) tableHolder()?.focus({ preventScroll: true });
      else focusRowElement(cause, row.getElement());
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
    const back = keepPlace(model.keepsPlace);
    byKey.clear();
    for (const row of model.rows) byKey.set(row.key, row);
    tabRow = null;
    loading = true;
    void Promise.resolve(table.setData(model.rows.map((row) => ({ key: row.key })))).then(() => {
      loading = false;
      const holder = tableHolder();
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

  // A redraw takes all rows out of the page, and the focus with them. Tabulator does one by itself when its box gets another size, and when it sees that a hidden table is shown.
  let focused: HTMLElement | null = null;
  table.on('renderStarted', () => {
    const active = owner.activeElement;
    focused = active instanceof HTMLElement && active.matches('.tabulator-row') && host.contains(active) ? active : null;
  });
  table.on('renderComplete', () => {
    if (focused?.isConnected) restoreFocus(focused, { preventScroll: true });
    focused = null;
  });

  // Tabulator pads by an average row height, so rows of unequal height can end up outside the view and stay there.
  table.on('scrollVertical', () => {
    const holder = tableHolder();
    if (!holder) return;
    const rows = holder.querySelectorAll<HTMLElement>('.tabulator-row');
    const first = rows[0];
    const last = rows[rows.length - 1];
    const { scrollTop, scrollLeft, clientHeight } = holder;
    // scrollTop can be fractional and offsetTop is whole: hence the 1.
    if (!first || !last) table.redraw();
    else if (first.offsetTop > scrollTop + 1) void table.scrollToRow(first.dataset['key'], 'top', true);
    else if (last.offsetTop + last.offsetHeight < scrollTop + clientHeight - 1) void table.scrollToRow(last.dataset['key'], 'bottom', true);
    else return;
    // The redraw empties the table, which moves it to the left end.
    holder.scrollLeft = scrollLeft;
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
    tableHolder()?.focus({ preventScroll: true });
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
    scrollToElement(key, focus = false, column) {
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
      tableHolder()?.focus();
    },
    rangeLinesAround(key, column) {
      const [range] = table.getRanges();
      const lines = copied();
      const holds = range?.getRows().some((row) => row.getData().key === key) && range.getColumns().some((entry) => entry.getField() === `${FIELD_PREFIX}${column}`);
      return lines && (lines.length > 1 || (lines[0]?.length ?? 0) > 1) && holds ? lines : null;
    },
    scrollLeft: () => restore ?? tableHolder()?.scrollLeft ?? 0,
    destroy() {
      owner.removeEventListener('copy', onCopy);
      owner.removeEventListener('keydown', onTab, true);
      table.destroy();
    },
  };
}
