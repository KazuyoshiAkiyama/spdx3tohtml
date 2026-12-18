import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { elementId, graphOf, parseDocument } from '../src/model/document.ts';
import { mount, type MountOptions } from '../src/app/mount.ts';
import { copyClip, type ClipboardApi } from '../src/app/clipboard.ts';
import { CLIPBOARD_KEY } from '../src/model/fragment.ts';
import type { GraphElements } from '../src/model/presentation.ts';
import type { GraphSelect } from '../src/app/graph-binding.ts';
import { resolveLayout } from '../src/config/columns.ts';
import { noticesJson } from './fixture.ts';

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
  document.documentElement.lang = 'en';
  document.body.replaceChildren();
  const root = document.createElement('div');
  document.body.append(root);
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
    parts: { title: 'spdx3tohtml', css: '', js: '', notices: noticesJson() },
    page,
    mode,
    searchDelay: 0,
    clipboard,
    ...(options.layout ? { layout: options.layout } : {}),
    confirm: () => true,
    attachGraph: (_container, elements, _layout, select, box) => {
      seen.push(elements);
      apply = box;
      choose = select;
      return { update: (next) => void seen.push(next), show() {}, setBoxSelect() {}, destroy() {} };
    },
  } satisfies MountOptions);
  for (const dialog of root.querySelectorAll('dialog')) {
    dialog.showModal = () => dialog.setAttribute('open', '');
    dialog.close = () => {
      dialog.removeAttribute('open');
      dialog.dispatchEvent(new view.Event('close'));
    };
    Object.defineProperty(dialog, 'open', { get: () => dialog.hasAttribute('open') });
  }
  const find = <T extends Element = HTMLElement>(selector: string): T => {
    const found = root.querySelector<T>(selector);
    assert.ok(found, selector);
    return found;
  };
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
    const found = [...root.querySelectorAll<HTMLElement>('tbody tr')].find((item) => item.querySelector('td[data-column="name"]')?.textContent === name);
    assert.ok(found, name);
    return found;
  };
  const items = (): string[] => [...root.querySelectorAll<HTMLElement>('[data-role="row-menu"] button')].map((item) => item.dataset['role'] ?? '');
  const status = (): string => find('[data-role="clip-status"]').textContent ?? '';
  return { document, view, root, mounted, board, find, fire, click, settle, at, names, rowOf, items, status, pick: (...ids: string[]) => apply(ids.map(at)), choose: (id: string) => choose(at(id), 'node') };
}

const fragmentOf = (text: string): { '@graph': Record<string, unknown>[] } => JSON.parse(text);

describe('copy buttons of the inspector', () => {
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
        ...page.root.querySelectorAll<HTMLElement>('#inspector [data-role="copy-property"], #inspector [data-role="copy-element"], #inspector .property button[data-key]'),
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
      assert.equal(page.find('[data-role="copy-element"]').title, 'Copy this element as JSON-LD that Paste takes in the graph of another page');
      assert.equal(page.find('[data-role="graph-copy"]').title, 'Copy the selected elements, the relationships among them, and their blank nodes');
    });
  }
});

