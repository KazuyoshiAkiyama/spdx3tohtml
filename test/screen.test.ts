import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseDocument } from '../src/model/document.ts';
import type { GraphSelect } from '../src/app/graph-binding.ts';
import { mount } from './support/mount.ts';
import { nextScreen, editNoticeShown, startScreen } from '../src/app/screen.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { freshRoot, pageParts } from './support/page.ts';
import { mountPlainGrid } from './support/plain-grid.ts';
import { cellSelector, ROW } from './support/table-page.ts';
import { loadValidator } from './support/validation.ts';

type Step = keyof typeof STEPS;

const STEPS = {
  table: (page: Page) => click(page, 'button[data-role="table-view"]'),
  graph: (page: Page) => click(page, 'button[data-role="graph-view"]'),
  packages: (page: Page) => click(page, 'button[data-role="packages-view"]'),
  view: (page: Page) => click(page, 'button[data-role="mode-view"]'),
  edit: (page: Page) => click(page, 'button[data-role="mode-edit"]'),
  files: (page: Page) => click(page, 'button[data-role="tab"][data-tab="files"]'),
  first: (page: Page) => click(page, `${ROW}:nth-of-type(1)`),
  second: (page: Page) => click(page, `${ROW}:nth-of-type(2)`),
  attempt: (page: Page) => key(page, 'Delete'),
  doubleClick: (page: Page) => fire(page, `${ROW}:nth-of-type(1) ${cellSelector('version')}`, 'dblclick'),
  escape: (page: Page) => key(page, 'Escape'),
  switchToEdit: (page: Page) => click(page, 'button[data-role="notice-edit"]'),
  close: (page: Page) => click(page, 'button[data-role="notice-close"]'),
  search(page: Page) {
    const field = page.root.querySelector('input[data-role="search"]') as HTMLInputElement;
    field.value = 'boot';
    field.dispatchEvent(event(page, 'input'));
  },
  pin(page: Page) {
    const box = page.root.querySelector('input[data-role="details-panel-toggle"]') as HTMLInputElement;
    box.checked = !box.checked;
    box.dispatchEvent(event(page, 'change'));
  },
  collapseHeader: (page: Page) => click(page, 'button[data-role="header-collapse"]'),
  collapsePanel: (page: Page) => click(page, 'button[data-role="details-panel-collapse"]'),
  showInGraph: (page: Page) => click(page, 'button[data-role="show-graph"]'),
  closePopup: (page: Page) => click(page, '.popup-host button[data-role="popup-close"]'),
  node: (page: Page) => page.select(0, 'node'),
  outside: (page: Page) => page.select(null, 'node', 'urn:elsewhere'),
  menu: (page: Page) => click(page, 'button[data-role="menu"]'),
  menuGraph: (page: Page) => click(page, 'button[data-role="menu-graph-view"]'),
};

