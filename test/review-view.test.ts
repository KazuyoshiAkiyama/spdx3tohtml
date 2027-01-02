import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { graphOf, parseDocument, type SpdxDocument } from '../src/model/document.ts';
import { mount, type MountOptions } from './support/mount.ts';
import type { GraphElements } from '../src/model/presentation.ts';
import { fixture } from './fixture.ts';
import { NEUTRAL, page as graphPage } from './support/graph-page.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { freshRoot, openableDialogs, pageParts, question } from './support/page.ts';
import { mountPlainGrid } from './support/plain-grid.ts';
import { cellSelector, ROW } from './support/table-page.ts';
import { loadValidator } from './support/validation.ts';

type SelectNode = Parameters<NonNullable<MountOptions['attachGraph']>>[1];
type SelectBox = Parameters<NonNullable<MountOptions['attachGraph']>>[2];

interface Page {
  document: Document;
  root: HTMLElement;
  mounted: ReturnType<typeof mount>;
  seen: GraphElements[];
  shown: number[][];
  selectNode: SelectNode;
  selectBox: SelectBox;
}

const INFO = { type: 'CreationInfo', '@id': '_:info', created: '2026-01-01T00:00:00Z', createdBy: ['urn:agent'], specVersion: '3.0.1' };

function documentOf(graph: unknown[]): SpdxDocument {
  return parseDocument(JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': graph }));
}

function open(source: SpdxDocument, extra: Partial<MountOptions> = {}): Page {
  const document = globalThis.document;
  const root = freshRoot();
  const seen: GraphElements[] = [];
  const shown: number[][] = [];
  let selectNode: SelectNode | undefined;
  let selectBox: SelectBox | undefined;
  const mounted = mount({
    root,
    document: source,
    parts: pageParts(),
    page: 'graph',
    searchDelay: 0,
    mode: 'edit',
    grid: mountPlainGrid,
    loadValidator,
    attachGraph: (_container, onSelect, onBox) => {
      selectNode = onSelect;
      selectBox = onBox;
      return fakeGraph({ *show({ picked }) { shown.push([...picked]); } }, (elements) => void seen.push(elements));
    },
    ...extra,
  });
  openableDialogs(root);
  return {
    document,
    root,
    mounted,
    seen,
    shown,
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
  return [...page.root.querySelectorAll(ROW)];
}

function rowCount(page: Page): number {
  return GRID_TABS.reduce((sum, tab) => sum + rowsOf(page, tab).length, 0);
}

function rowNamed(page: Page, name: string): Element {
  const named = (row: Element): boolean => row.querySelector(cellSelector('name'))?.textContent === name;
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
    click(page, 'button[data-role="table-view"]');
    rowNamed(page, 'delta').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    click(page, 'button[data-role="graph-view"]');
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
    click(page, 'button[data-role="table-view"]');
    rowNamed(page, 'delta').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    assert.equal(find(page.root, '[data-role="bulk-status"]').textContent, '');
  });
});

describe('failure of the graph view', () => {
  it('keeps the table, details panel, and validation working when the graph cannot be drawn', () => {
    const source = documentOf([
      { type: 'software_Package', spdxId: 'urn:a', name: 'alpha' },
      { type: 'software_File', spdxId: 'urn:b', name: 'beta' },
    ]);
    let attempts = 0;
    const page = open(source, {
      loadValidator,
      attachGraph: () => {
        attempts += 1;
        throw new Error('Can not create second element with ID `e2-0-1`');
      },
    });
    click(page, 'button[data-role="table-view"]');
    assert.equal(rowCount(page), 2);
    assert.match(counts(page), /The graph cannot be drawn/);
    rowNamed(page, 'beta').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    assert.equal(find<HTMLTextAreaElement>(page.root, '#details-panel textarea[data-key="name"]').value, 'beta');
    assert.equal(find<HTMLElement>(page.root, '#validation').dataset['state'], 'done');
    assert.ok(page.root.querySelector('#validation button[data-role="issue"]'));
    click(page, 'button[data-role="graph-view"]');
    assert.ok(attempts >= 2);
  });
});

describe('type filter', () => {
  it('returns to all types when the filtered type leaves the document', () => {
    const page = open(documentOf([
      { type: 'software_Package', spdxId: 'urn:a', name: 'alpha' },
      { type: 'software_File', spdxId: 'urn:b', name: 'beta' },
    ]));
    click(page, 'button[data-role="table-view"]');
    const filter = find<HTMLSelectElement>(page.root, 'select[data-role="type-filter"]');
    pick(filter, 'software_File');
    filter.dispatchEvent(event(page.document, 'change'));
    assert.equal(rowCount(page), 1);
    rowNamed(page, 'beta').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    const type = find<HTMLTextAreaElement>(page.root, '#details-panel textarea[data-key="type"]');
    type.value = 'software_Snippet';
    type.dispatchEvent(event(page.document, 'change'));
    assert.equal(find<HTMLSelectElement>(page.root, 'select[data-role="type-filter"]').value, '');
    assert.equal(rowCount(page), 2);
    click(page, 'button[data-role="graph-view"]');
    assert.equal(page.seen.at(-1)?.nodes.length, 2);
  });
});

