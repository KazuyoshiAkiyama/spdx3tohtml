import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseDocument, serializeDocument } from '../src/model/document.ts';
import type { ConnectHooks, GraphSelect } from '../src/app/graph-binding.ts';
import { mount, type MountOptions } from '../src/app/mount.ts';
import { noticesJson } from './fixture.ts';

const SOURCE = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'CreationInfo', '@id': '_:info', created: '2026-01-01T00:00:00Z', createdBy: ['urn:ann'], specVersion: '3.0.1' },
    { type: 'Person', spdxId: 'urn:ann', creationInfo: '_:info', name: 'Ann' },
    { type: 'SpdxDocument', spdxId: 'urn:doc', creationInfo: '_:info', name: 'sample', rootElement: ['urn:p'] },
    { type: 'software_Package', spdxId: 'urn:p', creationInfo: '_:info', name: 'pkg', software_packageVersion: '1.0' },
    { type: 'software_Package', spdxId: 'urn:q', creationInfo: '_:info', name: 'other', software_packageVersion: '2.0' },
  ],
});

const EDIT_ONLY = [
  'button[data-role="mode-view"]',
  'button[data-role="mode-edit"]',
  '[data-role="modes"]',
  '[data-role="history"]',
  'button[data-role="undo"]',
  'button[data-role="redo"]',
  '[data-role="unsaved"]',
  '.edit-only',
  'button[data-role="open-relationship"]',
  'input[data-role="box-select"]',
  'button[data-role="bulk"]',
  '[data-role="bulk-status"]',
  'button[data-role="menu-open-element"]',
  'button[data-role="menu-open-relationship"]',
  '[data-role="palette"]',
  'button[data-role="open-element"]',
  '[data-role="palette-type"]',
  '[data-role="view-notice"]',
  'button[data-role="notice-edit"]',
];

interface Opened {
  root: HTMLElement;
  view: Window & typeof globalThis;
  mounted: ReturnType<typeof mount>;
  source: ReturnType<typeof parseDocument>;
  hooks: () => ConnectHooks | undefined;
  connectSources: (number | null)[];
  select: GraphSelect;
  picks: string[];
  find<T extends Element = HTMLElement>(selector: string): T;
  click(selector: string): void;
  key(name: string, modifiers?: { ctrlKey?: boolean; metaKey?: boolean }): Event;
  row(name: string): HTMLElement;
  settle(): Promise<void>;
}

function open(options: { edit: boolean; mode?: MountOptions['mode']; page?: MountOptions['page'] }): Opened {
  const document = globalThis.document;
  const view = document.defaultView as Window & typeof globalThis;
  document.documentElement.lang = 'en';
  document.body.replaceChildren();
  const root = document.createElement('div');
  document.body.append(root);
  const source = parseDocument(SOURCE);
  const picks: string[] = [];
  const connectSources: (number | null)[] = [];
  let hooks: ConnectHooks | undefined;
  let select: GraphSelect = () => {
    throw new Error('The graph is not attached');
  };
  const mounted = mount({
    root,
    document: source,
    parts: { title: 'spdx3tohtml', css: '', js: '', notices: noticesJson(), ...(options.edit ? {} : { edit: false }) },
    ...(options.mode ? { mode: options.mode } : {}),
    ...(options.page ? { page: options.page } : {}),
    searchDelay: 0,
    confirm: () => true,
    host: {
      location: { protocol: 'file:', pathname: '/work/report.html', reload() {} },
      open() {},
      pick: async () => ({ name: 'report.html', write: async (content: string) => void picks.push(content) }),
    },
    attachGraph: (_container, _elements, _layout, onSelect, _box, _wheel, connect) => {
      select = onSelect;
      hooks = connect;
      return { update() {}, show() {}, setBoxSelect() {}, setConnect: (from) => void connectSources.push(from), destroy() {} };
    },
  });
  const find = <T extends Element = HTMLElement>(selector: string): T => {
    const found = root.querySelector<T>(selector);
    assert.ok(found, selector);
    return found;
  };
  const saved = find<HTMLDialogElement>('dialog[data-role="saved-dialog"]');
  saved.showModal = () => saved.setAttribute('open', '');
  saved.close = () => saved.removeAttribute('open');
  return {
    root,
    view,
    mounted,
    source,
    hooks: () => hooks,
    connectSources,
    select: (...args) => select(...args),
    picks,
    find,
    click: (selector) => void find(selector).dispatchEvent(new view.Event('click', { bubbles: true, cancelable: true })),
    key(name, modifiers = {}) {
      const event = new view.Event('keydown', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'key', { value: name });
      Object.defineProperty(event, 'ctrlKey', { value: modifiers.ctrlKey === true });
      Object.defineProperty(event, 'metaKey', { value: modifiers.metaKey === true });
      Object.defineProperty(event, 'shiftKey', { value: false });
      document.dispatchEvent(event);
      return event;
    },
    row(name) {
      const found = [...root.querySelectorAll<HTMLElement>('tbody tr')].find((item) => item.querySelector('td[data-column="name"]')?.textContent === name);
      assert.ok(found, name);
      return found;
    },
    settle: async () => {
      for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
    },
  };
}