describe('cell menu', () => {
  const cellOf = (page: ReturnType<typeof open>, name: string, column: string): Element => page.rowOf(name).querySelector(`td[data-column="${column}"]`) as Element;
  const version = (page: ReturnType<typeof open>): unknown => graphOf(page.mounted.getDocument())[page.at('urn:fw')]?.['software_packageVersion'];

  it('offers Copy cell on a right click, and Paste only in Edit and on an editable cell', async () => {
    const view = open('view', 'table');
    view.fire(cellOf(view, 'firmware', 'version'), 'contextmenu');
    assert.deepEqual(view.items(), ['menu-package-graph', 'menu-scope', 'menu-details', 'menu-copy-cell']);
    await view.click('[data-role="menu-copy-cell"]');
    assert.deepEqual(view.board.written, ['1.0']);
    assert.equal(view.status(), 'Cell copied.');
    const edit = open('edit', 'table');
    edit.fire(cellOf(edit, 'firmware', 'version'), 'contextmenu');
    assert.deepEqual(edit.items(), ['menu-package-graph', 'menu-scope', 'menu-details', 'menu-copy-cell', 'menu-paste-cell', ...ROW_ITEMS]);
    edit.fire(cellOf(edit, 'firmware', 'name'), 'contextmenu');
    assert.deepEqual(edit.items(), ['menu-package-graph', 'menu-scope', 'menu-details', 'menu-copy-cell', ...ROW_ITEMS]);
  });

  it('keeps the row menu as it was on the row and the button', () => {
    const page = open('edit', 'table');
    page.fire(page.rowOf('library'), 'contextmenu');
    assert.deepEqual(page.items(), ['menu-package-graph', 'menu-scope', 'menu-details', ...ROW_ITEMS]);
    page.fire(page.find('tbody tr button[data-role="row-menu-open"]'), 'click');
    assert.deepEqual(page.items(), ['menu-package-graph', 'menu-scope', 'menu-details', ...ROW_ITEMS]);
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

  it('puts a space for each line break of a paste as the cell editor does, and refuses a paste that changes nothing, with a message', async () => {
    const lines = open('edit', 'table', { read: '2.\n5\nx\n' });
    lines.fire(cellOf(lines, 'firmware', 'version'), 'contextmenu');
    await lines.click('[data-role="menu-paste-cell"]');
    assert.equal(version(lines), '2. 5 x');
    const same = open('edit', 'table', { read: '1.0' });
    same.fire(cellOf(same, 'firmware', 'version'), 'contextmenu');
    await same.click('[data-role="menu-paste-cell"]');
    assert.match(same.status(), /holds this value/);
    assert.equal(same.find<HTMLButtonElement>('[data-role="undo"]').disabled, true);
  });

  it('offers no Paste on a cell that the details panel edits, and no Copy on an empty cell', () => {
    const page = open('edit', 'table', { source: SAMPLE.replace('"name":"library"', '"name":"library","software_copyrightText":"(c) one\\n(c) two"') });
    page.fire(cellOf(page, 'library', 'copyright'), 'contextmenu');
    assert.deepEqual(page.items(), ['menu-package-graph', 'menu-scope', 'menu-details', 'menu-copy-cell', ...ROW_ITEMS]);
    page.fire(cellOf(page, 'library', 'version'), 'contextmenu');
    assert.deepEqual(page.items(), ['menu-package-graph', 'menu-scope', 'menu-details', 'menu-paste-cell', ...ROW_ITEMS]);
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
    const comment = page.find('tbody td[data-column="comment"]');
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

  it('opens the same menu on a touch hold of 500 ms and not when the finger moves', async () => {
    const page = open('edit', 'table');
    const cell = cellOf(page, 'firmware', 'version');
    const touch = { touches: [{ clientX: 10, clientY: 20 }] };
    page.fire(cell, 'touchstart', touch);
    page.fire(cell, 'touchmove');
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.deepEqual(page.items(), []);
    page.fire(cell, 'touchstart', touch);
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.ok(page.items().includes('menu-copy-cell') && page.items().includes('menu-paste-cell'));
  });
});

describe('long press', () => {
  const hold = async (page: ReturnType<typeof open>, target: Element): Promise<void> => {
    page.fire(target, 'touchstart', { touches: [{ clientX: 10, clientY: 20 }] });
    await new Promise((resolve) => setTimeout(resolve, 600));
    page.fire(target, 'touchend');
  };

  it('swallows the click that ends the press, and takes the next one', async () => {
    const page = open('edit', 'table');
    page.fire(page.rowOf('library'), 'click');
    const label = (): string => page.find('[data-role="side-label"]').textContent ?? '';
    const before = label();
    await hold(page, page.rowOf('firmware').querySelector('td[data-column="version"]') as Element);
    assert.ok(page.items().length > 0);
    page.fire(page.rowOf('firmware'), 'click');
    assert.equal(label(), before);
    assert.ok(page.items().length > 0);
    page.fire(page.rowOf('firmware'), 'click');
    assert.notEqual(label(), before);
  });

  it('opens the column menu on a heading', { todo: 'only contextmenu opens the column menu, and iOS Safari fires none on a long press, so Hide column and Select column cannot be reached by touch' }, async () => {
    const page = open('edit', 'table');
    await hold(page, page.find('thead button[data-column="name"]').closest('th') as Element);
    assert.ok(page.root.querySelector('[data-role="column-menu"]'), 'no column menu after a long press on a heading');
  });
});

describe('graph copy and paste', () => {
  it('copies the picked elements, the relationships among them, and says what it left out', async () => {
    const page = open('view', 'graph');
    page.pick('urn:fw', 'urn:lib', 'urn:vuln');
    await page.click('[data-role="graph-copy"]');
    const parsed = fragmentOf(page.board.written[0] ?? '');
    assert.deepEqual(parsed['@graph'].map((obj) => obj['spdxId'] ?? obj['@id']), ['_:ci', 'urn:fw', 'urn:lib', 'urn:r1']);
    assert.match(page.status(), /Copied 2 elements and 1 relationships\. 1 read-only elements were left out\./);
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
    assert.equal(page.find('[data-role="unsaved"]').hasAttribute('hidden'), false);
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

  it('never pastes a Security element', async () => {
    const from = open('view', 'graph');
    const secure = fromSecurity(from.mounted.getDocument());
    const page = open('edit', 'graph', { read: secure });
    const before = page.mounted.getDocument();
    await page.click('[data-role="graph-paste"]');
    assert.match(page.status(), /only elements of the Security profile/);
    assert.equal(page.mounted.getDocument(), before);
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
    assert.match(without.status(), /1 references to elements that the target lacks were removed/);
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

function fromSecurity(doc: ReturnType<typeof parseDocument>): string {
  return JSON.stringify({
    '@context': doc.root['@context'],
    '@graph': graphOf(doc).filter((obj) => obj['type'] === 'security_Vulnerability'),
    [CLIPBOARD_KEY]: { version: 1 },
  });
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

  it('writes a block as one item that holds the text and the HTML', async () => {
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
