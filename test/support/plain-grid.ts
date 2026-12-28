import { aligned, cellClasses, funnelButton, isMarked, menuButton, setStops, stripButton, focusRowElement, onLongPress, wireRow, writeHead, writeStrip, type FocusCause, type Grid, type GridHandlers, type GridModel, type GridRow, type GridSpec, type Head } from '../../src/app/table.ts';

// Draws every row at once and without a wait, in the elements, classes and attributes that Tabulator gives the table of the page.
// test/grid-contract.test.ts holds the two to the same picture and the same answers to a gesture.
export function mountPlainGrid<R extends GridRow>(host: HTMLElement, { pinned, columns, scrollLeft }: GridSpec, handlers: GridHandlers<R>): Grid<R> {
  const owner = host.ownerDocument;
  const cause: FocusCause = { how: 'press' };
  const strips = new Map<string, HTMLButtonElement>();
  const heads = new Map<string, Head>();
  const box = (className: string, role: string, ...children: Node[]): HTMLElement => {
    const made = owner.createElement('div');
    made.className = className;
    made.setAttribute('role', role);
    made.append(...children);
    return made;
  };
  const classes = (...names: (string | false)[]): string => names.filter(Boolean).join(' ');
  const fieldOf = (id: string): string => `c-${id}`;
  const frozen = (place: number): string | false => pinned && place === 0 && 'tabulator-frozen';
  const heading = (field: string, className: string, content: Node): HTMLElement => {
    const title = owner.createElement('div');
    title.className = 'tabulator-col-title';
    title.append(content);
    const made = box(classes('tabulator-col', className), 'columnheader', title);
    made.setAttribute('tabulator-field', field);
    made.setAttribute('aria-sort', 'none');
    return made;
  };

  const menuHead = owner.createElement('span');
  menuHead.className = 'sr-only';
  const headers = box('tabulator-headers', 'row', heading('key', 'menu-cell tabulator-frozen', menuHead));
  columns.forEach((column, place) => {
    if (column.collapsed) {
      const strip = stripButton(owner, column.id, handlers);
      strips.set(column.id, strip);
      headers.append(heading(fieldOf(column.id), 'column-collapsed', strip));
      return;
    }
    const holder = owner.createElement('span');
    holder.className = 'column-head';
    const title = owner.createElement('button');
    title.type = 'button';
    title.className = 'column-title';
    title.dataset['column'] = column.id;
    const funnel = funnelButton(owner, column.id, handlers);
    holder.append(title, funnel);
    heads.set(column.id, { title, funnel, level: column.level });
    const cell = heading(fieldOf(column.id), classes(...cellClasses(column), frozen(place)), holder);
    onLongPress(cell, (at) => handlers.columnMenu(column.id, at, funnel));
    cell.addEventListener('click', () => handlers.sort(column.id));
    cell.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      handlers.columnMenu(column.id, { x: event.clientX, y: event.clientY }, funnel);
    });
    headers.append(cell);
  });
  const body = box('tabulator-table', 'rowgroup');
  const tableHolder = box('tabulator-tableholder', 'grid', body);
  tableHolder.tabIndex = 0;
  const header = box('tabulator-header', 'rowgroup', headers);
  host.append(header, tableHolder);
  tableHolder.scrollLeft = scrollLeft;
  let shown: readonly R[] | null = null;
  let drawn: { row: R; element: HTMLElement }[] = [];

  function draw(model: GridModel<R>): void {
    body.replaceChildren();
    drawn = model.rows.map((row) => {
      const menu = box('tabulator-cell menu-cell tabulator-frozen', 'gridcell', menuButton(owner, model.menuLabel, () => row, handlers));
      menu.setAttribute('tabulator-field', 'key');
      const element = box(classes('tabulator-row', row.marked && 'row-marked'), 'row', menu);
      element.setAttribute('data-key', row.key);
      if (row.change !== undefined) element.setAttribute('data-change', row.change);
      columns.forEach((column, place) => {
        const cell = box(classes('tabulator-cell', ...(column.collapsed ? ['column-collapsed'] : [...cellClasses(column), frozen(place)])), 'gridcell');
        cell.setAttribute('tabulator-field', fieldOf(column.id));
        element.append(cell);
        if (column.collapsed) return;
        cell.setAttribute('style', `text-align: ${column.align ?? (column.numeric ? 'right' : 'left')}`);
        cell.append(aligned(handlers.cell(row, column.id), column));
        cell.addEventListener('dblclick', () => handlers.edit(row, column.id, cell));
      });
      // The table of the page keeps one tab stop, which moves to the row that takes the focus. This grid has none in its rows.
      setStops(element, -1);
      wireRow(element, () => row, handlers, cause, (step) => handlers.focusBeyondPage(step));
      body.append(element);
      return { row, element };
    });
  }

  return {
    update(model) {
      menuHead.textContent = model.menuLabel;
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
    scrollToElement(key, focus = false) {
      const found = drawn.find((entry) => entry.row.key === key)?.element;
      if (focus && found) focusRowElement(cause, found);
      found?.scrollIntoView({ block: 'center' });
    },
    redraw() {},
    focusHead(column) {
      (strips.get(column) ?? heads.get(column)?.title)?.focus();
    },
    selectColumn() {},
    rangeLinesAround: () => null,
    scrollLeft: () => tableHolder.scrollLeft,
    destroy() {
      header.remove();
      tableHolder.remove();
    },
  };
}
