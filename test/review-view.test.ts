import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { graphOf, parseDocument, type SpdxDocument } from '../src/model/document.ts';
import { mount, type Mounted, type MountOptions } from '../src/app/mount.ts';
import type { GraphElements } from '../src/model/presentation.ts';
import { noticesJson } from './fixture.ts';

type SelectNode = Parameters<NonNullable<MountOptions['attachGraph']>>[3];
type SelectBox = Parameters<NonNullable<MountOptions['attachGraph']>>[4];

interface Page {
  document: Document;
  root: HTMLElement;
  mounted: Mounted;
  seen: GraphElements[];
  shown: number[][];
  confirms: string[];
  selectNode: SelectNode;
  selectBox: SelectBox;
}

const INFO = { type: 'CreationInfo', '@id': '_:info', created: '2026-01-01T00:00:00Z', createdBy: ['urn:agent'], specVersion: '3.0.1' };

function documentOf(graph: unknown[]): SpdxDocument {
  return parseDocument(JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': graph }));
}

function open(source: SpdxDocument, extra: Partial<MountOptions> = {}): Page {
  const document = globalThis.document;
  document.documentElement.lang = 'en';
  document.body.replaceChildren();
  const root = document.createElement('div');
  root.id = 'app';
  document.body.append(root);
  const seen: GraphElements[] = [];
  const shown: number[][] = [];
  const confirms: string[] = [];
  let selectNode: SelectNode | undefined;
  let selectBox: SelectBox | undefined;
  const mounted = mount({
    root,
    document: source,
    parts: { title: 'spdx3tohtml', css: '', js: '', notices: noticesJson() },
    page: 'graph',
    searchDelay: 0,
    mode: 'edit',
    confirm: (message) => {
      confirms.push(message);
      return false;
    },
    attachGraph: (_container, elements, _layout, onSelect, onBox) => {
      selectNode = onSelect;
      selectBox = onBox;
      seen.push(elements);
      return {
        update(next) {
          seen.push(next);
        },
        show(indexes) {
          shown.push([...indexes]);
        },
        setBoxSelect() {},
        destroy() {},
      };
    },
    ...extra,
  });
  for (const dialog of root.querySelectorAll('dialog')) {
    dialog.showModal = () => dialog.setAttribute('open', '');
    dialog.close = () => {
      dialog.removeAttribute('open');
      dialog.dispatchEvent(event(document, 'close'));
    };
  }
  return {
    document,
    root,
    mounted,
    seen,
    shown,
    confirms,
    selectNode: (...args) => selectNode?.(...args),
    selectBox: (...args) => selectBox?.(...args),
  };
}

function event(document: Document, type: string, init?: EventInit): Event {
  const view = document.defaultView;
  if (!view) throw new Error('The document has no window');
  return new view.Event(type, init);
}

function keyEvent(document: Document, key: string): Event {
  const pressed = event(document, 'keydown', { bubbles: true, cancelable: true });
  Object.defineProperty(pressed, 'key', { value: key });
  return pressed;
}

function find<T extends Element>(root: ParentNode, selector: string): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`Missing ${selector}`);
  return found;
}

function click(page: Page, selector: string): void {
  find(page.root, selector).dispatchEvent(event(page.document, 'click', { bubbles: true }));
}

function pick(select: HTMLSelectElement, value: string): void {
  const option = [...select.options].find((item) => item.value === value);
  if (!option) throw new Error(`Missing option ${value}`);
  option.selected = true;
}

const GRID_TABS = ['packages', 'files', 'licenses', 'relationships', 'other'] as const;

function rowsOf(page: Page, tab: (typeof GRID_TABS)[number]): Element[] {
  click(page, `button[data-role="tab"][data-tab="${tab}"]`);
  return [...page.root.querySelectorAll('tbody tr')];
}

function rowCount(page: Page): number {
  return GRID_TABS.reduce((sum, tab) => sum + rowsOf(page, tab).length, 0);
}

function rowNamed(page: Page, name: string): Element {
  const named = (row: Element): boolean => row.querySelector('td[data-column="name"]')?.textContent === name;
  for (const matches of [named, (row: Element) => row.textContent?.includes(name) === true]) {
    for (const tab of GRID_TABS) {
      const row = rowsOf(page, tab).find(matches);
      if (row) return row;
    }
  }
  throw new Error(`Missing row ${name}`);
}

