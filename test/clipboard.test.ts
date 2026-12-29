import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { elementId, graphOf, parseDocument } from '../src/model/document.ts';
import { mount, type MountOptions } from './support/mount.ts';
import { copyClip, type ClipboardApi } from '../src/app/clipboard.ts';
import { CLIPBOARD_KEY } from '../src/model/fragment.ts';
import type { GraphElements } from '../src/model/presentation.ts';
import type { GraphSelect } from '../src/app/graph-binding.ts';
import { resolveLayout } from '../src/config/columns.ts';
import { UUID, fixture, indented } from './fixture.ts';
import { cellSelector, docOf, ROW, stored, undoDisabled } from './support/table-page.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { checkModelConformance, loadValidator, validateDocument } from './support/validation.ts';
import { freshRoot, openableDialogs, pageParts, finder } from './support/page.ts';
import { mountPlainGrid } from './support/plain-grid.ts';

const SAMPLE = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'CreationInfo', '@id': '_:ci', specVersion: '3.0.1', created: '2026-01-01T00:00:00Z', createdBy: ['urn:ann'] },
    { type: 'SpdxDocument', spdxId: 'urn:doc', creationInfo: '_:ci', name: 'sample', rootElement: ['urn:fw'], element: ['urn:fw', 'urn:lib', 'urn:vuln'] },
    { type: 'Person', spdxId: 'urn:ann', creationInfo: '_:ci', name: 'Ann' },
    { type: 'software_Package', spdxId: 'urn:fw', creationInfo: '_:ci', name: 'firmware', suppliedBy: 'urn:ann', software_packageVersion: '1.0', verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: 'a'.repeat(64) }] },
    { type: 'software_Package', spdxId: 'urn:lib', creationInfo: '_:ci', name: 'library' },
    { type: 'security_Vulnerability', spdxId: 'urn:vuln', creationInfo: '_:ci', name: 'CVE-1' },
    { type: 'Relationship', spdxId: 'urn:r1', creationInfo: '_:ci', from: 'urn:fw', relationshipType: 'dependsOn', to: ['urn:lib'] },
  ],
});

const ROW_ITEMS = ['menu-add-row', 'menu-delete-row'];

interface Board {
  written: string[];
  read: string | Error;
  copies: string[];
}

function open(mode: 'view' | 'edit', page: 'graph' | 'table', options: { clipboard?: 'allowed' | 'denied' | 'absent'; source?: string; read?: string; layout?: MountOptions['layout'] } = {}) {
  const document = globalThis.document;
  const view = document.defaultView;
  if (!view) throw new Error('The document has no window');
  const root = freshRoot();
  const board: Board = { written: [], read: options.read ?? '', copies: [] };
  const mode2 = options.clipboard ?? 'allowed';
  const proto = Object.getPrototypeOf(document.createElement('textarea'));
  proto.select = function select(this: HTMLTextAreaElement) {
    this.selectionStart = 0;
    this.selectionEnd = this.value.length;
  };
  proto.setSelectionRange = function setSelectionRange(this: HTMLTextAreaElement, from: number, to: number) {
    this.selectionStart = from;
    this.selectionEnd = to;
  };
  const clipboard = mode2 === 'absent' ? null : {
    writeText: async (value: string) => {
      if (mode2 === 'denied') throw new Error('denied');
      board.written.push(value);
    },
    readText: async () => {
      if (mode2 === 'denied' || board.read instanceof Error) throw new Error('denied');
      return board.read;
    },
  };
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: (command: string) => {
      const field = document.querySelector('textarea[aria-hidden="true"]');
      board.copies.push(field?.tagName === 'TEXTAREA' ? `${command}:${(field as HTMLTextAreaElement).value.slice((field as HTMLTextAreaElement).selectionStart ?? 0, (field as HTMLTextAreaElement).selectionEnd ?? 0)}` : command);
      return true;
    },
  });
  let apply: (indexes: number[]) => void = () => {};
  let choose: GraphSelect = () => {};
  const seen: GraphElements[] = [];
  const mounted = mount({
    root,
    document: parseDocument(options.source ?? SAMPLE),
    parts: pageParts(),
    page,
    mode,
    searchDelay: 0,
    clipboard,
    ...(options.layout ? { layout: options.layout } : {}),
    grid: mountPlainGrid,
    loadValidator,
    attachGraph: (_container, elements, _layout, select, box) => {
      seen.push(elements);
      apply = box;
      choose = select;
      return fakeGraph({ update: (next) => void seen.push(next) });
    },
  } satisfies MountOptions);
  openableDialogs(root);
  const find = finder(root);
  const fire = (target: Element | Document, type: string, extra: Record<string, unknown> = {}): Event => {
    const event = new view.Event(type, { bubbles: true, cancelable: true });
    for (const key of Object.keys(extra)) Object.defineProperty(event, key, { value: extra[key] });
    target.dispatchEvent(event);
    return event;
  };
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));
  const click = async (selector: string): Promise<void> => {
    fire(find(selector), 'click');
    await settle();
  };
  const at = (id: string): number => graphOf(mounted.getDocument()).findIndex((obj) => elementId(obj) === id);
  const names = (): unknown[] => graphOf(mounted.getDocument()).map((obj) => obj['name']);
  const rowOf = (name: string): HTMLElement => {
    const found = [...root.querySelectorAll<HTMLElement>(ROW)].find((item) => item.querySelector(cellSelector('name'))?.textContent === name);
    assert.ok(found, name);
    return found;
  };
  const items = (): string[] => [...root.querySelectorAll<HTMLElement>('[data-role="row-menu"] button')].map((item) => item.dataset['role'] ?? '');
  const status = (): string => find('[data-role="clip-status"]').textContent ?? '';
  return { document, view, root, mounted, board, find, fire, click, settle, at, names, rowOf, items, status, pick: (...ids: string[]) => apply(ids.map(at)), choose: (id: string) => choose(at(id), 'node') };
}

const fragmentOf = (text: string): { '@graph': Record<string, unknown>[]; [key: string]: unknown } => JSON.parse(text);

function held(touch: () => void): void {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    touch();
    mock.timers.tick(500);
  } finally {
    mock.timers.reset();
  }
}

