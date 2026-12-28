import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cellEditor } from '../src/model/cell-edit.ts';
import { parseDocument } from '../src/model/document.ts';
import { cellSource } from '../src/model/tables.ts';
import { tabRows } from './today/tables.ts';

const DOC = parseDocument(JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'software_Package', spdxId: 'urn:p', name: 'pkg', suppliedBy: 'urn:a', originatedBy: ['urn:a'] },
    { type: 'ai_AIPackage', spdxId: 'urn:ai', name: 'model' },
    { type: 'software_Snippet', spdxId: 'urn:s', software_snippetFromFile: { type: 'software_File', spdxId: 'urn:inline' } },
    { type: 'Relationship', spdxId: 'urn:r', from: 'urn:p', to: ['urn:ai', 'urn:s'], relationshipType: 'contains' },
    { type: 'x_Custom', '@id': 'urn:x', count: 3, done: true, nothing: null },
  ],
}));

describe('cell source', () => {
  const sourceOf = (tab: Parameters<typeof tabRows>[1], row: number, column: string) => {
    const cells: Record<string, Parameters<typeof cellSource>[0]> = tabRows(DOC, tab, null)[row]?.cells() ?? {};
    return cellSource(cells[column]);
  };

  it('names the element and the property behind the cells of each target row of a relationship and behind the identifier of an element without spdxId', () => {
    assert.deepEqual(sourceOf('relationships', 1, 'from'), { index: 3, key: 'from' });
    assert.deepEqual(sourceOf('relationships', 1, 'to'), { index: 3, key: 'to' });
    const other = tabRows(DOC, 'other', null);
    const custom = other.find((row) => row.index === 4);
    assert.deepEqual(cellSource(custom?.cells().id), { index: 4, key: '@id' });
  });
});

describe('cell editor of a property', () => {
  const at = (index: number, key: string) => {
    const editor = cellEditor(DOC, { index, key });
    return editor.kind === 'text' ? { ...editor, candidates: editor.candidates() } : editor;
  };

  it('edits a single reference and an enum value as text, with the values of the document as candidates', () => {
    assert.deepEqual(at(0, 'suppliedBy'), { kind: 'text', value: 'urn:a', candidates: [{ value: 'urn:a', count: 1 }] });
    const relationshipType = at(3, 'relationshipType');
    const offered = relationshipType.kind === 'text' ? relationshipType.candidates : [];
    assert.deepEqual(offered.filter((candidate) => candidate.count > 0), [{ value: 'contains', count: 1 }]);
  });

  it('edits a number and a boolean as what they are', () => {
    assert.deepEqual(at(4, 'count'), { kind: 'number', value: 3, integer: false });
    assert.deepEqual(at(4, 'done'), { kind: 'boolean', value: true });
  });

  it('follows the schema for a property that the element lacks', () => {
    assert.deepEqual(at(0, 'software_downloadLocation'), { kind: 'text', value: '', candidates: [] });
    assert.deepEqual(at(4, 'unknown'), { kind: 'text', value: '', candidates: [] });
    assert.deepEqual(at(2, 'software_byteRange'), { kind: 'detailsPanel' });
  });

  it('leaves a list, an object, and null to the details panel', () => {
    assert.deepEqual(at(0, 'originatedBy'), { kind: 'detailsPanel' });
    assert.deepEqual(at(2, 'software_snippetFromFile'), { kind: 'detailsPanel' });
    assert.deepEqual(at(4, 'nothing'), { kind: 'detailsPanel' });
  });
});