const TRANSITIONS: readonly (readonly [name: string, steps: readonly Step[], screen: string])[] = [
  ['opens in View on the table', [], 'view table panel'],
  ['offers Edit after a double click on a cell in View', ['doubleClick'], 'view table panel notice'],
  ['offers Edit after a Delete in View', ['first', 'attempt'], 'view table panel notice'],
  ['closes the notice with its Close control', ['first', 'attempt', 'close'], 'view table panel'],
  ['closes the notice with Escape', ['first', 'attempt', 'escape'], 'view table panel'],
  ['closes the notice when another row is selected', ['first', 'attempt', 'second'], 'view table panel'],
  ['closes the notice when a tab is chosen', ['first', 'attempt', 'files'], 'view table panel'],
  ['closes the notice when the document is searched', ['first', 'attempt', 'search'], 'view table panel'],
  ['closes the notice when the header is collapsed', ['first', 'attempt', 'collapseHeader'], 'view table panel header-collapsed'],
  ['closes the notice when the panel is collapsed', ['first', 'attempt', 'collapsePanel'], 'view table panel panel-collapsed'],
  ['closes the notice when the graph is opened', ['first', 'attempt', 'graph'], 'view graph popup'],
  ['closes the notice when the menu is opened', ['first', 'attempt', 'menu'], 'view table panel menu'],
  ['keeps the notice closed when the menu is closed again', ['first', 'attempt', 'menu', 'menu'], 'view table panel'],
  ['shows the notice over an open menu after an attempt', ['first', 'menu', 'attempt'], 'view table panel menu notice'],
  ['closes the menu when one of its entries is chosen', ['menu', 'menuGraph'], 'view graph'],
  ['closes the menu when the header is collapsed', ['menu', 'collapseHeader'], 'view table panel header-collapsed'],
  ['keeps the notice closed on the way back to the table', ['first', 'attempt', 'graph', 'table'], 'view table panel'],
  ['keeps the notice through a second attempt', ['first', 'attempt', 'attempt'], 'view table panel notice'],
  ['enters Edit from the notice, without the notice', ['first', 'attempt', 'switchToEdit'], 'edit table panel'],
  ['enters Edit from the header, without the notice', ['first', 'attempt', 'edit'], 'edit table panel'],
  ['does not bring the notice back with View', ['first', 'attempt', 'edit', 'view'], 'view table panel'],
  ['shows no notice in Edit', ['edit', 'first', 'attempt'], 'edit table panel'],
  ['opens the graph in Edit beside the panel', ['edit', 'graph'], 'edit graph panel'],
  ['opens the graph in Edit without a popup over the selection that the panel shows', ['first', 'edit', 'graph'], 'edit graph panel'],
  ['does the same after the notice led to Edit', ['doubleClick', 'switchToEdit', 'graph'], 'edit graph panel'],
  ['opens the popup in Edit when the panel is collapsed', ['first', 'collapsePanel', 'edit', 'graph'], 'edit graph panel panel-collapsed popup'],
  ['opens the popup in View, where the graph has no panel', ['first', 'graph'], 'view graph popup'],
  ['opens the popup from Show in graph in View', ['first', 'showInGraph'], 'view graph popup'],
  ['shows the panel alone when Edit begins over an open popup', ['first', 'graph', 'edit'], 'edit graph panel'],
  ['opens the popup again when Edit ends', ['first', 'graph', 'edit', 'view'], 'view graph popup'],
  ['shows the panel alone when a node is chosen in Edit', ['edit', 'graph', 'node'], 'edit graph panel'],
  ['opens the popup of a node chosen in Edit when Edit ends', ['edit', 'graph', 'node', 'view'], 'view graph popup'],
  ['shows the panel alone when it is pinned over an open popup', ['first', 'graph', 'pin'], 'view graph panel'],
  ['shows the popup of an element outside the document beside the panel, which cannot show it', ['edit', 'graph', 'outside'], 'edit graph panel popup'],
  ['closes the popup with its control and keeps it closed through Edit', ['first', 'graph', 'closePopup', 'edit', 'view'], 'view graph'],
  ['closes the popup with Escape', ['first', 'graph', 'escape'], 'view graph'],
  ['opens the popup that waited behind the panel when Edit ends', ['first', 'edit', 'graph', 'view'], 'view graph popup'],
  ['opens the popup that waited behind the panel when the panel is collapsed', ['first', 'edit', 'graph', 'collapsePanel'], 'edit graph panel panel-collapsed popup'],
  ['opens the popup that waited behind the panel when the panel is taken away', ['first', 'graph', 'pin', 'table', 'graph', 'pin'], 'view graph popup'],
  ['keeps the popup closed beside a panel that the person asked for', ['first', 'graph', 'pin', 'table', 'graph'], 'view graph panel'],
  ['opens the package tree without the panel and without a popup', ['first', 'graph', 'packages'], 'view packages'],
  ['opens the package tree in Edit beside the panel, and returns to the table', ['edit', 'packages', 'view', 'table'], 'view table panel'],
  ['takes the panel from the graph when Edit ends', ['edit', 'graph', 'view'], 'view graph'],
  ['shows no popup and no back on the table', ['first', 'graph', 'edit', 'table'], 'edit table panel'],
  ['returns from Edit on the graph to View on the table', ['edit', 'graph', 'table', 'view'], 'view table panel'],
  ['keeps a collapsed panel through the modes and the views', ['collapsePanel', 'edit', 'graph', 'view', 'table'], 'view table panel panel-collapsed'],
  ['keeps a collapsed header when the panel collapses', ['collapseHeader', 'collapsePanel', 'collapseHeader'], 'view table panel panel-collapsed'],
];

