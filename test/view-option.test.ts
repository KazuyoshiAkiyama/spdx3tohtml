import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseDocument } from '../src/model/document.ts';
import type { GraphSelect } from '../src/app/graph-binding.ts';
import { mount, type MountOptions } from '../src/app/mount.ts';
import { shortcutsText } from '../src/app/i18n.ts';
import { nextScreen, startScreen } from '../src/app/screen.ts';
import { noticesJson, compressionsSettled } from './fixture.ts';
import { fakeHistory } from './support/fake-history.ts';

const SOURCE = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'CreationInfo', '@id': '_:info', created: '2026-01-01T00:00:00Z', createdBy: ['urn:ann'], specVersion: '3.0.1' },
    { type: 'Person', spdxId: 'urn:ann', creationInfo: '_:info', name: 'Ann' },
    { type: 'SpdxDocument', spdxId: 'urn:doc', creationInfo: '_:info', name: 'sample', rootElement: ['urn:p'] },
    { type: 'software_Package', spdxId: 'urn:p', creationInfo: '_:info', name: 'pkg', software_packageVersion: '1.0' },
    { type: 'software_File', spdxId: 'urn:f', creationInfo: '_:info', name: 'boot.bin' },
    { type: 'software_Package', spdxId: 'urn:lone', creationInfo: '_:info', name: 'lone' },
    { type: 'Relationship', spdxId: 'urn:r', creationInfo: '_:info', from: 'urn:p', to: ['urn:f'], relationshipType: 'contains' },
  ],
});

const PAGE_SWITCHES = [
  '[data-role="pages"]',
  'button[data-role="page-table"]',
  'button[data-role="page-graph"]',
  'button[data-role="menu-page-table"]',
  'button[data-role="menu-page-graph"]',
  '[data-group="pages"]',
  '.side-links',
  'button[data-role="show-table"]',
  'button[data-role="show-graph"]',
];

const GRAPH_ENTRY_POINTS = [
  ...PAGE_SWITCHES,
  '#graph-pane',
  '[data-role="palette"]',
  'input[data-role="box-select"]',
  'button[data-role="bulk"]',
  '[data-role="zoom"]',
  'button[data-role="view-human"]',
  'button[data-role="view-graph"]',
  '[data-role="legend"]',
  '.popup-host',
  '.depth-host',
  'select[data-role="layout"]',
  'input[data-role="side-toggle"]',
  'button[data-role="drill-down"]',
  'button[data-role="package-graph"]',
  'button[data-role="menu-package-graph"]',
  'button[data-role="menu-show-graph"]',
];

const TABLE_ENTRY_POINTS = [
  ...PAGE_SWITCHES,
  '[data-group="sheets"]',
  'button[data-role="menu-tab"]',
  'button[data-role="tab"]',
  '#table-wrap',
  '.table-host',
  'button[data-role="popup-table"]',
];

interface Opened {
  root: HTMLElement;
  view: Window & typeof globalThis;
  mounted: ReturnType<typeof mount>;
  source: ReturnType<typeof parseDocument>;
  picks: string[];
  attached(): number;
  select: GraphSelect;
  find<T extends Element = HTMLElement>(selector: string): T;
  click(selector: string): void;
  fire(target: Element, type: string): void;
  key(name: string): void;
  row(name: string): HTMLElement;
  cell(name: string, column: string): HTMLElement;
  settle(): Promise<void>;
}