function counts(page: Page): string {
  return find(page.root, '[data-role="counts"]').textContent ?? '';
}

describe('box select and Relate', () => {
  it('relates the elements of the latest box and nothing else', () => {
    const page = open(documentOf([
      { type: 'software_Package', spdxId: 'urn:a', name: 'alpha' },
      { type: 'software_File', spdxId: 'urn:b', name: 'beta' },
      { type: 'software_File', spdxId: 'urn:c', name: 'gamma' },
      { type: 'software_File', spdxId: 'urn:d', name: 'delta' },
    ]));
    rowNamed(page, 'delta').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    page.selectBox([2, 1, 2]);
    assert.deepEqual(page.shown.at(-1), [1, 2]);
    click(page, 'button[data-role="bulk"]');
    const target = find<HTMLSelectElement>(page.root, 'select[data-role="bulk-target"]');
    assert.deepEqual([...target.options].map((option) => option.title), ['urn:a', 'urn:d']);
    const alpha = [...target.options].find((option) => option.title === 'urn:a');
    assert.ok(alpha);
    alpha.selected = true;
    click(page, 'button[data-role="bulk-apply"]');
    const added = graphOf(page.mounted.getDocument()).slice(4);
    assert.deepEqual(added.map((obj) => [obj['from'], obj['to'], obj['relationshipType']]), [
      ['urn:b', ['urn:a'], 'dependsOn'],
      ['urn:c', ['urn:a'], 'dependsOn'],
    ]);
    assert.match(find(page.root, '[data-role="bulk-status"]').textContent ?? '', /Created 2\. Skipped 0\./);
    rowNamed(page, 'delta').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    assert.equal(find(page.root, '[data-role="bulk-status"]').textContent, '');
  });
});

describe('graph pane failure', () => {
  it('keeps the table, inspector, and validation working when the graph cannot be drawn', () => {
    const source = documentOf([
      { type: 'software_Package', spdxId: 'urn:a', name: 'alpha' },
      { type: 'software_File', spdxId: 'urn:b', name: 'beta' },
    ]);
    let attempts = 0;
    const page = open(source, {
      attachGraph: () => {
        attempts += 1;
        throw new Error('Can not create second element with ID `e2-0-1`');
      },
    });
    assert.equal(rowCount(page), 2);
    assert.match(counts(page), /The graph cannot be drawn/);
    rowNamed(page, 'beta').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    assert.equal(find<HTMLTextAreaElement>(page.root, '#inspector textarea[data-key="name"]').value, 'beta');
    assert.equal(page.root.querySelector('#validation') !== null, true);
    assert.ok(attempts >= 2);
  });
});

describe('type filter', () => {
  it('returns to all types when the filtered type leaves the document', () => {
    const page = open(documentOf([
      { type: 'software_Package', spdxId: 'urn:a', name: 'alpha' },
      { type: 'software_File', spdxId: 'urn:b', name: 'beta' },
    ]));
    const filter = find<HTMLSelectElement>(page.root, 'select[data-role="type-filter"]');
    pick(filter, 'software_File');
    filter.dispatchEvent(event(page.document, 'change'));
    assert.equal(rowCount(page), 1);
    rowNamed(page, 'beta').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    const type = find<HTMLTextAreaElement>(page.root, '#inspector textarea[data-key="type"]');
    type.value = 'software_Snippet';
    type.dispatchEvent(event(page.document, 'change'));
    assert.equal(find<HTMLSelectElement>(page.root, 'select[data-role="type-filter"]').value, '');
    assert.equal(rowCount(page), 2);
    assert.equal(page.seen.at(-1)?.nodes.length, 2);
  });
});

