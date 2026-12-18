import assert from 'node:assert/strict';
import { it } from 'node:test';
import { elementId, graphOf, parseDocument, type SpdxDocument } from '../src/model/document.ts';
import { createElement, deleteImpact, removeElement, setProperty } from '../src/model/edit.ts';
import { stampEdited } from '../src/model/stamp.ts';
import { validateDocument } from '../src/model/validate.ts';
import { fixture } from './fixture.ts';
import { EDITS } from './random-edits.ts';
import { editProperty, expectedOf, FIRST, problems, runCase, SAVED_AT } from './support/edit-property.ts';

editProperty([1, 2], 'test/edit-property.test.ts');

it('edit property: one seed gives one saved text, and two seeds give two', () => {
  assert.equal(runCase(FIRST, 1).text, runCase(FIRST, 1).text);
  assert.notEqual(runCase(FIRST, 1).text, runCase(FIRST, 2).text);
});

it('edit property: every row of EDITS is applied', () => {
  const used = new Set(Array.from({ length: 8 }, (_, at) => runCase(FIRST, at + 1).names).flat());
  assert.deepEqual(Object.keys(EDITS).filter((name) => !used.has(name)), []);
});

function control(): { base: SpdxDocument; index: number } {
  const base = parseDocument(fixture('agl-base-files.spdx.json'));
  const index = graphOf(base).findIndex((obj) => typeof obj['name'] === 'string' && typeof obj['spdxId'] === 'string');
  return { base, index };
}

it('edit property control: removing a referenced element is an unresolved reference', () => {
  const { base } = control();
  const relationship = graphOf(base).find((obj) => typeof obj['from'] === 'string' && obj['type'] === 'Relationship');
  const index = graphOf(base).findIndex((obj) => elementId(obj) === relationship?.['from']);
  const id = elementId(graphOf(base)[index] ?? {}) ?? '';
  const after = removeElement(base, index);
  assert.ok(problems({ base, expected: expectedOf(base, { removed: index }), after, touched: new Set([id]), by: 'delete' }).some((line) => line.startsWith('unresolved reference')));
});

it('edit property control: a value that the edit did not write is a change', () => {
  const { base, index } = control();
  const after = setProperty(base, index, 'name', 'Renamed');
  const id = elementId(graphOf(base)[index] ?? {}) ?? '';
  const expected = expectedOf(base, { set: { at: index, key: 'name', value: 'Renamed' } });
  assert.deepEqual(problems({ base, expected, after, touched: new Set([id]), by: 'edit' }), []);
  assert.deepEqual(problems({ base, expected: base, after, touched: new Set([id]), by: 'edit' }), [`changed: ${id}`]);
});

it('edit property control: a value of the wrong type is a validation issue', () => {
  const { base, index } = control();
  const id = elementId(graphOf(base)[index] ?? {}) ?? '';
  const after = setProperty(base, index, 'name', 42);
  assert.ok(problems({ base, expected: base, after, touched: new Set([id]), by: 'edit' }).some((line) => line.startsWith('invalid')));
});

it('edit property: an element created in a document without a CreationInfo is valid', { todo: 'createElement finds no CreationInfo to name, and the schema requires one' }, () => {
  assert.deepEqual(validateDocument(createElement(parseDocument(fixture('corpus/synthetic/empty-graph.json')), { type: 'Person', name: 'Ann' })), []);
});

it('edit property: a delete of the SpdxDocument names the references that its import map covers', { todo: 'the delete dialog counts references to the deleted element only' }, () => {
  const base = parseDocument(fixture('agl-base-files.spdx.json'));
  const mapped = setProperty(base, graphOf(base).findIndex((obj) => obj['type'] === 'software_Package'), 'suppliedBy', 'https://example.org/outside');
  const at = graphOf(mapped).findIndex((obj) => obj['type'] === 'SpdxDocument');
  assert.ok(deleteImpact(mapped, at).properties > 0);
});

it('edit property: a save renames references to the SpdxDocument and leaves equal text in other properties alone', { todo: 'stampEdited renames every string that equals the identifier' }, () => {
  const id = 'https://example.org/sbom.json';
  const read = parseDocument(fixture('corpus/synthetic/unusual-values.json').replaceAll('urn:corpus:doc', id));
  const at = graphOf(read).findIndex((obj) => obj['spdxId'] === 'urn:corpus:a');
  const doc = setProperty(read, at, 'comment', id);
  const saved = stampEdited(read, doc, { now: SAVED_AT, version: '1.0.0' })?.document ?? doc;
  assert.equal(graphOf(saved)[at]?.['comment'], id);
});