const VIEW_ONLY_TRANSITIONS: readonly (readonly [name: string, steps: readonly Step[], screen: string])[] = [
  ['opens on the table', [], 'viewOnly table panel'],
  ['shows no notice after a double click on a cell', ['doubleClick'], 'viewOnly table panel'],
  ['shows no notice after a Delete', ['first', 'attempt'], 'viewOnly table panel'],
  ['opens the popup in the graph as View does', ['first', 'graph'], 'viewOnly graph popup'],
  ['opens the popup from Show in graph', ['first', 'showInGraph'], 'viewOnly graph popup'],
  ['closes the popup with its control', ['first', 'graph', 'closePopup'], 'viewOnly graph'],
  ['closes the popup with Escape', ['first', 'graph', 'escape'], 'viewOnly graph'],
  ['shows the panel alone when it is pinned over an open popup', ['first', 'graph', 'pin'], 'viewOnly graph panel'],
  ['shows no notice after a Delete in the graph', ['first', 'graph', 'attempt'], 'viewOnly graph popup'],
  ['opens the menu over the page', ['menu'], 'viewOnly table panel menu'],
  ['closes the menu when one of its entries is chosen', ['menu', 'menuGraph'], 'viewOnly graph'],
  ['collapses the header and the panel', ['collapseHeader', 'collapsePanel'], 'viewOnly table panel panel-collapsed header-collapsed'],
  ['keeps the tab and the search', ['files', 'search', 'table'], 'viewOnly table panel'],
];

describe('the screen', () => {
  for (const [name, steps, screen] of TRANSITIONS) {
    it(name, () => {
      const page = openPage();
      for (const step of steps) STEPS[step](page);
      assert.equal(shown(page), screen);
    });
  }

  for (const [name, steps, screen] of VIEW_ONLY_TRANSITIONS) {
    it(`view-only ${name}`, () => {
      const page = openPage(() => {}, false);
      for (const step of steps) STEPS[step](page);
      assert.equal(shown(page), screen);
    });
  }

  it('stays view-only whatever the user attempts or chooses', () => {
    const screen = startScreen('viewOnly', 'table');
    assert.equal(nextScreen(screen, { type: 'editAttempted' }), screen);
    assert.equal(nextScreen(screen, { type: 'mode', mode: 'edit' }), screen);
    assert.equal(nextScreen(screen, { type: 'mode', mode: 'view' }), screen);
    assert.equal(editNoticeShown(screen), false);
    assert.equal(editNoticeShown(nextScreen(startScreen('view', 'table'), { type: 'editAttempted' })), true);
  });

  it('presses one mode and one view, the ones that are shown', () => {
    const page = openPage();
    for (const step of ['first', 'attempt', 'edit', 'graph', 'view', 'table', 'edit'] as const) {
      STEPS[step](page);
      const shell = page.root.querySelector('.shell') as HTMLElement;
      assert.deepEqual(pressed(page, 'mode'), [shell.dataset['mode']], step);
      assert.deepEqual(pressed(page, 'view'), [shell.dataset['shownView']], step);
    }
  });

  it('fits the graph to a page that is already drawn', () => {
    const fitted: string[] = [];
    const page = openPage(() => fitted.push(shown(page)));
    STEPS.edit(page);
    STEPS.graph(page);
    STEPS.collapseHeader(page);
    assert.deepEqual(fitted, ['edit graph panel', 'edit graph panel header-collapsed']);
  });

  it('keeps the tab of the table while the graph is shown', () => {
    const page = openPage();
    for (const step of ['files', 'edit', 'graph', 'view', 'table'] as const) STEPS[step](page);
    assert.equal(page.root.querySelector('button[data-role="tab"][aria-selected="true"]')?.getAttribute('data-tab'), 'files');
  });
});

