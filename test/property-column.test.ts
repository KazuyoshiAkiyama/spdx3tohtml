import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveLayout } from '../src/config/columns.ts';
import type { ColumnConfig } from '../src/config/schema.ts';
import { parseDocument } from '../src/model/document.ts';
import { mount, type MountOptions } from '../src/app/mount.ts';
import type { GridTab } from '../src/model/tabs.ts';
import { indented } from './fixture.ts';
import { docOf, fire, openEditor, stored, undoDisabled } from './support/table-page.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { freshRoot, pageParts, finder } from './support/page.ts';
import { mountPlainGrid } from './support/plain-grid.ts';

const SOURCE = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'doc', rootElement: ['urn:a'] },
    { type: 'software_Package', spdxId: 'urn:a', name: 'alpha', builtTime: '2026-03-01T00:00:00Z', software_attributionText: ['Thanks to A', 'Thanks to B'], software_sourceInfo: 'from the tarball' },
    { type: 'software_Package', spdxId: 'urn:b', name: 'beta', builtTime: '2025-01-01T00:00:00Z', software_attributionText: 'Thanks to C' },
    { type: 'software_Package', spdxId: 'urn:c', name: 'gamma' },
    { type: 'Annotation', spdxId: 'urn:note', subject: 'urn:a', statement: 'checked' },
    { type: 'Relationship', spdxId: 'urn:r', from: 'urn:a', relationshipType: 'dependsOn', to: ['urn:b'], security_score: 7.5 },
    { type: 'expandedlicensing_ListedLicense', spdxId: 'urn:mit', name: 'MIT', simplelicensing_licenseText: 'MIT text', expandedlicensing_isOsiApproved: true },
  ],
});

const config = (tab: GridTab, columns: ColumnConfig['tables'][GridTab] & object): ColumnConfig => ({ version: 1, tables: { [tab]: columns } });

function open(layoutConfig: ColumnConfig, tab: GridTab, mode: MountOptions['mode'] = 'edit', text: string = SOURCE) {
  const root = freshRoot();
  const source = parseDocument(text);
  const mounted = mount({
    root,
    document: source,
    parts: pageParts(),
    searchDelay: 0,
    grid: mountPlainGrid,
    attachGraph: () => fakeGraph(),
    layout: resolveLayout(layoutConfig),
    mode,
  });
  root.querySelector<HTMLElement>(`button[data-role="tab"][data-tab="${tab}"]`)?.click();
  const find = finder(root);
  const cell = (name: string, column: string): HTMLElement => {
    const row = [...root.querySelectorAll<HTMLElement>('.tabulator-tableholder .tabulator-row')].find((item) => item.querySelector('.tabulator-cell[tabulator-field="c-name"]')?.textContent === name);
    const found = row?.querySelector<HTMLElement>(`.tabulator-cell[tabulator-field="c-${column}"]`);
    assert.ok(found, `${name}.${column}`);
    return found;
  };
  const names = (): string[] => [...root.querySelectorAll('.tabulator-tableholder .tabulator-row')].map((row) => row.querySelector('.tabulator-cell[tabulator-field="c-name"]')?.textContent ?? '');
  const begin = (name: string, column: string): HTMLInputElement | null => openEditor(cell(name, column));
  return { root, source, mounted, find, fire, cell, names, begin };
}

const PACKAGES = config('packages', { columns: { name: {}, builtTime: { monospace: true }, attributionText: { wrap: true }, sourceInfo: {} } });

