import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { graphOf } from '../src/model/document.ts';
import { open, rel } from './support/table-page.ts';

describe('editing a cell in place', () => {
  const EDITABLE = JSON.stringify({
    '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
    '@graph': [
      { type: 'Person', spdxId: 'urn:ann', name: 'Ann' },
      { type: 'Person', spdxId: 'urn:bob', name: 'Bob' },
      { type: 'software_Package', spdxId: 'urn:fw', name: 'firmware', software_packageVersion: '1.0', suppliedBy: 'urn:ann', originatedBy: ['urn:ann'], software_primaryPurpose: 'firmware', verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: 'ab' }] },
      { type: 'software_File', spdxId: 'urn:file', name: 'boot.bin', software_copyrightText: 'one\ntwo' },
      rel('urn:r1', 'urn:fw', 'contains', ['urn:file']),
    ],
  });
  const edit = () => open(EDITABLE, { mode: 'edit' });
  type Page = ReturnType<typeof open>;
  const stored = (page: Page, at: number, key: string): unknown => graphOf(page.mounted.getDocument())[at]?.[key];
  const editorIn = (holder: HTMLElement): HTMLInputElement | null => holder.querySelector<HTMLInputElement>('input[data-role="cell-editor"]');
  const begin = (page: Page, name: string, column: string): HTMLInputElement => {
    page.fire(page.cell(name, column), 'click');
    page.fire(page.cell(name, column), 'click');
    page.fire(page.cell(name, column), 'dblclick');
    const input = editorIn(page.cell(name, column));
    assert.ok(input, `${name}.${column} has no editor`);
    return input;
  };
  const undoDisabled = (page: Page): boolean => page.find<HTMLButtonElement>('button[data-role="undo"]').disabled;

  it('opens an editor with the stored value on a double click and commits on Enter as one history step', () => {
    const page = edit();
    const input = begin(page, 'firmware', 'version');
    assert.equal(input.value, '1.0');
    assert.equal(input.getAttribute('aria-label'), 'Edit: software_packageVersion');
    input.value = '2.0';
    page.fire(input, 'keydown', 'Enter');
    assert.equal(stored(page, 2, 'software_packageVersion'), '2.0');
    assert.equal(page.cell('firmware', 'version').textContent, '2.0');
    assert.equal(page.inspected(), 'firmware');
    assert.equal(page.find<HTMLTextAreaElement>('#inspector textarea[data-key="software_packageVersion"]').value, '2.0');
    page.click('button[data-role="undo"]');
    assert.equal(stored(page, 2, 'software_packageVersion'), '1.0');
    assert.equal(undoDisabled(page), true);
  });

  it('commits when the editor loses the focus, and refreshes the validation', () => {
    const page = edit();
    const input = begin(page, 'firmware', 'purpose');
    input.value = 'not-a-purpose';
    page.fire(input, 'blur');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'not-a-purpose');
    assert.ok([...page.root.querySelectorAll('#validation [data-role="issue"]')].some((issue) => issue.textContent?.includes('software_primaryPurpose')));
  });

  it('cancels on Escape, and commits nothing for an unchanged value', () => {
    const page = edit();
    const cancelled = begin(page, 'firmware', 'version');
    cancelled.value = '9.9';
    page.fire(cancelled, 'keydown', 'Escape');
    assert.equal(editorIn(page.cell('firmware', 'version')) === cancelled, true);
    assert.equal(page.root.querySelector<HTMLElement>('.table-floating [data-role="combobox-list"]')?.hidden, true);
    page.fire(cancelled, 'keydown', 'Escape');
    assert.equal(editorIn(page.cell('firmware', 'version')) === null, true);
    assert.equal(page.cell('firmware', 'version').textContent, '1.0');
    const same = begin(page, 'firmware', 'version');
    page.fire(same, 'keydown', 'Enter');
    assert.equal(page.cell('firmware', 'version').textContent, '1.0');
    assert.equal(stored(page, 2, 'software_packageVersion'), '1.0');
    assert.equal(undoDisabled(page), true);
  });

  it('offers the values that the document stores under a text property, in the cell and in the inspector', () => {
    const page = edit();
    const input = begin(page, 'firmware', 'version');
    const options = (scope: string): (string | undefined)[][] => [...page.root.querySelectorAll<HTMLElement>(`${scope} [data-role="combobox-option"]`)].map((item) => [item.textContent ?? '', item.dataset['count']]);
    assert.equal(input.getAttribute('role'), 'combobox');
    assert.deepEqual(options('.table-floating'), [['1.0', '1']]);
    page.fire(input, 'keydown', 'Escape');
    page.fire(input, 'keydown', 'Escape');
    const area = page.find<HTMLTextAreaElement>('#inspector textarea[data-key="suppliedBy"]');
    page.fire(area, 'focus');
    assert.deepEqual(options('#inspector'), [['urn:ann', '1']]);
  });

  it('adds a property that the element lacks', () => {
    const page = edit();
    const home = begin(page, 'firmware', 'homePage');
    home.value = 'https://fw.example';
    page.fire(home, 'keydown', 'Enter');
    assert.equal(stored(page, 2, 'software_homePage'), 'https://fw.example');
    page.tab('files');
    const input = begin(page, 'boot.bin', 'contentType');
    assert.equal(input.value, '');
    input.value = 'application/octet-stream';
    page.fire(input, 'keydown', 'Enter');
    assert.equal(stored(page, 3, 'contentType'), 'application/octet-stream');
  });

  it('edits a single reference as its identifier', () => {
    const page = edit();
    const input = begin(page, 'firmware', 'supplier');
    assert.equal(input.value, 'urn:ann');
    input.value = 'urn:bob';
    page.fire(input, 'keydown', 'Enter');
    assert.equal(stored(page, 2, 'suppliedBy'), 'urn:bob');
    assert.equal(page.cell('firmware', 'supplier').textContent, 'Bob');
  });

  it('keeps an identifier that would be empty or that another object carries', () => {
    const page = edit();
    for (const refused of ['', 'urn:ann']) {
      const input = begin(page, 'firmware', 'id');
      input.value = refused;
      page.fire(input, 'keydown', 'Enter');
      assert.equal(stored(page, 2, 'spdxId'), 'urn:fw');
      assert.equal(page.cell('firmware', 'id').textContent, 'urn:fw');
    }
    assert.equal(undoDisabled(page), true);
  });

  it('selects the row and leaves a list, an overflow cell, and a text of several lines to the inspector', () => {
    const page = edit();
    page.fire(page.cell('firmware', 'originator'), 'dblclick');
    assert.equal(editorIn(page.cell('firmware', 'originator')), null);
    assert.equal(page.row('firmware').getAttribute('aria-selected'), 'true');
    assert.ok(page.root.querySelector('#inspector textarea[data-key="originatedBy"]'));
    page.tab('files');
    page.fire(page.cell('boot.bin', 'copyright'), 'dblclick');
    assert.equal(editorIn(page.cell('boot.bin', 'copyright')), null);
    assert.equal(page.inspected(), 'boot.bin');
  });

  it('takes the double click that the popup of an overflow cell received', () => {
    const page = edit();
    page.click('td[data-column="hashes"] button[data-role="cell-overflow"]');
    page.fire(page.find('[data-role="cell-popup"]'), 'dblclick');
    assert.equal(page.root.querySelectorAll('[data-role="cell-popup"]').length, 0);
    assert.equal(page.row('firmware').getAttribute('aria-selected'), 'true');
    assert.ok(page.root.querySelector('#inspector textarea[data-key="verifiedUsing"]'));
  });

  it('selects the row again when a chip of the cell took the clicks', () => {
    const page = edit();
    page.click('td[data-column="supplier"] button[data-role="chip"]');
    assert.equal(page.inspected(), 'Ann');
    page.fire(page.cell('firmware', 'supplier'), 'dblclick');
    assert.ok(editorIn(page.cell('firmware', 'supplier')));
    assert.equal(page.inspected(), 'firmware');
  });

  it('opens no editor for a derived cell, for the package name, and for the row menu', () => {
    const page = edit();
    for (const column of ['files', 'dependencies', 'declared', 'notice', 'name']) {
      page.fire(page.cell('firmware', column), 'dblclick');
      assert.equal(editorIn(page.cell('firmware', column)), null, column);
    }
    const menu = page.row('firmware').querySelector<HTMLElement>('td.menu-cell');
    assert.ok(menu);
    page.fire(menu, 'dblclick');
    assert.equal(page.root.querySelector('input[data-role="cell-editor"]'), null);
    assert.equal(page.page(), 'table');
  });

  it('only selects the row on a single click', () => {
    const page = edit();
    page.fire(page.row('firmware'), 'click');
    assert.equal(page.row('firmware').getAttribute('aria-selected'), 'true');
    assert.equal(page.root.querySelector('input[data-role="cell-editor"]'), null);
  });

  it('offers the vocabulary of an enum property in the cell and writes the chosen value', () => {
    const page = edit();
    const input = begin(page, 'firmware', 'purpose');
    assert.equal(input.getAttribute('role'), 'combobox');
    page.fire(input, 'focus');
    const options = (): string[] => [...page.root.querySelectorAll('.table-floating [data-role="combobox-option"]')].map((item) => item.textContent ?? '');
    assert.ok(options().length > 20);
    assert.ok(options().includes('install'));
    input.value = 'ins';
    page.fire(input, 'input');
    assert.deepEqual(options(), ['install']);
    page.click('.table-floating [data-role="combobox-option"]');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'install');
    assert.equal(page.cell('firmware', 'purpose').textContent, 'install');
    assert.equal(page.root.querySelector('[data-role="combobox-list"]'), null);
    page.click('button[data-role="undo"]');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'firmware');
    assert.equal(undoDisabled(page), true);
  });

  it('offers the same vocabulary in the inspector, takes text outside it, and restores the value on Escape', () => {
    const page = edit();
    page.fire(page.row('firmware'), 'click');
    const field = (): HTMLInputElement => page.find<HTMLInputElement>('#inspector input[data-key="software_primaryPurpose"]');
    assert.equal(field().getAttribute('role'), 'combobox');
    assert.equal(field().value, 'firmware');
    page.fire(field(), 'focus');
    assert.ok([...page.root.querySelectorAll('#inspector [data-role="combobox-option"]')].some((item) => item.textContent === 'install'));
    field().value = 'ins';
    page.fire(field(), 'input');
    page.fire(field(), 'keydown', 'ArrowDown');
    page.fire(field(), 'keydown', 'Enter');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'install');
    assert.equal(field().value, 'install');
    field().value = 'homemade';
    page.fire(field(), 'blur');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'homemade');
    assert.ok([...page.root.querySelectorAll('#validation [data-role="issue"]')].some((issue) => issue.textContent?.includes('software_primaryPurpose')));
    field().value = 'abandoned';
    page.fire(field(), 'keydown', 'Escape');
    page.fire(field(), 'keydown', 'Escape');
    assert.equal(field().value, 'homemade');
    page.fire(field(), 'blur');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'homemade');
  });

  it('keeps the vocabulary closed and the value unchanged in View', () => {
    const page = open(EDITABLE);
    page.fire(page.row('firmware'), 'click');
    const field = page.find<HTMLInputElement>('#inspector input[data-key="software_primaryPurpose"]');
    assert.equal(field.hasAttribute('readonly'), true);
    page.fire(field, 'focus');
    assert.equal(page.root.querySelector('[data-role="combobox-list"]'), null);
    field.value = 'install';
    page.fire(field, 'blur');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'firmware');
  });

  it('opens no editor in View and shows the notice', () => {
    const page = open(EDITABLE);
    page.fire(page.cell('firmware', 'version'), 'dblclick');
    assert.equal(editorIn(page.cell('firmware', 'version')), null);
    assert.equal(page.find('[data-role="view-notice"]').hidden, false);
    assert.equal(stored(page, 2, 'software_packageVersion'), '1.0');
  });
});