describe('copy buttons of the details panel', () => {
  for (const mode of ['view', 'edit'] as const) {
    it(`copy a string as it is, other values as JSON, and the whole element as a fragment in ${mode}`, async () => {
      const page = open(mode, 'table');
      page.fire(page.rowOf('firmware'), 'click');
      await page.click('[data-role="copy-property"][data-property="name"]');
      await page.click('[data-role="copy-property"][data-property="verifiedUsing"]');
      await page.click('[data-role="copy-element"]');
      const [name, hashes, whole] = page.board.written;
      assert.equal(name, 'firmware');
      assert.deepEqual(JSON.parse(hashes ?? ''), [{ type: 'Hash', algorithm: 'sha256', hashValue: 'a'.repeat(64) }]);
      const parsed = fragmentOf(whole ?? '');
      assert.deepEqual(JSON.parse(whole ?? '')[CLIPBOARD_KEY], { version: 1 });
      assert.deepEqual(parsed['@graph'].map((obj) => obj['spdxId'] ?? obj['@id']), ['_:ci', 'urn:fw']);
      assert.match(page.status(), /Copied firmware/);
      assert.equal(page.find('[data-role="copy-property"][data-property="name"]').getAttribute('aria-label'), 'Copy: name');
    });
  }

  it('falls back to a selected field when the clipboard API refuses, and says so when nothing works', async () => {
    const page = open('view', 'table', { clipboard: 'denied' });
    page.fire(page.rowOf('firmware'), 'click');
    await page.click('[data-role="copy-property"][data-property="software_packageVersion"]');
    assert.deepEqual(page.board.copies, ['copy:1.0']);
    assert.equal(page.document.querySelectorAll('textarea[aria-hidden="true"]').length, 0);
    Object.defineProperty(page.document, 'execCommand', { configurable: true, value: () => false });
    await page.click('[data-role="copy-element"]');
    assert.match(page.status(), /did not allow/);
  });

  it('says that the browser refused in the language that the page was switched to', async () => {
    const page = open('view', 'table', { clipboard: 'denied' });
    page.fire(page.rowOf('firmware'), 'click');
    page.fire(page.find('button[data-lang="ja"]'), 'click');
    Object.defineProperty(page.document, 'execCommand', { configurable: true, value: () => false });
    await page.click('[data-role="copy-element"]');
    assert.equal(page.status(), 'ブラウザがコピーを許可しませんでした。');
  });

  it('names its buttons in Japanese', async () => {
    const page = open('view', 'table');
    page.fire(page.rowOf('firmware'), 'click');
    page.fire(page.find('button[data-lang="ja"]'), 'click');
    assert.equal(page.find('[data-role="copy-property"][data-property="name"]').getAttribute('aria-label'), 'コピー: name');
    assert.equal(page.find('[data-role="copy-element"]').getAttribute('aria-label'), '要素をコピー');
  });

  for (const mode of ['view', 'edit'] as const) {
    it(`shows each copy, paste, and property delete as an icon with a name and a tooltip in ${mode}`, () => {
      const page = open(mode, 'table');
      page.fire(page.rowOf('firmware'), 'click');
      const buttons = [
        ...page.root.querySelectorAll<HTMLElement>('#details-panel [data-role="copy-property"], #details-panel [data-role="copy-element"], #details-panel .property button[data-key]'),
        ...page.root.querySelectorAll<HTMLElement>('[data-role="graph-copy"], [data-role="graph-paste"]'),
      ];
      assert.ok(buttons.some((button) => button.dataset['role'] === 'graph-copy'));
      assert.ok(buttons.some((button) => button.dataset['key'] !== undefined));
      for (const button of buttons) {
        const name = button.getAttribute('aria-label') ?? '';
        assert.notEqual(name, '', button.outerHTML);
        assert.notEqual(button.title, '', name);
        assert.ok(button.querySelector('svg.icon[aria-hidden="true"]'), name);
        assert.equal([...button.childNodes].filter((child) => child.nodeType === 3 && child.textContent?.trim()).length, 0, `${name} shows text`);
      }
      assert.equal(page.find('[data-role="copy-element"]').title, 'Copy this element as JSON-LD, which you can paste into the graph of another page');
      assert.equal(page.find('[data-role="graph-copy"]').title, 'Copy the selected elements, the relationships among them, and their blank nodes');
    });
  }
});

