import { aligned, cellClasses, funnelButton, isMarked, menuButton, stripButton, walkTo, wireRow, writeHead, writeStrip, type FocusCause, type Grid, type GridHandlers, type GridModel, type GridRow, type GridSpec, type Head } from '../../src/app/table.ts';

export function mountPlainGrid<R extends GridRow>(host: HTMLElement, { pinned, columns, scrollLeft }: GridSpec, handlers: GridHandlers<R>): Grid<R> {
  const owner = host.ownerDocument;
  const cause: FocusCause = { how: 'press' };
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
      wireRow(element, () => row, handlers, cause, (step) => handlers.walkPast(step));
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
      if (focus && found) walkTo(cause, found);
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