function open(options: { edit?: boolean; view?: 'table' | 'graph'; mode?: MountOptions['mode']; page?: MountOptions['page']; nav?: MountOptions['nav'] }): Opened {
  const document = globalThis.document;
  const view = document.defaultView as Window & typeof globalThis;
  document.documentElement.lang = 'en';
  document.body.replaceChildren();
  const root = document.createElement('div');
  document.body.append(root);
  const source = parseDocument(SOURCE);
  const picks: string[] = [];
  let attached = 0;
  let select: GraphSelect = () => {
    throw new Error('The graph is not attached');
  };
  const mounted = mount({
    root,
    document: source,
    parts: { title: 'spdx3tohtml', css: '', js: '', notices: noticesJson(), ...(options.edit === false ? { edit: false } : {}), ...(options.view ? { view: options.view } : {}) },
    ...(options.mode ? { mode: options.mode } : {}),
    ...(options.page ? { page: options.page } : {}),
    ...(options.nav ? { nav: options.nav } : {}),
    searchDelay: 0,
    confirm: () => true,
    host: {
      location: { protocol: 'file:', pathname: '/work/report.html', reload() {} },
      open() {},
      pick: async () => ({ name: 'report.html', write: async (content: string) => void picks.push(content) }),
    },
    attachGraph: (_container, _elements, _layout, onSelect) => {
      attached += 1;
      select = onSelect;
      return { update() {}, show() {}, setBoxSelect() {}, setConnect() {}, destroy() {} };
    },
  });
  const find = <T extends Element = HTMLElement>(selector: string): T => {
    const found = root.querySelector<T>(selector);
    assert.ok(found, selector);
    return found;
  };
  const fire = (target: Element, type: string): void => void target.dispatchEvent(new view.Event(type, { bubbles: true, cancelable: true }));
  const saved = find<HTMLDialogElement>('dialog[data-role="saved-dialog"]');
  saved.showModal = () => saved.setAttribute('open', '');
  saved.close = () => saved.removeAttribute('open');
  return {
    root,
    view,
    mounted,
    source,
    picks,
    attached: () => attached,
    select: (...args) => select(...args),
    find,
    click: (selector) => fire(find(selector), 'click'),
    fire,
    key(name) {
      const event = new view.Event('keydown', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'key', { value: name });
      Object.defineProperty(event, 'ctrlKey', { value: false });
      Object.defineProperty(event, 'metaKey', { value: false });
      Object.defineProperty(event, 'shiftKey', { value: false });
      document.dispatchEvent(event);
    },
    row(name) {
      const found = [...root.querySelectorAll<HTMLElement>('tbody tr')].find((item) => item.querySelector('td[data-column="name"]')?.textContent === name);
      assert.ok(found, name);
      return found;
    },
    cell: (name, column) => {
      const found = [...root.querySelectorAll<HTMLElement>('tbody tr')].find((item) => item.querySelector('td[data-column="name"]')?.textContent === name)?.querySelector<HTMLElement>(`td[data-column="${column}"]`);
      assert.ok(found, `${name}.${column}`);
      return found;
    },
    settle: async () => {
      await compressionsSettled();
    },
  };
}

function present(page: Opened, selectors: readonly string[]): string[] {
  return selectors.filter((selector) => page.root.querySelector(selector) !== null);
}

function shownPage(page: Opened): string | null {
  return page.find('.shell').getAttribute('data-page');
}

describe('screen with a single view', () => {
  it('starts on the only view whatever page is asked for', () => {
    assert.equal(startScreen('view', 'graph', 'table').page.kind, 'table');
    assert.equal(startScreen('view', 'table', 'graph').page.kind, 'graph');
    assert.equal(startScreen('edit', 'graph').page.kind, 'graph');
    assert.equal(startScreen('edit', 'table').page.kind, 'table');
  });

  it('ignores page events on a table-only screen', () => {
    const screen = startScreen('view', 'table', 'table');
    assert.equal(nextScreen(screen, { type: 'page', page: 'graph', card: 'none' }), screen);
  });

  it('ignores page events on a graph-only screen', () => {
    const screen = startScreen('view', 'graph', 'graph');
    assert.equal(nextScreen(screen, { type: 'page', page: 'table' }), screen);
  });

  it('ignores tab events on a graph-only screen and keeps them on a table-only one', () => {
    const graph = startScreen('view', 'graph', 'graph');
    assert.equal(nextScreen(graph, { type: 'tab', tab: 'files' }), graph);
    const table = startScreen('view', 'table', 'table');
    assert.equal(nextScreen(table, { type: 'tab', tab: 'files' }).tab, 'files');
  });

  it('keeps the card of a graph-only screen working', () => {
    const next = nextScreen(startScreen('view', 'graph', 'graph'), { type: 'card', card: 'element' });
    assert.deepEqual(next.page, { kind: 'graph', card: 'element' });
    assert.equal(next.views, 'graph');
  });

  it('lets a screen with both views switch pages', () => {
    const graph = nextScreen(startScreen('view', 'table'), { type: 'page', page: 'graph', card: 'none' });
    assert.equal(graph.page.kind, 'graph');
    assert.equal(nextScreen(graph, { type: 'page', page: 'table' }).page.kind, 'table');
  });
});

