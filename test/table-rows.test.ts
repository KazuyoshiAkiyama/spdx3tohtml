import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { mount, type MountOptions } from './support/mount.ts';
import { shownRows, viewRows } from './today/table-view.ts';
import { GRID_TABS } from '../src/model/tabs.ts';
import { noticesJson } from './fixture.ts';
import { openableDialogs, question, finder } from './support/page.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { mountPlainGrid } from './support/plain-grid.ts';
import { cellSelector, ROW } from './support/table-page.ts';
import { loadValidator } from './support/validation.ts';
import { tabRows } from './today/tables.ts';

const rel = (id: string, from: string, relationshipType: string, to: string[]): Record<string, unknown> => ({ type: 'Relationship', spdxId: id, from, relationshipType, to });

const SAMPLE = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'sample document', rootElement: ['urn:fw'] },
    { type: 'Person', spdxId: 'urn:ann', name: 'Ann' },
    { type: 'software_Package', spdxId: 'urn:fw', name: 'firmware', suppliedBy: 'urn:ann' },
    { type: 'software_Package', spdxId: 'urn:tool', name: 'tool' },
    { type: 'software_File', spdxId: 'urn:stray', name: 'stray.txt' },
    { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:mit', name: 'MIT', simplelicensing_licenseExpression: 'MIT' },
    rel('urn:r3', 'urn:fw', 'dependsOn', ['urn:tool']),
  ],
});

const EMPTY = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [{ type: 'SpdxDocument', spdxId: 'urn:doc', name: 'empty document' }],
});

const FANOUT = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [...JSON.parse(SAMPLE)['@graph'], rel('urn:r4', 'urn:fw', 'contains', ['urn:stray', 'urn:mit'])],
});

const EVERY_TAB = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [...JSON.parse(SAMPLE)['@graph'], { type: 'security_Vulnerability', spdxId: 'urn:v', name: 'CVE-1' }],
});

// The DOM of the tests has no focus and no layout.
let focused: Element | null = null;
Object.defineProperty(globalThis.document, 'activeElement', { configurable: true, get: () => (focused?.isConnected ? focused : globalThis.document.body) });
globalThis.HTMLElement.prototype.focus = function focus(this: HTMLElement): void {
  if (focused === this) return;
  focused = this;
  this.dispatchEvent(new globalThis.Event('focus'));
};
globalThis.HTMLElement.prototype.getClientRects = function getClientRects(this: HTMLElement): DOMRectList {
  return (this.isConnected ? [{}] : []) as unknown as DOMRectList;
};

interface Options {
  source?: string;
  mode?: MountOptions['mode'];
  edit?: boolean;
  lang?: 'en' | 'ja';
  diff?: MountOptions['diff'];
}

function open({ source = SAMPLE, mode = 'edit', edit = true, lang = 'en', diff }: Options = {}) {
  const document = globalThis.document;
  const view = document.defaultView as Window & typeof globalThis;
  document.documentElement.lang = lang;
  document.body.replaceChildren();
  focused = null;
  const root = document.createElement('div');
  document.body.append(root);
  const mounted = mount({
    root,
    document: parseDocument(source),
    lang,
    parts: { title: 't', css: '', js: '', graph: '', validator: '', notices: noticesJson(), ...(edit ? {} : { edit: false }) },
    ...(edit ? { mode } : {}),
    ...(diff ? { diff } : {}),
    searchDelay: 0,
    grid: mountPlainGrid,
    loadValidator,
    attachGraph: () => fakeGraph(),
  });
  openableDialogs(root);
  const find = finder(root);
  const fire = (target: Element, type: string, key?: string): void => {
    const event = new view.Event(type, { bubbles: type !== 'focus', cancelable: true });
    if (key !== undefined) Object.defineProperty(event, 'key', { value: key });
    target.dispatchEvent(event);
  };
  const click = (selector: string): void => fire(find(selector), 'click');
  const tab = (id: string): void => click(`button[data-role="tab"][data-tab="${id}"]`);
  const rows = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(ROW)];
  const nameOf = (row: Element): string => row.querySelector(cellSelector('name'))?.textContent ?? '';
  const names = (): string[] => rows().map(nameOf);
  const row = (name: string): HTMLElement => {
    const found = rows().find((item) => nameOf(item) === name);
    assert.ok(found, name);
    return found;
  };
  const items = (): string[] => [...root.querySelectorAll<HTMLElement>('[data-role="row-menu"] button')].map((item) => item.dataset['role'] ?? '');
  const menu = (name: string): void => fire(row(name), 'contextmenu');
  const choose = (name: string, role: string): void => {
    menu(name);
    click(`[data-role="row-menu"] button[data-role="${role}"]`);
  };
  const objects = (): ReturnType<typeof graphOf> => graphOf(mounted.getDocument());
  const typed = (type: string): string[] => objects().filter((obj) => obj['type'] === type).map((obj) => String(obj['name'] ?? ''));
  const selected = (): string[] => rows().filter((item) => item.getAttribute('aria-selected') === 'true').map(nameOf);
  const dialog = (role: string): HTMLDialogElement => find<HTMLDialogElement>(`dialog[data-role="${role}"]`);
  const undo = (): void => click('button[data-role="undo"]');
  const active = (): Element | null => document.activeElement;
  const asked = (): string | null => question(root);
  return { root, mounted, asked, find, fire, click, tab, rows, names, row, items, menu, choose, objects, typed, selected, dialog, undo, active, view };
}

