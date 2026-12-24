import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseDocument } from '../src/model/document.ts';
import type { GraphSelect } from '../src/app/graph-binding.ts';
import { mount } from '../src/app/mount.ts';
import { nextScreen, offerShown, startScreen } from '../src/app/screen.ts';
import { noticesJson } from './fixture.ts';
import { fakeGraph } from './support/fake-graph.ts';

type Step = keyof typeof STEPS;

const STEPS = {
  table: (page: Page) => click(page, 'button[data-role="page-table"]'),
  graph: (page: Page) => click(page, 'button[data-role="page-graph"]'),
  view: (page: Page) => click(page, 'button[data-role="mode-view"]'),
  edit: (page: Page) => click(page, 'button[data-role="mode-edit"]'),
  files: (page: Page) => click(page, 'button[data-role="tab"][data-tab="files"]'),
  first: (page: Page) => click(page, 'tbody tr:nth-of-type(1)'),
  second: (page: Page) => click(page, 'tbody tr:nth-of-type(2)'),
  attempt: (page: Page) => key(page, 'Delete'),
  doubleClick: (page: Page) => fire(page, 'tbody tr:nth-of-type(1) td[data-column="version"]', 'dblclick'),
  escape: (page: Page) => key(page, 'Escape'),
  switchToEdit: (page: Page) => click(page, 'button[data-role="notice-edit"]'),
  close: (page: Page) => click(page, 'button[data-role="notice-close"]'),
  search(page: Page) {
    const field = page.root.querySelector('input[data-role="search"]') as HTMLInputElement;
    field.value = 'boot';
    field.dispatchEvent(event(page, 'input'));
  },
  pin(page: Page) {
    const box = page.root.querySelector('input[data-role="side-toggle"]') as HTMLInputElement;
    box.checked = !box.checked;
    box.dispatchEvent(event(page, 'change'));
  },
  foldHeader: (page: Page) => click(page, 'button[data-role="header-collapse"]'),
  foldPanel: (page: Page) => click(page, 'button[data-role="side-collapse"]'),
  showInGraph: (page: Page) => click(page, 'button[data-role="show-graph"]'),
  closeCard: (page: Page) => click(page, '.popup-host button[data-role="popup-close"]'),
  node: (page: Page) => page.select(0, 'node'),
  outside: (page: Page) => page.select(null, 'node', 'urn:elsewhere'),
  menu: (page: Page) => click(page, 'button[data-role="menu"]'),
  menuGraph: (page: Page) => click(page, 'button[data-role="menu-page-graph"]'),
};