describe('inspector editing', () => {
  const source = documentOf([
    INFO,
    { type: 'Person', spdxId: 'urn:agent', name: 'Ann', creationInfo: '_:info' },
    { type: 'software_Package', spdxId: 'urn:a', name: 'alpha', creationInfo: '_:info', software_copyrightText: 'line one\nline two', suppliedBy: 'urn:agent' },
    { type: 'Relationship', spdxId: 'urn:r', creationInfo: '_:info', from: 'urn:a', to: ['urn:agent'], relationshipType: 'other' },
  ]);

  it('edits a multi-line string in a textarea and keeps its line breaks', () => {
    const page = open(source);
    rowNamed(page, 'alpha').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    const area = find<HTMLTextAreaElement>(page.root, '#inspector [data-key="software_copyrightText"]');
    assert.equal(area.tagName, 'TEXTAREA');
    assert.equal(area.value, 'line one\nline two');
    assert.equal(page.root.querySelector('#inspector input[type="text"]') === null, true);
    area.value = 'line one\nline two\nline three';
    area.dispatchEvent(event(page.document, 'change'));
    assert.equal(graphOf(page.mounted.getDocument())[2]?.['software_copyrightText'], 'line one\nline two\nline three');
    const value = find<HTMLElement>(page.root, '#inspector form.add-property textarea');
    assert.equal(value.tagName, 'TEXTAREA');
  });

  it('refuses an empty identifier and a second property with an existing name', () => {
    const page = open(source);
    rowNamed(page, 'alpha').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    const id = find<HTMLTextAreaElement>(page.root, '#inspector textarea[data-key="spdxId"]');
    id.value = '  ';
    id.dispatchEvent(event(page.document, 'change'));
    assert.equal(graphOf(page.mounted.getDocument())[2]?.['spdxId'], 'urn:a');
    assert.equal(id.value, 'urn:a');
    const form = find<HTMLFormElement>(page.root, '#inspector form.add-property');
    const name = find<HTMLInputElement>(form, 'input');
    const value = find<HTMLTextAreaElement>(form, 'textarea');
    name.value = 'type';
    value.value = 'Relationship';
    form.dispatchEvent(event(page.document, 'submit', { cancelable: true }));
    assert.equal(graphOf(page.mounted.getDocument())[2]?.['type'], 'software_Package');
    assert.match(form.textContent ?? '', /already exists/);
    name.value = 'comment';
    value.value = 'first\nsecond';
    form.dispatchEvent(event(page.document, 'submit', { cancelable: true }));
    assert.equal(graphOf(page.mounted.getDocument())[2]?.['comment'], 'first\nsecond');
  });

  it('offers no delete button for type, spdxId or @id, and one for the other properties', () => {
    const page = open(source);
    rowNamed(page, 'alpha').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    assert.equal(page.root.querySelector('#inspector button[data-key="name"]') !== null, true);
    assert.equal(page.root.querySelector('#inspector button[data-key="suppliedBy"]') !== null, true);
    assert.equal(page.root.querySelector('#inspector button[data-key="type"]') === null, true);
    assert.equal(page.root.querySelector('#inspector button[data-key="spdxId"]') === null, true);
    rowNamed(page, 'CreationInfo').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    assert.equal(page.root.querySelector('#inspector button[data-key="created"]') !== null, true);
    assert.equal(page.root.querySelector('#inspector button[data-key="@id"]') === null, true);
    assert.equal(page.root.querySelector('#inspector button[data-key="type"]') === null, true);
  });

  it('stores the value of the add-property form as a string, and as parsed JSON only when the JSON box is checked', () => {
    const page = open(source);
    rowNamed(page, 'alpha').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    const submit = (key: string, text: string, asJson: boolean): void => {
      const form = find<HTMLFormElement>(page.root, '#inspector form.add-property');
      find<HTMLInputElement>(form, 'input').value = key;
      find<HTMLTextAreaElement>(form, 'textarea').value = text;
      find<HTMLInputElement>(form, 'input[type="checkbox"]').checked = asJson;
      form.dispatchEvent(event(page.document, 'submit', { cancelable: true }));
    };
    const stored = (key: string): unknown => graphOf(page.mounted.getDocument())[2]?.[key];
    submit('plainNumber', '123', false);
    assert.equal(stored('plainNumber'), '123');
    submit('plainObject', '{"a":1}', false);
    assert.equal(stored('plainObject'), '{"a":1}');
    submit('jsonNumber', '123', true);
    assert.equal(stored('jsonNumber'), 123);
    submit('jsonObject', '{"a":[1,true]}', true);
    assert.deepEqual(JSON.parse(JSON.stringify(stored('jsonObject'))), { a: [1, true] });
    submit('jsonBad', '{nope', true);
    assert.equal(stored('jsonBad'), undefined);
  });

  it('keeps text typed into a field when Escape closes the card', () => {
    const page = open(source, { mode: 'view' });
    page.selectNode(2, 'node');
    assert.equal(page.root.querySelector('[data-role="graph-popup"]') !== null, true);
    const area = find<HTMLTextAreaElement>(page.root, '#inspector textarea[data-key="name"]');
    area.value = 'half typed';
    page.document.dispatchEvent(keyEvent(page.document, 'Escape'));
    assert.equal(page.root.querySelector('[data-role="graph-popup"]') === null, true);
    const after = find<HTMLTextAreaElement>(page.root, '#inspector textarea[data-key="name"]');
    assert.equal(after === area, true);
    assert.equal(after.value, 'half typed');
  });

  it('states what a delete removes, and asks when a relationship is touched or another object names the object', () => {
    const page = open(source);
    click(page, 'button[data-role="mode-edit"]');
    rowNamed(page, 'Ann').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    const warning = find(page.root, '#inspector [data-role="reference-warning"]').textContent ?? '';
    assert.match(warning, /^Deleting this object removes \d+ relationships and changes \d+\. 2 properties of other objects name it/);
    const asked = page.confirms.length;
    click(page, 'button[data-role="delete-object"]');
    assert.equal(page.confirms.length, asked);
    assert.equal(find(page.root, 'dialog[data-role="cascade-dialog"]').hasAttribute('open'), true);
    assert.match(find(page.root, '[data-role="cascade-text"]').textContent ?? '', /other objects name it in a property\. A delete of Ann alone/);
    click(page, 'button[data-role="cascade-cancel"]');
    assert.equal(find(page.root, 'dialog[data-role="cascade-dialog"]').hasAttribute('open'), false);
    rowNamed(page, 'CreationInfo').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    assert.equal(find(page.root, '#inspector [data-role="reference-warning"]').textContent, '3 properties of other objects name it. The delete asks whether to delete those objects too.');
    rowNamed(page, 'urn:r').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    assert.equal(page.root.querySelector('#inspector [data-role="reference-warning"]') === null, true);
    const before = page.confirms.length;
    click(page, 'button[data-role="delete-object"]');
    assert.equal(page.confirms.length, before);
    assert.match(find(page.root, '[data-role="bulk-status"]').textContent ?? '', /^Deleted /);
  });
});