describe('a page written with --view table', () => {
  it('has no entry point into the graph and never attaches it', () => {
    const page = open({ view: 'table', page: 'graph' });
    assert.deepEqual(present(page, GRAPH_ENTRY_POINTS), []);
    assert.equal(shownPage(page), 'table');
    assert.equal(page.attached(), 0);
    page.click('header button[data-role="menu"]');
    assert.notEqual(page.root.querySelector('button[data-role="menu-tab"]'), null);
    assert.equal(page.attached(), 0);
  });

  it('shows the name of a package as text and stays on the table when it is clicked', () => {
    const page = open({ view: 'table' });
    const name = page.cell('pkg', 'name');
    assert.equal(name.querySelector('button'), null);
    assert.equal(name.textContent, 'pkg');
    page.fire(name, 'click');
    page.fire(name, 'dblclick');
    assert.equal(shownPage(page), 'table');
    assert.equal(page.attached(), 0);
  });

  it('keeps the names of the other tables as text', () => {
    const page = open({ view: 'table' });
    page.click('button[data-role="tab"][data-tab="files"]');
    assert.equal(page.cell('boot.bin', 'name').querySelector('button'), null);
  });

  it('offers Scope and Details but no graph in the menu of a row', () => {
    const page = open({ view: 'table' });
    const items = (): (string | undefined)[] => [...page.root.querySelectorAll<HTMLElement>('[data-role="row-menu"] button')].map((item) => item.dataset['role']);
    page.fire(page.row('pkg'), 'contextmenu');
    assert.deepEqual(items(), ['menu-scope', 'menu-details']);
    page.key('Escape');
    page.click('button[data-role="tab"][data-tab="files"]');
    page.fire(page.row('boot.bin'), 'contextmenu');
    assert.deepEqual(items(), ['menu-details']);
  });

  it('shows the selected row in the inspector', () => {
    const page = open({ view: 'table' });
    page.fire(page.row('pkg'), 'click');
    assert.equal(page.find<HTMLTextAreaElement>('#inspector textarea[data-key="name"]').value, 'pkg');
    assert.equal(page.root.querySelector('#inspector button[data-role="drill-down"]'), null);
    assert.equal(page.root.querySelector('#inspector [data-role="inspector-expand"]'), null);
  });

  it('keeps the table and the way to its panel, and edits a cell with --edit on', () => {
    const page = open({ view: 'table', mode: 'edit' });
    assert.notEqual(page.root.querySelector('#table-wrap'), null);
    assert.notEqual(page.root.querySelector('button[data-role="menu-open-element"]'), null);
    for (const step of ['click', 'click', 'dblclick']) page.fire(page.cell('pkg', 'version'), step);
    const input = page.find<HTMLInputElement>('input[data-role="cell-editor"]');
    input.value = '2.0';
    const enter = new page.view.Event('keydown', { bubbles: true, cancelable: true });
    Object.defineProperty(enter, 'key', { value: 'Enter' });
    input.dispatchEvent(enter);
    assert.notEqual(page.mounted.getDocument(), page.source);
    assert.equal(page.cell('pkg', 'version').textContent, '2.0');
  });

  it('deletes the selected element with the Delete key in Edit mode', () => {
    const page = open({ view: 'table', mode: 'edit' });
    page.fire(page.row('lone'), 'click');
    page.key('Delete');
    assert.notEqual(page.mounted.getDocument(), page.source);
    assert.equal([...page.root.querySelectorAll('tbody td[data-column="name"]')].some((name) => name.textContent === 'lone'), false);
  });

  it('has neither graph entry points nor edit controls with --edit off', () => {
    const page = open({ view: 'table', edit: false });
    assert.deepEqual(present(page, GRAPH_ENTRY_POINTS), []);
    assert.deepEqual(present(page, ['[data-role="modes"]', '[data-role="history"]', 'button[data-role="undo"]', '.edit-only', 'button[data-role="menu-open-element"]', 'button[data-role="menu-open-relationship"]', '[data-role="view-notice"]']), []);
    assert.notEqual(page.root.querySelector('#table-wrap'), null);
  });

  it('writes a saved page that keeps its view', async () => {
    const page = open({ view: 'table', edit: false });
    page.click('header button[data-role="save-as"]');
    await page.settle();
    assert.match(page.picks[0] ?? '', /<div id="app" data-edit="off" data-view="table"><\/div>/);
    const editable = open({ view: 'table' });
    editable.click('header button[data-role="save-as"]');
    await editable.settle();
    assert.match(editable.picks[0] ?? '', /<div id="app" data-view="table"><\/div>/);
  });
});