interface Page {
  document: Document;
  root: HTMLElement;
  select: GraphSelect;
}

function openPage(resize: () => void = () => {}, edit = true): Page {
  let select: GraphSelect = () => {
    throw new Error('The graph is not attached');
  };
  const document = globalThis.document;
  const root = freshRoot();
  mount({
    root,
    document: parseDocument(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'software_Package', name: 'kernel', spdxId: 'urn:kernel', software_packageVersion: '6.6' },
        { type: 'software_Package', name: 'bootloader', spdxId: 'urn:bootloader' },
        { type: 'software_File', name: 'init.c', spdxId: 'urn:init' },
      ],
    })),
    parts: pageParts(edit ? {} : { edit: false }),
    searchDelay: 0,
    grid: mountPlainGrid,
    loadValidator,
    attachGraph: (_container, _elements, _layout, onSelect) => {
      select = onSelect;
      return fakeGraph({ resize });
    },
  });
  return { document, root, select: (...args) => select(...args) };
}

function shown(page: Page): string {
  const shell = page.root.querySelector('.shell') as HTMLElement;
  const { mode, shownView: name, side, collapsed, header } = shell.dataset;
  const panes = ['graph-view', 'table-view', 'packages-view'].filter((id) => !(page.root.querySelector(`#${id}`) as HTMLElement).hidden);
  assert.deepEqual(panes, [`${name}-view`]);
  const viewOnly = page.root.querySelector('[data-role="modes"]') === null;
  if (viewOnly) assert.equal(mode, 'view');
  const parts = [viewOnly ? 'viewOnly' : mode, name];
  if (side === 'on') parts.push('panel');
  if (collapsed === 'on') parts.push('panel-collapsed');
  if (header === 'collapsed') parts.push('header-collapsed');
  if (name === 'graph' && page.root.querySelector('.popup-host')?.firstElementChild) parts.push('popup');
  const menu = page.root.querySelector('button[data-role="menu"]') as HTMLElement;
  const menuOpen = !(page.root.querySelector('[data-role="menu-panel"]') as HTMLElement).hidden;
  assert.equal(menu.getAttribute('aria-expanded'), menuOpen ? 'true' : 'false');
  if (menuOpen) parts.push('menu');
  const notice = page.root.querySelector<HTMLElement>('[data-role="view-notice"]');
  if (notice && !notice.hidden) parts.push('notice');
  return parts.join(' ');
}

const BUTTONS = {
  mode: { view: 'mode-view', edit: 'mode-edit' },
  view: { table: 'table-view', graph: 'graph-view' },
};

function pressed(page: Page, group: keyof typeof BUTTONS): string[] {
  return Object.entries(BUTTONS[group]).filter(([, role]) => page.root.querySelector(`button[data-role="${role}"]`)?.getAttribute('aria-pressed') === 'true').map(([name]) => name);
}

function event(page: Page, type: string, init?: EventInit): Event {
  const view = page.document.defaultView;
  if (!view) throw new Error('The document has no window');
  return new view.Event(type, init);
}

function fire(page: Page, selector: string, type: string): void {
  const target = page.root.querySelector(selector);
  if (!target) throw new Error(`Nothing matches ${selector}`);
  target.dispatchEvent(event(page, type, { bubbles: true }));
}

function click(page: Page, selector: string): void {
  fire(page, selector, 'click');
}

function key(page: Page, name: string): void {
  const pressedKey = event(page, 'keydown', { bubbles: true });
  Object.defineProperty(pressedKey, 'key', { value: name });
  page.document.dispatchEvent(pressedKey);
}