describe('Add row of the row menu', () => {
  it('makes a package and a file of the type its tab lists, selects the row, and undoes in one step', () => {
    const page = open();
    page.choose('firmware', 'menu-add-row');
    assert.deepEqual(page.typed('software_Package'), ['firmware', 'tool', 'New software_Package']);
    assert.deepEqual(page.selected(), ['New software_Package']);
    page.undo();
    assert.deepEqual(page.typed('software_Package'), ['firmware', 'tool']);
    page.tab('files');
    page.choose('stray.txt', 'menu-add-row');
    assert.deepEqual(page.typed('software_File'), ['stray.txt', 'New software_File']);
    assert.deepEqual(page.names(), ['stray.txt', 'New software_File']);
    assert.deepEqual(page.selected(), ['New software_File']);
  });

  it('edits the new row like any other, in place', () => {
    const page = open();
    page.choose('tool', 'menu-add-row');
    const cell = page.row('New software_Package').querySelector<HTMLElement>(cellSelector('version'));
    assert.ok(cell);
    for (const type of ['click', 'click', 'dblclick']) page.fire(cell, type);
    const input = cell.querySelector<HTMLInputElement>('input[data-role="cell-editor"]');
    assert.ok(input);
    input.value = '2.0';
    page.fire(input, 'keydown', 'Enter');
    assert.equal(page.objects().find((obj) => obj['name'] === 'New software_Package')?.['software_packageVersion'], '2.0');
  });

  it('shows a new package in the Packages tab even when a search hides it', () => {
    const page = open();
    const search = page.find<HTMLInputElement>('input[data-role="table-search"]');
    search.value = 'firm';
    page.fire(search, 'input');
    assert.deepEqual(page.names(), ['firmware']);
    page.choose('firmware', 'menu-add-row');
    assert.deepEqual(page.selected(), ['New software_Package']);
  });

  it('opens the element dialog on the license type from Licenses and on no type from Other, and shows the element it makes', () => {
    const page = open();
    const dialog = page.find('button[data-role="create-element"]').closest('dialog');
    assert.ok(dialog);
    const type = dialog.querySelector('input');
    const name = dialog.querySelectorAll('input')[1];
    assert.ok(type && name);
    page.tab('licenses');
    page.choose('MIT', 'menu-add-row');
    assert.equal(dialog.hasAttribute('open'), true);
    assert.equal(type.value, 'simplelicensing_LicenseExpression');
    name.value = 'Apache';
    page.click('button[data-role="create-element"]');
    assert.equal(dialog.hasAttribute('open'), false);
    assert.deepEqual(page.typed('simplelicensing_LicenseExpression'), ['MIT', 'Apache']);
    assert.deepEqual(page.selected(), ['NOASSERTION']);
    page.tab('other');
    page.choose('Ann', 'menu-add-row');
    assert.equal(type.value, '');
    type.value = 'software_File';
    name.value = 'moved.bin';
    page.click('button[data-role="create-element"]');
    assert.equal(page.find('button[data-tab="files"]').getAttribute('aria-selected'), 'true');
    assert.deepEqual(page.selected(), ['moved.bin']);
  });

  it('opens the relationship dialog from Relationships', () => {
    const page = open();
    page.tab('relationships');
    const row = page.rows()[0];
    assert.ok(row);
    page.fire(row, 'contextmenu');
    page.click('[data-role="row-menu"] button[data-role="menu-add-row"]');
    assert.equal(page.dialog('relationship-dialog').hasAttribute('open'), true);
  });
});

describe('Add row of the menu of a heading', () => {
  const items = (page: ReturnType<typeof open>): string[] => [...page.root.querySelectorAll<HTMLElement>('[data-role="column-menu"] button')].map((item) => item.dataset['role'] ?? '');
  const menuOf = (page: ReturnType<typeof open>): void => page.fire(page.find('.tabulator-header button[data-column]').parentElement as Element, 'contextmenu');

  it('does on every tab what the icon of the status line does', () => {
    const shown = (tab: string, press: (page: ReturnType<typeof open>) => void): unknown => {
      const page = open({ source: EVERY_TAB });
      page.tab(tab);
      press(page);
      return [page.names(), page.selected(), [...page.root.querySelectorAll<HTMLElement>('dialog[open]')].map((dialog) => dialog.dataset['role']), page.objects().length];
    };
    for (const tab of GRID_TABS) {
      const before = shown(tab, () => {});
      const icon = shown(tab, (page) => page.click('button[data-role="table-add"]'));
      assert.notDeepEqual(icon, before, tab);
      assert.deepEqual(shown(tab, (page) => {
        menuOf(page);
        page.click('button[data-role="column-menu-add-row"]');
      }), icon, tab);
    }
  });

  it('is the last item, closes the menu, and is one step of Undo', () => {
    const page = open();
    menuOf(page);
    assert.deepEqual(items(page), ['column-menu-sort-asc', 'column-menu-sort-desc', 'column-menu-filter', 'column-menu-copy', 'column-menu-select', 'column-menu-hide', 'column-menu-columns', 'column-menu-add-row']);
    const add = page.find('button[data-role="column-menu-add-row"]');
    assert.equal(add.textContent, 'Add row');
    assert.ok(add.querySelector('svg.icon'));
    page.fire(add, 'click');
    assert.deepEqual(items(page), []);
    assert.deepEqual(page.selected(), ['New software_Package']);
    page.undo();
    assert.deepEqual(page.typed('software_Package'), ['firmware', 'tool']);
  });

  it('is there for a tab with no rows, and not in View mode or on a page without Edit mode', () => {
    const empty = open({ source: EMPTY });
    menuOf(empty);
    empty.click('button[data-role="column-menu-add-row"]');
    assert.deepEqual(empty.names(), ['New software_Package']);
    for (const options of [{ mode: 'view' }, { edit: false }] as const) {
      const page = open(options);
      menuOf(page);
      assert.deepEqual(items(page), ['column-menu-sort-asc', 'column-menu-sort-desc', 'column-menu-filter', 'column-menu-copy', 'column-menu-select', 'column-menu-hide', 'column-menu-columns']);
    }
  });
});

