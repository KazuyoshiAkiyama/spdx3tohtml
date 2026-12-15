import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { openCellEditor, type InPlaceEditor } from '../src/app/cell-editor.ts';
import { cellEditor, parseNumber, pastedValue, type CellValue } from '../src/model/cell-edit.ts';
import { parseDocument } from '../src/model/document.ts';
import { RELATIONSHIP_TYPES } from '../src/model/schema-facts.generated.ts';
import { cellSource, tabRows } from '../src/model/tables.ts';

const DOC = parseDocument(JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'software_Package', spdxId: 'urn:p', name: 'pkg', software_packageVersion: '1.0', suppliedBy: 'urn:a', originatedBy: ['urn:a'], software_copyrightText: 'one\ntwo', verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: 'ab' }] },
    { type: 'ai_AIPackage', spdxId: 'urn:ai', name: 'model', ai_autonomyType: 'yes' },
    { type: 'software_Snippet', spdxId: 'urn:s', software_snippetFromFile: { type: 'software_File', spdxId: 'urn:inline' } },
    { type: 'Relationship', spdxId: 'urn:r', from: 'urn:p', to: ['urn:ai', 'urn:s'], relationshipType: 'contains' },
    { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:l', simplelicensing_licenseExpression: 'MIT' },
    { type: 'Annotation', spdxId: 'urn:n', statement: 'reviewed', annotationType: 'review', subject: 'urn:p' },
    { type: 'x_Custom', '@id': 'urn:x', count: 3, done: true, nothing: null },
  ],
}));

describe('cell source', () => {
  const sourceOf = (tab: Parameters<typeof tabRows>[1], row: number, column: string) => {
    const cells: Record<string, Parameters<typeof cellSource>[0]> = tabRows(DOC, tab, null)[row]?.cells ?? {};
    return cellSource(cells[column]);
  };

  it('names the element and the property behind a cell that shows one property', () => {
    assert.deepEqual(sourceOf('packages', 0, 'version'), { index: 0, key: 'software_packageVersion' });
    assert.deepEqual(sourceOf('packages', 0, 'purpose'), { index: 0, key: 'software_primaryPurpose' });
    assert.deepEqual(sourceOf('packages', 0, 'supplier'), { index: 0, key: 'suppliedBy' });
    assert.deepEqual(sourceOf('packages', 0, 'hashes'), { index: 0, key: 'verifiedUsing' });
    assert.deepEqual(sourceOf('packages', 0, 'id'), { index: 0, key: 'spdxId' });
    assert.deepEqual(sourceOf('relationships', 1, 'from'), { index: 3, key: 'from' });
    assert.deepEqual(sourceOf('relationships', 1, 'to'), { index: 3, key: 'to' });
    assert.deepEqual(sourceOf('relationships', 0, 'relationshipType'), { index: 3, key: 'relationshipType' });
    const other = tabRows(DOC, 'other', null);
    const annotation = other.find((row) => row.index === 5);
    const custom = other.find((row) => row.index === 6);
    assert.deepEqual(cellSource(annotation?.cells.summary), { index: 5, key: 'statement' });
    assert.deepEqual(cellSource(custom?.cells.id), { index: 6, key: '@id' });
    assert.equal(cellSource(custom?.cells.summary), undefined);
  });

  it('gives no source to a derived cell, an aggregated cell, or a name that is the link to a graph', () => {
    for (const column of ['name', 'declared', 'concluded', 'purl', 'cpe', 'notice', 'files', 'dependencyCount', 'dependencies', 'vulnerabilities']) {
      assert.equal(sourceOf('packages', 0, column), undefined, column);
    }
    for (const column of ['name', 'kind', 'package', 'declared']) assert.equal(sourceOf('files', 0, column), undefined, column);
    for (const column of ['name', 'usedBy']) assert.equal(sourceOf('licenses', 0, column), undefined, column);
    assert.equal(sourceOf('relationships', 0, 'class'), undefined);
  });
});