const TRANSITIONS: readonly (readonly [name: string, steps: readonly Step[], screen: string])[] = [
  ['opens in View on the table', [], 'view table panel'],
  ['offers Edit after a double click on a cell in View', ['doubleClick'], 'view table panel offer'],
  ['offers Edit after a Delete in View', ['first', 'attempt'], 'view table panel offer'],
  ['closes the offer with its Close control', ['first', 'attempt', 'close'], 'view table panel'],
  ['closes the offer with Escape', ['first', 'attempt', 'escape'], 'view table panel'],
  ['closes the offer when another row is selected', ['first', 'attempt', 'second'], 'view table panel'],
  ['closes the offer when a tab is chosen', ['first', 'attempt', 'files'], 'view table panel'],
  ['closes the offer when the document is searched', ['first', 'attempt', 'search'], 'view table panel'],
  ['closes the offer when the header is folded', ['first', 'attempt', 'foldHeader'], 'view table panel header-folded'],
  ['closes the offer when the panel is folded', ['first', 'attempt', 'foldPanel'], 'view table panel panel-folded'],
  ['closes the offer when the graph is opened', ['first', 'attempt', 'graph'], 'view graph card'],
  ['closes the offer when the menu is opened', ['first', 'attempt', 'menu'], 'view table panel menu'],
  ['keeps the offer closed when the menu is closed again', ['first', 'attempt', 'menu', 'menu'], 'view table panel'],
  ['offers Edit over an open menu after an attempt', ['first', 'menu', 'attempt'], 'view table panel menu offer'],
  ['closes the menu when one of its entries is chosen', ['menu', 'menuGraph'], 'view graph'],
  ['closes the menu when the header is folded', ['menu', 'foldHeader'], 'view table panel header-folded'],
  ['keeps the offer closed on the way back to the table', ['first', 'attempt', 'graph', 'table'], 'view table panel'],
  ['keeps the offer through a second attempt', ['first', 'attempt', 'attempt'], 'view table panel offer'],
  ['enters Edit from the offer, without the offer', ['first', 'attempt', 'switchToEdit'], 'edit table panel'],
  ['enters Edit from the header, without the offer', ['first', 'attempt', 'edit'], 'edit table panel'],
  ['does not bring the offer back with View', ['first', 'attempt', 'edit', 'view'], 'view table panel'],
  ['makes no offer in Edit', ['edit', 'first', 'attempt'], 'edit table panel'],
  ['opens the graph in Edit beside the panel', ['edit', 'graph'], 'edit graph panel'],
  ['opens the graph in Edit without a card over the selection that the panel shows', ['first', 'edit', 'graph'], 'edit graph panel'],
  ['does the same after the offer led to Edit', ['doubleClick', 'switchToEdit', 'graph'], 'edit graph panel'],
  ['opens the card in Edit when the panel is folded', ['first', 'foldPanel', 'edit', 'graph'], 'edit graph panel panel-folded card'],
  ['opens the card in View, where the graph has no panel', ['first', 'graph'], 'view graph card'],
  ['opens the card from Show in graph in View', ['first', 'showInGraph'], 'view graph card'],
  ['shows the panel alone when Edit begins over an open card', ['first', 'graph', 'edit'], 'edit graph panel'],
  ['opens the card again when Edit ends', ['first', 'graph', 'edit', 'view'], 'view graph card'],
  ['shows the panel alone when a node is chosen in Edit', ['edit', 'graph', 'node'], 'edit graph panel'],
  ['opens the card of a node chosen in Edit when Edit ends', ['edit', 'graph', 'node', 'view'], 'view graph card'],
  ['shows the panel alone when it is pinned over an open card', ['first', 'graph', 'pin'], 'view graph panel'],
  ['shows the card of an element outside the document beside the panel, which cannot show it', ['edit', 'graph', 'outside'], 'edit graph panel card'],
  ['closes the card with its control and keeps it closed through Edit', ['first', 'graph', 'closeCard', 'edit', 'view'], 'view graph'],
  ['closes the card with Escape', ['first', 'graph', 'escape'], 'view graph'],
  ['opens the card that waited behind the panel when Edit ends', ['first', 'edit', 'graph', 'view'], 'view graph card'],
  ['opens the card that waited behind the panel when the panel is folded', ['first', 'edit', 'graph', 'foldPanel'], 'edit graph panel panel-folded card'],
  ['opens the card that waited behind the panel when the panel is taken away', ['first', 'graph', 'pin', 'table', 'graph', 'pin'], 'view graph card'],
  ['keeps the card closed beside a panel that the person asked for', ['first', 'graph', 'pin', 'table', 'graph'], 'view graph panel'],
  ['takes the panel from the graph when Edit ends', ['edit', 'graph', 'view'], 'view graph'],
  ['shows no card and no back on the table', ['first', 'graph', 'edit', 'table'], 'edit table panel'],
  ['returns from Edit on the graph to View on the table', ['edit', 'graph', 'table', 'view'], 'view table panel'],
  ['keeps a folded panel through the modes and the pages', ['foldPanel', 'edit', 'graph', 'view', 'table'], 'view table panel panel-folded'],
  ['keeps a folded header through a fold of the panel', ['foldHeader', 'foldPanel', 'foldHeader'], 'view table panel panel-folded'],
];