describe('create relationship dialog', () => {
  it('lists each element once with its name and leaves out CreationInfo', () => {
    const page = open(documentOf([
      INFO,
      { type: 'software_Package', spdxId: 'urn:a', name: 'alpha', creationInfo: '_:info' },
      { type: 'software_File', spdxId: 'urn:b', name: 'beta', creationInfo: '_:info' },
      { type: 'software_File', spdxId: 'urn:b', name: 'beta again', creationInfo: '_:info' },
    ]));
    click(page, 'button[data-role="open-relationship"]');
    const from = find<HTMLSelectElement>(page.root, 'select[data-role="relationship-from"]');
    const to = find<HTMLSelectElement>(page.root, 'select[data-role="relationship-to"]');
    assert.deepEqual([...from.options].map((option) => option.value), ['urn:a', 'urn:b']);
    assert.deepEqual([...to.options].map((option) => option.textContent), ['alpha (urn:a)', 'beta (urn:b)']);
    const kind = find<HTMLSelectElement>(page.root, 'select[data-role="relationship-type"]');
    assert.equal([...kind.options].find((option) => option.selected)?.value, 'dependsOn');
    click(page, 'button[data-role="create-relationship"]');
    assert.match(find(page.root, 'dialog[data-role="relationship-dialog"]').textContent ?? '', /from is empty/);
    pick(from, 'urn:a');
    const search = find<HTMLInputElement>(page.root, 'input[data-role="relationship-search"]');
    search.value = 'BETA';
    search.dispatchEvent(event(page.document, 'input'));
    assert.deepEqual([...from.options].map((option) => option.value), ['urn:a', 'urn:b']);
    assert.deepEqual([...to.options].map((option) => option.value), ['urn:b']);
    pick(to, 'urn:b');
    click(page, 'button[data-role="create-relationship"]');
    const created = graphOf(page.mounted.getDocument()).at(-1);
    assert.deepEqual([created?.['from'], created?.['to'], created?.['relationshipType'], created?.['creationInfo']], ['urn:a', ['urn:b'], 'dependsOn', '_:info']);
  });
  it('stops at 300 candidates, says how many more match, and keeps a selected one beyond the cap', () => {
    const packages = Array.from({ length: 450 }, (_, n) => ({ type: 'software_Package', spdxId: `urn:p:${n}`, name: `pkg ${n}`, creationInfo: '_:info' }));
    const page = open(documentOf([INFO, ...packages, { type: 'software_File', spdxId: 'urn:last', name: 'zeta', creationInfo: '_:info' }]));
    click(page, 'button[data-role="open-relationship"]');
    const from = find<HTMLSelectElement>(page.root, 'select[data-role="relationship-from"]');
    const to = find<HTMLSelectElement>(page.root, 'select[data-role="relationship-to"]');
    assert.equal(from.options.length, 301);
    const more = from.options[300];
    assert.equal(more?.disabled, true);
    assert.equal(more?.textContent, '151 more match. Narrow them with the search.');
    assert.equal(to.options[300]?.textContent, '151 more match. Narrow them with the search.');

    const search = find<HTMLInputElement>(page.root, 'input[data-role="relationship-search"]');
    search.value = 'zeta';
    search.dispatchEvent(event(page.document, 'input'));
    assert.deepEqual([...from.options].map((option) => option.value), ['urn:last']);
    pick(from, 'urn:last');
    search.value = '';
    search.dispatchEvent(event(page.document, 'input'));
    assert.equal(from.options.length, 302);
    assert.equal([...from.options].filter((option) => option.selected).map((option) => option.value).join(), 'urn:last');
    assert.equal(from.options[301]?.textContent, '150 more match. Narrow them with the search.');
    assert.equal(to.options.length, 301);

    search.value = 'pkg 44';
    search.dispatchEvent(event(page.document, 'input'));
    assert.equal(to.querySelector('[data-role="id-more"]'), null);
    assert.equal(to.options.length, 11);
  });
});

