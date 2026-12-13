import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveLayout, type ColumnConfig } from '../src/config/columns.ts';
import { graphOf, parseDocument, serializeDocument } from '../src/model/document.ts';
import { mount, type MountOptions } from '../src/app/mount.ts';
import type { GridTab } from '../src/model/tables.ts';
import { noticesJson } from './fixture.ts';

const SOURCE = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'doc', rootElement: ['urn:a'] },
    { type: 'software_Package', spdxId: 'urn:a', name: 'alpha', builtTime: '2026-03-01T00:00:00Z', software_attributionText: ['Thanks to A', 'Thanks to B'], software_sourceInfo: 'from the tarball' },
    { type: 'software_Package', spdxId: 'urn:b', name: 'beta', builtTime: '2025-01-01T00:00:00Z' },
    { type: 'software_Package', spdxId: 'urn:c', name: 'gamma' },
    { type: 'Annotation', spdxId: 'urn:note', subject: 'urn:a', statement: 'checked' },
    { type: 'Relationship', spdxId: 'urn:r', from: 'urn:a', relationshipType: 'dependsOn', to: ['urn:b'], security_score: 7.5 },
  ],
});

const config = (tab: GridTab, columns: ColumnConfig['tables'][GridTab] & object): ColumnConfig => ({ version: 1, tables: { [tab]: columns } });

function open(layoutConfig: ColumnConfig, tab: GridTab, mode: MountOptions['mode'] = 'edit') {
  const document = globalThis.document;
  const view = document.defaultView as Window & typeof globalThis;
  document.documentElement.lang = 'en';
  document.body.replaceChildren();
  const root = document.createElement('div');
  document.body.append(root);
  const source = parseDocument(SOURCE);
  const mounted = mount({
    root,
    document: source,
    parts: { title: 't', css: '', js: '', notices: noticesJson() },
    searchDelay: 0,
    confirm: () => false,
    attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, destroy() {} }),
    layout: resolveLayout(layoutConfig),
    mode,
  });
  root.querySelector<HTMLElement>(`button[data-role="tab"][data-tab="${tab}"]`)?.click();
  const find = <T extends Element = HTMLElement>(selector: string): T => {
    const found = root.querySelector<T>(selector);
    assert.ok(found, selector);
    return found;
  };
  const fire = (target: Element, type: string, key?: string): void => {
    const event = new view.Event(type, { bubbles: type !== 'focus', cancelable: true });
    if (key !== undefined) Object.defineProperty(event, 'key', { value: key });
    target.dispatchEvent(event);
  };
  const cell = (name: string, column: string): HTMLElement => {
    const row = [...root.querySelectorAll<HTMLElement>('tbody tr')].find((item) => item.querySelector('td[data-column="name"]')?.textContent === name);
    const found = row?.querySelector<HTMLElement>(`td[data-column="${column}"]`);
    assert.ok(found, `${name}.${column}`);
    return found;
  };
  const names = (): string[] => [...root.querySelectorAll('tbody tr')].map((row) => row.querySelector('td[data-column="name"]')?.textContent ?? '');
  const editorIn = (holder: HTMLElement): HTMLInputElement | null => holder.querySelector<HTMLInputElement>('input[data-role="cell-editor"]');
  const begin = (name: string, column: string): void => {
    fire(cell(name, column), 'click');
    fire(cell(name, column), 'click');
    fire(cell(name, column), 'dblclick');
  };
  return { root, source, mounted, find, fire, cell, names, editorIn, begin };
}

const PACKAGES = config('packages', { columns: { name: {}, builtTime: { monospace: true }, attributionText: { wrap: true }, sourceInfo: {} } });
const stored = (page: ReturnType<typeof open>, at: number, key: string): unknown => graphOf(page.mounted.getDocument())[at]?.[key];