describe('cell editor of a property', () => {
  const at = (index: number, key: string) => cellEditor(DOC, { index, key });

  it('edits a string, a single reference, and an enum value as text, with the values of the document as candidates', () => {
    assert.deepEqual(at(0, 'software_packageVersion'), { kind: 'text', value: '1.0', candidates: [{ value: '1.0', count: 1 }] });
    assert.deepEqual(at(0, 'suppliedBy'), { kind: 'text', value: 'urn:a', candidates: [{ value: 'urn:a', count: 1 }] });
    const relationshipType = at(3, 'relationshipType');
    assert.equal(relationshipType.kind === 'text' && relationshipType.value, 'contains');
    const offered = relationshipType.kind === 'text' ? relationshipType.candidates : [];
    assert.deepEqual(offered.map((candidate) => candidate.value), RELATIONSHIP_TYPES);
    assert.deepEqual(offered.filter((candidate) => candidate.count > 0), [{ value: 'contains', count: 1 }]);
  });

  it('edits a number and a boolean as what they are', () => {
    assert.deepEqual(at(6, 'count'), { kind: 'number', value: 3, integer: false });
    assert.deepEqual(at(6, 'done'), { kind: 'boolean', value: true });
  });

  it('follows the schema for a property that the element lacks', () => {
    assert.deepEqual(at(0, 'software_downloadLocation'), { kind: 'text', value: '', candidates: [] });
    const purpose = at(0, 'software_primaryPurpose');
    assert.equal(purpose.kind === 'text' && purpose.value, '');
    assert.equal(purpose.kind === 'text' && purpose.candidates.some((candidate) => candidate.value === 'install'), true);
    assert.deepEqual(at(6, 'unknown'), { kind: 'text', value: '', candidates: [] });
    assert.deepEqual(at(2, 'software_byteRange'), { kind: 'inspector' });
  });

  it('leaves a list, an object, null, and a text of several lines to the inspector', () => {
    assert.deepEqual(at(0, 'originatedBy'), { kind: 'inspector' });
    assert.deepEqual(at(0, 'verifiedUsing'), { kind: 'inspector' });
    assert.deepEqual(at(3, 'to'), { kind: 'inspector' });
    assert.deepEqual(at(2, 'software_snippetFromFile'), { kind: 'inspector' });
    assert.deepEqual(at(6, 'nothing'), { kind: 'inspector' });
    assert.deepEqual(at(0, 'software_copyrightText'), { kind: 'inspector' });
    assert.deepEqual(at(99, 'name'), { kind: 'inspector' });
  });

  it('reads a number from text and refuses what is not one', () => {
    assert.equal(parseNumber(' 12.5 ', false), 12.5);
    assert.equal(parseNumber('-3', true), -3);
    assert.equal(parseNumber('12.5', true), null);
    assert.equal(parseNumber('abc', false), null);
    assert.equal(parseNumber('', false), null);
    assert.equal(parseNumber('1e999', false), null);
  });
});

describe('cell editor control', () => {
  const { document, Event } = parseHTML('<!DOCTYPE html><body></body></html>');
  const start = (editor: InPlaceEditor) => {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.textContent = 'shown';
    row.append(cell);
    document.body.append(row);
    const committed: CellValue[] = [];
    let rowClicks = 0;
    row.addEventListener('click', () => {
      rowClicks += 1;
    });
    openCellEditor(cell, editor, { lang: 'en', label: 'Edit: Count', listHost: document.body, commit: (value) => committed.push(value) });
    const input = cell.querySelector('input');
    assert.ok(input);
    const fire = (type: string, key?: string): void => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      if (key !== undefined) Object.defineProperty(event, 'key', { value: key });
      input.dispatchEvent(event);
    };
    return { cell, input, committed, fire, rowClicks: () => rowClicks };
  };

  it('replaces what the cell shows and gives it back when the edit ends', () => {
    const { cell, input, committed, fire, rowClicks } = start({ kind: 'text', value: 'old', candidates: [] });
    assert.equal(cell.className, 'cell-editing');
    assert.equal(input.value, 'old');
    assert.equal(input.getAttribute('aria-label'), 'Edit: Count');
    fire('click');
    assert.equal(rowClicks(), 0);
    input.value = 'new';
    fire('keydown', 'Escape');
    assert.equal(cell.textContent, 'shown');
    assert.equal(cell.className, '');
    fire('blur');
    assert.deepEqual(committed, []);
  });

  it('commits once, on Enter or on a lost focus', () => {
    const entered = start({ kind: 'text', value: 'old', candidates: [] });
    entered.input.value = 'new';
    entered.fire('keydown', 'Enter');
    entered.fire('blur');
    assert.deepEqual(entered.committed, ['new']);
    const blurred = start({ kind: 'text', value: 'old', candidates: [] });
    blurred.input.value = '';
    blurred.fire('blur');
    assert.deepEqual(blurred.committed, ['']);
  });

  it('commits a number, and restores the old value for text that is not a number', () => {
    const good = start({ kind: 'number', value: 3, integer: false });
    assert.equal(good.input.value, '3');
    good.input.value = '4.5';
    good.fire('keydown', 'Enter');
    assert.deepEqual(good.committed, [4.5]);
    for (const [editor, typed] of [
      [{ kind: 'number', value: 3, integer: false }, 'three'],
      [{ kind: 'number', value: 3, integer: true }, '3.5'],
      [{ kind: 'number', value: 3, integer: false }, ''],
      [{ kind: 'number', value: 3, integer: false }, '3.0'],
      [{ kind: 'number', value: null, integer: true }, 'x'],
    ] as const) {
      const bad = start(editor);
      bad.input.value = typed;
      bad.fire('keydown', 'Enter');
      assert.deepEqual(bad.committed, [], typed);
      assert.equal(bad.cell.textContent, 'shown');
    }
  });

  it('edits a boolean as a checkbox', () => {
    const { input, committed, fire } = start({ kind: 'boolean', value: true });
    assert.equal(input.type, 'checkbox');
    assert.equal(input.checked, true);
    input.checked = false;
    fire('blur');
    assert.deepEqual(committed, [false]);
    const same = start({ kind: 'boolean', value: false });
    same.fire('keydown', 'Enter');
    assert.deepEqual(same.committed, []);
  });
});