describe('cell menu', () => {
  const cellOf = (page: ReturnType<typeof open>, name: string, column: string): Element => page.rowOf(name).querySelector(cellSelector(column)) as Element;
  const version = (page: ReturnType<typeof open>): unknown => graphOf(page.mounted.getDocument())[page.at('urn:fw')]?.['software_packageVersion'];

  it('offers Copy cell on a right click, and Paste only in Edit and on an editable cell', async () => {
    const view = open('view', 'table');
    view.fire(cellOf(view, 'firmware', 'version'), 'contextmenu');
    assert.deepEqual(view.items(), ['menu-package-graph', 'menu-show-packages', 'menu-scope', 'menu-details', 'menu-copy-cell']);
    await view.click('[data-role="menu-copy-cell"]');
    assert.deepEqual(view.board.written, ['1.0']);
    assert.equal(view.status(), 'Cell copied.');
    const edit = open('edit', 'table');
    edit.fire(cellOf(edit, 'firmware', 'version'), 'contextmenu');
    assert.deepEqual(edit.items(), ['menu-package-graph', 'menu-show-packages', 'menu-scope', 'menu-details', 'menu-copy-cell', 'menu-paste-cell', ...ROW_ITEMS]);
    edit.fire(cellOf(edit, 'firmware', 'name'), 'contextmenu');
    assert.deepEqual(edit.items(), ['menu-package-graph', 'menu-show-packages', 'menu-scope', 'menu-details', 'menu-copy-cell', ...ROW_ITEMS]);
  });

  it('restarts the time of the status when a second copy follows the first', async (t) => {
    const page = open('view', 'table');
    t.mock.timers.enable({ apis: ['setTimeout'] });
    for (let round = 0; round < 2; round += 1) {
      page.fire(cellOf(page, 'firmware', 'version'), 'contextmenu');
      page.fire(page.find('[data-role="menu-copy-cell"]'), 'click');
      await new Promise((resolve) => setImmediate(resolve));
      t.mock.timers.tick(5000);
      assert.equal(page.status(), 'Cell copied.');
    }
    t.mock.timers.tick(60_000);
    assert.equal(page.status(), '');
  });

  it('keeps the row menu as it was on the row and the button', () => {
    const page = open('edit', 'table');
    page.fire(page.rowOf('library'), 'contextmenu');
    assert.deepEqual(page.items(), ['menu-package-graph', 'menu-show-packages', 'menu-scope', 'menu-details', ...ROW_ITEMS]);
    page.fire(page.find(`${ROW} button[data-role="row-menu-open"]`), 'click');
    assert.deepEqual(page.items(), ['menu-package-graph', 'menu-show-packages', 'menu-scope', 'menu-details', ...ROW_ITEMS]);
  });

  it('pastes into a cell through the path of the cell editor, as one step of undo', async () => {
    const page = open('edit', 'table', { read: '2.5\n' });
    page.fire(cellOf(page, 'firmware', 'version'), 'contextmenu');
    await page.click('[data-role="menu-paste-cell"]');
    assert.equal(version(page), '2.5');
    assert.equal(page.status(), 'Pasted into the cell.');
    await page.click('[data-role="undo"]');
    assert.equal(version(page), '1.0');
    assert.equal(page.find<HTMLButtonElement>('[data-role="undo"]').disabled, true);
  });

  it('puts a space for each line break of a paste, a leading one included, drops the trailing ones as the cell editor does, and refuses a paste that changes nothing, with a message', async () => {
    for (const [read, kept] of [['a\r\nb\n', 'a b'], ['Acme\nCorp 2', 'Acme Corp 2'], ['2.\n5\nx\n', '2. 5 x'], ['\n\nx\r\r', '  x'], ['a\rb', 'a b'], ['a\n\nb', 'a  b'], ['a\r\n', 'a']]) {
      const page = open('edit', 'table', { read });
      page.fire(cellOf(page, 'firmware', 'version'), 'contextmenu');
      await page.click('[data-role="menu-paste-cell"]');
      assert.equal(version(page), kept, JSON.stringify(read));
    }
    const same = open('edit', 'table', { read: '1.0' });
    same.fire(cellOf(same, 'firmware', 'version'), 'contextmenu');
    await same.click('[data-role="menu-paste-cell"]');
    assert.match(same.status(), /already has this value/);
    assert.equal(same.find<HTMLButtonElement>('[data-role="undo"]').disabled, true);
  });

  const pasteInto = async (read: string, source: string, layout: MountOptions['layout'], tab: string, column: string): Promise<ReturnType<typeof open>> => {
    const page = open('edit', 'table', { source, read, layout });
    page.fire(page.find(`button[data-role="tab"][data-tab="${tab}"]`), 'click');
    page.fire(page.find(`.tabulator-tableholder ${cellSelector(column)}`), 'contextmenu');
    await page.click('[data-role="menu-paste-cell"]');
    return page;
  };
  const NOT_A_NUMBER = 'The text is not a number that this cell accepts.';
  const ONLY_A_TAB = '\t';

  it('pastes a number into a number cell as a number, and refuses text that is not one or only a tab, with a message', async () => {
    const source = SAMPLE.replace('"relationshipType":"dependsOn"', '"relationshipType":"dependsOn","security_score":7.5');
    const layout = resolveLayout({ version: 1, tables: { relationships: { columns: { from: {}, score: {} } } } });
    const score = (page: ReturnType<typeof open>): unknown => stored(page, page.at('urn:r1'), 'security_score');
    assert.equal(score(await pasteInto(' 8 ', source, layout, 'relationships', 'property:security_score')), 8);
    for (const text of ['abc', ONLY_A_TAB]) {
      const refused = await pasteInto(text, source, layout, 'relationships', 'property:security_score');
      assert.equal(score(refused), 7.5);
      assert.equal(refused.status(), NOT_A_NUMBER);
      assert.equal(undoDisabled(refused), true);
    }
  });

  for (const pasted of ['12345678901234567890', '1e-400', '0.30000000000000001']) {
    it(`refuses ${pasted} in a number cell, which it cannot store exactly, with a message`, async () => {
      const source = SAMPLE.replace('"relationshipType":"dependsOn"', '"relationshipType":"dependsOn","security_score":7.5');
      const layout = resolveLayout({ version: 1, tables: { relationships: { columns: { from: {}, score: {} } } } });
      const refused = await pasteInto(pasted, source, layout, 'relationships', 'property:security_score');
      assert.equal(stored(refused, refused.at('urn:r1'), 'security_score'), 7.5);
      assert.equal(refused.status(), `This property was not updated because the number ${pasted} cannot be stored exactly`);
      assert.equal(undoDisabled(refused), true);
    });
  }

  const TYPED = docOf([
    { type: 'dataset_DatasetPackage', spdxId: 'urn:data', name: 'data', dataset_datasetSize: 10 },
    { type: 'expandedlicensing_ListedLicense', spdxId: 'urn:mit', name: 'MIT', simplelicensing_licenseText: 'MIT text', expandedlicensing_isOsiApproved: false },
  ]);
  const TYPED_LAYOUT = resolveLayout({ version: 1, tables: { other: { columns: { name: {}, datasetSize: {} } }, licenses: { columns: { name: {}, isOsiApproved: {} } } } });

  it('refuses a fraction in an integer cell, with a message', async () => {
    const fraction = await pasteInto('4.2', TYPED, TYPED_LAYOUT, 'other', 'property:dataset_datasetSize');
    assert.equal(stored(fraction, 0, 'dataset_datasetSize'), 10);
    assert.equal(fraction.status(), NOT_A_NUMBER);
  });

  it("reads a boolean word without its spaces and case, and refuses 'yes' with undo still disabled", async () => {
    const osiApproved = async (read: string): Promise<ReturnType<typeof open>> => pasteInto(read, TYPED, TYPED_LAYOUT, 'licenses', 'property:expandedlicensing_isOsiApproved');
    const word = await osiApproved(' TRUE ');
    assert.equal(stored(word, 1, 'expandedlicensing_isOsiApproved'), true);
    const other = await osiApproved('yes');
    assert.equal(stored(other, 1, 'expandedlicensing_isOsiApproved'), false);
    assert.equal(undoDisabled(other), true);
  });

  it('offers no Paste on a cell that the details panel edits, and no Copy on an empty cell', () => {
    const page = open('edit', 'table', { source: SAMPLE.replace('"name":"library"', '"name":"library","software_copyrightText":"(c) one\\n(c) two"') });
    page.fire(cellOf(page, 'library', 'copyright'), 'contextmenu');
    assert.deepEqual(page.items(), ['menu-package-graph', 'menu-show-packages', 'menu-scope', 'menu-details', 'menu-copy-cell', ...ROW_ITEMS]);
    page.fire(cellOf(page, 'library', 'version'), 'contextmenu');
    assert.deepEqual(page.items(), ['menu-package-graph', 'menu-show-packages', 'menu-scope', 'menu-details', 'menu-paste-cell', ...ROW_ITEMS]);
  });

  it('copies every line and every field of a cell that shows less of its value', async () => {
    const long = 'x'.repeat(60);
    const graph: { '@graph': Record<string, unknown>[] } = JSON.parse(SAMPLE);
    const object = (id: string): Record<string, unknown> => graph['@graph'].find((item) => item['spdxId'] === id) ?? {};
    Object.assign(object('urn:lib'), {
      software_copyrightText: '(c) one\n(c) two',
      externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'other', identifier: long, comment: 'c', issuingAuthority: 'a', identifierLocator: ['l'] }],
      extension: [{ type: 'ex_Extension', inner: { type: 'ex_Inner', depth: 2 }, list: [{ code: 'A' }, { code: 'B' }], nothing: null }],
    });
    object('urn:r1')['comment'] = 'first\r\nsecond';
    const page = open('view', 'table', { source: JSON.stringify(graph), layout: resolveLayout({ version: 1, tables: { packages: { columns: { name: {}, copyrightText: {}, externalIdentifier: {}, extension: {} } } } }) });
    const copy = async (cell: Element): Promise<string | undefined> => {
      page.fire(cell, 'contextmenu');
      await page.click('[data-role="menu-copy-cell"]');
      return page.board.written.at(-1);
    };
    const copyright = cellOf(page, 'library', 'copyright');
    assert.equal(copyright.textContent, '(c) one');
    assert.equal(await copy(copyright), '(c) one\n(c) two');
    const identifier = cellOf(page, 'library', 'property:externalIdentifier');
    assert.ok(!identifier.textContent?.includes(long));
    const whole = await copy(identifier);
    assert.ok(whole?.includes(`identifier: ${long}`) && whole.includes('identifierLocator: [l]') && !whole.includes('…'), whole);
    const extension = cellOf(page, 'library', 'property:extension');
    assert.equal(extension.textContent, 'ex_Extension');
    assert.equal(await copy(extension), 'ex_Extension (inner: ex_Inner (depth: 2), list: [{code: A}, {code: B}])');
    page.fire(page.find('button[data-role="tab"][data-tab="relationships"]'), 'click');
    const comment = page.find(`.tabulator-tableholder ${cellSelector('comment')}`);
    assert.equal(comment.textContent, 'first');
    assert.equal(await copy(comment), 'first\r\nsecond');
  });

  it('asks for the text in a dialog when the clipboard cannot be read', async () => {
    const page = open('edit', 'table', { clipboard: 'denied' });
    page.fire(cellOf(page, 'firmware', 'version'), 'contextmenu');
    await page.click('[data-role="menu-paste-cell"]');
    const dialog = page.find<HTMLDialogElement>('dialog[data-role="paste-dialog"]');
    assert.equal(dialog.hasAttribute('open'), true);
    page.fire(page.find('[data-role="paste-field"]'), 'paste', { clipboardData: { getData: () => '9.9' } });
    await page.settle();
    assert.equal(version(page), '9.9');
    assert.equal(dialog.hasAttribute('open'), false);
  });

  it('opens the same menu on a touch hold of 500 ms and not when the finger moves', () => {
    const page = open('edit', 'table');
    const cell = cellOf(page, 'firmware', 'version');
    const touch = { touches: [{ clientX: 10, clientY: 20 }] };
    held(() => {
      page.fire(cell, 'touchstart', touch);
      page.fire(cell, 'touchmove');
    });
    assert.deepEqual(page.items(), []);
    held(() => page.fire(cell, 'touchstart', touch));
    assert.ok(page.items().includes('menu-copy-cell') && page.items().includes('menu-paste-cell'));
  });
});