describe('Clear values of the menu of a heading', () => {
  const SOURCE = JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': [
    ...Array.from({ length: 1200 }, (_, at) => ({ type: 'software_Package', spdxId: `urn:p${at}`, name: `p${at}`, software_packageVersion: `${at}`, comment: at < 3 ? 'kept' : 'gone' })),
    { type: 'security_VexFixedVulnAssessmentRelationship', spdxId: 'urn:r', from: 'urn:v', to: ['urn:p1'], relationshipType: 'fixedIn', comment: 'read-only' },
    { type: 'Relationship', spdxId: 'urn:s', from: 'urn:p1', to: ['urn:p2', 'urn:p3'], relationshipType: 'contains', comment: 'two rows' },
    { type: 'Annotation', spdxId: 'urn:n', subject: 'urn:p1', annotationType: 'other', statement: 'shown', comment: 'hidden' },
  ] });
  const menuOf = (page: ReturnType<typeof open>, column: string): HTMLElement | null => {
    page.fire(page.find(`.tabulator-header button[data-column="${column}"]`).parentElement as Element, 'contextmenu');
    return page.root.querySelector<HTMLElement>('[data-role="column-menu-clear"]');
  };
  const having = (page: ReturnType<typeof open>, key: string): number => page.objects().filter((element) => key in element).length;

  it('asks, then clears the shown rows of all pages in one step of Undo', () => {
    const page = open({ source: SOURCE });
    page.fire(menuOf(page, 'version')!, 'click');
    assert.match(page.find('[data-role="confirm-text"]').textContent ?? '', /lose a value: 1200/);
    page.click('[data-role="confirm-cancel"]');
    assert.equal(having(page, 'software_packageVersion'), 1200);
    page.fire(menuOf(page, 'version')!, 'click');
    page.click('[data-role="confirm-yes"]');
    assert.equal(having(page, 'software_packageVersion'), 0);
    page.undo();
    assert.equal(having(page, 'software_packageVersion'), 1200);
  });

  it('leaves the rows that the search hides', () => {
    const page = open({ source: SOURCE }), field = page.find<HTMLInputElement>('input[data-role="table-search"]');
    field.value = 'gone';
    page.fire(field, 'input');
    page.fire(menuOf(page, 'version')!, 'click');
    page.click('[data-role="confirm-yes"]');
    assert.equal(having(page, 'software_packageVersion'), 3);
  });

  it('counts an element with two rows once, and leaves what is read-only', () => {
    const page = open({ source: SOURCE });
    page.tab('relationships');
    page.fire(menuOf(page, 'comment')!, 'click');
    assert.match(page.find('[data-role="confirm-text"]').textContent ?? '', /lose a value: 1\./);
    page.click('[data-role="confirm-yes"]');
    assert.deepEqual(page.objects().filter((element) => 'comment' in element && 'from' in element).map((element) => element['spdxId']), ['urn:r']);
  });

  it('is not there for a name, an id, a type or a column that no property holds, and not in View mode', () => {
    const page = open({ source: SOURCE });
    for (const column of ['name', 'id', 'type', 'dependencyCount']) assert.equal(menuOf(page, column), null, column);
    page.tab('other');
    assert.equal(menuOf(page, 'summary'), null);
    assert.equal(menuOf(open({ source: SOURCE, mode: 'view' }), 'version'), null);
  });
});

