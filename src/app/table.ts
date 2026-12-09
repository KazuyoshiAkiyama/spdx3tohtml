import { TabulatorFull, type TabulatorCell, type TabulatorRow } from 'tabulator-tables';

export interface GridColumn {
  id: string;
  width: number;
  numeric: boolean;
}

export interface GridRow {
  key: string;
  // Rows that share an index are selected together.
  index: number;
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
  cell(row: R, column: string): Node;
}

export interface GridModel<R extends GridRow> {
  // The grid shows a new array of rows and keeps its place for the same one.
  rows: readonly R[];
  selected: number | null;
  sort: { column: string; direction: 'asc' | 'desc' } | null;
  titles: Readonly<Record<string, string>>;
  menuLabel: string;
}

export interface Grid<R extends GridRow> {
  update(model: GridModel<R>): void;
  // Scrolls the row with this key into view.
  reveal(key: string): void;
  redraw(): void;
  destroy(): void;
}

const LONG_PRESS = 550;
const MENU_WIDTH = 40;

export function canMountTabulator(view: Window | null): boolean {
  return typeof view?.getComputedStyle === 'function';
}

function headTitle<R extends GridRow>(model: GridModel<R>, column: string): string {
  const mark = model.sort?.column === column ? (model.sort.direction === 'asc' ? ' ↑' : ' ↓') : '';
  return `${model.titles[column] ?? column}${mark}`;
}

// Makes a row element selectable and gives it the row menu. Focus selects,
// so the arrow and Tab keys are enough to read through a tab. The menu opens
// from a right click, a long press, and the context menu key.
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

// The grid for a browser: Tabulator, which draws only the rows in view.
export function mountTabulator<R extends GridRow>(host: HTMLElement, columns: readonly GridColumn[], handlers: GridHandlers<R>): Grid<R> {
  const owner = host.ownerDocument;
  const byKey = new Map<string, R>();
  const heads = new Map<string, HTMLElement>();
  let ready = false;
  let pending: GridModel<R> | null = null;
  let shown: readonly R[] | null = null;
  let loading = false;
  let wanted: string | null = null;
  let menuLabel = '';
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
    selectableRows: true,
    autoColumns: false,
    reactiveData: false,
    debugInvalidOptions: false,
    data: [],
    rowFormatter(row: TabulatorRow) {
      const element = row.getElement();
      element.classList.toggle('row-marked', rowOf(row)?.marked === true);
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
      ...columns.map((column, place) => ({
        field: `c-${column.id}`,
        title: column.id,
        width: column.width,
        frozen: place === 0,
        headerSort: false,
        hozAlign: column.numeric ? 'right' : 'left',
        titleFormatter() {
          const title = owner.createElement('span');
          title.dataset['column'] = column.id;
          heads.set(column.id, title);
          if (pending) title.textContent = headTitle(pending, column.id);
          return title;
        },
        formatter(cell: TabulatorCell) {
          const row = rowOf(cell.getRow());
          return row ? handlers.cell(row, column.id) : '';
        },
        headerClick() {
          handlers.sort(column.id);
        },
      })),
    ],
  });

  function mark(): void {
    if (!pending) return;
    const selected = pending.selected;
    table.deselectRow();
    if (selected === null) return;
    const keys = pending.rows.filter((row) => row.index === selected).map((row) => row.key);
    if (keys.length > 0) table.selectRow(keys);
  }

  function scroll(): void {
    if (wanted === null || loading || !byKey.has(wanted)) return;
    const key = wanted;
    wanted = null;
    void Promise.resolve(table.scrollToRow(key, 'center', false)).catch(() => undefined);
  }

  function write(): void {
    if (!pending) return;
    const model = pending;
    menuLabel = model.menuLabel;
    for (const [id, title] of heads) title.textContent = headTitle(model, id);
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
      mark();
      scroll();
    });
  }

  table.on('tableBuilt', () => {
    ready = true;
    write();
  });

  return {
    update(model) {
      pending = model;
      if (ready) write();
    },
    reveal(key) {
      wanted = key;
      if (ready) scroll();
    },
    redraw() {
      if (ready) table.redraw(true);
    },
    destroy() {
      table.destroy();
    },
  };
}

// The grid where the DOM has no layout, as in the Node tests: one HTML
// table with the same rows, the same cells, and the same row controls.
export function mountPlainGrid<R extends GridRow>(host: HTMLElement, columns: readonly GridColumn[], handlers: GridHandlers<R>): Grid<R> {
  const owner = host.ownerDocument;
  const table = owner.createElement('table');
  const head = owner.createElement('tr');
  head.append(owner.createElement('th'));
  const heads = new Map<string, HTMLButtonElement>();
  for (const column of columns) {
    const cell = owner.createElement('th');
    const sort = owner.createElement('button');
    sort.type = 'button';
    sort.dataset['column'] = column.id;
    sort.addEventListener('click', () => handlers.sort(column.id));
    heads.set(column.id, sort);
    cell.append(sort);
    head.append(cell);
  }
  const thead = owner.createElement('thead');
  thead.append(head);
  const body = owner.createElement('tbody');
  table.append(thead, body);
  host.append(table);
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
        cell.append(handlers.cell(row, column.id));
        element.append(cell);
      }
      wireRow(element, () => row, handlers);
      body.append(element);
      return { row, element };
    });
  }

  return {
    update(model) {
      for (const [id, sort] of heads) sort.textContent = headTitle(model, id);
      if (model.rows !== shown) {
        shown = model.rows;
        draw(model);
      }
      for (const { row, element } of drawn) {
        if (row.index === model.selected) element.setAttribute('aria-selected', 'true');
        else element.removeAttribute('aria-selected');
      }
    },
    reveal(key) {
      const found = drawn.find((entry) => entry.row.key === key)?.element;
      if (found && typeof found.scrollIntoView === 'function') found.scrollIntoView({ block: 'center' });
    },
    redraw() {},
    destroy() {
      table.remove();
    },
  };
}