describe('a page written with --view graph', () => {
  const PKG = 3;

  it('opens on the graph and has no entry point into the tables', () => {
    const page = open({ view: 'graph', page: 'table' });
    assert.deepEqual(present(page, TABLE_ENTRY_POINTS), []);
    assert.equal(shownPage(page), 'graph');
    assert.equal(page.attached(), 1);
    assert.equal(page.find('#graph-pane').hidden, false);
    assert.equal(page.root.querySelector('tbody'), null);
  });

  it('drops the tab of a restored address and keeps its element', () => {
    const past = fakeHistory('#tab=files&el=urn%3Ap');
    const page = open({ view: 'graph', nav: past.host });
    assert.equal(past.host.hash(), '#el=urn%3Ap');
    assert.equal(page.find<HTMLTextAreaElement>('#inspector textarea[data-key="name"]').value, 'pkg');
  });

  it('keeps the layout select and the side toggle', () => {
    const page = open({ view: 'graph' });
    for (const selector of ['select[data-role="layout"]', 'input[data-role="side-toggle"]', '[data-role="zoom"]', '[data-role="legend"]']) {
      assert.notEqual(page.root.querySelector(selector), null, selector);
    }
  });

  it('offers no sheet in the menu', () => {
    const page = open({ view: 'graph' });
    page.click('header button[data-role="menu"]');
    assert.equal(page.root.querySelector('[data-role="menu-nav"] [data-group="sheets"]'), null);
    assert.notEqual(page.root.querySelector('[data-role="menu-nav"] [data-group="actions"]'), null);
  });

  it('shows the inspector and a popup without a table button for a selected node', () => {
    const page = open({ view: 'graph' });
    page.select(PKG, 'node');
    assert.equal(page.find<HTMLTextAreaElement>('#inspector textarea[data-key="name"]').value, 'pkg');
    assert.notEqual(page.root.querySelector('.popup-host button[data-role="drill-down"]'), null);
    assert.equal(page.root.querySelector('button[data-role="popup-table"]'), null);
    assert.deepEqual(present(page, TABLE_ENTRY_POINTS), []);
  });

  it('reaches the document with an edit made in the inspector with --edit on', () => {
    const page = open({ view: 'graph', mode: 'edit' });
    page.select(PKG, 'node');
    const field = page.find<HTMLTextAreaElement>('#inspector textarea[data-key="software_packageVersion"]');
    field.value = '3.0';
    field.dispatchEvent(new page.view.Event('change', { bubbles: true }));
    assert.notEqual(page.mounted.getDocument(), page.source);
    assert.notEqual(page.root.querySelector('[data-role="palette"]'), null);
    assert.notEqual(page.root.querySelector('input[data-role="box-select"]'), null);
  });

  it('has the edit controls of the graph with --edit on and none with --edit off', () => {
    const editable = open({ view: 'graph' });
    for (const selector of ['[data-role="palette"]', 'input[data-role="box-select"]', 'button[data-role="bulk"]', 'button[data-role="mode-edit"]']) {
      assert.notEqual(editable.root.querySelector(selector), null, selector);
    }
    const readOnly = open({ view: 'graph', edit: false });
    assert.deepEqual(present(readOnly, ['[data-role="palette"]', 'input[data-role="box-select"]', 'button[data-role="bulk"]', '[data-role="modes"]', '[data-role="history"]', '.edit-only']), []);
    assert.deepEqual(present(readOnly, TABLE_ENTRY_POINTS), []);
  });

  it('writes a saved page that keeps its view', async () => {
    const page = open({ view: 'graph', edit: false });
    page.click('header button[data-role="save-as"]');
    await page.settle();
    assert.match(page.picks[0] ?? '', /<div id="app" data-edit="off" data-view="graph"><\/div>/);
  });
});

describe('a default page', () => {
  it('still has every entry point of the graph and of the tables', () => {
    const page = open({});
    const missing = [...new Set([...GRAPH_ENTRY_POINTS, ...TABLE_ENTRY_POINTS])]
      .filter((selector) => !['button[data-role="package-graph"]', 'button[data-role="drill-down"]', 'button[data-role="menu-package-graph"]', 'button[data-role="menu-show-graph"]', 'button[data-role="popup-table"]'].includes(selector))
      .filter((selector) => page.root.querySelector(selector) === null);
    assert.deepEqual(missing, []);
    assert.notEqual(page.cell('pkg', 'name').querySelector('button[data-role="package-graph"]'), null);
    page.fire(page.row('pkg'), 'contextmenu');
    assert.deepEqual([...page.root.querySelectorAll<HTMLElement>('[data-role="row-menu"] button')].map((item) => item.dataset['role']), ['menu-package-graph', 'menu-scope', 'menu-details']);
    page.key('Escape');
    page.fire(page.row('pkg'), 'click');
    assert.notEqual(page.root.querySelector('#inspector button[data-role="drill-down"]'), null);
    page.click('button[data-role="page-graph"]');
    page.select(3, 'node');
    assert.notEqual(page.root.querySelector('button[data-role="popup-table"]'), null);
    assert.equal(shownPage(page), 'graph');
    page.click('button[data-role="page-table"]');
    assert.equal(shownPage(page), 'table');
  });
});