describe('the Add row icon of the table', () => {
  const button = (page: ReturnType<typeof open>): HTMLElement | null => page.root.querySelector<HTMLElement>('.table-status button[data-role="table-add"]');
  const search = (page: ReturnType<typeof open>, query: string): void => {
    const field = page.find<HTMLInputElement>('input[data-role="table-search"]');
    field.value = query;
    page.fire(field, 'input');
  };
  const vulnerabilities = (page: ReturnType<typeof open>): string[] => page.rows().map((row) => row.querySelector(cellSelector('vulnerability'))?.textContent ?? '');

  it('is on every tab of the table in Edit mode, when the tab has no row and when a search hides every row', () => {
    const empty = open({ source: EMPTY });
    for (const tab of GRID_TABS) {
      empty.tab(tab);
      assert.deepEqual(empty.rows(), [], `${tab}: no row`);
      assert.ok(button(empty), `${tab}: no row`);
    }
    const filled = open({ source: EVERY_TAB });
    for (const tab of GRID_TABS) {
      filled.tab(tab);
      assert.notEqual(filled.rows().length, 0, `${tab}: rows`);
      assert.ok(button(filled), `${tab}: rows`);
      search(filled, 'zzzz');
      assert.deepEqual(filled.rows(), [], `${tab}: hidden by the search`);
      assert.ok(button(filled), `${tab}: hidden by the search`);
      search(filled, '');
    }
  });

  it('is an icon whose aria-label and title read Add row, in English and in Japanese', () => {
    for (const [lang, name] of [['en', 'Add row'], ['ja', '行を追加']] as const) {
      const page = open({ source: EMPTY, lang });
      const add = button(page);
      assert.ok(add, lang);
      assert.ok(add.querySelector('svg.icon'), lang);
      assert.equal(add.textContent?.trim(), '', lang);
      assert.equal(add.getAttribute('aria-label'), name, lang);
      assert.equal(add.getAttribute('title'), name, lang);
    }
  });

  it('makes the first row of an empty tab, selects it, and Undo takes it away', () => {
    const page = open({ source: EMPTY });
    page.click('button[data-role="table-add"]');
    assert.deepEqual(page.typed('software_Package'), ['New software_Package']);
    assert.deepEqual(page.names(), ['New software_Package']);
    assert.deepEqual(page.selected(), ['New software_Package']);
    page.undo();
    assert.deepEqual(page.names(), []);
    assert.ok(button(page));
    page.tab('files');
    page.click('button[data-role="table-add"]');
    assert.deepEqual(page.names(), ['New software_File']);
  });

  it('makes a row when a search hides every row, and clears the search so that the row shows', () => {
    const page = open();
    search(page, 'zzzz');
    assert.deepEqual(page.names(), []);
    page.click('button[data-role="table-add"]');
    assert.deepEqual(page.selected(), ['New software_Package']);
    assert.equal(page.find<HTMLInputElement>('input[data-role="table-search"]').value, '');
  });

  it('edits the row it made like any other', () => {
    const page = open({ source: EMPTY });
    page.click('button[data-role="table-add"]');
    const cell = page.row('New software_Package').querySelector<HTMLElement>(cellSelector('version'));
    assert.ok(cell);
    for (const type of ['click', 'click', 'dblclick']) page.fire(cell, type);
    const input = cell.querySelector<HTMLInputElement>('input[data-role="cell-editor"]');
    assert.ok(input);
    input.value = '1.0';
    page.fire(input, 'keydown', 'Enter');
    assert.equal(page.objects().find((obj) => obj['name'] === 'New software_Package')?.['software_packageVersion'], '1.0');
  });

  it('opens the dialogs on the tabs that list no one type', () => {
    const page = open({ source: EMPTY });
    page.tab('relationships');
    page.click('button[data-role="table-add"]');
    assert.equal(page.dialog('relationship-dialog').hasAttribute('open'), true);
    page.tab('other');
    page.click('button[data-role="table-add"]');
    assert.equal(page.find('button[data-role="create-element"]').closest('dialog')?.hasAttribute('open'), true);
  });

  it('adds a vulnerability on the Vulnerabilities tab: the row shows and is selected, and Undo takes it away', () => {
    const page = open({ source: EMPTY });
    page.tab('vulnerabilities');
    assert.deepEqual(page.rows(), []);
    const add = button(page);
    assert.ok(add);
    add.focus();
    page.fire(add, 'click');
    const dialog = page.find('button[data-role="create-element"]').closest('dialog');
    assert.ok(dialog);
    assert.equal(dialog.hasAttribute('open'), true);
    const [type, name] = dialog.querySelectorAll('input');
    assert.ok(type && name);
    assert.equal(type.value, 'security_Vulnerability');
    name.value = 'CVE-2026-0001';
    page.click('button[data-role="create-element"]');
    assert.equal(dialog.hasAttribute('open'), false);
    assert.equal(page.find('button[data-tab="vulnerabilities"]').getAttribute('aria-selected'), 'true');
    assert.deepEqual(vulnerabilities(page), ['CVE-2026-0001']);
    assert.equal(page.rows()[0]?.getAttribute('aria-selected'), 'true');
    assert.ok(page.active() === page.rows()[0], `the focus is on ${page.active()?.tagName}`);
    page.undo();
    assert.deepEqual(page.rows(), []);
    assert.deepEqual(page.typed('security_Vulnerability'), []);
  });

  it('leaves no type behind when its dialog is cancelled, so Create Element of the menu starts empty', () => {
    const page = open({ source: EMPTY });
    page.tab('vulnerabilities');
    page.click('.table-status button[data-role="table-add"]');
    const dialog = page.find('button[data-role="create-element"]').closest('dialog');
    const type = dialog?.querySelector('input');
    assert.ok(dialog && type);
    assert.equal(type.value, 'security_Vulnerability');
    page.click('dialog[open] menu button:not([data-role="create-element"])');
    assert.equal(dialog.hasAttribute('open'), false);
    page.click('button[data-role="menu"]');
    page.click('button[data-role="menu-open-element"]');
    assert.equal(dialog.hasAttribute('open'), true);
    assert.equal(type.value, '');
  });

  it('is absent on Document, in View mode, on a page made with --edit off, and in a comparison', () => {
    const page = open({ source: EMPTY });
    page.tab('document');
    assert.equal(button(page), null);
    for (const options of [{ mode: 'view' as const }, { edit: false }]) {
      const other = open({ ...options, source: EMPTY });
      for (const tab of GRID_TABS) {
        other.tab(tab);
        assert.equal(button(other), null, `${JSON.stringify(options)}: ${tab}`);
      }
    }
    const compared = open({ diff: { name: 'before.spdx.json', doc: parseDocument(EMPTY) } });
    assert.ok(compared.root.querySelector('[data-role="change-switch"]'), 'a comparison');
    assert.equal(button(compared), null);
  });

  it('appears and disappears with the mode', () => {
    const view = open({ source: EMPTY, mode: 'view' });
    assert.equal(button(view), null);
    view.click('button[data-role="mode-edit"]');
    assert.ok(button(view));
    view.click('button[data-role="mode-view"]');
    assert.equal(button(view), null);
  });
});