describe('long press', () => {
  const FINGER = { clientX: 10, clientY: 20 };
  const HEADING = '.tabulator-header .tabulator-col[tabulator-field="c-name"]';
  type Page = ReturnType<typeof open>;
  const press = (page: Page, target: Element): void => held(() => page.fire(target, 'touchstart', { touches: [FINGER] }));
  // A browser clicks what is under the finger, unless the page prevents it at touchend.
  const lift = (page: Page, target: Element, under = target): void => {
    if (!page.fire(target, 'touchend').defaultPrevented) page.fire(under, 'click');
  };
  const columnMenus = (page: Page): number => page.root.querySelectorAll('[data-role="column-menu"]').length;
  const isSorted = (page: Page): boolean => page.find(HEADING).getAttribute('aria-sort') !== 'none';

  it('ignores the click that ends the press on a row, and takes the next one', () => {
    const page = open('edit', 'table');
    page.fire(page.rowOf('library'), 'click');
    const label = (): string => page.find('[data-role="details-panel-label"]').textContent ?? '';
    const before = label();
    const cell = page.rowOf('firmware').querySelector(cellSelector('version')) as Element;
    press(page, cell);
    lift(page, cell);
    assert.equal(label(), before);
    assert.ok(page.items().length > 0);
    page.fire(cell, 'click');
    assert.notEqual(label(), before);
  });

  it('opens the column menu on a heading, and the click that ends the press does not sort', () => {
    const page = open('edit', 'table');
    const title = page.find(`${HEADING} .column-title`);
    press(page, title);
    lift(page, title);
    assert.deepEqual([columnMenus(page), isSorted(page)], [1, false]);
    page.fire(title, 'touchstart', { touches: [FINGER] });
    lift(page, title);
    assert.equal(isSorted(page), true);
  });

  for (const [where, target, item] of [['row', `${ROW} ${cellSelector('version')}`, 'menu-details'], ['heading', `${HEADING} .column-title`, 'column-menu-sort-asc']] as const) {
    it(`does nothing when the finger lifts over the menu of a ${where}`, () => {
      const page = open('edit', 'table');
      press(page, page.find(target));
      const button = page.find(`button[data-role="${item}"]`);
      lift(page, page.find(target), button);
      assert.equal(button.isConnected, true);
      page.fire(button, 'click');
      assert.equal(button.isConnected, false);
    });
  }

  it('opens no menu of the browser over the menu of a row or a heading', () => {
    for (const [target, item] of [[`${ROW} ${cellSelector('version')}`, 'menu-details'], [`${HEADING} .column-title`, 'column-menu-sort-asc']] as const) {
      const page = open('edit', 'table');
      page.fire(page.find(target), 'contextmenu', { clientX: 10, clientY: 20 });
      assert.equal(page.fire(page.find(`button[data-role="${item}"]`), 'contextmenu').defaultPrevented, true);
    }
  });

  for (const first of [`${ROW} ${cellSelector('version')}`, `${HEADING} .column-title`]) {
    it(`opens no menu for two fingers, the first on ${first}`, () => {
      for (const second of [first, '.tabulator-header .tabulator-col[tabulator-field="c-version"]']) {
        const page = open('edit', 'table');
        held(() => {
          page.fire(page.find(first), 'touchstart', { touches: [FINGER] });
          page.fire(page.find(second), 'touchstart', { touches: [FINGER, FINGER] });
        });
        assert.deepEqual([columnMenus(page), page.items().length], [0, 0]);
      }
    });
  }

  for (const end of ['touchmove', 'touchend', 'touchcancel']) {
    it(`opens no column menu when ${end} comes before 500 ms`, () => {
      const page = open('edit', 'table');
      const title = page.find(`${HEADING} .column-title`);
      held(() => {
        page.fire(title, 'touchstart', { touches: [{ clientX: 10, clientY: 20 }] });
        page.fire(title, end);
      });
      page.fire(title, 'click');
      assert.deepEqual([columnMenus(page), isSorted(page)], [0, true]);
    });
  }

  it('opens the column menu once when the browser sends contextmenu too, before or after 500 ms', () => {
    for (const isFirst of [true, false]) {
      const page = open('edit', 'table');
      const title = page.find(`${HEADING} .column-title`);
      const menu = (): Element | null => page.root.querySelector('[data-role="column-menu"]');
      let opened: Element | null = null;
      held(() => {
        page.fire(title, 'touchstart', { touches: [{ clientX: 10, clientY: 20 }] });
        if (!isFirst) return;
        page.fire(title, 'contextmenu', { clientX: 10, clientY: 20 });
        opened = menu();
        assert.ok(opened);
      });
      opened ??= menu();
      if (!isFirst) page.fire(title, 'contextmenu', { clientX: 10, clientY: 20 });
      assert.ok(opened);
      assert.equal(menu(), opened, 'the menu is not opened again');
      lift(page, title);
      assert.equal(isSorted(page), false);
    }
  });
});