describe('the shortcuts help', () => {
  const TEXTS = {
    en: {
      edit: 'In the table, click a package name to open the graph of that package. A right click, a long press, or the … button of a row opens the row menu. The funnel button of a column heading, or a right click on the heading, filters the column. In a table, the arrow keys move between the cells, Enter selects the row, and Tab goes to the row and its controls. Click a node to inspect it. Enter in the search field goes to the next node that matches, and Shift+Enter to the one before. Alt+wheel over the graph changes the depth. F2 edits the cell. Ctrl+Z undoes and Ctrl+Shift+Z redoes. In Edit, click a type in the palette to create an element, click the handle of the selected node and then a target to connect them, and press Delete to remove the selection. Escape cancels.',
      viewOnly: 'In the table, click a package name to open the graph of that package. A right click, a long press, or the … button of a row opens the row menu. The funnel button of a column heading, or a right click on the heading, filters the column. In a table, the arrow keys move between the cells, Enter selects the row, and Tab goes to the row and its controls. Click a node to inspect it. Enter in the search field goes to the next node that matches, and Shift+Enter to the one before. Alt+wheel over the graph changes the depth. Escape cancels.',
    },
    ja: {
      edit: '表でパッケージ名をクリックすると、そのパッケージのグラフを開きます。行の右クリック、長押し、… ボタンで行のメニューを開きます。列見出しの漏斗ボタン、または見出しの右クリックで、その列を絞り込みます。表では、矢印キーでセルを移動し、Enter で行を選択し、Tab で行とその中のボタンへ移ります。ノードをクリックすると内容を表示します。検索欄で Enter を押すと次に一致するノードへ、Shift+Enter を押すと前のノードへ移ります。グラフの上で Alt を押しながらホイールを回すと深さが変わります。F2 でセルを編集します。Ctrl+Z で元に戻し、Ctrl+Shift+Z でやり直します。編集では、部品の型をクリックすると要素を作成します。選択したノードのハンドルをクリックし、続けて相手をクリックすると接続します。Delete で選択を削除し、Escape で取り消します。',
      viewOnly: '表でパッケージ名をクリックすると、そのパッケージのグラフを開きます。行の右クリック、長押し、… ボタンで行のメニューを開きます。列見出しの漏斗ボタン、または見出しの右クリックで、その列を絞り込みます。表では、矢印キーでセルを移動し、Enter で行を選択し、Tab で行とその中のボタンへ移ります。ノードをクリックすると内容を表示します。検索欄で Enter を押すと次に一致するノードへ、Shift+Enter を押すと前のノードへ移ります。グラフの上で Alt を押しながらホイールを回すと深さが変わります。Escape で取り消します。',
    },
  };

  it('names the tasks of a page with both views', () => {
    for (const lang of ['en', 'ja'] as const) {
      assert.equal(shortcutsText(lang, 'both', false), TEXTS[lang].edit);
      assert.equal(shortcutsText(lang, 'both', true), TEXTS[lang].viewOnly);
    }
  });

  it('never names the graph on a table-only page', () => {
    for (const viewOnly of [false, true]) {
      assert.doesNotMatch(shortcutsText('en', 'table', viewOnly), /graph|node|palette|depth/i);
      assert.doesNotMatch(shortcutsText('ja', 'table', viewOnly), /グラフ|ノード|部品|深さ/);
    }
    assert.match(shortcutsText('en', 'table', false), /row menu/);
    assert.match(shortcutsText('en', 'table', false), /Delete/);
  });

  it('never names the table on a graph-only page', () => {
    for (const viewOnly of [false, true]) {
      assert.doesNotMatch(shortcutsText('en', 'graph', viewOnly), /table|row|column|heading/i);
      assert.doesNotMatch(shortcutsText('ja', 'graph', viewOnly), /表(?!示)|行の|列/);
    }
    assert.match(shortcutsText('en', 'graph', false), /Click a node/);
  });

  it('shows the shortcuts in the menu of the page the reader sees', () => {
    const table = open({ view: 'table' });
    assert.equal(table.find('[data-role="shortcuts"]').textContent, `Shortcuts ${shortcutsText('en', 'table', false)}`);
    const graph = open({ view: 'graph', edit: false });
    assert.equal(graph.find('[data-role="shortcuts"]').textContent, `Shortcuts ${shortcutsText('en', 'graph', true)}`);
  });
});