describe('cell editor with candidates', () => {
  const { document, Event } = parseHTML('<!DOCTYPE html><body></body></html>');
  const start = (value: string) => {
    document.body.replaceChildren();
    const cell = document.createElement('td');
    const host = document.createElement('div');
    document.body.append(cell, host);
    const committed: CellValue[] = [];
    openCellEditor(cell, { kind: 'text', value, candidates: ['library', 'install', 'other'].map((value) => ({ value, count: 0 })) }, { lang: 'en', label: 'Edit: Purpose', listHost: host, commit: (next) => committed.push(next) });
    const input = cell.querySelector('input');
    assert.ok(input);
    const fire = (type: string, key?: string): void => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      if (key !== undefined) Object.defineProperty(event, 'key', { value: key });
      input.dispatchEvent(event);
    };
    return { cell, host, input, committed, fire };
  };

  it('draws the list outside the cell and removes it when the edit ends', () => {
    const { cell, host, input, committed, fire } = start('library');
    fire('focus');
    assert.equal(host.querySelectorAll('[data-role="combobox-option"]').length, 3);
    assert.equal(cell.querySelector('[data-role="combobox-list"]'), null);
    input.value = 'ins';
    fire('input');
    fire('keydown', 'ArrowDown');
    fire('keydown', 'Enter');
    assert.deepEqual(committed, ['install']);
    assert.equal(host.children.length, 0);
  });

  it('closes the list on the first Escape and cancels the edit on the second', () => {
    const { cell, host, input, committed, fire } = start('library');
    fire('focus');
    input.value = 'other';
    fire('keydown', 'Escape');
    assert.equal(cell.querySelector('input'), input);
    assert.equal(host.querySelector<HTMLElement>('[data-role="combobox-list"]')?.hidden, true);
    fire('keydown', 'Escape');
    assert.equal(cell.querySelector('input'), null);
    assert.deepEqual(committed, []);
  });

  it('commits text that is not a candidate', () => {
    const { input, committed, fire } = start('library');
    input.value = 'homemade';
    fire('input');
    fire('blur');
    assert.deepEqual(committed, ['homemade']);
  });
});

describe('pasted value of a cell', () => {
  it('reads the text as the cell editor would hold it, and refuses what the editor would refuse', () => {
    const text = { kind: 'text', value: '', candidates: [] } as const;
    // What Chromium puts in an input for the same clipboard text.
    assert.equal(pastedValue(text, 'a\r\nb\n'), 'a b');
    assert.equal(pastedValue(text, 'Acme\nCorp 2'), 'Acme Corp 2');
    assert.equal(pastedValue(text, '2.\n5\nx'), '2. 5 x');
    assert.equal(pastedValue(text, '\n\nx\r\r'), '  x');
    assert.equal(pastedValue(text, 'a\rb'), 'a b');
    assert.equal(pastedValue({ kind: 'number', value: 1, integer: true }, ' 42 '), 42);
    assert.equal(pastedValue({ kind: 'number', value: 1, integer: true }, '4.2'), null);
    assert.equal(pastedValue({ kind: 'number', value: 1, integer: false }, 'abc'), null);
    assert.equal(pastedValue({ kind: 'boolean', value: false }, ' TRUE '), true);
    assert.equal(pastedValue({ kind: 'boolean', value: false }, 'yes'), null);
  });
});