describe('editing in the details panel', () => {
  const source = documentOf([
    INFO,
    { type: 'Person', spdxId: 'urn:agent', name: 'Ann', creationInfo: '_:info' },
    { type: 'software_Package', spdxId: 'urn:a', name: 'alpha', creationInfo: '_:info', software_copyrightText: 'line one\nline two', suppliedBy: 'urn:agent' },
    { type: 'Relationship', spdxId: 'urn:r', creationInfo: '_:info', from: 'urn:a', to: ['urn:agent'], relationshipType: 'other' },
  ]);

  it('edits a multi-line string in a textarea and keeps its line breaks', () => {
    const page = open(source);
    click(page, 'button[data-role="table-view"]');
    rowNamed(page, 'alpha').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    const area = find<HTMLTextAreaElement>(page.root, '#details-panel [data-key="software_copyrightText"]');
    assert.equal(area.tagName, 'TEXTAREA');
    assert.equal(area.value, 'line one\nline two');
    assert.equal(page.root.querySelector('#details-panel input[type="text"]') === null, true);
    area.value = 'line one\nline two\nline three';
    area.dispatchEvent(event(page.document, 'change'));
    assert.equal(graphOf(page.mounted.getDocument())[2]?.['software_copyrightText'], 'line one\nline two\nline three');
    const value = find<HTMLElement>(page.root, '#details-panel form.add-property textarea');
    assert.equal(value.tagName, 'TEXTAREA');
  });

  it('refuses an empty identifier and a second property with an existing name', () => {
    const page = open(source);
    click(page, 'button[data-role="table-view"]');
    rowNamed(page, 'alpha').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    const id = find<HTMLTextAreaElement>(page.root, '#details-panel textarea[data-key="spdxId"]');
    id.value = '  ';
    id.dispatchEvent(event(page.document, 'change'));
    assert.equal(graphOf(page.mounted.getDocument())[2]?.['spdxId'], 'urn:a');
    assert.equal(id.value, 'urn:a');
    const form = find<HTMLFormElement>(page.root, '#details-panel form.add-property');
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
    click(page, 'button[data-role="table-view"]');
    rowNamed(page, 'alpha').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    assert.equal(page.root.querySelector('#details-panel button[data-key="name"]') !== null, true);
    assert.equal(page.root.querySelector('#details-panel button[data-key="suppliedBy"]') !== null, true);
    assert.equal(page.root.querySelector('#details-panel button[data-key="type"]') === null, true);
    assert.equal(page.root.querySelector('#details-panel button[data-key="spdxId"]') === null, true);
    rowNamed(page, 'CreationInfo').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    assert.equal(page.root.querySelector('#details-panel button[data-key="created"]') !== null, true);
    assert.equal(page.root.querySelector('#details-panel button[data-key="@id"]') === null, true);
    assert.equal(page.root.querySelector('#details-panel button[data-key="type"]') === null, true);
  });

  it('stores the value of the add-property form as a string, and as parsed JSON only when the JSON box is checked', () => {
    const page = open(source);
    click(page, 'button[data-role="table-view"]');
    rowNamed(page, 'alpha').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    const submit = (key: string, text: string, asJson: boolean): void => {
      const form = find<HTMLFormElement>(page.root, '#details-panel form.add-property');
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

  it('keeps text typed into a field when Escape closes the popup', () => {
    const page = open(source, { mode: 'view' });
    page.selectNode(2, 'node');
    assert.equal(page.root.querySelector('[data-role="graph-popup"]') !== null, true);
    const area = find<HTMLTextAreaElement>(page.root, '#details-panel textarea[data-key="name"]');
    area.value = 'half typed';
    page.document.dispatchEvent(keyEvent(page.document, 'Escape'));
    assert.equal(page.root.querySelector('[data-role="graph-popup"]') === null, true);
    const after = find<HTMLTextAreaElement>(page.root, '#details-panel textarea[data-key="name"]');
    assert.equal(after === area, true);
    assert.equal(after.value, 'half typed');
  });

  it('states what a delete removes, and asks when a relationship is touched or another object names the object', () => {
    const page = open(source);
    click(page, 'button[data-role="table-view"]');
    click(page, 'button[data-role="mode-edit"]');
    rowNamed(page, 'Ann').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    const warning = find(page.root, '#details-panel [data-role="reference-warning"]').textContent ?? '';
    assert.match(warning, /^Deleting this object also deletes \d+ relationships and changes \d+\. 2 properties of other objects refer to it/);
    click(page, 'button[data-role="delete-object"]');
    assert.equal(question(page.root), null);
    assert.equal(find(page.root, 'dialog[data-role="cascade-dialog"]').hasAttribute('open'), true);
    assert.match(find(page.root, '[data-role="cascade-text"]').textContent ?? '', /other objects refer to it in a property\. If you delete only Ann,/);
    click(page, 'button[data-role="cascade-cancel"]');
    assert.equal(find(page.root, 'dialog[data-role="cascade-dialog"]').hasAttribute('open'), false);
    rowNamed(page, 'CreationInfo').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    assert.equal(find(page.root, '#details-panel [data-role="reference-warning"]').textContent, '3 properties of other objects refer to it. A dialog asks whether to delete those objects too.');
    rowNamed(page, 'urn:r').dispatchEvent(event(page.document, 'click', { bubbles: true }));
    assert.equal(page.root.querySelector('#details-panel [data-role="reference-warning"]') === null, true);
    click(page, 'button[data-role="delete-object"]');
    assert.equal(question(page.root), null);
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
  it('gives the relationship a scope, and says if the ends are unusual for its type', () => {
    const page = open(documentOf([INFO, { type: 'software_Package', spdxId: 'urn:a', name: 'alpha', creationInfo: '_:info' }, { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:mit', simplelicensing_licenseExpression: 'MIT', creationInfo: '_:info' }]));
    const select = (role: string): HTMLSelectElement => find<HTMLSelectElement>(page.root, `select[data-role="relationship-${role}"]`), said = (): string => find(page.root, '[data-role="relationship-unexpected"]').textContent ?? '';
    const choose = (role: string, value: string): void => {
      for (const option of [...select(role).options].filter(({ selected }) => selected)) option.selected = false;
      pick(select(role), value);
      select(role).dispatchEvent(event(page.document, 'change'));
    };
    click(page, 'button[data-role="open-relationship"]');
    choose('from', 'urn:mit');
    choose('to', 'urn:a');
    assert.equal(said(), '');
    choose('type', 'hasDeclaredLicense');
    assert.match(said(), /hasDeclaredLicense usually goes from software_SoftwareArtifact to simplelicensing_AnyLicenseInfo/);
    choose('from', 'urn:a');
    assert.match(said(), /from an element to itself/);
    choose('to', 'urn:mit');
    assert.equal(said(), '');
    choose('scope', 'test');
    click(page, 'button[data-role="create-relationship"]');
    const created = graphOf(page.mounted.getDocument()).at(-1);
    assert.deepEqual([created?.['type'], created?.['scope'], created?.['relationshipType']], ['LifecycleScopedRelationship', 'test', 'hasDeclaredLicense']);
    click(page, 'button[data-role="open-relationship"]');
    assert.equal(select('scope').options[0]!.selected, true);
  });
  it('stops at 300 candidates, says how many more match, and keeps a selected one beyond the limit', () => {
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
    click(page, 'button[data-role="table-view"]');
    const headings = (): string[] => [...page.root.querySelectorAll('.tabulator-header button[data-column]')].map((item) => (item.textContent ?? '').replace(/ [↑↓]$/, ''));
    assert.deepEqual(headings().slice(0, 5), ['name', 'spdxId', 'type', 'software_packageVersion', 'suppliedBy']);
    assert.deepEqual(headings().slice(-4), ['Files', 'Dependencies', 'Depends on', 'Vulnerabilities']);
    assert.equal(find(page.root, 'button[data-tab="files"]').textContent, 'Files0');
    click(page, 'button[data-lang="ja"]');
    assert.deepEqual(headings().slice(0, 5), ['name', 'spdxId', 'type', 'software_packageVersion', 'suppliedBy']);
    assert.deepEqual(headings().slice(-4), ['ファイル数', '依存数', '依存先', '脆弱性']);
    assert.equal(find(page.root, 'button[data-tab="files"]').textContent, 'ファイル0');
    const nameOf = (role: string): string | null | undefined => page.root.querySelector(`label[for="${find(page.root, `select[data-role="${role}"]`).id}"]`)?.textContent;
    assert.deepEqual(['relationship-from', 'relationship-to', 'relationship-type', 'bulk-type', 'bulk-target', 'bulk-direction'].map(nameOf), ['起点', '終点', '関係の種類', '関係の種類', '対象', '向き']);
  });
});

describe('search', () => {
  for (const role of ['search', 'table-search']) {
    it(`filters once, when the search delay has passed since the last key, in ${role}`, (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      let updates = 0;
      const page = open(documentOf([
        { type: 'software_Package', spdxId: 'urn:a', name: 'alpha' },
        { type: 'software_File', spdxId: 'urn:b', name: 'beta' },
      ]), {
        searchDelay: 20,
        grid: (host, spec, handlers) => {
          const grid = mountPlainGrid(host, spec, handlers);
          return {
            ...grid,
            update(model) {
              updates += 1;
              grid.update(model);
            },
          };
        },
      });
      click(page, 'button[data-role="table-view"]');
      const search = find<HTMLInputElement>(page.root, `input[data-role="${role}"]`);
      assert.equal(rowsOf(page, 'packages').length, 1);
      const before = updates;
      for (const value of ['b', 'be', 'bet']) {
        t.mock.timers.tick(19);
        search.value = value;
        search.dispatchEvent(event(page.document, 'input'));
      }
      t.mock.timers.tick(19);
      assert.equal(page.root.querySelectorAll(ROW).length, 1);
      assert.equal(search.value, 'bet');
      t.mock.timers.tick(1);
      assert.equal(page.root.querySelectorAll(ROW).length, 0);
      assert.equal(updates, before + 1);
    });

    it(`filters at once on Enter and on an empty query, in ${role}`, () => {
      const page = open(documentOf([
        { type: 'software_Package', spdxId: 'urn:a', name: 'alpha' },
        { type: 'software_File', spdxId: 'urn:b', name: 'beta' },
      ]), { searchDelay: 60_000 });
      click(page, 'button[data-role="table-view"]');
      const search = find<HTMLInputElement>(page.root, `input[data-role="${role}"]`);
      search.value = 'bet';
      search.dispatchEvent(event(page.document, 'input'));
      assert.equal(page.root.querySelectorAll(ROW).length, 1);
      const enter = event(page.document, 'keydown');
      Object.defineProperty(enter, 'key', { value: 'Enter' });
      search.dispatchEvent(enter);
      assert.equal(page.root.querySelectorAll(ROW).length, 0);
      search.value = '';
      search.dispatchEvent(event(page.document, 'input'));
      assert.equal(page.root.querySelectorAll(ROW).length, 1);
    });
  }

  it('undoes a query typed just before Ctrl+Z as its own step, and keeps Redo', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const page = open(documentOf([
      { type: 'software_Package', spdxId: 'urn:a', name: 'alpha' },
      { type: 'software_File', spdxId: 'urn:b', name: 'beta' },
    ]), { searchDelay: 20 });
    const search = find<HTMLInputElement>(page.root, 'input[data-role="search"]');
    search.value = 'alp';
    search.dispatchEvent(keyEvent(page.document, 'Enter'));
    search.value = 'bet';
    search.dispatchEvent(event(page.document, 'input'));
    const undo = keyEvent(page.document, 'z');
    Object.defineProperty(undo, 'ctrlKey', { value: true });
    page.document.dispatchEvent(undo);
    t.mock.timers.tick(20);
    assert.equal(search.value, 'alp');
    assert.equal(find<HTMLButtonElement>(page.root, 'button[data-role="redo"]').disabled, false);
    click(page, 'button[data-role="redo"]');
    assert.equal(search.value, 'bet');
  });

  it('applies a type chosen before the pause after the typed query, and undoes the two in turn', () => {
    const page = open(documentOf([
      { type: 'software_Package', spdxId: 'urn:a', name: 'alpha' },
      { type: 'software_File', spdxId: 'urn:b', name: 'alps' },
      { type: 'software_Package', spdxId: 'urn:c', name: 'gamma' },
    ]), { searchDelay: 60_000 });
    const search = find<HTMLInputElement>(page.root, 'input[data-role="search"]');
    const type = find<HTMLSelectElement>(page.root, 'select[data-role="type-filter"]');
    const drawn = (): string[] => (page.seen.at(-1)?.nodes ?? []).map((node) => node.data.label).sort();
    search.value = 'alp';
    search.dispatchEvent(event(page.document, 'input'));
    pick(type, 'software_Package');
    type.dispatchEvent(event(page.document, 'change'));
    assert.deepEqual([search.value, drawn()], ['alp', ['alpha']]);
    click(page, 'button[data-role="undo"]');
    assert.deepEqual([search.value, drawn()], ['alp', ['alpha', 'alps']]);
    click(page, 'button[data-role="undo"]');
    assert.deepEqual([search.value, drawn()], ['', ['alpha', 'alps', 'gamma']]);
    assert.equal(find<HTMLButtonElement>(page.root, 'button[data-role="undo"]').disabled, true);
  });

  it('keeps the table search typed in one tab when another tab opens before the pause', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const page = open(documentOf([
      { type: 'software_Package', spdxId: 'urn:a', name: 'alpha' },
      { type: 'software_Package', spdxId: 'urn:c', name: 'gamma' },
      { type: 'software_File', spdxId: 'urn:b', name: 'beta' },
    ]), { searchDelay: 20 });
    click(page, 'button[data-role="table-view"]');
    const field = (): HTMLInputElement => find<HTMLInputElement>(page.root, 'input[data-role="table-search"]');
    rowsOf(page, 'packages');
    field().value = 'alp';
    field().dispatchEvent(event(page.document, 'input'));
    rowsOf(page, 'files');
    field().value = 'bet';
    field().dispatchEvent(event(page.document, 'input'));
    field().dispatchEvent(keyEvent(page.document, 'Enter'));
    t.mock.timers.tick(20);
    assert.equal(rowsOf(page, 'packages').length, 1);
    assert.equal(field().value, 'alp');
    assert.equal(rowsOf(page, 'files').length, 1);
    assert.equal(field().value, 'bet');
  });

  it('leaves the text of an input method that composes the next word while the search of the last word is applied', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const page = open(documentOf([
      { type: 'software_Package', spdxId: 'urn:a', name: 'alpha' },
      { type: 'software_Package', spdxId: 'urn:c', name: 'gamma' },
    ]), { searchDelay: 20 });
    click(page, 'button[data-role="table-view"]');
    const field = find<HTMLInputElement>(page.root, 'input[data-role="table-search"]');
    field.value = 'al';
    field.dispatchEvent(event(page.document, 'compositionend'));
    field.dispatchEvent(event(page.document, 'compositionstart'));
    field.value = 'alph';
    t.mock.timers.tick(20);
    assert.equal(rowCount(page), 1);
    assert.equal(field.value, 'alph');
  });

  it('does not filter while an input method is composing', () => {
    const page = open(documentOf([
      { type: 'software_Package', spdxId: 'urn:a', name: 'alpha' },
      { type: 'software_File', spdxId: 'urn:b', name: 'beta' },
    ]));
    click(page, 'button[data-role="table-view"]');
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
  it('clears a selection that the simplified graph does not draw', () => {
    const page = open(documentOf([
      INFO,
      { type: 'Person', spdxId: 'urn:agent', name: 'Ann', creationInfo: '_:info' },
      { type: 'software_Package', spdxId: 'urn:a', name: 'alpha', creationInfo: '_:info' },
    ]), { mode: 'view' });
    const search = find<HTMLInputElement>(page.root, 'input[data-role="search"]');
    search.value = 'alpha';
    search.dispatchEvent(event(page.document, 'input'));
    click(page, 'button[data-role="graph-full"]');
    assert.equal(page.seen.at(-1)?.nodes.some((node) => node.data.index === 0), true);
    page.selectNode(0, 'node');
    assert.equal(page.root.querySelector('[data-role="graph-popup"]') !== null, true);
    click(page, 'button[data-role="graph-simplified"]');
    assert.equal(page.seen.at(-1)?.nodes.some((node) => node.data.index === 0), false);
    assert.equal(page.root.querySelector('[data-role="graph-popup"]') === null, true);
    assert.deepEqual(page.shown.at(-1), []);
    assert.match(find(page.root, '#details-panel').textContent ?? '', /No object is selected/);
    page.selectNode(2, 'node');
    click(page, 'button[data-role="graph-full"]');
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
    assert.match(counts(page), /Too large for the chosen layout, so the nodes of each depth are drawn in one line/);
    click(page, 'button[data-lang="ja"]');
    assert.match(counts(page), /同じ深さのノードを 1 列に並べて描画しています/);
    const layout = find<HTMLSelectElement>(page.root, 'select[data-role="layout"]');
    pick(layout, 'concentric');
    layout.dispatchEvent(event(page.document, 'change'));
    assert.doesNotMatch(counts(page), /同じ深さのノード/);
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
    assert.match(counts(page), /Not drawn: 2 objects written inside other objects/);
    const plain = open(documentOf([{ type: 'software_Package', spdxId: 'urn:a', name: 'alpha' }]));
    assert.doesNotMatch(counts(plain), /Not drawn/);
  });
});

describe('table keyboard access', () => {
  it('selects a focused row with Enter', () => {
    const page = open(documentOf([
      { type: 'software_Package', spdxId: 'urn:a', name: 'alpha' },
      { type: 'software_File', spdxId: 'urn:b', name: 'beta' },
    ]));
    click(page, 'button[data-role="table-view"]');
    const row = rowNamed(page, 'beta');
    assert.equal(row.getAttribute('tabindex'), '-1');
    row.dispatchEvent(keyEvent(page.document, 'Enter'));
    assert.equal(find<HTMLTextAreaElement>(page.root, '#details-panel textarea[data-key="name"]').value, 'beta');
  });
});

describe('graph elements and popup', () => {
  function popupOf(root: ParentNode): { head: string[]; core: string[]; creation: string[]; relations: string[]; rest: string[] } {
    const popup = root.querySelector('[data-role="graph-popup"]');
    assert.ok(popup);
    const lines = (role: string): string[] => [...popup.querySelectorAll(`dl[data-role="${role}"] div`)].map((row) => {
      const value = row.querySelector('dd') as HTMLElement;
      return `${row.querySelector('dt')?.textContent}=${value.textContent}${value.title === value.textContent ? '' : ` [${value.title}]`}`;
    });
    return {
      head: ['popup-title', 'popup-type'].map((role) => popup.querySelector(`[data-role="${role}"]`)?.textContent ?? ''),
      core: lines('popup-core'),
      creation: lines('popup-creation'),
      relations: [...popup.querySelectorAll('[data-role="popup-relationships"] li')].map((item) => item.textContent ?? ''),
      rest: lines('popup-rest'),
    };
  }

  function edgeLabels(elements: GraphElements | undefined): string[] {
    return [...new Set((elements?.edges ?? []).map((edge) => edge.data.label))].sort();
  }

  function sides(elements: GraphElements | undefined): Record<string, string | undefined> {
    return Object.fromEntries((elements?.nodes ?? []).map((node) => [node.data.label, node.data.side]));
  }

  it('draws each relationship of a package document as a node in the full graph, and a license outside the document as an external node', () => {
    const source = fixture('small-package.spdx.json');
    const graph = graphOf(parseDocument(source));
    const relationship = graph.findIndex((obj) => obj['relationshipType'] === 'hasDeclaredLicense');
    const license = (graph[relationship]?.['to'] as string[])[0];
    const { seen, click } = graphPage(source);
    assert.equal(seen.at(-1)?.nodes.some((node) => node.data.index === relationship), false);
    click('button[data-role="graph-full"]');
    const full = seen.at(-1);
    assert.equal(full?.nodes.filter((node) => node.data.index >= 0).length, graph.length);
    const relationships = graph.flatMap((obj, index) => typeof obj['relationshipType'] === 'string' ? [index] : []);
    assert.equal(relationships.length, 4);
    for (const index of relationships) assert.ok(full?.nodes.some((node) => node.data.index === index), String(index));
    assert.ok(full?.nodes.some((node) => node.data.external === license));
    assert.ok(full?.edges.some((edge) => edge.data.target === `n${relationship}` && edge.data.label === 'hasDeclaredLicense'));
    assert.ok(full?.edges.some((edge) => edge.data.source === `n${relationship}` && edge.data.label === 'hasDeclaredLicense'));
  });

  it('shows the popup of a package with the names of its supplier and license, a short checksum, each identifier, the keys of its profile, its relationships, and its summary and description last', () => {
    const { root, select, nodeOf } = graphPage(fixture('minimum-elements.spdx.json'));
    select(nodeOf('enriched-app'));
    const popup = popupOf(root);
    assert.deepEqual(popup.core.filter((line) => /^(suppliedBy|hasConcludedLicense|verifiedUsing|externalIdentifier|software_packageUrl|software_primaryPurpose)=/.test(line)), [
      'suppliedBy=Example Supplier Inc. [Example Supplier Inc. (https://example.org/spdx/minimum-elements/agent/example-supplier)]',
      'hasConcludedLicense=Apache-2.0 [https://example.org/spdx/minimum-elements/license/Apache-2.0]',
      'verifiedUsing=sha256: dad6bcaca591… [sha256: dad6bcaca5911cff8d7c9b8c9c681635298dc1f89d6ca72fc711e5b780a54c17]',
      'externalIdentifier=packageUrl: pkg:generic/enriched-app@1.2.3',
      'externalIdentifier=cpe23: cpe:2.3:a:example:enriched-app:1.2.3:*:*:*:*:*:*:*',
      'software_packageUrl=pkg:generic/enriched-app@1.2.3',
      'software_primaryPurpose=application',
    ]);
    assert.deepEqual(popup.relations, ['contains → 2', 'dependsOn → 1', 'hasConcludedLicense → 1', 'hasDeclaredLicense → 1']);
    assert.deepEqual(popup.rest.map((line) => line.split('=')[0]), ['summary', 'description']);
  });

  it('draws each element of the minimum elements in the shape of its type, and its CreationInfo from the SpdxDocument only', () => {
    const source = fixture('minimum-elements.spdx.json');
    const { seen, click, nodeOf } = graphPage(source);
    const overview = seen.at(-1);
    assert.deepEqual(Object.fromEntries((overview?.nodes ?? []).map((node) => [node.data.label, node.data.shape])), {
      'Minimum elements example': 'round-rectangle',
      'enriched-app': 'round-rectangle',
      'enriched-lib': 'round-rectangle',
      'src/main.c': 'rectangle',
      'src/util.c': 'rectangle',
      'Apache-2.0': 'tag',
      MIT: 'tag',
      'Example Maintainer': 'ellipse',
      'Example Supplier Inc.': 'ellipse',
      'example-sbom-generator 1.0': 'ellipse',
      'enriched-app SBOM': 'round-rectangle',
      '_:CreationInfo0': 'diamond',
    });
    const size = (label: string): number => overview?.nodes.find((node) => node.data.label === label)?.data.size ?? 0;
    assert.ok(size('enriched-app') > size('src/main.c'));
    assert.ok(size('src/main.c') > size('_:CreationInfo0'));
    assert.deepEqual(overview?.edges.filter((edge) => edge.data.label === 'creationInfo').map((edge) => edge.data.source), [`n${nodeOf('Minimum elements example')}`]);
    const dependsOn = graphOf(parseDocument(source)).findIndex((obj) => obj['relationshipType'] === 'dependsOn');
    click('button[data-role="graph-full"]');
    assert.ok(seen.at(-1)?.edges.some((edge) => edge.data.label === 'creationInfo' && edge.data.source === `n${dependsOn}`));
  });

  it('shows the neighbors of a package with its license in the graph and not to the license of its dependency', () => {
    const { seen, select, nodeOf, click } = graphPage(fixture('minimum-elements.spdx.json'));
    const app = nodeOf('enriched-app');
    select(app);
    click('[data-role="graph-popup"] button[data-role="show-neighbors"]');
    const detail = seen.at(-1);
    assert.deepEqual(sides(detail), {
      'enriched-app': 'center',
      'enriched-app SBOM': 'in',
      'Apache-2.0': 'out',
      'src/main.c': 'out',
      'src/util.c': 'out',
      'enriched-lib': 'out',
      'Example Supplier Inc.': 'out',
      'Example Maintainer': 'out',
      'example-sbom-generator 1.0': 'out',
      '_:CreationInfo0': 'out',
    });
    const license = detail?.nodes.find((node) => node.data.label === 'Apache-2.0')?.data;
    assert.equal(license?.shape, 'tag');
    assert.deepEqual(detail?.edges.filter((edge) => edge.data.source === `n${app}` && edge.data.target === license?.id).map((edge) => edge.data.label).sort(), ['hasConcludedLicense', 'hasDeclaredLicense']);
    assert.equal(detail?.nodes.some((node) => node.data.label.includes('dad6bcaca591')), false);
  });

  it('shows in a popup a license outside the document by its id, each target of a relationship, an incoming relationship, and a short checksum whole', () => {
    const { root, select } = graphPage(JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': [
        { type: 'CreationInfo', '@id': '_:c', created: '2020-01-01T00:00:00Z', createdBy: ['person'], specVersion: '3.0.1' },
        { type: 'Person', name: 'Ada', spdxId: 'person' },
        { type: 'Organization', name: 'Org', spdxId: 'org' },
        { type: 'simplelicensing_LicenseExpression', name: 'Apache-2.0', spdxId: 'apache' },
        {
          type: 'software_Package',
          name: 'app',
          spdxId: 'app',
          creationInfo: '_:c',
          software_packageVersion: '1.2.3',
          suppliedBy: 'org',
          software_downloadLocation: 'https://example.test/app',
          software_copyrightText: 'Copyright Ada',
          verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: '0123456789abcdefEXTRA' }],
          externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'cpe23', identifier: 'cpe:test' }],
          summary: 'hello',
        },
        { type: 'software_Package', name: 'lib', spdxId: 'lib' },
        { type: 'Relationship', spdxId: 'r1', relationshipType: 'hasConcludedLicense', from: 'app', to: ['apache'] },
        { type: 'Relationship', spdxId: 'r2', relationshipType: 'hasDeclaredLicense', from: 'app', to: ['http://external.example/mit', 'http://external.example/bsd'] },
        { type: 'Relationship', spdxId: 'r3', relationshipType: 'dependsOn', from: 'lib', to: ['app'] },
        { type: 'software_File', spdxId: 'f', verifiedUsing: [{ algorithm: 'sha1', hashValue: 'abc' }] },
      ],
    }));
    select(4);
    assert.deepEqual(popupOf(root), {
      head: ['app', 'software_Package'],
      core: [
        'spdxId=app',
        'software_packageVersion=1.2.3',
        'suppliedBy=Org [Org (org)]',
        'software_downloadLocation=https://example.test/app',
        'hasConcludedLicense=Apache-2.0 [apache]',
        'hasDeclaredLicense=http://external.example/mit',
        'hasDeclaredLicense=http://external.example/bsd',
        'software_copyrightText=Copyright Ada',
        'verifiedUsing=sha256: 0123456789ab… [sha256: 0123456789abcdefEXTRA]',
        'externalIdentifier=cpe23: cpe:test',
      ],
      creation: ['created=2020-01-01T00:00:00Z', 'createdBy=Ada [Ada (person)]'],
      relations: ['hasConcludedLicense → 1', 'hasDeclaredLicense → 2', '← dependsOn 1'],
      rest: ['summary=hello'],
    });
    select(9);
    assert.deepEqual(popupOf(root).core, ['spdxId=f', 'verifiedUsing=sha1: abc']);
  });

  it('titles the popup of an element without a name with its id, shortened past 28 characters', () => {
    const ids = ['urn:spdx:0123456789abcdefghij-0123456789', `urn:${'a'.repeat(24)}`, `urn:${'a'.repeat(25)}`, 'urn:short'];
    const { root, select } = graphPage(JSON.stringify({ '@context': 'c', '@graph': ids.map((spdxId) => ({ type: 'software_File', spdxId })) }));
    const titles = ids.map((_, at) => {
      select(at);
      return root.querySelector('[data-role="popup-title"]')?.textContent;
    });
    assert.deepEqual(titles, ['urn:spdx:012…23456789', ids[1], `urn:aaaaaaaa…${'a'.repeat(8)}`, 'urn:short']);
  });

  it('shows the draft keys of SPDX 2 in a popup when the SPDX 3 key is absent, and the SPDX 3 supplier when both are present', () => {
    const { root, select } = graphPage(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'Organization', name: 'Org', spdxId: 'org' },
        {
          type: 'software_Package',
          name: 'old',
          spdxId: 'old',
          versionInfo: '2.0',
          supplier: 'org',
          downloadLocation: 'https://example.test/old',
          copyrightText: 'Copyright Old',
          checksums: [{ type: 'Hash', algorithm: 'sha1', hashValue: 'abc' }],
          externalIdentifiers: [{ type: 'ExternalIdentifier', externalIdentifierType: 'cpe23', identifier: 'cpe:old' }],
        },
        { type: 'Organization', name: 'New', spdxId: 'new' },
        { type: 'Organization', name: 'Draft', spdxId: 'draft' },
        { type: 'software_Package', name: 'p', spdxId: 'p', suppliedBy: 'new', supplier: 'draft' },
      ],
    }));
    select(1);
    assert.deepEqual(popupOf(root), {
      head: ['old', 'software_Package'],
      core: [
        'spdxId=old',
        'versionInfo=2.0',
        'supplier=Org [Org (org)]',
        'downloadLocation=https://example.test/old',
        'copyrightText=Copyright Old',
        'checksums=sha1: abc',
        'externalIdentifiers=cpe23: cpe:old',
      ],
      creation: [],
      relations: [],
      rest: [],
    });
    select(4);
    assert.deepEqual(popupOf(root), { head: ['p', 'software_Package'], core: ['spdxId=p', 'suppliedBy=New [New (new)]'], creation: [], relations: [], rest: ['supplier=draft'] });
  });

  it('draws every contains edge of a contains cycle', () => {
    const { seen } = graphPage(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'software_Package', name: 'first', spdxId: 'first' },
        { type: 'software_Package', name: 'second', spdxId: 'second' },
        { type: 'software_File', name: 'child', spdxId: 'child' },
        { type: 'software_Package', name: 'loop', spdxId: 'loop' },
        { type: 'Relationship', relationshipType: 'contains', from: 'first', to: ['child'] },
        { type: 'Relationship', relationshipType: 'contains', from: 'second', to: ['child'] },
        { type: 'Relationship', relationshipType: 'contains', from: 'loop', to: ['first'] },
        { type: 'Relationship', relationshipType: 'contains', from: 'first', to: ['loop'] },
      ],
    }));
    const contains = seen.at(-1)?.edges.filter((edge) => edge.data.label === 'contains') ?? [];
    assert.equal(contains.length, 4);
    assert.ok(contains.every((edge) => edge.data.color === '#2a9d8f'));
  });

  it('shows the neighbors of a file: its license, its container, its document and the agents of its CreationInfo, and not to its checksum', () => {
    const { seen, select, nodeOf, click } = graphPage(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'Person', name: 'Ada', spdxId: 'ada' },
        { type: 'Tool', name: 'scanner', spdxId: 'scanner' },
        { type: 'CreationInfo', '@id': '_:info', createdBy: ['ada'], createdUsing: ['scanner'], specVersion: '3.0.1' },
        { type: 'software_File', name: 'main.c', spdxId: 'file', creationInfo: '_:info', software_packageVersion: '1.0', checksum: { algorithm: 'sha256', checksumValue: 'abcd' } },
        { type: 'simplelicensing_LicenseExpression', name: 'MIT', spdxId: 'mit' },
        { type: 'software_Package', name: 'pkg', spdxId: 'pkg' },
        { type: 'SpdxDocument', name: 'bom', spdxId: 'bom', rootElement: ['file'] },
        { type: 'Relationship', spdxId: 'c1', relationshipType: 'contains', from: 'pkg', to: ['file'] },
        { type: 'Relationship', spdxId: 'l1', relationshipType: 'hasDeclaredLicense', from: 'file', to: ['mit'] },
      ],
    }));
    const file = nodeOf('main.c');
    select(file);
    click('[data-role="graph-popup"] button[data-role="show-neighbors"]');
    const detail = seen.at(-1);
    assert.deepEqual(sides(detail), { 'main.c': 'center', pkg: 'in', bom: 'in', MIT: 'out', Ada: 'out', scanner: 'out', '_:info': 'out' });
    assert.deepEqual(edgeLabels(detail), ['contains', 'createdBy', 'createdUsing', 'creationInfo', 'hasDeclaredLicense', 'rootElement']);
    const mit = detail?.nodes.find((node) => node.data.label === 'MIT')?.data.id;
    assert.ok(detail?.edges.some((edge) => edge.data.label === 'hasDeclaredLicense' && edge.data.source === `n${file}` && edge.data.target === mit));
  });

  it('lists each relationship type once in the legend, the colored types first, draws each edge in its legend color, and gives only the generatedBy edge the kind provenance', () => {
    const { root, seen } = graphPage(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'software_Package', name: 'a', spdxId: 'a' },
        { type: 'software_File', name: 'b', spdxId: 'b' },
        { type: 'software_File', name: 'c', spdxId: 'c' },
        { type: 'Relationship', spdxId: 'r1', relationshipType: 'mystery', from: 'a', to: ['b'] },
        { type: 'Relationship', spdxId: 'r2', relationshipType: 'dependsOn', from: 'a', to: ['b'] },
        { type: 'Relationship', spdxId: 'r3', relationshipType: 'contains', from: 'a', to: ['b'] },
        { type: 'Relationship', spdxId: 'r4', relationshipType: 'contains', from: 'a', to: ['c'] },
        { type: 'Relationship', spdxId: 'r5', relationshipType: 'generatedBy', from: 'b', to: ['c'] },
      ],
    }));
    const legend = [...root.querySelectorAll('[data-role="legend"] li[data-type]')].map((item) => [item.getAttribute('data-type') ?? '', item.getAttribute('data-color') ?? '']);
    assert.deepEqual(legend.map(([type]) => type), ['contains', 'dependsOn', 'generatedBy', 'mystery']);
    assert.equal(legend.at(-1)?.[1], NEUTRAL);
    const colors = new Map(legend.map(([type, color]) => [type, color]));
    const edges = seen.at(-1)?.edges ?? [];
    assert.equal(edges.length, 5);
    for (const edge of edges) assert.equal(edge.data.color, colors.get(edge.data.label), edge.data.label);
    assert.deepEqual(edges.map((edge) => `${edge.data.label} ${edge.data.kind}`).sort(), ['contains structure', 'contains structure', 'dependsOn structure', 'generatedBy provenance', 'mystery structure']);
  });

  it('counts the edges of a node at both ends and its links, and draws a node of the full graph in the size of its type, bigger with each edge up to 10', () => {
    const names = (prefix: string, count: number): string[] => Array.from({ length: count }, (_, at) => `${prefix}${at}`);
    const links = (from: string, to: string[]): object[] => to.map((target) => ({ type: 'Relationship', relationshipType: 'dependsOn', from, to: [target] }));
    const { seen, click } = graphPage(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'SpdxDocument', name: 'doc', spdxId: 'doc', rootElement: ['one'] },
        { type: 'build_Build', name: 'build', spdxId: 'build' },
        { type: 'Person', name: 'ada', spdxId: 'ada' },
        { type: 'simplelicensing_LicenseExpression', name: 'lic', spdxId: 'lic' },
        ...['none', 'one', 'three', 'five', 'ten', 'twelve', ...names('t', 10), ...names('u', 12), ...names('v', 5), ...names('w', 3)].map((name) => ({ type: 'software_File', name, spdxId: name })),
        ...links('ten', names('t', 10)),
        ...links('twelve', names('u', 12)),
        ...links('five', names('v', 5)),
        ...['three', 'ada', 'lic'].flatMap((from) => links(from, names('w', 3))),
      ],
    }));
    const read = (key: 'degree' | 'size'): ((label: string) => number) => {
      const values = new Map((seen.at(-1)?.nodes ?? []).map((node) => [node.data.label, node.data[key]]));
      return (label) => values.get(label) ?? -1;
    };
    const degree = read('degree');
    assert.deepEqual(['none', 'one', 't0', 'five', 'ten'].map(degree), [0, 1, 1, 5, 10]);
    click('button[data-role="graph-full"]');
    const size = read('size');
    assert.ok(size('doc') > size('build'));
    assert.ok(size('build') > size('ten'));
    assert.ok(size('ten') > size('five'));
    assert.ok(size('five') > size('one'));
    assert.ok(size('one') > size('none'));
    assert.equal(size('twelve'), size('ten'));
    assert.deepEqual([size('ada'), size('lic')], [size('three'), size('three')]);
  });

  it('draws a dataset package, a snippet, a relationship, a Tool and an object of an unknown class in the shape and color of each kind', () => {
    const { root, seen, click } = graphPage(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'dataset_DatasetPackage', name: 'data', spdxId: 'data' },
        { type: 'software_Snippet', name: 'snip', spdxId: 'snip' },
        { type: 'Tool', name: 'tool', spdxId: 'tool' },
        { type: 'mystery_Thing', name: 'thing', spdxId: 'thing' },
        { type: 'Relationship', name: 'link', spdxId: 'link', relationshipType: 'contains', from: 'data', to: ['snip'] },
      ],
    }));
    const drawn = (): Map<string, string[]> => new Map((seen.at(-1)?.nodes ?? []).map((node) => [node.data.label, [node.data.shape, node.data.color]]));
    const simplified = drawn();
    assert.equal(simplified.get('data')?.[0], 'round-rectangle');
    assert.equal(simplified.get('snip')?.[0], 'rectangle');
    assert.deepEqual(simplified.get('tool'), ['ellipse', '#1f4b99']);
    assert.equal(simplified.get('thing')?.[1], NEUTRAL);
    click('button[data-role="graph-full"]');
    assert.equal(drawn().get('link')?.[0], 'rhomboid');
    assert.equal(root.querySelector('[data-role="legend-type"][data-node-type="Relationship"]')?.getAttribute('data-shape'), 'rhomboid');
  });
});
