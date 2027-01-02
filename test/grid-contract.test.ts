import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { mountTabulator, type Grid, type GridColumn, type GridHandlers, type GridModel, type GridMount, type GridRow, type GridSpec } from '../src/app/table.ts';
import { freshRoot } from './support/page.ts';
import { mountPlainGrid } from './support/plain-grid.ts';
import { cellSelector, fire, ROW } from './support/table-page.ts';

// The other light tests drive the grid of test/support/plain-grid.ts in place of Tabulator, which draws its rows after a wait.

const column = (id: string, more: Partial<GridColumn> = {}): GridColumn => ({ id, width: 100, numeric: false, level: '', monospace: false, wrap: false, collapsed: false, ...more });

const COLUMNS = [column('name', { level: 'recommended', monospace: true }), column('files', { numeric: true, align: 'left' }), column('size', { numeric: true, wrap: true }), column('hidden', { collapsed: true })];

const ROWS: readonly GridRow[] = [
  { key: 'a', index: 0, marked: false },
  { key: 'b', index: 1, marked: true, change: 'added' },
  { key: 'c', index: 2, marked: false },
];

const MODEL: GridModel<GridRow> = {
  rows: ROWS,
  wholeColumn: () => [],
  keepsPlace: false,
  selected: 1,
  selectedRowKey: null,
  sort: { column: 'name', direction: 'desc' },
  titles: { name: 'Name' },
  hints: { name: 'The name of the element' },
  filtered: new Set(['files']),
  filterTitles: { files: 'Filter Files' },
  stripTitles: { hidden: 'Show Hidden' },
  menuLabel: 'Row menu',
};

// The classes that the tests and the page select by. Tabulator adds its own for the range, the stripes and the side of a pin.
const CLASSES = ['menu-cell', 'column-collapsed', 'column-filtered', 'cell-mono', 'cell-wrap', 'tabulator-frozen', 'row-marked'];
const classesOf = (element: Element): string[] => CLASSES.filter((name) => element.classList.contains(name));
const attributesOf = (element: Element, names: string[]): Record<string, string | null> => Object.fromEntries(names.map((name) => [name, element.getAttribute(name)]));

function picture(host: Element): unknown {
  return {
    headings: [...host.querySelectorAll('.tabulator-header .tabulator-col')].map((heading) => ({
      ...attributesOf(heading, ['tabulator-field', 'aria-sort', 'data-level', 'role']),
      classes: classesOf(heading),
      text: heading.textContent,
      buttons: [...heading.querySelectorAll('button')].map((button) => ({
        ...attributesOf(button, ['class', 'data-column', 'data-role', 'data-filter-column', 'data-strip', 'title', 'aria-label', 'aria-pressed', 'aria-haspopup']),
        inHeading: button.closest('.tabulator-col') === heading,
        parent: button.parentElement?.className,
      })),
    })),
    rows: [...host.querySelectorAll(ROW)].map((row, at) => ({
      ...attributesOf(row, ['data-key', 'data-change', 'aria-selected', 'tabindex', 'role']),
      classes: classesOf(row),
      nth: host.querySelector(`${ROW}:nth-of-type(${at + 1})`) === row,
      cells: [...row.querySelectorAll('.tabulator-cell')].map((cell) => ({
        ...attributesOf(cell, ['tabulator-field', 'role']),
        classes: classesOf(cell),
        align: (cell as HTMLElement).style.textAlign,
        text: cell.textContent,
        held: [...cell.children].filter((child) => !child.matches('[data-role="cell-handle"]')).map((child) => child.outerHTML),
      })),
    })),
    grid: attributesOf(host.querySelector('.tabulator-tableholder') as Element, ['tabindex', 'role']),
  };
}

const named = (value: unknown): unknown => {
  if (value instanceof Element) return `<${value.getAttribute('tabulator-field') ?? value.getAttribute('data-role') ?? value.tagName}>`;
  return typeof value === 'object' && value !== null && 'key' in value ? `row ${String(value.key)}` : value;
};

// Tabulator says this once for a table that pins a column besides the one of the row menu. The page asks for exactly that.
const PIN_WARNING = 'Using frozen columns that are not the range header in combination with the selectRange option may result in unpredictable behavior';

interface Mounted {
  host: HTMLElement;
  calls: unknown[][];
  warnings: unknown[][];
  find(selector: string): HTMLElement;
  grid: Grid<GridRow>;
}