describe('graph copy and paste', () => {
  it('copies the picked elements, the relationships among them, and says what it left out', async () => {
    const page = open('view', 'graph');
    page.pick('urn:fw', 'urn:lib', 'urn:doc');
    await page.click('[data-role="graph-copy"]');
    const parsed = fragmentOf(page.board.written[0] ?? '');
    assert.deepEqual(parsed['@graph'].map((obj) => obj['spdxId'] ?? obj['@id']), ['_:ci', 'urn:fw', 'urn:lib', 'urn:r1']);
    assert.match(page.status(), /Copied 2 elements and 1 relationships\. 1 elements that cannot be pasted were left out\./);
  });

  it('copies the one selected node when nothing is picked, and asks for a selection when nothing is chosen', async () => {
    const page = open('view', 'graph');
    await page.click('[data-role="graph-copy"]');
    assert.match(page.status(), /Select elements to copy first/);
    assert.deepEqual(page.board.written, []);
    page.choose('urn:lib');
    await page.click('[data-role="graph-copy"]');
    assert.deepEqual(fragmentOf(page.board.written[0] ?? '')['@graph'].map((obj) => obj['spdxId'] ?? obj['@id']), ['_:ci', 'urn:lib']);
    assert.match(page.status(), /Copied 1 elements and 0 relationships\./);
  });

  it('pastes into another page with new identifiers as one step of undo and redo', async () => {
    const from = open('edit', 'graph');
    from.pick('urn:fw', 'urn:lib');
    await from.click('[data-role="graph-copy"]');
    const text = from.board.written[0] ?? '';
    const other = parseDocumentSource();
    const page = open('edit', 'graph', { source: other, read: text });
    const before = graphOf(page.mounted.getDocument()).length;
    await page.click('[data-role="graph-paste"]');
    const doc = graphOf(page.mounted.getDocument());
    assert.equal(doc.length, before + 3);
    const added = doc.slice(before);
    assert.ok(added.every((obj) => !['urn:fw', 'urn:lib', 'urn:r1'].includes(String(obj['spdxId']))));
    assert.ok(added.every((obj) => obj['creationInfo'] === '_:target'));
    assert.match(page.status(), /Pasted 2 elements and 1 relationships with new identifiers\./);
    assert.equal(page.find('[data-role="not-exported"]').hasAttribute('hidden'), false);
    await page.click('[data-role="undo"]');
    assert.equal(graphOf(page.mounted.getDocument()).length, before);
    await page.click('[data-role="redo"]');
    assert.equal(graphOf(page.mounted.getDocument()).length, before + 3);
    await page.click('[data-role="undo"]');
    assert.equal(find0(page).disabled, true);
  });

  it('refuses text that is not a copy of this tool, with a message and no change', async () => {
    const page = open('edit', 'graph', { read: 'just some text' });
    const before = page.mounted.getDocument();
    await page.click('[data-role="graph-paste"]');
    assert.match(page.status(), /not a copy from spdx3tohtml/);
    assert.equal(page.mounted.getDocument(), before);
    assert.equal(find0(page).disabled, true);
  });

  it('refuses a copy that holds a number it cannot store exactly, names the number, and changes nothing', async () => {
    const copy = JSON.stringify({ [CLIPBOARD_KEY]: { version: 1 }, '@graph': [{ type: 'software_Package', spdxId: 'urn:x', name: 'x', software_packageVersion: 'NUMBER' }] }).replace('"NUMBER"', '12345678901234567890');
    const page = open('edit', 'graph', { read: copy });
    const before = page.mounted.getDocument();
    await page.click('[data-role="graph-paste"]');
    assert.equal(page.status(), 'The copy contains the number 12345678901234567890, which cannot be stored exactly. Nothing was pasted.');
    assert.equal(page.mounted.getDocument(), before);
    assert.equal(find0(page).disabled, true);
  });

  it('checks the format of a paste before its numbers, and only the numbers of what it pastes', async () => {
    const page = open('edit', 'graph');
    const paste = async (text: string): Promise<string> => {
      page.board.read = text.replace('"NUMBER"', '12345678901234567890');
      await page.click('[data-role="graph-paste"]');
      return page.status();
    };
    const lib = { type: 'software_Package', spdxId: 'urn:lib', name: 'library' };
    assert.equal(await paste(JSON.stringify({ '@graph': [{ ...lib, x_n: 'NUMBER' }] })), 'The text is not a copy from spdx3tohtml. Nothing was pasted.');
    assert.equal(await paste(clip([lib, { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'other', x_n: 'NUMBER' }])), 'Pasted 1 elements and 0 relationships with new identifiers. 1 items were left out: read-only elements, SpdxDocument elements, or objects that need an element that this document does not contain.');
  });

  // The page before 0.14.0 keeps the half.
  it('says after a paste that a half of a character was replaced', async () => {
    const page = open('edit', 'graph', { read: clip([{ type: 'software_Package', spdxId: 'urn:half', name: 'half \ud800' }]) });
    await page.click('[data-role="graph-paste"]');
    assert.match(page.status(), /lone surrogates.*: 1$/);
  });

  it('pastes a vulnerability, and never an assessment', async () => {
    const page = open('edit', 'graph', { read: clip([{ type: 'security_VexFixedVulnAssessmentRelationship', spdxId: 'urn:r9', from: 'urn:vuln', relationshipType: 'fixedIn', to: ['urn:fw'] }]) });
    const before = page.mounted.getDocument();
    await page.click('[data-role="graph-paste"]');
    assert.match(page.status(), /read-only assessments of the Security profile/);
    assert.equal(page.mounted.getDocument(), before);
    const other = open('edit', 'graph', { read: clip(fragmentOf(SAMPLE)['@graph'].filter((obj) => obj['type'] === 'security_Vulnerability')) });
    await other.click('[data-role="graph-paste"]');
    assert.equal(graphOf(other.mounted.getDocument()).at(-1)?.['name'], 'CVE-1');
  });

  it('takes a paste event in Edit, and in View shows the notice and changes nothing', async () => {
    const from = open('edit', 'graph');
    from.pick('urn:lib');
    await from.click('[data-role="graph-copy"]');
    const text = from.board.written[0] ?? '';
    const view = open('view', 'graph');
    const before = view.mounted.getDocument();
    view.fire(view.document, 'paste', { clipboardData: { getData: () => text } });
    assert.equal(view.mounted.getDocument(), before);
    const page = open('edit', 'graph');
    const count = graphOf(page.mounted.getDocument()).length;
    page.fire(page.document, 'paste', { clipboardData: { getData: () => text } });
    assert.equal(graphOf(page.mounted.getDocument()).length, count + 1);
  });

  it('keeps a reference that the target defines and drops one that it lacks, counting the drop', async () => {
    const from = open('edit', 'graph');
    from.pick('urn:fw');
    await from.click('[data-role="graph-copy"]');
    const text = from.board.written[0] ?? '';
    const withAnn = open('edit', 'graph', { read: text });
    await withAnn.click('[data-role="graph-paste"]');
    assert.equal(graphOf(withAnn.mounted.getDocument()).find((obj) => obj['name'] === 'firmware' && obj['spdxId'] !== 'urn:fw')?.['suppliedBy'], 'urn:ann');
    const without = open('edit', 'graph', { read: text, source: parseDocumentSource() });
    await without.click('[data-role="graph-paste"]');
    assert.match(without.status(), /1 references to elements that this document does not contain were removed/);
  });

  it('cuts the targets of a copied relationship to the chosen elements, and holds the context and the blank nodes in use', async () => {
    const page = open('view', 'graph', { source: TWO_EDGES });
    page.pick('urn:fw', 'urn:lib', 'urn:doc');
    await page.click('[data-role="graph-copy"]');
    const parsed = fragmentOf(page.board.written[0] ?? '');
    assert.equal(parsed['@context'], 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld');
    assert.deepEqual(parsed['@graph'].map((obj) => obj['spdxId'] ?? obj['@id']), ['_:ci', 'urn:fw', 'urn:lib', 'urn:r1', 'urn:r2', '_:note']);
    assert.deepEqual(parsed['@graph'].find((obj) => obj['spdxId'] === 'urn:r2')?.['to'], ['urn:lib']);
    assert.equal(page.status(), 'Copied 2 elements and 2 relationships. 1 elements that cannot be pasted were left out.');
  });

  it('copies nothing when only elements that cannot be pasted are picked, and copies one as a whole element', async () => {
    const page = open('view', 'graph');
    page.pick('urn:doc');
    await page.click('[data-role="graph-copy"]');
    assert.deepEqual(page.board.written, []);
    assert.match(page.status(), /Select elements to copy first/);
    page.choose('urn:doc');
    await page.click('[data-role="copy-element"]');
    assert.deepEqual(fragmentOf(page.board.written[0] ?? '')['@graph'].map((obj) => obj['spdxId'] ?? obj['@id']), ['_:ci', 'urn:doc']);
  });

  const copiedTwoEdges = async (): Promise<string> => {
    const from = open('edit', 'graph', { source: TWO_EDGES });
    from.pick('urn:fw', 'urn:lib', 'urn:ann');
    await from.click('[data-role="graph-copy"]');
    return from.board.written[0] ?? '';
  };

  it('pastes with identifiers new to the target, the references among the pasted objects rewritten, and listed in the SpdxDocument', async () => {
    const page = open('edit', 'graph', { source: parseDocumentSource(), read: await copiedTwoEdges() });
    await page.click('[data-role="graph-paste"]');
    assert.equal(page.status(), 'Pasted 3 elements and 2 relationships with new identifiers.');
    const graph = graphOf(page.mounted.getDocument());
    const added = graph.slice(3);
    const ids = added.map((obj) => String(obj['spdxId'] ?? obj['@id']));
    assert.equal(ids.length, 6);
    for (const id of ids) assert.match(id, new RegExp(`^(?:urn:spdx:spdx3tohtml:|_:spdx3tohtml-)${UUID}$`), id);
    const named = (name: string): Record<string, unknown> | undefined => added.find((obj) => obj['name'] === name);
    const [fw, lib, ann] = [named('firmware'), named('library'), named('Ann')];
    const edge = (type: string): Record<string, unknown> | undefined => added.find((obj) => obj['relationshipType'] === type);
    assert.equal(fw?.['suppliedBy'], ann?.['spdxId']);
    assert.deepEqual([edge('dependsOn')?.['from'], edge('dependsOn')?.['to']], [fw?.['spdxId'], [lib?.['spdxId']]]);
    assert.deepEqual([edge('contains')?.['from'], edge('contains')?.['to']], [fw?.['spdxId'], [lib?.['spdxId']]]);
    assert.deepEqual(JSON.parse(JSON.stringify(fw?.['verifiedUsing'])), [{ type: 'Hash', algorithm: 'sha256', hashValue: 'a'.repeat(64) }]);
    const note = added.find((obj) => obj['type'] === 'Annotation');
    assert.deepEqual([fw?.['extension'], note?.['subject']], [note?.['@id'], fw?.['spdxId']]);
    assert.equal(graph.filter((obj) => obj['type'] === 'CreationInfo').length, 1);
    assert.deepEqual(graph[1]?.['element'], ['urn:tpkg', ...added.filter((obj) => obj['spdxId'] !== undefined).map((obj) => obj['spdxId'])]);
    assert.deepEqual(graph[1]?.['rootElement'], ['urn:tpkg']);
  });

  it('pastes the same copy twice without a clash of identifiers', async () => {
    const page = open('edit', 'graph', { source: parseDocumentSource(), read: await copiedTwoEdges() });
    await page.click('[data-role="graph-paste"]');
    await page.click('[data-role="graph-paste"]');
    const all = graphOf(page.mounted.getDocument()).map((obj) => obj['spdxId'] ?? obj['@id']);
    assert.equal(all.length, 3 + 2 * 6);
    assert.equal(new Set(all).size, all.length);
  });

  it('renames a pasted blank node only where a property refers to it, and gives a nested element an identifier and the CreationInfo of the target', async () => {
    const page = open('edit', 'graph', { source: parseDocumentSource(), read: clip([
      { type: 'CreationInfo', '@id': '_:ci', specVersion: '3.0.1', created: '2026-01-01T00:00:00Z', createdBy: ['urn:ann'] },
      { type: 'software_Package', spdxId: 'urn:p', name: '_:b1', comment: '_:b1', externalIdentifier: ['_:b1'] },
      { type: 'ExternalIdentifier', '@id': '_:b1', externalIdentifierType: 'cpe23', identifier: 'cpe:x' },
      { type: 'Relationship', spdxId: 'urn:rx', creationInfo: '_:ci', relationshipType: 'contains', to: ['urn:in'], from: { type: 'software_Package', spdxId: 'urn:in', name: 'in', creationInfo: '_:ci' } },
    ]) });
    await page.click('[data-role="graph-paste"]');
    const graph = graphOf(page.mounted.getDocument());
    const pkg = graph.find((obj) => obj['comment'] !== undefined);
    const ident = graph.find((obj) => obj['type'] === 'ExternalIdentifier');
    assert.deepEqual([pkg?.['name'], pkg?.['comment'], pkg?.['externalIdentifier']], ['_:b1', '_:b1', [ident?.['@id']]]);
    assert.notEqual(ident?.['@id'], '_:b1');
    const edge = graph.find((obj) => obj['type'] === 'Relationship');
    const inner = edge?.['from'] as Record<string, unknown>;
    assert.deepEqual([inner['creationInfo'], inner['spdxId']], ['_:target', (edge?.['to'] as string[])[0]]);
    assert.match(String(inner['spdxId']), /^urn:spdx:spdx3tohtml:/);
  });

  it('refuses text of another form, a copy with nothing to paste, and a relationship alone, and leaves out a document and a relationship that loses its source', async () => {
    const page = open('edit', 'graph', { source: parseDocumentSource() });
    const before = page.mounted.getDocument();
    const paste = async (text: string): Promise<string> => {
      page.board.read = text;
      await page.click('[data-role="graph-paste"]');
      return page.status();
    };
    for (const text of [
      '[1]',
      '{"a":1}',
      JSON.stringify({ '@graph': [] }),
      JSON.stringify({ '@graph': {}, [CLIPBOARD_KEY]: { version: 1 } }),
      JSON.stringify({ '@graph': [1], [CLIPBOARD_KEY]: { version: 1 } }),
      JSON.stringify({ '@graph': [], [CLIPBOARD_KEY]: { version: 2 } }),
    ]) {
      assert.match(await paste(text), /not a copy from spdx3tohtml/, text);
    }
    const r1 = { type: 'Relationship', spdxId: 'urn:r1', from: 'urn:fw', relationshipType: 'dependsOn', to: ['urn:lib'] };
    const lib = { type: 'software_Package', spdxId: 'urn:lib', name: 'library' };
    for (const graph of [[], [r1]]) assert.match(await paste(clip(graph)), /contains no element that can be pasted into this document/);
    assert.equal(page.mounted.getDocument(), before);
    assert.equal(await paste(clip([r1, lib, { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'other' }])), 'Pasted 1 elements and 0 relationships with new identifiers. 2 items were left out: read-only elements, SpdxDocument elements, or objects that need an element that this document does not contain.');
    assert.equal(graphOf(page.mounted.getDocument()).filter((obj) => obj['type'] === 'SpdxDocument').length, 1);
  });

  it('drops a reference that the target lacks and the CreationInfo where the target has none', async () => {
    const from = open('edit', 'graph');
    from.pick('urn:fw');
    await from.click('[data-role="graph-copy"]');
    const page = open('edit', 'graph', { read: from.board.written[0] ?? '', source: JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': [{ type: 'SpdxDocument', spdxId: 'urn:bare', name: 'bare' }] }) });
    await page.click('[data-role="graph-paste"]');
    const fw = graphOf(page.mounted.getDocument()).find((obj) => obj['name'] === 'firmware');
    assert.ok(fw);
    assert.deepEqual([Object.hasOwn(fw, 'suppliedBy'), Object.hasOwn(fw, 'creationInfo')], [false, false]);
  });

  it('leaves out each element that loses a reference it requires, keeps one that loses only optional ones, and pastes a valid document', async () => {
    const sample = open('view', 'graph', { source: fixture('yocto-like-sample.spdx.json') });
    const graph = graphOf(sample.mounted.getDocument());
    const first = ([type, key]: readonly [string, string]): string => String(elementId(graph.find((obj) => obj['type'] === type && obj[key] !== undefined) ?? {}));
    sample.pick(...([
      ['Annotation', 'subject'],
      ['software_Snippet', 'software_snippetFromFile'],
      ['expandedlicensing_OrLaterOperator', 'expandedlicensing_subjectLicense'],
      ['expandedlicensing_WithAdditionOperator', 'expandedlicensing_subjectAddition'],
      ['expandedlicensing_ConjunctiveLicenseSet', 'expandedlicensing_member'],
      ['expandedlicensing_DisjunctiveLicenseSet', 'expandedlicensing_member'],
      ['ai_AIPackage', 'suppliedBy'],
      ['dataset_DatasetPackage', 'originatedBy'],
      ['Person', 'name'],
      ['software_Package', 'suppliedBy'],
    ] as const).map(first));
    await sample.click('[data-role="graph-copy"]');
    assert.equal(sample.status(), 'Copied 10 elements and 1 relationships.');
    const page = open('edit', 'graph', { source: fixture('small-package.spdx.json'), read: sample.board.written[0] ?? '' });
    await page.click('[data-role="graph-paste"]');
    assert.equal(page.status(), 'Pasted 2 elements and 0 relationships with new identifiers. 2 references to elements that this document does not contain were removed. 9 items were left out: read-only elements, SpdxDocument elements, or objects that need an element that this document does not contain.');
    const saved = parseDocument(indented(page.mounted.getDocument()));
    assert.deepEqual([...validateDocument(saved), ...checkModelConformance(saved)], []);
  });
});

function find0(page: ReturnType<typeof open>): HTMLButtonElement {
  return page.find<HTMLButtonElement>('[data-role="undo"]');
}

function parseDocumentSource(): string {
  return JSON.stringify({
    '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
    '@graph': [
      { type: 'CreationInfo', '@id': '_:target', specVersion: '3.0.1', created: '2026-06-01T00:00:00Z', createdBy: ['urn:bob'] },
      { type: 'SpdxDocument', spdxId: 'urn:tdoc', creationInfo: '_:target', name: 'target', rootElement: ['urn:tpkg'], element: ['urn:tpkg'] },
      { type: 'software_Package', spdxId: 'urn:tpkg', creationInfo: '_:target', name: 'target package' },
    ],
  });
}

const TWO_EDGES = JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': [
  ...fragmentOf(SAMPLE)['@graph'].map((obj) => (obj['spdxId'] === 'urn:fw' ? { ...obj, extension: '_:note' } : obj)),
  { type: 'Relationship', spdxId: 'urn:r2', creationInfo: '_:ci', from: 'urn:fw', relationshipType: 'contains', to: ['urn:lib', 'urn:vuln'] },
  { type: 'Annotation', '@id': '_:note', annotationType: 'other', subject: 'urn:fw' },
] });