describe('a property column in the table', () => {
  it('is headed with the full SPDX key and no level, in the order of the file, and shows the value of each element', () => {
    const page = open(PACKAGES, 'packages');
    assert.deepEqual([...page.root.querySelectorAll('.tabulator-header button[data-column]')].map((button) => button.getAttribute('data-column')), ['name', 'property:builtTime', 'property:software_attributionText', 'property:software_sourceInfo']);
    assert.equal(page.find('.tabulator-header button[data-column="property:software_attributionText"]').textContent?.includes('software_attributionText'), true);
    assert.equal(page.find('.tabulator-header button[data-column="property:builtTime"]').closest('.tabulator-col')?.hasAttribute('data-level'), false);
    assert.equal(page.cell('alpha', 'property:builtTime').textContent, '2026-03-01T00:00:00Z');
    assert.equal(page.cell('gamma', 'property:builtTime').textContent, '');
    assert.equal(page.cell('alpha', 'property:software_attributionText').textContent, 'Thanks to A+1');
    assert.equal(page.find('button[data-role="tab"][data-tab="packages"] .tab-count').textContent, '3');
  });

  it('applies the settings of the column to its cells', () => {
    const page = open(PACKAGES, 'packages');
    assert.equal(page.cell('alpha', 'property:builtTime').classList.contains('cell-mono'), true);
    assert.equal(page.cell('alpha', 'property:software_sourceInfo').classList.contains('cell-mono'), false);
    assert.equal(page.cell('alpha', 'property:software_attributionText').classList.contains('cell-wrap'), true);
  });

  it('draws a reference as a chip of the element it names, and a number as a number', () => {
    const notes = open(config('other', { columns: { statement: {}, subject: {} } }), 'other');
    assert.equal(notes.root.querySelector('.tabulator-tableholder .tabulator-cell[tabulator-field="c-property:subject"] button[data-role="chip"]')?.textContent, 'alpha');
    const scores = open(config('relationships', { columns: { from: {}, score: {} } }), 'relationships');
    assert.equal(scores.root.querySelector('.tabulator-tableholder .tabulator-cell[tabulator-field="c-property:security_score"] .cell-number')?.textContent, '7.5');
  });

  it('shows a boolean, an object, and a value whose shape the schema does not expect, and keeps an outside reference as text', () => {
    const odd = JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': [
        { type: 'software_Package', spdxId: 'urn:p1', name: 'one', builtTime: ['2024-01-01', '2024-02-02'], releaseTime: 20240101, ai_energyConsumption: { notes: { deep: true } }, software_contentIdentifier: [{ type: 'software_ContentIdentifier', software_contentIdentifierType: 'gitoid', software_contentIdentifierValue: 'gitoid:blob:sha1:abc' }] },
        { type: 'software_Package', spdxId: 'urn:p2', name: 'two', builtTime: { when: 'yesterday' }, software_attributionText: 'Only one notice' },
        { type: 'software_File', spdxId: 'urn:f1', name: 'a.c', software_byteRange: { type: 'PositiveIntegerRange', beginIntegerRange: 1, endIntegerRange: 9, tags: ['a', 'b'], deep: { x: 1 } } },
        { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:mit', simplelicensing_licenseExpression: 'MIT', expandedlicensing_isOsiApproved: true },
        { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:odd', simplelicensing_licenseExpression: 'ODD', expandedlicensing_isOsiApproved: false },
        { type: 'Annotation', spdxId: 'urn:a1', subject: 'urn:nowhere', statement: 'stale' },
        { type: 'software_Sbom', spdxId: 'urn:sbom', name: 'sbom', rootElement: ['urn:p1', 'urn:gone'] },
      ],
    });
    const page = open({ version: 1, tables: {
      packages: { columns: { name: {}, builtTime: {}, releaseTime: {}, energyConsumption: {}, contentIdentifier: {}, attributionText: {} } },
      files: { columns: { name: {}, byteRange: {} } },
      licenses: { columns: { name: {}, isOsiApproved: {} } },
      other: { columns: { name: {}, subject: {}, rootElement: {} } },
    } }, 'packages', 'view', odd);
    const shown = (column: string): string[] => [...page.root.querySelectorAll<HTMLElement>(`.tabulator-tableholder .tabulator-cell[tabulator-field="c-property:${column}"]`)].map((held) => held.querySelector<HTMLElement>('button[data-role="cell-overflow"]')?.title ?? held.textContent ?? '');
    assert.deepEqual(shown('builtTime'), ['2024-01-01\n2024-02-02', '{when: yesterday}']);
    assert.deepEqual(shown('releaseTime'), ['20240101', '']);
    assert.deepEqual(shown('ai_energyConsumption'), ['{…}', '']);
    assert.deepEqual(shown('software_contentIdentifier'), ['software_ContentIdentifier (software_contentIdentifierType: gitoid, software_contentIdentifierValue: gitoid:blob:sha1:abc)', '']);
    assert.deepEqual(shown('software_attributionText'), ['', 'Only one notice']);
    assert.deepEqual([...page.root.querySelectorAll('.tabulator-tableholder .tabulator-cell[tabulator-field="c-property:software_attributionText"] button[data-role="cell-overflow"]')].map((button) => button.textContent), ['Only one notice']);
    page.fire(page.find('button[data-tab="files"]'), 'click');
    assert.deepEqual(shown('software_byteRange'), ['PositiveIntegerRange (beginIntegerRange: 1, endIntegerRange: 9, tags: [a, b])']);
    page.fire(page.find('button[data-tab="licenses"]'), 'click');
    assert.deepEqual(shown('expandedlicensing_isOsiApproved'), ['true', 'false']);
    page.fire(page.find('button[data-tab="other"]'), 'click');
    const chips = (column: string): [boolean, string][] => [...page.root.querySelectorAll(`.tabulator-tableholder .tabulator-cell[tabulator-field="c-property:${column}"] .chip`)].map((chip) => [chip.matches('[data-role="chip"]'), chip.textContent ?? '']);
    assert.deepEqual(chips('subject'), [[false, 'urn:nowhere']]);
    assert.deepEqual(chips('rootElement'), [[true, 'one'], [false, 'urn:gone']]);
  });

  it('sorts by the heading, and hides from its column menu like any other column', () => {
    const page = open(PACKAGES, 'packages');
    page.fire(page.find('.tabulator-header button[data-column="property:builtTime"]'), 'click');
    assert.deepEqual(page.names(), ['beta', 'alpha', 'gamma']);
    page.fire(page.find('.tabulator-header button[data-column="property:builtTime"]'), 'click');
    assert.deepEqual(page.names(), ['alpha', 'beta', 'gamma']);
    page.fire(page.find('.tabulator-header button[data-column="property:software_sourceInfo"]').parentElement as Element, 'contextmenu');
    page.fire(page.find('button[data-role="column-menu-hide"]'), 'click');
    assert.equal(page.root.querySelector('.tabulator-header button[data-column="property:software_sourceInfo"]'), null);
    assert.ok(page.root.querySelector('.tabulator-header button[data-role="column-strip"]'));
  });

  it('offers the elements a list of references names as filter values', () => {
    const people = docOf([
      { type: 'Person', spdxId: 'urn:ann', name: 'Ann' },
      { type: 'software_File', spdxId: 'urn:a', name: 'a.c', originatedBy: ['urn:ann'] },
      { type: 'software_File', spdxId: 'urn:b', name: 'b.c' },
    ]);
    const page = open(config('files', { columns: { name: {}, originatedBy: {} } }), 'files', 'edit', people);
    page.fire(page.find('.tabulator-header button[data-role="column-filter"][data-filter-column="property:originatedBy"]'), 'click');
    assert.deepEqual([...page.root.querySelectorAll('[data-role="filter-values"] li')].map((item) => item.textContent), ['Ann1', '(blank)1']);
  });

  it('filters by the values of a text column, offers none for a list of text, and searches its text', () => {
    const page = open(PACKAGES, 'packages');
    const filter = (column: string): void => {
      page.fire(page.find(`.tabulator-header button[data-role="column-filter"][data-filter-column="${column}"]`), 'click');
    };
    filter('property:software_attributionText');
    assert.equal(page.root.querySelector('[data-role="filter-values"]'), null);
    filter('property:software_sourceInfo');
    assert.ok(page.root.querySelector('[data-role="filter-values"]'));
    filter('property:builtTime');
    assert.deepEqual([...page.root.querySelectorAll('[data-role="filter-values"] li')].map((item) => item.textContent), ['2025-01-01T00:00:00Z1', '2026-03-01T00:00:00Z1', '(blank)1']);
    const text = page.find<HTMLInputElement>('input[data-role="filter-contains"]');
    text.value = '2025';
    page.fire(text, 'input');
    page.fire(page.find('[data-role="filter-popup"]'), 'submit');
    assert.deepEqual(page.names(), ['beta']);
    page.fire(page.find('button[data-role="filters-clear"]'), 'click');
    const search = page.find<HTMLInputElement>('input[data-role="table-search"]');
    search.value = 'tarball';
    page.fire(search, 'input');
    assert.deepEqual(page.names(), ['alpha']);
  });

  it('offers filter values for an object column but none for a list of objects', () => {
    const energy = docOf([{ type: 'ai_AIPackage', spdxId: 'urn:m', name: 'model', ai_energyConsumption: { type: 'ai_EnergyConsumption' }, software_contentIdentifier: [{ type: 'software_ContentIdentifier', software_contentIdentifierType: 'gitoid', software_contentIdentifierValue: 'abc' }] }]);
    const page = open(config('packages', { columns: { name: {}, energyConsumption: {}, contentIdentifier: {} } }), 'packages', 'edit', energy);
    page.fire(page.find('.tabulator-header button[data-role="column-filter"][data-filter-column="property:ai_energyConsumption"]'), 'click');
    assert.ok(page.root.querySelector('[data-role="filter-values"]'));
    page.fire(page.find('.tabulator-header button[data-role="column-filter"][data-filter-column="property:software_contentIdentifier"]'), 'click');
    assert.ok(page.root.querySelector('[data-role="filter-popup"]'));
    assert.equal(page.root.querySelector('[data-role="filter-values"]'), null);
  });

  it('edits a scalar value in place, adds a missing one, and undoes it', () => {
    const page = open(PACKAGES, 'packages');
    const input = page.begin('alpha', 'property:software_sourceInfo');
    assert.ok(input);
    assert.equal(input.value, 'from the tarball');
    input.value = 'from git';
    page.fire(input, 'keydown', 'Enter');
    assert.equal(stored(page, 1, 'software_sourceInfo'), 'from git');
    assert.equal(page.cell('alpha', 'property:software_sourceInfo').textContent, 'from git');
    const added = page.begin('gamma', 'property:builtTime');
    assert.ok(added);
    added.value = '2027-01-01T00:00:00Z';
    page.fire(added, 'keydown', 'Enter');
    assert.equal(stored(page, 3, 'builtTime'), '2027-01-01T00:00:00Z');
    page.fire(page.find('button[data-role="undo"]'), 'click');
    assert.equal(stored(page, 3, 'builtTime'), undefined);
  });

  it('adds a missing value as text, with no candidates, for an element whose class the schema does not know', () => {
    const custom = docOf([{ type: 'x_Custom', spdxId: 'urn:x', name: 'custom' }]);
    const page = open(config('other', { columns: { name: {}, statement: {} } }), 'other', 'edit', custom);
    const input = page.begin('custom', 'property:statement');
    assert.ok(input);
    assert.equal(input.value, '');
    page.fire(input, 'focus');
    assert.equal(page.root.querySelector('[data-role="combobox-list"]'), null);
    input.value = 'noted';
    page.fire(input, 'keydown', 'Enter');
    assert.equal(stored(page, 0, 'statement'), 'noted');
  });

  it('edits a number as a number, writes a whole number and then a fraction, and commits nothing for the same number or for text that is not one', () => {
    const scores = open(config('relationships', { columns: { from: {}, score: {} } }), 'relationships');
    const score = (): HTMLElement => scores.find('.tabulator-tableholder .tabulator-cell[tabulator-field="c-property:security_score"]');
    const typed = (text: string): void => {
      const input = openEditor(score());
      assert.ok(input);
      assert.notEqual(input.type, 'checkbox');
      assert.equal(input.value, String(stored(scores, 5, 'security_score')));
      input.value = text;
      scores.fire(input, 'keydown', 'Enter');
    };
    typed('7.50');
    assert.equal(undoDisabled(scores), true);
    for (const refused of ['three', 'abc', '', '1e999']) {
      typed(refused);
      assert.equal(stored(scores, 5, 'security_score'), 7.5);
      assert.equal(score().textContent, '7.5');
    }
    assert.equal(undoDisabled(scores), true);
    typed('3');
    typed('3.0');
    scores.fire(scores.find('button[data-role="undo"]'), 'click');
    assert.equal(stored(scores, 5, 'security_score'), 7.5);
    assert.equal(undoDisabled(scores), true);
    typed('4.5');
    assert.equal(stored(scores, 5, 'security_score'), 4.5);
    typed('8');
    assert.equal(stored(scores, 5, 'security_score'), 8);
    typed('4.5');
    assert.equal(stored(scores, 5, 'security_score'), 4.5);
  });

  it('edits a boolean as a checkbox, and commits nothing for Enter on a box left unchecked', () => {
    const licenses = open(config('licenses', { columns: { name: {}, isOsiApproved: {} } }), 'licenses');
    const check = licenses.begin('MIT', 'property:expandedlicensing_isOsiApproved');
    assert.ok(check);
    assert.equal(check.type, 'checkbox');
    assert.equal(check.checked, true);
    licenses.fire(check, 'keydown', 'Enter');
    assert.equal(undoDisabled(licenses), true);
    const box = licenses.begin('MIT', 'property:expandedlicensing_isOsiApproved');
    assert.ok(box);
    box.checked = false;
    licenses.fire(box, 'blur');
    assert.equal(stored(licenses, 6, 'expandedlicensing_isOsiApproved'), false);
    const unchecked = licenses.begin('MIT', 'property:expandedlicensing_isOsiApproved');
    assert.ok(unchecked);
    assert.equal(unchecked.checked, false);
    licenses.fire(unchecked, 'keydown', 'Enter');
    licenses.fire(licenses.find('button[data-role="undo"]'), 'click');
    assert.equal(stored(licenses, 6, 'expandedlicensing_isOsiApproved'), true);
    assert.equal(undoDisabled(licenses), true);
  });

  it('refuses a fraction in an integer property and ends the edit with the old cell, takes a negative whole number, and adds nothing for text that is not a number', () => {
    const sized = docOf([{ type: 'dataset_DatasetPackage', spdxId: 'urn:data', name: 'data', dataset_datasetSize: 10 }, { type: 'dataset_DatasetPackage', spdxId: 'urn:none', name: 'unsized' }]);
    const page = open(config('other', { columns: { name: {}, datasetSize: {} } }), 'other', 'edit', sized);
    const typed = (name: string, text: string): void => {
      const input = page.begin(name, 'property:dataset_datasetSize');
      assert.ok(input);
      input.value = text;
      page.fire(input, 'keydown', 'Enter');
    };
    for (const [text, kept] of [['3.5', 10], ['12', 12], ['-3', -3]] as const) {
      typed('data', text);
      assert.equal(stored(page, 0, 'dataset_datasetSize'), kept);
      assert.equal(page.cell('data', 'property:dataset_datasetSize').textContent, String(kept), text);
    }
    typed('unsized', 'x');
    assert.equal(stored(page, 1, 'dataset_datasetSize'), undefined);
    assert.equal(page.cell('unsized', 'property:dataset_datasetSize').querySelector('input'), null);
  });

  it('leaves null, and an object property that the element lacks, to the inspector', () => {
    const odd = docOf([{ type: 'ai_AIPackage', spdxId: 'urn:p', name: 'one', builtTime: null }]);
    const page = open(config('packages', { columns: { name: {}, builtTime: {}, energyConsumption: {} } }), 'packages', 'edit', odd);
    for (const column of ['property:builtTime', 'property:ai_energyConsumption']) {
      assert.equal(page.begin('one', column), null, column);
    }
  });

  it('leaves a list to the inspector, which shows the property under its key, and opens the folded side panel for a blank list', () => {
    const page = open(PACKAGES, 'packages');
    for (const name of ['alpha', 'beta']) {
      assert.equal(page.begin(name, 'property:software_attributionText'), null, name);
      assert.ok(page.root.querySelector('#inspector textarea[data-key="software_attributionText"]'), name);
    }
    page.fire(page.find('button[data-role="side-collapse"]'), 'click');
    assert.equal(page.find('.shell').getAttribute('data-collapsed'), 'on');
    page.begin('gamma', 'property:software_attributionText');
    assert.equal(page.find('.shell').getAttribute('data-collapsed'), 'off');
  });

  it('edits nothing when the page is not in edit mode', () => {
    const page = open(PACKAGES, 'packages', 'view');
    assert.equal(page.begin('alpha', 'property:software_sourceInfo'), null);
    assert.equal(page.mounted.getDocument(), page.source);
  });

  it('leaves the document as it was when the column only displays, sorts, filters, and hides', () => {
    const page = open(PACKAGES, 'packages');
    page.fire(page.find('.tabulator-header button[data-column="property:builtTime"]'), 'click');
    page.fire(page.find('.tabulator-header button[data-column="property:software_sourceInfo"]').parentElement as Element, 'contextmenu');
    page.fire(page.find('button[data-role="column-menu-hide"]'), 'click');
    assert.equal(indented(page.mounted.getDocument()), indented(parseDocument(SOURCE)));
  });
});