async function mounted(mount: GridMount, spec: Partial<GridSpec> = {}): Promise<Mounted> {
  const host = freshRoot();
  const calls: unknown[][] = [];
  const said = (name: string) => (...args: unknown[]): void => void calls.push([name, ...args.map(named)]);
  const handlers: GridHandlers<GridRow> = {
    select: said('select'),
    focusBeyondPage: said('focusBeyondPage'),
    sort: said('sort'),
    menu: said('menu'),
    filter: said('filter'),
    columnMenu: said('columnMenu'),
    expand: said('expand'),
    edit: said('edit'),
    cell(row, id) {
      const held = host.ownerDocument.createElement('span');
      held.className = 'cell-number';
      held.textContent = `${row.key} ${id}`;
      return held;
    },
    text: (row, id) => `${row.key} ${id}`,
  };
  const warnings: unknown[][] = [];
  const { warn } = console;
  console.warn = (...args: unknown[]): void => void warnings.push(args);
  let grid: Grid<GridRow>;
  try {
    grid = mount(host, { pinned: true, columns: COLUMNS, scrollLeft: 0, ...spec }, handlers);
    grid.update(MODEL);
    // Tabulator draws the rows after a wait, and the page writes the headings once more in the turn after that.
    for (let turn = 0; turn < 200 && host.querySelectorAll('.tabulator-row').length < ROWS.length; turn += 1) await new Promise((resolve) => setTimeout(resolve, 5));
    await new Promise((resolve) => setTimeout(resolve, 0));
  } finally {
    console.warn = warn;
  }
  calls.length = 0;
  const find = (selector: string): HTMLElement => {
    const found = host.querySelector<HTMLElement>(selector);
    assert.ok(found, selector);
    return found;
  };
  return { host, calls, warnings, find, grid };
}

async function both<T>(read: (page: Mounted) => T, spec?: Partial<GridSpec>): Promise<{ real: T; test: T }> {
  const out: T[] = [];
  for (const mount of [mountTabulator, mountPlainGrid]) {
    const page = await mounted(mount, spec);
    assert.deepEqual(page.warnings, mount === mountTabulator && spec?.pinned !== false ? [[PIN_WARNING]] : [], 'the warnings of the mount');
    try {
      out.push(read(page));
    } finally {
      page.grid.destroy();
    }
    assert.equal(page.host.querySelectorAll('.tabulator-row, .tabulator-col').length, 0, 'destroy() leaves no row and no heading');
  }
  return { real: out[0] as T, test: out[1] as T };
}

function press(target: Element): void {
  const event = target.ownerDocument.createEvent('Event');
  event.initEvent('touchstart', true, true);
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    target.dispatchEvent(Object.assign(event, { touches: [{ clientX: 10, clientY: 20 }] }));
    mock.timers.tick(500);
  } finally {
    mock.timers.reset();
  }
}

const GESTURES: Record<string, { act(page: Mounted): void; calls: unknown[][] }> = {
  'a click on a row': { act: ({ find }) => fire(find(`${ROW}[data-key="b"]`), 'click'), calls: [['select', 'row b', 'press']] },
  'Enter on a row': { act: ({ find }) => fire(find(`${ROW}[data-key="c"]`), 'keydown', 'Enter'), calls: [['select', 'row c', 'press']] },
  'ArrowDown on a row': { act: ({ find }) => fire(find(`${ROW}[data-key="a"]`), 'keydown', 'ArrowDown'), calls: [['select', 'row b', 'arrow-key']] },
  'ArrowUp on a row': { act: ({ find }) => fire(find(`${ROW}[data-key="c"]`), 'keydown', 'ArrowUp'), calls: [['select', 'row b', 'arrow-key']] },
  'ArrowDown on the last row': { act: ({ find }) => fire(find(`${ROW}[data-key="c"]`), 'keydown', 'ArrowDown'), calls: [['focusBeyondPage', 1]] },
  'ArrowUp on the first row': { act: ({ find }) => fire(find(`${ROW}[data-key="a"]`), 'keydown', 'ArrowUp'), calls: [['focusBeyondPage', -1]] },
  'the menu key on a row': { act: ({ find }) => fire(find(`${ROW}[data-key="b"]`), 'keydown', 'ContextMenu'), calls: [['menu', 'row b', { x: 40, y: 0 }, undefined]] },
  'a double click on a cell': { act: ({ find }) => fire(find(`${ROW}[data-key="b"] ${cellSelector('files')}`), 'dblclick'), calls: [['edit', 'row b', 'files', '<c-files>']] },
  'a double click in a cell': { act: ({ find }) => fire(find(`${ROW}[data-key="b"] ${cellSelector('files')} .cell-number`), 'dblclick'), calls: [['edit', 'row b', 'files', '<c-files>']] },
  'a context menu on a cell': { act: ({ find }) => fire(find(`${ROW}[data-key="c"] ${cellSelector('size')}`), 'contextmenu'), calls: [['menu', 'row c', { x: undefined, y: undefined }, 'size']] },
  'a context menu on the menu cell': { act: ({ find }) => fire(find(`${ROW}[data-key="c"] .tabulator-cell.menu-cell`), 'contextmenu'), calls: [['menu', 'row c', { x: undefined, y: undefined }, undefined]] },
  'a click on the row menu button': { act: ({ find }) => fire(find(`${ROW}[data-key="a"] button[data-role="row-menu-open"]`), 'click'), calls: [['menu', 'row a', { x: 0, y: 0 }]] },
  'a click on a funnel': { act: ({ find }) => fire(find('.tabulator-header button[data-role="column-filter"][data-filter-column="files"]'), 'click'), calls: [['filter', 'files', { x: 0, y: 0 }, '<column-filter>']] },
  'a click on a heading': { act: ({ find }) => fire(find('.tabulator-header button[data-column="size"]'), 'click'), calls: [['sort', 'size']] },
  'a context menu on a heading': { act: ({ find }) => fire(find('.tabulator-header button[data-column="name"]').parentElement as Element, 'contextmenu'), calls: [['columnMenu', 'name', { x: undefined, y: undefined }, '<column-filter>']] },
  'a long press on a heading': { act: ({ find }) => press(find('.tabulator-header button[data-column="name"]')), calls: [['columnMenu', 'name', { x: 10, y: 20 }, '<column-filter>']] },
  'a click on the strip of a hidden column': { act: ({ find }) => fire(find('.tabulator-header button[data-role="column-strip"]'), 'click'), calls: [['expand', 'hidden']] },
};

