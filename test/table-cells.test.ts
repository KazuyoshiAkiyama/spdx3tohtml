import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cellText, type ColumnId } from '../src/model/tables.ts';
import { shownRows } from './support/table-page.ts';

const PARTLY_IN_SCOPE = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'partly in scope' },
    { type: 'software_Package', spdxId: 'urn:p', name: 'p' },
    ...['f1', 'f2', 'g1'].map((name) => ({ type: 'software_File', spdxId: `urn:${name}`, name })),
    { type: 'Relationship', spdxId: 'urn:r1', from: 'urn:p', relationshipType: 'contains', to: ['urn:f1', 'urn:f2'] },
    { type: 'Relationship', spdxId: 'urn:r2', from: 'urn:g1', relationshipType: 'dependsOn', to: ['urn:x', 'urn:f1', 'urn:g1', 'urn:f2'] },
    { type: 'Relationship', spdxId: 'urn:r3', from: 'urn:g1', relationshipType: 'dependsOn', to: ['urn:g1'] },
  ],
});

describe('the cells of the table rows', () => {
  it('of a relationship with ends outside the scope sit on the rows of their ends', () => {
    const rows = shownRows(PARTLY_IN_SCOPE, 'relationships', 1).reverse();
    const shown = rows.map((row) => `${row.key} ${cellText(row.cells().from)} ${cellText(row.cells().to)}`).reverse();
    assert.deepEqual(shown, ['5:0:0 p f1', '5:0:1 p f2', '6:0:1 g1 f1', '6:0:3 g1 f2']);
  });

  it('of packages, files and licenses follow the relationships through folders, nested packages, collections, snippets and shared ids', () => {
    const to = (id: string, from: string, relationshipType: string, ends: string[]): object => ({ type: 'Relationship', spdxId: id, from, relationshipType, to: ends });
    const file = (name: string, more: object = {}): object => ({ type: 'software_File', spdxId: `urn:${name}`, name, ...more });
    const snippet = (name: string, from: string): object => ({ ...file(name), type: 'software_Snippet', software_snippetFromFile: from });
    const source = JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': [
        snippet('early', 'urn:late'),
        { type: 'software_Package', spdxId: 'urn:outer', name: 'outer' },
        { type: 'software_Package', spdxId: 'urn:inner', name: 'inner' },
        file('leaf', { software_copyrightText: 'second' }),
        file('folder', { software_copyrightText: 'first' }),
        file('deep'),
        snippet('late', 'urn:leaf'),
        snippet('last', 'urn:late'),
        file('loose'),
        file('hidden'),
        { type: 'Bundle', spdxId: 'urn:bundle', name: 'bundle', element: ['urn:leaf', 'urn:loose', { type: 'Bundle', spdxId: 'urn:written-inside', element: ['urn:hidden'] }] },
        { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:mit', simplelicensing_licenseExpression: 'MIT' },
        to('urn:r1', 'urn:outer', 'contains', ['urn:folder', 'urn:inner', 'urn:folder']),
        to('urn:r2', 'urn:folder', 'contains', ['urn:leaf']),
        to('urn:r3', 'urn:inner', 'contains', ['urn:deep']),
        to('urn:r7', 'urn:outer', 'generates', ['urn:deep', 'urn:inner', 'urn:deep']),
        to('urn:r4', 'urn:outer', 'dependsOn', ['urn:nobody', 'urn:inner', 'urn:inner']),
        to('urn:r5', 'urn:outer', 'hasDeclaredLicense', ['urn:unlisted', 'urn:mit']),
        to('urn:r6', 'urn:nobody', 'hasConcludedLicense', ['urn:mit']),
        to('urn:r6', 'urn:nobody', 'hasDeclaredLicense', ['urn:mit']),
        { type: 'Bundle', spdxId: 'urn:twin', element: ['urn:mit'] },
        { type: 'Bundle', spdxId: 'urn:twin', element: ['urn:mit'] },
      ],
    });
    const shown = (tab: 'packages' | 'files' | 'licenses', columns: readonly ColumnId[]): string[] =>
      shownRows(source, tab).map((row) => columns.map((column) => cellText(row.cells()[column])).join(' | '));
    assert.deepEqual(shown('packages', ['name', 'files', 'dependencies', 'declared', 'notice']), ['outer | 5 | urn:nobody, inner | urn:unlisted, MIT | second\nfirst', 'inner | 1 |  |  | ']);
    assert.deepEqual(shown('files', ['name', 'package']), ['early | ', 'leaf | outer', 'folder | outer', 'deep | outer, inner', 'late | outer', 'last | outer', 'loose | bundle', 'hidden | ']);
    assert.deepEqual(shown('licenses', ['name', 'usedBy']), ['MIT | 3']);
  });
});