describe('a header query typed one key at a time on a sorted column of numbers and texts', () => {
  const SCORES: readonly (readonly [number | string, string])[] = [['1.10x', 'ab'], [1.3, 'ab'], [1.3, 'a'], ['1.10x', 'a'], [1.25, 'ab'], [1.3, 'ab'], [1.3, 'a'], [1.3, 'ab'], [1.05, 'ab']];
  const text = JSON.stringify({
    '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
    '@graph': [
      { type: 'software_Package', spdxId: 'urn:p', name: 'p' },
      ...SCORES.map(([score, comment], at) => ({ type: 'Relationship', spdxId: `urn:r${at}`, from: 'urn:p', to: ['urn:p'], relationshipType: 'other', security_score: score, comment })),
    ],
  });
  const scores = (queries: readonly string[], sortFirst: boolean): string[] => {
    const page = open(config('relationships', { columns: { from: {}, score: {} } }), 'relationships', 'view', text);
    const sort = (): boolean => page.fire(page.find('.tabulator-header button[data-column="property:security_score"]'), 'click');
    if (sortFirst) sort();
    const search = page.find<HTMLInputElement>('input[data-role="search"]');
    for (const query of queries) {
      search.value = query;
      page.fire(search, 'input');
    }
    if (!sortFirst) sort();
    return [...page.root.querySelectorAll('.tabulator-tableholder .tabulator-cell[tabulator-field="c-property:security_score"]')].map((cell) => cell.textContent ?? '');
  };

  it('shows the rows in the order of a sort after the query', () => {
    const sorted = scores(['ab'], false);
    assert.deepEqual(scores(['ab'], true), sorted);
    assert.deepEqual(scores(['a', 'ab'], true), sorted);
  });
});