function clip(graph: Record<string, unknown>[]): string {
  return JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', [CLIPBOARD_KEY]: { version: 1 }, '@graph': graph });
}

describe('copyClip', () => {
  class Item {
    parts: Record<string, Blob>;
    constructor(parts: Record<string, Blob>) {
      this.parts = parts;
    }
  }
  const owner = { defaultView: { ClipboardItem: Item } } as unknown as Document;
  const block = { text: 'a\tb', html: '<table></table>', count: 2 };

  function board(write: ClipboardApi['write']) {
    const texts: string[] = [];
    const items: ClipboardItems[] = [];
    const api: ClipboardApi = {
      write: async (data) => {
        items.push(data);
        await write?.(data);
      },
      writeText: async (value) => void texts.push(value),
      readText: async () => '',
    };
    return { api, texts, items };
  }

  it('writes one cell as text alone and never calls write', async () => {
    const { api, texts, items } = board(async () => {});
    assert.equal(await copyClip(owner, { text: 'a', count: 1 }, api), true);
    assert.deepEqual(items, []);
    assert.deepEqual(texts, ['a']);
  });

  it('writes a cell range as one item that holds the text and the HTML', async () => {
    const { api, texts, items } = board(async () => {});
    assert.equal(await copyClip(owner, block, api), true);
    assert.equal(items.length, 1);
    assert.equal(items[0]?.length, 1);
    const parts = (items[0]?.[0] as unknown as Item).parts;
    assert.equal(await parts['text/plain']?.text(), 'a\tb');
    assert.equal(await parts['text/html']?.text(), '<table></table>');
    assert.deepEqual(texts, []);
  });

  it('falls back to the text alone when the browser refuses the item', async () => {
    const { api, texts } = board(async () => {
      throw new Error('refused');
    });
    assert.equal(await copyClip(owner, block, api), true);
    assert.deepEqual(texts, ['a\tb']);
  });

  it('writes the text alone when the browser has no ClipboardItem', async () => {
    const { api, texts, items } = board(async () => {});
    assert.equal(await copyClip({ defaultView: {} } as unknown as Document, block, api), true);
    assert.deepEqual(items, []);
    assert.deepEqual(texts, ['a\tb']);
  });
});