describe('interface language', () => {
  it('keeps the SPDX headings, and localizes the derived headings and the dialog labels', () => {
    const page = open(documentOf([{ type: 'software_Package', spdxId: 'urn:a', name: 'alpha' }]));
    const headings = (): string[] => [...page.root.querySelectorAll('thead button[data-column]')].map((item) => (item.textContent ?? '').replace(/ [↑↓]$/, ''));
    assert.deepEqual(headings().slice(0, 5), ['name', 'spdxId', 'type', 'software_packageVersion', 'suppliedBy']);
    assert.deepEqual(headings().slice(-4), ['Files', 'Dependencies #', 'Depends on', 'Vulnerabilities']);
    assert.equal(find(page.root, 'button[data-tab="files"]').textContent, 'Files0');
    click(page, 'button[data-lang="ja"]');
    assert.deepEqual(headings().slice(0, 5), ['name', 'spdxId', 'type', 'software_packageVersion', 'suppliedBy']);
    assert.deepEqual(headings().slice(-4), ['ファイル数', '依存数', '依存先', '脆弱性']);
    assert.equal(find(page.root, 'button[data-tab="files"]').textContent, 'ファイル0');
    assert.equal(find(page.root, 'select[data-role="relationship-from"]').getAttribute('aria-label'), '起点');
    assert.equal(find(page.root, 'select[data-role="relationship-to"]').getAttribute('aria-label'), '終点');
  });
});

describe('search', () => {
  it('waits for typing to pause before it filters', async () => {
    const page = open(documentOf([
      { type: 'software_Package', spdxId: 'urn:a', name: 'alpha' },
      { type: 'software_File', spdxId: 'urn:b', name: 'beta' },
    ]), { searchDelay: 20 });
    const search = find<HTMLInputElement>(page.root, 'input[data-role="search"]');
    assert.equal(rowsOf(page, 'packages').length, 1);
    const renders = page.seen.length;
    for (const value of ['b', 'be', 'bet']) {
      search.value = value;
      search.dispatchEvent(event(page.document, 'input'));
    }
    assert.equal(page.root.querySelectorAll('tbody tr').length, 1);
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(page.root.querySelectorAll('tbody tr').length, 0);
    assert.equal(page.seen.length, renders + 1);
  });

  it('does not filter while an input method is composing', () => {
    const page = open(documentOf([
      { type: 'software_Package', spdxId: 'urn:a', name: 'alpha' },
      { type: 'software_File', spdxId: 'urn:b', name: 'beta' },
    ]));
    const search = find<HTMLInputElement>(page.root, 'input[data-role="search"]');
    search.value = 'beta';
    const composing = event(page.document, 'input');
    Object.defineProperty(composing, 'isComposing', { value: true });
    search.dispatchEvent(composing);
    assert.equal(rowCount(page), 2);
    search.dispatchEvent(event(page.document, 'compositionend'));
    assert.equal(rowCount(page), 1);
  });
});