describe('the items of the row menu', () => {
  it('are Add row and Delete row after the existing items, each with an icon, in Edit mode', () => {
    const page = open();
    page.menu('firmware');
    assert.deepEqual(page.items(), ['menu-package-graph', 'menu-show-packages', 'menu-scope', 'menu-details', 'menu-add-row', 'menu-delete-row']);
    const add = page.find('[data-role="menu-add-row"]');
    const remove = page.find('[data-role="menu-delete-row"]');
    assert.equal(add.textContent, 'Add row');
    assert.equal(remove.textContent, 'Delete row');
    assert.ok(add.querySelector('svg.icon'));
    assert.ok(remove.querySelector('svg.icon'));
    assert.equal(add.getAttribute('role'), 'menuitem');
    assert.equal(page.find('[data-role="menu-details"]').querySelector('svg'), null);
  });

  it('are labelled in Japanese on a Japanese page', () => {
    const page = open({ lang: 'ja' });
    page.menu('firmware');
    assert.equal(page.find('[data-role="menu-add-row"]').textContent, '行を追加');
    assert.equal(page.find('[data-role="menu-delete-row"]').textContent, '行を削除');
  });

  it('are absent in View mode and on a page made with --edit off', () => {
    for (const options of [{ mode: 'view' as const }, { edit: false }]) {
      const page = open(options);
      page.menu('firmware');
      assert.deepEqual(page.items(), ['menu-package-graph', 'menu-show-packages', 'menu-scope', 'menu-details']);
    }
  });

  it('follow the mode: gone after the switch to View, back after the switch to Edit', () => {
    const page = open();
    page.click('button[data-role="mode-view"]');
    page.menu('firmware');
    assert.equal(page.root.querySelector('[data-role="menu-add-row"]'), null);
    page.fire(page.view.document.body, 'keydown', 'Escape');
    page.click('button[data-role="mode-edit"]');
    page.menu('firmware');
    assert.ok(page.root.querySelector('[data-role="menu-delete-row"]'));
  });

  it('take the focus one after the other with the arrow keys, round the ends, and the first and the last with Home and End', () => {
    const page = open();
    page.menu('firmware');
    const items = [...page.root.querySelectorAll<HTMLElement>('[data-role="row-menu"] [role="menuitem"]')];
    items[0]?.focus();
    const reached = ['ArrowDown', 'ArrowDown', 'End', 'ArrowDown', 'ArrowUp', 'Home', 'ArrowUp'].map((key) => {
      page.fire(page.active() as Element, 'keydown', key);
      return items.indexOf(page.active() as HTMLElement);
    });
    const last = items.length - 1;
    assert.deepEqual(reached, [1, 2, last, 0, last, 0, last]);
  });
});

describe('Delete row of the row menu', () => {
  it('deletes a row that nothing names without a question, and undo brings it back', () => {
    const page = open();
    page.tab('files');
    page.choose('stray.txt', 'menu-delete-row');
    assert.equal(page.asked(), null);
    assert.deepEqual(page.names(), []);
    assert.deepEqual(page.typed('software_File'), []);
    page.undo();
    assert.deepEqual(page.names(), ['stray.txt']);
    assert.deepEqual(page.typed('software_File'), ['stray.txt']);
  });

  it('takes the type of the deleted row out of the type filter, and undo and redo follow', () => {
    const page = open();
    const options = (): string[] => [...page.find<HTMLSelectElement>('select[data-role="type-filter"]').options].map((option) => option.value);
    const withFile = ['', 'Person', 'Relationship', 'simplelicensing_LicenseExpression', 'software_File', 'software_Package', 'SpdxDocument'];
    assert.deepEqual(options(), withFile);
    page.tab('files');
    page.choose('stray.txt', 'menu-delete-row');
    assert.deepEqual(options(), withFile.filter((type) => type !== 'software_File'));
    page.undo();
    assert.deepEqual(options(), withFile);
    page.click('button[data-role="redo"]');
    assert.deepEqual(options(), withFile.filter((type) => type !== 'software_File'));
  });

  it('goes through the cascade dialog when other objects name the element, and undo restores all of it in one step', () => {
    const page = open();
    const dialog = page.find('dialog[data-role="cascade-dialog"]');
    page.tab('other');
    page.choose('Ann', 'menu-delete-row');
    assert.equal(dialog.hasAttribute('open'), true);
    assert.equal(page.asked(), null);
    assert.equal(page.objects().length, 7);
    page.click('button[data-role="cascade-cancel"]');
    assert.equal(page.objects().length, 7);
    page.choose('Ann', 'menu-delete-row');
    page.click('button[data-role="cascade-all"]');
    assert.equal(page.objects().some((obj) => obj['spdxId'] === 'urn:ann' || obj['spdxId'] === 'urn:fw'), false);
    page.undo();
    assert.equal(page.objects().length, 7);
    assert.equal(page.objects().some((obj) => obj['spdxId'] === 'urn:ann'), true);
    assert.equal(page.objects().some((obj) => obj['spdxId'] === 'urn:fw'), true);
  });

  it('keeps the references when the dialog is answered so', () => {
    const page = open();
    page.tab('other');
    page.choose('Ann', 'menu-delete-row');
    page.click('button[data-role="cascade-keep"]');
    assert.equal(page.objects().some((obj) => obj['spdxId'] === 'urn:ann'), false);
    assert.equal(page.objects().find((obj) => obj['spdxId'] === 'urn:fw')?.['suppliedBy'], 'urn:ann');
  });
});

