import assert from 'node:assert/strict';
import { it } from 'node:test';
import { confirmText } from '../src/app/delete-dialog.ts';
import { editing, exportPieces, newCreationInfo, readFindings, removalOf } from '../src/kernel/index.ts';
import { openText, runThrough } from '../src/kernel/node.ts';
import { elementId, graphOf, parseDocument, withGraph, type SpdxDocument } from '../src/model/document.ts';
import { setProperty } from '../src/model/edit.ts';
import { fixture } from './fixture.ts';
import { EDITS } from './random-edits.ts';
import { editProperty, FIRST, intendedOf, problems, runCase } from './support/edit-property.ts';
import { validateDocument } from './support/validation.ts';

editProperty([1, 2], 'test/edit-property.test.ts');

it('edit property: one seed gives one exported text, and two seeds give two', () => {
  assert.equal(runCase(FIRST, 1).text, runCase(FIRST, 1).text);
  assert.notEqual(runCase(FIRST, 1).text, runCase(FIRST, 2).text);
});

it('edit property: every row of EDITS is applied', () => {
  const used = new Set(Array.from({ length: 8 }, (_, at) => runCase(FIRST, at + 1).names).flat());
  assert.deepEqual(Object.keys(EDITS).filter((name) => !used.has(name)), []);
});

function control(): { base: SpdxDocument; index: number } {
  const base = parseDocument(fixture('small-package.spdx.json'));
  const index = graphOf(base).findIndex((obj) => typeof obj['name'] === 'string' && typeof obj['spdxId'] === 'string');
  return { base, index };
}

it('edit property control: removing a referenced element is an unresolved reference', () => {
  const { base } = control();
  const relationship = graphOf(base).find((obj) => typeof obj['from'] === 'string' && obj['type'] === 'Relationship');
  const index = graphOf(base).findIndex((obj) => elementId(obj) === relationship?.['from']);
  const id = elementId(graphOf(base)[index] ?? {}) ?? '';
  const after = withGraph(base, graphOf(base).filter((_, at) => at !== index));
  assert.ok(problems({ base, intended: intendedOf(base, { removed: index }), after, touched: new Set([id]), by: 'delete' }).some((line) => line.startsWith('unresolved reference')));
});

it('edit property control: a value that the edit did not write is a change', () => {
  const { base, index } = control();
  const after = setProperty(base, index, 'name', 'Renamed');
  const id = elementId(graphOf(base)[index] ?? {}) ?? '';
  const intended = intendedOf(base, { set: { at: index, key: 'name', value: 'Renamed' } });
  assert.deepEqual(problems({ base, intended, after, touched: new Set([id]), by: 'edit' }), []);
  assert.deepEqual(problems({ base, intended: base, after, touched: new Set([id]), by: 'edit' }), [`changed: ${id}`]);
});

it('edit property control: a value of the wrong type is a validation issue', () => {
  const { base, index } = control();
  const id = elementId(graphOf(base)[index] ?? {}) ?? '';
  const after = setProperty(base, index, 'name', 42);
  assert.ok(problems({ base, intended: base, after, touched: new Set([id]), by: 'edit' }).some((line) => line.startsWith('invalid')));
});

it('a saved element that was created in a document without a CreationInfo is valid', () => {
  const side = openText(fixture('corpus/synthetic/empty-graph.json'));
  editing(side, runThrough(readFindings(side, []))).add('Person', 'Ann');
  const { operations } = newCreationInfo(side, { now: new Date('2027-01-01T00:00:00Z'), version: '1' })!;
  const saved = parseDocument(Buffer.concat([...exportPieces(side, operations)]).toString());
  assert.ok(graphOf(saved).some((element) => element['name'] === 'Ann'));
  assert.deepEqual(validateDocument(saved), []);
});

it('a delete of the SpdxDocument says that its import map goes', () => {
  const base = parseDocument(fixture('small-package.spdx.json'));
  const mapped = setProperty(base, graphOf(base).findIndex((obj) => obj['type'] === 'software_Package'), 'suppliedBy', 'https://example.org/outside');
  const at = graphOf(mapped).findIndex((obj) => obj['type'] === 'SpdxDocument');
  const { impact } = removalOf(openText(JSON.stringify(mapped.root)), at);
  assert.equal(impact.imports, 1);
  assert.match(confirmText(impact, 'en'), /import map.* Entries: 1\./);
});

it('a delete counts no import that is not an entry of an import map', () => {
  const importsOf = (element: object): number => removalOf(openText(JSON.stringify({ '@graph': [{ spdxId: 'urn:a', ...element }] })), 0).impact.imports;
  assert.deepEqual([{ type: 'SpdxDocument', import: null }, { type: 'SpdxDocument', import: ['_:map'] }, { type: 'software_Package', import: [{ type: 'ExternalMap' }] }, { type: 'SpdxDocument', import: [{ type: 'ExternalMap' }, { type: 'ExternalMap' }] }].map(importsOf), [0, 0, 0, 2]);
});