describe('selection across views', () => {
  it('clears a selection the human view does not draw', () => {
    const page = open(documentOf([
      INFO,
      { type: 'Person', spdxId: 'urn:agent', name: 'Ann', creationInfo: '_:info' },
      { type: 'software_Package', spdxId: 'urn:a', name: 'alpha', creationInfo: '_:info' },
    ]), { mode: 'view' });
    const search = find<HTMLInputElement>(page.root, 'input[data-role="search"]');
    search.value = 'alpha';
    search.dispatchEvent(event(page.document, 'input'));
    click(page, 'button[data-role="view-graph"]');
    assert.equal(page.seen.at(-1)?.nodes.some((node) => node.data.index === 0), true);
    page.selectNode(0, 'node');
    assert.equal(page.root.querySelector('[data-role="graph-popup"]') !== null, true);
    click(page, 'button[data-role="view-human"]');
    assert.equal(page.seen.at(-1)?.nodes.some((node) => node.data.index === 0), false);
    assert.equal(page.root.querySelector('[data-role="graph-popup"]') === null, true);
    assert.deepEqual(page.shown.at(-1), []);
    assert.match(find(page.root, '#inspector').textContent ?? '', /No object is selected/);
    page.selectNode(2, 'node');
    click(page, 'button[data-role="view-graph"]');
    assert.equal(page.root.querySelector('[data-role="graph-popup"]') !== null, true);
    assert.deepEqual(page.shown.at(-1), [2]);
  });
});

describe('replaced layout', () => {
  it('says in the count line when a long chain with long edges is drawn in depth columns', () => {
    const packages = Array.from({ length: 80 }, (_, index) => ({ type: 'software_Package', spdxId: `urn:p${index}`, name: `p${index}` }));
    const chain = packages.slice(1).map((_, index) => ({ type: 'Relationship', spdxId: `urn:c${index}`, relationshipType: 'dependsOn', from: `urn:p${index}`, to: [`urn:p${index + 1}`] }));
    const skips = Array.from({ length: 40 }, (_, index) => ({ type: 'Relationship', spdxId: `urn:s${index}`, relationshipType: 'dependsOn', from: `urn:p${index % 10}`, to: [`urn:p${index % 10 + 60}`] }));
    const page = open(documentOf([...packages, ...chain, ...skips]));
    assert.match(counts(page), /Too large for the chosen layout, so drawn in depth columns/);
    click(page, 'button[data-lang="ja"]');
    assert.match(counts(page), /深さごとの列で描画しています/);
    const plain = open(documentOf([...packages, ...chain]));
    assert.doesNotMatch(counts(plain), /Too large/);
  });
});

describe('inline objects', () => {
  it('says how many inline objects the graph leaves out', () => {
    const inline = { type: 'CreationInfo', created: '2026-01-01T00:00:00Z', createdBy: ['urn:agent'], specVersion: '3.0.1' };
    const page = open(documentOf([
      { type: 'Person', spdxId: 'urn:agent', name: 'Ann', creationInfo: inline },
      { type: 'software_Package', spdxId: 'urn:a', name: 'alpha', creationInfo: inline },
    ]));
    assert.match(counts(page), /2 inline objects are not drawn/);
    const plain = open(documentOf([{ type: 'software_Package', spdxId: 'urn:a', name: 'alpha' }]));
    assert.doesNotMatch(counts(plain), /inline/);
  });
});

describe('table keyboard access', () => {
  it('selects a focused row with Enter', () => {
    const page = open(documentOf([
      { type: 'software_Package', spdxId: 'urn:a', name: 'alpha' },
      { type: 'software_File', spdxId: 'urn:b', name: 'beta' },
    ]));
    const row = rowNamed(page, 'beta');
    assert.equal(row.getAttribute('tabindex'), '0');
    row.dispatchEvent(keyEvent(page.document, 'Enter'));
    assert.equal(find<HTMLTextAreaElement>(page.root, '#inspector textarea[data-key="name"]').value, 'beta');
  });
});