describe('the grid of the light tests and the table of the page', () => {
  it('draw the same headings, rows and cells', async () => {
    const { real, test } = await both(({ host }) => picture(host));
    assert.deepEqual(test, real);
    const { headings, rows } = real as { headings: { classes: string[] }[]; rows: { cells: unknown[] }[] };
    assert.deepEqual([headings.length, rows.length, rows[0]?.cells.length], [5, 3, 5], 'the table of the page drew every column and row');
    assert.deepEqual(headings.map(({ classes }) => classes.includes('tabulator-frozen')), [true, true, false, false, false]);
  });

  it('draw the same without a pinned column', async () => {
    const { real, test } = await both(({ host }) => picture(host), { pinned: false });
    assert.deepEqual(test, real);
    assert.deepEqual((real as { headings: { classes: string[] }[] }).headings.map(({ classes }) => classes.includes('tabulator-frozen')), [true, false, false, false, false]);
  });

  for (const [name, { act, calls }] of Object.entries(GESTURES)) {
    it(`answer ${name} with the same calls`, async () => {
      const { real, test } = await both((page) => {
        act(page);
        return page.calls;
      });
      assert.deepEqual(real, calls, 'the table of the page');
      assert.deepEqual(test, calls, 'the grid of the tests');
    });
  }

  it('give the focus to the title or the strip of a heading when asked', async () => {
    const { real, test } = await both((page) => ['.tabulator-header button[data-column="name"]', '.tabulator-header button[data-role="column-strip"]'].map((selector) => {
      // linkedom keeps no active element, and its focus() fires the focus event alone.
      let focused = false;
      page.find(selector).addEventListener('focus', () => {
        focused = true;
      });
      page.grid.focusHead(page.find(selector).dataset['column'] ?? 'hidden');
      return focused;
    }));
    assert.deepEqual(real, [true, true], 'the table of the page');
    assert.deepEqual(test, [true, true], 'the grid of the tests');
  });

  it('stay where they are scrolled to when an edit changed the rows, and start at the top for another question', async () => {
    for (const keepsPlace of [true, false]) {
      const page = await mounted(mountTabulator), holder = page.find('.tabulator-tableholder');
      try {
        holder.scrollTop = 40;
        page.grid.update({ ...MODEL, rows: ROWS.slice(1), keepsPlace });
        const drawn = (): number => page.host.querySelectorAll('.tabulator-row').length;
        for (let turn = 0; turn < 200 && drawn() !== ROWS.length - 1; turn += 1) await new Promise((resolve) => setTimeout(resolve, 5));
        // The table takes its place in the turn after its rows.
        await new Promise((resolve) => setTimeout(resolve, 0));
        assert.equal(drawn(), ROWS.length - 1);
        // Without a layout Tabulator scrolls to no number.
        assert.equal(holder.scrollTop === 40, keepsPlace);
      } finally {
        page.grid.destroy();
      }
    }
  });

  it('say how far they are scrolled from the left, which starts as the place they were mounted with', async () => {
    const read = (page: Mounted): number[] => {
      const from = page.grid.scrollLeft();
      page.find('.tabulator-tableholder').scrollLeft = 120;
      return [from, page.grid.scrollLeft()];
    };
    assert.deepEqual(await both(read, { scrollLeft: 300 }), { real: [300, 120], test: [300, 120] });
    assert.deepEqual(await both(read), { real: [0, 120], test: [0, 120] });
  });
});