const VIEW_ONLY_TRANSITIONS: readonly (readonly [name: string, steps: readonly Step[], screen: string])[] = [
  ['opens on the table', [], 'viewOnly table panel'],
  ['makes no offer after a double click on a cell', ['doubleClick'], 'viewOnly table panel'],
  ['makes no offer after a Delete', ['first', 'attempt'], 'viewOnly table panel'],
  ['opens the card in the graph as View does', ['first', 'graph'], 'viewOnly graph card'],
  ['opens the card from Show in graph', ['first', 'showInGraph'], 'viewOnly graph card'],
  ['closes the card with its control', ['first', 'graph', 'closeCard'], 'viewOnly graph'],
  ['closes the card with Escape', ['first', 'graph', 'escape'], 'viewOnly graph'],
  ['shows the panel alone when it is pinned over an open card', ['first', 'graph', 'pin'], 'viewOnly graph panel'],
  ['makes no offer after a Delete in the graph', ['first', 'graph', 'attempt'], 'viewOnly graph card'],
  ['opens the menu over the page', ['menu'], 'viewOnly table panel menu'],
  ['closes the menu when one of its entries is chosen', ['menu', 'menuGraph'], 'viewOnly graph'],
  ['folds the header and the panel', ['foldHeader', 'foldPanel'], 'viewOnly table panel panel-folded header-folded'],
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
    assert.equal(offerShown(screen), false);
    assert.equal(offerShown(nextScreen(startScreen('view', 'table'), { type: 'editAttempted' })), true);
  });

  it('presses one mode and one page, the ones that are shown', () => {
    const page = openPage();
    for (const step of ['first', 'attempt', 'edit', 'graph', 'view', 'table', 'edit'] as const) {
      STEPS[step](page);
      const shell = page.root.querySelector('.shell') as HTMLElement;
      assert.deepEqual(pressed(page, 'mode'), [shell.dataset['mode']], step);
      assert.deepEqual(pressed(page, 'page'), [shell.dataset['page']], step);
    }
  });

  it('fits the graph to a page that is already drawn', () => {
    const fitted: string[] = [];
    const page = openPage(() => fitted.push(shown(page)));
    STEPS.edit(page);
    STEPS.graph(page);
    STEPS.foldHeader(page);
    assert.deepEqual(fitted, ['edit graph panel', 'edit graph panel header-folded']);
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
  document.documentElement.lang = 'en';
  document.body.replaceChildren();
  const root = document.createElement('div');
  document.body.append(root);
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
    parts: { title: 'spdx3tohtml', css: '', js: '', graph: '', notices: noticesJson(), ...(edit ? {} : { edit: false }) },
    searchDelay: 0,
    confirm: () => false,
    attachGraph: (_container, _elements, _layout, onSelect) => {
      select = onSelect;
      return fakeGraph({ resize });
    },
  });
  return { document, root, select: (...args) => select(...args) };
}

function shown(page: Page): string {
  const shell = page.root.querySelector('.shell') as HTMLElement;
  const { mode, page: name, side, collapsed, header } = shell.dataset;
  const panes = ['graph-pane', 'table-wrap'].filter((id) => !(page.root.querySelector(`#${id}`) as HTMLElement).hidden);
  assert.deepEqual(panes, [name === 'graph' ? 'graph-pane' : 'table-wrap']);
  const viewOnly = page.root.querySelector('[data-role="modes"]') === null;
  if (viewOnly) assert.equal(mode, 'view');
  const parts = [viewOnly ? 'viewOnly' : mode, name];
  if (side === 'on') parts.push('panel');
  if (collapsed === 'on') parts.push('panel-folded');
  if (header === 'folded') parts.push('header-folded');
  if (name === 'graph' && page.root.querySelector('.popup-host')?.firstElementChild) parts.push('card');
  const menu = page.root.querySelector('button[data-role="menu"]') as HTMLElement;
  const menuOpen = !(page.root.querySelector('[data-role="menu-panel"]') as HTMLElement).hidden;
  assert.equal(menu.getAttribute('aria-expanded'), menuOpen ? 'true' : 'false');
  if (menuOpen) parts.push('menu');
  const notice = page.root.querySelector<HTMLElement>('[data-role="view-notice"]');
  if (notice && !notice.hidden) parts.push('offer');
  return parts.join(' ');
}

function pressed(page: Page, group: 'mode' | 'page'): string[] {
  const names = group === 'mode' ? ['view', 'edit'] : ['table', 'graph'];
  return names.filter((name) => page.root.querySelector(`button[data-role="${group}-${name}"]`)?.getAttribute('aria-pressed') === 'true');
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