describe('a property column in the table', () => {
  it('is headed with the full SPDX key, in the order of the file, and shows the value of each element', () => {
    const page = open(PACKAGES, 'packages');
    assert.deepEqual([...page.root.querySelectorAll('thead button[data-column]')].map((button) => button.getAttribute('data-column')), ['name', 'property:builtTime', 'property:software_attributionText', 'property:software_sourceInfo']);
    assert.equal(page.find('thead button[data-column="property:software_attributionText"]').textContent?.includes('software_attributionText'), true);
    assert.equal(page.cell('alpha', 'property:builtTime').textContent, '2026-03-01T00:00:00Z');
    assert.equal(page.cell('gamma', 'property:builtTime').textContent, '');
    assert.equal(page.cell('alpha', 'property:software_attributionText').textContent, 'Thanks to A+1');
  });

  it('applies the settings of the column to its cells', () => {
    const page = open(PACKAGES, 'packages');
    assert.equal(page.cell('alpha', 'property:builtTime').classList.contains('cell-mono'), true);
    assert.equal(page.cell('alpha', 'property:software_sourceInfo').classList.contains('cell-mono'), false);
    assert.equal(page.cell('alpha', 'property:software_attributionText').classList.contains('cell-wrap'), true);
  });

  it('draws a reference as a chip of the element it names, and a number as a number', () => {
    const notes = open(config('other', { columns: { statement: {}, subject: {} } }), 'other');
    assert.equal(notes.root.querySelector('tbody td[data-column="property:subject"] button[data-role="chip"]')?.textContent, 'alpha');
    const scores = open(config('relationships', { columns: { from: {}, score: {} } }), 'relationships');
    assert.equal(scores.root.querySelector('tbody td[data-column="property:security_score"] .cell-number')?.textContent, '7.5');
  });

  it('sorts by the heading, and hides from its column menu like any other column', () => {
    const page = open(PACKAGES, 'packages');
    page.fire(page.find('thead button[data-column="property:builtTime"]'), 'click');
    assert.deepEqual(page.names(), ['beta', 'alpha', 'gamma']);
    page.fire(page.find('thead button[data-column="property:builtTime"]'), 'click');
    assert.deepEqual(page.names(), ['alpha', 'beta', 'gamma']);
    page.fire(page.find('thead button[data-column="property:software_sourceInfo"]').parentElement as Element, 'contextmenu');
    page.fire(page.find('button[data-role="column-menu-hide"]'), 'click');
    assert.equal(page.root.querySelector('thead button[data-column="property:software_sourceInfo"]'), null);
    assert.ok(page.root.querySelector('thead button[data-role="column-strip"]'));
  });

  it('filters by the values of the column and searches its text', () => {
    const page = open(PACKAGES, 'packages');
    page.fire(page.find('thead button[data-role="column-filter"][data-filter-column="property:builtTime"]'), 'click');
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

  it('edits a scalar value in place, adds a missing one, and undoes it', () => {
    const page = open(PACKAGES, 'packages');
    page.begin('alpha', 'property:software_sourceInfo');
    const input = page.editorIn(page.cell('alpha', 'property:software_sourceInfo'));
    assert.ok(input);
    assert.equal(input.value, 'from the tarball');
    input.value = 'from git';
    page.fire(input, 'keydown', 'Enter');
    assert.equal(stored(page, 1, 'software_sourceInfo'), 'from git');
    assert.equal(page.cell('alpha', 'property:software_sourceInfo').textContent, 'from git');
    page.begin('gamma', 'property:builtTime');
    const added = page.editorIn(page.cell('gamma', 'property:builtTime'));
    assert.ok(added);
    added.value = '2027-01-01T00:00:00Z';
    page.fire(added, 'keydown', 'Enter');
    assert.equal(stored(page, 3, 'builtTime'), '2027-01-01T00:00:00Z');
    page.fire(page.find('button[data-role="undo"]'), 'click');
    assert.equal(stored(page, 3, 'builtTime'), undefined);
  });

  it('leaves a list to the inspector, which shows the property under its key', () => {
    const page = open(PACKAGES, 'packages');
    page.begin('alpha', 'property:software_attributionText');
    assert.equal(page.editorIn(page.cell('alpha', 'property:software_attributionText')), null);
    assert.ok(page.root.querySelector('#inspector textarea[data-key="software_attributionText"]'));
  });

  it('edits nothing when the page is not in edit mode', () => {
    const page = open(PACKAGES, 'packages', 'view');
    page.begin('alpha', 'property:software_sourceInfo');
    assert.equal(page.editorIn(page.cell('alpha', 'property:software_sourceInfo')), null);
    assert.equal(page.mounted.getDocument(), page.source);
  });

  it('saves the document as it was when the column only displays, sorts, filters, and hides', () => {
    const page = open(PACKAGES, 'packages');
    page.fire(page.find('thead button[data-column="property:builtTime"]'), 'click');
    page.fire(page.find('thead button[data-column="property:software_sourceInfo"]').parentElement as Element, 'contextmenu');
    page.fire(page.find('button[data-role="column-menu-hide"]'), 'click');
    assert.equal(serializeDocument(page.mounted.getDocument()), serializeDocument(parseDocument(SOURCE)));
  });
});