function choose(page: Opened, name: string): void {
  page.row(name).dispatchEvent(new page.view.Event('click', { bubbles: true }));
}

function embedded(html: string | undefined): string {
  const found = /<script [^>]*id="spdx-data"[^>]*>([\s\S]*?)<\/script>/.exec(html ?? '');
  assert.ok(found?.[1]);
  return found[1];
}

describe('a view-only page', () => {
  it('has no control that leads into Edit', () => {
    const page = open({ edit: false });
    for (const selector of EDIT_ONLY) assert.equal(page.root.querySelector(selector), null, selector);
    assert.equal(page.find('.shell').dataset['mode'], 'view');
    for (const group of page.root.querySelectorAll('.menu-group')) assert.notEqual(group.querySelector('button'), null, group.getAttribute('data-group') ?? '');
    assert.notEqual(page.root.querySelector('[data-role="menu-save-json"]'), null);
  });

  it('has no control that leads into Edit in the graph either', () => {
    const page = open({ edit: false, page: 'graph' });
    for (const selector of EDIT_ONLY) assert.equal(page.root.querySelector(selector), null, selector);
    page.select(3, 'node');
    assert.equal(page.root.querySelector('.popup-host button[data-role="popup-edit"]'), null);
    assert.notEqual(page.root.querySelector('.popup-host button[data-role="drill-down"]'), null);
  });

  it('stays view-only whatever mode the page is asked to open in', () => {
    const page = open({ edit: false, mode: 'edit' });
    assert.equal(page.root.querySelector('button[data-role="mode-edit"]'), null);
    assert.equal(page.find('.shell').dataset['mode'], 'view');
    assert.equal(page.root.querySelector('[data-role="palette"]'), null);
  });

  it('builds no dialog that edits, and keeps the dialog of Save as', () => {
    const page = open({ edit: false });
    assert.deepEqual([...page.root.querySelectorAll('dialog')].map((dialog) => dialog.getAttribute('data-role')), ['saved-dialog', 'license-dialog']);
    assert.equal(open({ edit: true }).root.querySelectorAll('dialog').length > 1, true);
  });

  it('shows no copy that speaks of Edit, Undo or the palette, in either language', () => {
    const page = open({ edit: false, page: 'graph' });
    choose(page, 'pkg');
    for (const language of ['en', 'ja'] as const) {
      page.click(`button[data-lang="${language}"]`);
      const copy = page.root.cloneNode(true) as HTMLElement;
      copy.querySelector('dialog[data-role="license-dialog"]')?.remove();
      const shown = copy.innerHTML;
      assert.doesNotMatch(shown, language === 'en' ? /\b(edit|edits|editing|undo|redo|palette)\b/i : /編集|元に戻す|やり直|部品/, language);
      assert.doesNotMatch(shown, /Ctrl\+Z|Delete object|switch to edit/i, language);
    }
  });

  it('leaves the document as it was read after every attempt to change it', () => {
    const page = open({ edit: false });
    choose(page, 'pkg');
    const version = page.row('pkg').querySelector('td[data-column="version"]');
    assert.ok(version);
    version.dispatchEvent(new page.view.Event('dblclick', { bubbles: true }));

    const pressed = [
      page.key('Delete'),
      page.key('Backspace'),
      page.key('z', { ctrlKey: true }),
      page.key('y', { ctrlKey: true }),
      page.key('z', { metaKey: true }),
    ];
    assert.deepEqual(pressed.map((event) => event.defaultPrevented), [false, false, false, false, false]);

    const field = page.find<HTMLTextAreaElement>('#inspector textarea[data-key="software_packageVersion"]');
    field.value = '9.9';
    field.dispatchEvent(new page.view.Event('change', { bubbles: true }));
    field.dispatchEvent(new page.view.Event('beforeinput', { bubbles: true, cancelable: true }));

    assert.equal(page.mounted.getDocument(), page.source);
    assert.equal(page.root.querySelector('.cell-editing'), null);
    assert.equal(page.root.querySelector('[data-role="view-notice"]'), null);
    assert.equal(page.root.querySelectorAll('dialog[open]').length, 0);
    assert.equal(page.row('pkg').querySelector('td[data-column="version"]')?.textContent, '1.0');
  });

  it('shows the properties of the selection without a way to remove or add one', () => {
    const page = open({ edit: false });
    choose(page, 'pkg');
    const inspector = page.find('#inspector');
    assert.notEqual(inspector.querySelector('textarea[data-key="software_packageVersion"]'), null);
    assert.equal(inspector.querySelector('button[data-key]'), null);
    assert.equal(inspector.querySelector('button[data-role="delete-object"]'), null);
    assert.equal(inspector.querySelector('[data-role="add-property"], form'), null);
    assert.equal(inspector.dataset['editable'], 'false');
  });

  it('makes no relationship from a drag between two nodes, and offers no connect handle', async () => {
    const page = open({ edit: false, page: 'graph' });
    page.select(3, 'node');
    assert.equal(page.connectSources.every((source) => source === null), true);
    page.hooks()?.complete(3, 4, { x: 1, y: 1 });
    await page.settle();
    assert.equal(page.mounted.getDocument(), page.source);
    assert.equal(page.root.querySelector('.chooser-host')?.firstElementChild ?? null, null);
  });

  it('creates nothing from a type dropped on the graph', () => {
    const page = open({ edit: false, page: 'graph' });
    const drop = new page.view.Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { getData: () => 'software_Package' } });
    page.find('.graph-stage').dispatchEvent(drop);
    assert.equal(page.mounted.getDocument(), page.source);
  });

  it('keeps the views of View: tabs, graph, search, language and the inspector', () => {
    const page = open({ edit: false });
    page.click('button[data-role="tab"][data-tab="files"]');
    assert.equal(page.find('button[data-role="tab"][aria-selected="true"]').dataset['tab'], 'files');
    page.click('button[data-role="tab"][data-tab="packages"]');
    const search = page.find<HTMLInputElement>('input[data-role="search"]');
    search.value = 'other';
    search.dispatchEvent(new page.view.Event('input'));
    assert.deepEqual([...page.root.querySelectorAll('tbody tr')].map((item) => item.querySelector('td[data-column="name"]')?.textContent), ['other']);
    choose(page, 'other');
    assert.match(page.find('#inspector').textContent ?? '', /urn:q/);
    page.click('button[data-lang="ja"]');
    assert.equal(page.root.ownerDocument.documentElement.lang, 'ja');
    page.click('button[data-role="page-graph"]');
    assert.equal(page.find('#graph-pane').hidden, false);
    assert.equal(page.find('#table-wrap').hidden, true);
  });

  it('writes a view-only page from Save as, with the document as it was read', async () => {
    const page = open({ edit: false });
    page.click('header button[data-role="save-as"]');
    await page.settle();
    assert.equal(page.picks.length, 1);
    assert.equal(JSON.stringify(JSON.parse(embedded(page.picks[0]))), JSON.stringify(JSON.parse(SOURCE)));
    assert.match(page.picks[0] ?? '', /<div id="app" data-edit="off"><\/div>/);
  });

  it('marks the HTML that Save HTML writes as view-only and leaves the stamp off', async () => {
    const page = open({ edit: false });
    const blobs: Blob[] = [];
    const create = URL.createObjectURL;
    URL.createObjectURL = (blob: Blob): string => {
      blobs.push(blob);
      return 'blob:test';
    };
    const proto: { click(this: HTMLAnchorElement): void } = Object.getPrototypeOf(globalThis.document.createElement('a'));
    const click = proto.click;
    proto.click = () => {};
    try {
      page.click('header button[data-role="save-json"]');
      page.click('header button[data-role="save-html"]');
    } finally {
      URL.createObjectURL = create;
      proto.click = click;
    }
    const [json, html] = await Promise.all(blobs.map((blob) => blob.text()));
    assert.equal(json, serializeDocument(page.source));
    assert.equal(JSON.stringify(JSON.parse(json ?? '')), JSON.stringify(JSON.parse(SOURCE)));
    assert.match(html ?? '', /<div id="app" data-edit="off"><\/div>/);
    assert.equal(page.find('[data-role="save-notice"]').hidden, true);
  });

  it('writes a page that is not view-only from a default page', async () => {
    const page = open({ edit: true });
    page.click('header button[data-role="save-as"]');
    await page.settle();
    assert.doesNotMatch(page.picks[0] ?? '', /data-edit="off"/);
  });
});

describe('a default page', () => {
  it('still has the way into Edit, and edits', () => {
    const page = open({ edit: true });
    for (const selector of ['button[data-role="mode-edit"]', 'button[data-role="mode-view"]', 'button[data-role="undo"]', 'button[data-role="redo"]', '[data-role="unsaved"]', '[data-role="palette"]', 'button[data-role="open-element"]', 'button[data-role="menu-open-element"]', 'button[data-role="notice-edit"]']) {
      assert.notEqual(page.root.querySelector(selector), null, selector);
    }
    page.click('button[data-role="mode-edit"]');
    choose(page, 'pkg');
    const field = page.find<HTMLTextAreaElement>('#inspector textarea[data-key="software_packageVersion"]');
    field.value = '3.0';
    field.dispatchEvent(new page.view.Event('change', { bubbles: true }));
    assert.notEqual(page.mounted.getDocument(), page.source);
    assert.equal(page.find('[data-role="unsaved"]').hidden, false);
  });

  it('offers Edit after a Delete in View', () => {
    const page = open({ edit: true });
    choose(page, 'pkg');
    page.key('Delete');
    assert.equal(page.find('[data-role="view-notice"]').hidden, false);
  });
});