describe('Delete row on a relationship that the tab shows in several rows', () => {
  const rowOfR4 = (page: ReturnType<typeof open>): HTMLElement => {
    const row = page.rows()[1];
    assert.ok(row);
    return row;
  };

  it('says how many rows go in the item and in the question, and keeps every row when it is refused', () => {
    const page = open({ source: FANOUT });
    page.tab('relationships');
    assert.equal(page.rows().length, 3);
    page.fire(rowOfR4(page), 'contextmenu');
    assert.equal(page.find('[data-role="menu-delete-row"]').textContent, 'Delete all 2 rows');
    page.click('[data-role="menu-delete-row"]');
    assert.equal(page.asked(), 'These 2 rows are one element. Deleting it deletes all 2 rows.');
    page.click('[data-role="confirm-cancel"]');
    assert.equal(page.rows().length, 3);
    assert.equal(page.objects().some((obj) => obj['spdxId'] === 'urn:r4'), true);
    page.fire(rowOfR4(page), 'contextmenu');
    page.click('[data-role="menu-delete-row"]');
    page.click('[data-role="confirm-yes"]');
    assert.equal(page.rows().length, 1);
    assert.equal(page.objects().some((obj) => obj['spdxId'] === 'urn:r4'), false);
    page.undo();
    assert.equal(page.rows().length, 3);
    assert.equal(page.objects().some((obj) => obj['spdxId'] === 'urn:r4'), true);
  });

  it('counts the rows of the whole tab, so a search that shows one of them does not promise one row', () => {
    const page = open({ source: FANOUT });
    page.tab('relationships');
    const search = page.find<HTMLInputElement>('input[data-role="table-search"]');
    search.value = 'MIT';
    page.fire(search, 'input');
    assert.equal(page.rows().length, 1);
    page.fire(page.rows()[0] as HTMLElement, 'contextmenu');
    assert.equal(page.find('[data-role="menu-delete-row"]').textContent, 'Delete all 2 rows');
  });

  it('keeps the single-row case as it was: the label, no question, and one step of Undo', () => {
    const page = open({ source: FANOUT });
    page.tab('relationships');
    page.fire(page.rows()[0] as HTMLElement, 'contextmenu');
    assert.equal(page.find('[data-role="menu-delete-row"]').textContent, 'Delete row');
    page.click('[data-role="menu-delete-row"]');
    assert.equal(page.asked(), null);
    assert.equal(page.rows().length, 2);
    assert.equal(page.objects().some((obj) => obj['spdxId'] === 'urn:r3'), false);
    page.undo();
    assert.equal(page.rows().length, 3);
  });

  it('is labelled and asked in Japanese on a Japanese page', () => {
    const page = open({ source: FANOUT, lang: 'ja' });
    page.tab('relationships');
    page.fire(rowOfR4(page), 'contextmenu');
    assert.equal(page.find('[data-role="menu-delete-row"]').textContent, '2 行をすべて削除');
    page.click('[data-role="menu-delete-row"]');
    assert.equal(page.asked(), 'この 2 行は 1 つの要素です。削除すると 2 行すべてが消えます。');
  });
});

describe('the Delete key on a relationship that the tab shows in several rows', () => {
  const press = (page: ReturnType<typeof open>, key: string): void => {
    const row = page.rows()[1];
    assert.ok(row);
    page.fire(row, 'click');
    page.fire(row, 'keydown', key);
  };
  const confirm = (page: ReturnType<typeof open>): HTMLDialogElement => page.dialog('confirm-dialog');

  it('asks the question of the row menu, keeps every row when it is refused, and deletes them all on Delete', () => {
    for (const key of ['Delete', 'Backspace']) {
      const page = open({ source: FANOUT });
      page.tab('relationships');
      press(page, key);
      assert.equal(confirm(page).open, true, key);
      assert.equal(page.find('dialog[data-role="confirm-dialog"] h2').textContent, 'Delete all 2 rows');
      assert.equal(page.asked(), 'These 2 rows are one element. Deleting it deletes all 2 rows.');
      assert.equal(page.rows().length, 3);
      page.click('[data-role="confirm-cancel"]');
      assert.equal(confirm(page).open, false);
      assert.equal(page.rows().length, 3);
      assert.equal(page.objects().some((obj) => obj['spdxId'] === 'urn:r4'), true);
      press(page, key);
      page.click('[data-role="confirm-yes"]');
      assert.equal(page.rows().length, 1);
      assert.equal(page.objects().some((obj) => obj['spdxId'] === 'urn:r4'), false);
      page.undo();
      assert.equal(page.rows().length, 3);
    }
  });

  it('asks nothing in View, where the key deletes nothing', () => {
    const page = open({ source: FANOUT, mode: 'view' });
    page.tab('relationships');
    press(page, 'Delete');
    assert.equal(confirm(page).open, false);
    assert.equal(page.rows().length, 3);
  });

  it('asks nothing about an assessment of the Security profile, which the page does not delete', () => {
    const graph = [...JSON.parse(EVERY_TAB)['@graph'], { type: 'security_VexAffectedVulnAssessmentRelationship', spdxId: 'urn:s', from: 'urn:v', to: ['urn:fw', 'urn:tool'], relationshipType: 'affects' }];
    const page = open({ source: JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': graph }) });
    page.tab('relationships');
    const rows = page.rows().filter((row) => row.textContent?.includes('affects'));
    assert.equal(rows.length, 2);
    for (const act of [(): void => page.fire(rows[0] as Element, 'keydown', 'Delete'), (): void => { page.fire(rows[0] as Element, 'contextmenu'); page.click('[data-role="menu-delete-row"]'); }]) {
      page.fire(rows[0] as Element, 'click');
      act();
      assert.equal(confirm(page).open, false);
      assert.match(page.root.textContent ?? '', /assessments of the Security profile are read-only/);
      assert.equal(page.objects().some((obj) => obj['spdxId'] === 'urn:s'), true);
    }
  });

  it('asks in Japanese on a Japanese page', () => {
    const page = open({ source: FANOUT, lang: 'ja' });
    page.tab('relationships');
    press(page, 'Delete');
    assert.equal(page.find('dialog[data-role="confirm-dialog"] h2').textContent, '2 行をすべて削除');
    assert.equal(page.asked(), 'この 2 行は 1 つの要素です。削除すると 2 行すべてが消えます。');
  });

  it('does nothing on a second press while the question is open', () => {
    const page = open({ source: FANOUT });
    page.tab('relationships');
    press(page, 'Delete');
    page.fire(page.find('[data-role="confirm-cancel"]'), 'keydown', 'Delete');
    assert.equal(page.rows().length, 3);
    assert.equal(page.root.querySelectorAll('dialog[open]').length, 1);
    page.click('[data-role="confirm-yes"]');
    assert.equal(page.rows().length, 1);
    assert.equal(page.root.querySelectorAll('dialog[open]').length, 0);
  });

  it('deletes a relationship of one row at once, as before', () => {
    const page = open({ source: FANOUT });
    page.tab('relationships');
    const row = page.rows()[0];
    assert.ok(row);
    page.fire(row, 'click');
    page.fire(row, 'keydown', 'Delete');
    assert.equal(confirm(page).open, false);
    assert.equal(page.objects().some((obj) => obj['spdxId'] === 'urn:r3'), false);
  });

  it('asks no question of rows in the graph view, where no row is in view', () => {
    const page = open({ source: FANOUT });
    page.tab('relationships');
    page.fire(page.rows()[1] as HTMLElement, 'click');
    page.click('button[data-role="graph-view"]');
    page.fire(page.root, 'keydown', 'Delete');
    assert.equal(confirm(page).open, false);
    assert.equal(page.objects().some((obj) => obj['spdxId'] === 'urn:r4'), false);
  });
});

describe('the confirmation of a delete', () => {
  // A frame sandboxed without allow-modals answers window.confirm with false and shows nothing.
  const refusing = (page: ReturnType<typeof open>): void => {
    page.view.confirm = () => false;
  };

  it('asks in a dialog of the page, deletes on Delete, and undo brings the element back', () => {
    const page = open();
    refusing(page);
    page.choose('tool', 'menu-delete-row');
    const dialog = page.dialog('confirm-dialog');
    assert.equal(dialog.open, true);
    assert.equal(page.find('dialog[data-role="confirm-dialog"] h2').textContent, 'Delete tool');
    assert.match(page.find('[data-role="confirm-text"]').textContent ?? '', /^Deleting this object also deletes 1 relationships/);
    assert.equal(page.find('[data-role="confirm-cancel"]').textContent, 'Cancel');
    assert.equal(page.find('[data-role="confirm-yes"]').textContent, 'Delete');
    assert.deepEqual(page.typed('software_Package'), ['firmware', 'tool']);
    page.click('[data-role="confirm-yes"]');
    assert.equal(dialog.open, false);
    assert.deepEqual(page.typed('software_Package'), ['firmware']);
    assert.equal(page.objects().some((obj) => obj['spdxId'] === 'urn:r3'), false);
    page.undo();
    assert.deepEqual(page.typed('software_Package'), ['firmware', 'tool']);
    assert.equal(page.objects().some((obj) => obj['spdxId'] === 'urn:r3'), true);
  });

  it('keeps the document when the dialog is cancelled or closed with Escape', () => {
    const page = open();
    refusing(page);
    const before = page.objects();
    page.choose('tool', 'menu-delete-row');
    page.click('[data-role="confirm-cancel"]');
    assert.equal(page.dialog('confirm-dialog').open, false);
    page.choose('tool', 'menu-delete-row');
    page.dialog('confirm-dialog').close();
    assert.equal(page.objects(), before);
    assert.equal(page.find<HTMLButtonElement>('button[data-role="undo"]').disabled, true);
  });

  it('asks how many rows go before it asks about the relationships, in Japanese on a Japanese page', () => {
    const page = open({ source: FANOUT, lang: 'ja' });
    refusing(page);
    page.tab('relationships');
    page.fire(page.rows()[1] as HTMLElement, 'contextmenu');
    page.click('[data-role="menu-delete-row"]');
    assert.equal(page.find('dialog[data-role="confirm-dialog"] h2').textContent, '2 行をすべて削除');
    assert.equal(page.find('[data-role="confirm-text"]').textContent, 'この 2 行は 1 つの要素です。削除すると 2 行すべてが消えます。');
    assert.equal(page.find('[data-role="confirm-cancel"]').textContent, 'キャンセル');
    assert.equal(page.find('[data-role="confirm-yes"]').textContent, '削除');
    assert.equal(page.rows().length, 3);
    page.click('[data-role="confirm-yes"]');
    assert.equal(page.rows().length, 1);
    assert.equal(page.objects().some((obj) => obj['spdxId'] === 'urn:r4'), false);
  });
});

describe('the tabs that take a row', () => {
  it('offer Add row on every tab of the table and Delete row on all but Vulnerabilities, in the row menu', () => {
    const page = open({ source: EVERY_TAB });
    for (const tab of GRID_TABS) {
      page.tab(tab);
      page.fire(page.rows()[0] as HTMLElement, 'contextmenu');
      assert.equal(page.items().includes('menu-add-row'), true, `${tab}: Add row`);
      assert.equal(page.items().includes('menu-delete-row'), tab !== 'vulnerabilities', `${tab}: Delete row`);
    }
  });
});

describe('the focus around Add row', () => {
  const keyboard = (page: ReturnType<typeof open>, row: HTMLElement, item: string): void => {
    row.focus();
    page.fire(row, 'keydown', 'ContextMenu');
    const entry = page.find(`[data-role="menu-${item}"]`);
    entry.focus();
    page.fire(entry, 'click');
  };

  it('returns to the row when the dialog that Add row opens is cancelled', () => {
    for (const [tab, name] of [['licenses', 'MIT'], ['other', 'Ann'], ['relationships', '']] as const) {
      const page = open();
      page.tab(tab);
      const row = name === '' ? page.rows()[0] : page.row(name);
      assert.ok(row, tab);
      keyboard(page, row, 'add-row');
      const dialog = page.root.querySelector<HTMLDialogElement>('dialog[open]');
      assert.ok(dialog, `${tab}: a dialog is open`);
      page.fire(dialog.querySelector('menu button') as HTMLElement, 'click');
      assert.equal(dialog.hasAttribute('open'), false);
      assert.ok(page.active() === row, `${tab}: the focus after the dialog is cancelled is on ${page.active()?.tagName}`);
    }
  });

  it('lands on the new row when Add row makes it at once', () => {
    const page = open();
    keyboard(page, page.row('firmware'), 'add-row');
    assert.ok(page.active() === page.row('New software_Package'), `the focus is on ${page.active()?.tagName}`);
  });

  it('lands on the new row when the dialog that Add row opened makes it', () => {
    const page = open();
    page.tab('licenses');
    const old = page.row('MIT');
    keyboard(page, old, 'add-row');
    const dialog = page.find('button[data-role="create-element"]').closest('dialog');
    assert.ok(dialog);
    const [, name] = dialog.querySelectorAll('input');
    assert.ok(name);
    name.value = 'Apache';
    page.click('button[data-role="create-element"]');
    const made = page.rows().find((row) => row.getAttribute('aria-selected') === 'true');
    assert.ok(made);
    assert.notEqual(made, old);
    assert.ok(page.active() === made, `the focus is on ${page.active()?.tagName}`);
  });

  it('lands on the new relationship when the relationship dialog makes it', () => {
    const page = open();
    page.tab('relationships');
    keyboard(page, page.rows()[0] as HTMLElement, 'add-row');
    const pick = (role: string, value: string): void => {
      const field = page.find<HTMLSelectElement>(`select[data-role="${role}"]`);
      for (const option of field.options) option.selected = option.value === value;
    };
    pick('relationship-from', 'urn:tool');
    pick('relationship-to', 'urn:fw');
    page.click('button[data-role="create-relationship"]');
    const made = page.rows().find((row) => row.getAttribute('aria-selected') === 'true');
    assert.ok(made);
    assert.ok(page.active() === made, `the focus is on ${page.active()?.tagName}`);
  });

  it('returns to the row when Delete row is cancelled in the cascade dialog', () => {
    const page = open();
    page.tab('other');
    const row = page.row('Ann');
    keyboard(page, row, 'delete-row');
    const dialog = page.find('dialog[data-role="cascade-dialog"]');
    assert.equal(dialog.hasAttribute('open'), true);
    page.click('button[data-role="cascade-cancel"]');
    assert.ok(page.active() === page.row('Ann'), `the focus is on ${page.active()?.tagName}`);
  });
});

describe('the header search on a relationship with many targets', () => {
  function commentReads(targets: number): number {
    const graph = [
      { type: 'software_Package', spdxId: 'urn:fw', name: 'firmware' },
      rel('urn:r', 'urn:fw', 'contains', Array.from({ length: targets }, (_, at) => `urn:f${at}`)),
    ];
    const doc = parseDocument(JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': graph }));
    const rows = tabRows(doc, 'relationships', null);
    assert.equal(rows.length, targets);
    const relationship = graphOf(doc).find((obj) => obj['spdxId'] === 'urn:r');
    assert.ok(relationship);
    let reads = 0;
    Object.defineProperty(relationship, 'comment', { enumerable: true, get: () => {
      reads += 1;
      return 'no match here';
    } });
    assert.equal(shownRows(doc, rows, { query: 'openssl', type: '' }, null).length, 0);
    return reads;
  }

  it('examines the relationship once, not once per row', () => {
    assert.ok(commentReads(1) > 0);
    assert.equal(commentReads(3000), commentReads(1));
  });
});

describe('a query typed one key at a time', () => {
  const QUERIES = ['s', 'st', 'str', 'stray', 'st', 'u', 'ur', 'urn:m', ''];
  const sorted = (): ReturnType<typeof open> => {
    const page = open({ source: FANOUT });
    page.tab('relationships');
    page.click('.tabulator-header button[data-column="to"]');
    return page;
  };
  const type = (page: ReturnType<typeof open>, selector: string, query: string): string[] => {
    const field = page.find<HTMLInputElement>(selector);
    field.value = query;
    page.fire(field, 'input');
    return page.rows().map((row) => row.textContent ?? '');
  };

  for (const selector of ['input[data-role="search"]', 'input[data-role="table-search"]']) {
    it(`shows the rows of the query typed at once, in ${selector}`, () => {
      const direct = QUERIES.map((query) => type(sorted(), selector, query));
      const keyed = sorted();
      assert.deepEqual(QUERIES.map((query) => type(keyed, selector, query)), direct);
    });
  }
});

describe('the shown rows of a tab', () => {
  it('keeps them apart for each array of rows, and holds them only through that array', async () => {
    const doc = parseDocument(JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': [
      { type: 'software_Package', spdxId: 'urn:a', name: 'alpha' },
      { type: 'software_File', spdxId: 'urn:b', name: 'beta' },
    ] }));
    const view = { query: 'a', type: '', sort: null, within: '', filters: {} };
    const packages = tabRows(doc, 'packages', null);
    const files = tabRows(doc, 'files', null);
    const first = viewRows(doc, packages, view).rows;
    const other = viewRows(doc, files, view).rows;
    assert.equal(first.length + other.length, 2);
    assert.equal(viewRows(doc, packages, view).rows, first);
    assert.equal(viewRows(doc, files, view).rows, other);
    const exported = Object.entries(await import('./today/table-view.ts'));
    assert.deepEqual(exported.filter(([, value]) => typeof value !== 'function').map(([name]) => name), []);
  });
});
