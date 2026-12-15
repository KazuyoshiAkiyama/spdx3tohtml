import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { classFields, IN_SCOPE_CLASSES } from '../src/model/catalog.ts';
import { classAssignment } from '../src/model/classify.ts';
import { depthOf } from '../src/model/depth.ts';
import { graphOf, parseDocument, type SpdxDocument } from '../src/model/document.ts';
import { graphElements } from '../src/model/presentation.ts';
import { CONCRETE_CLASSES } from '../src/model/schema-facts.generated.ts';
import { scopeElements, scopeMembers } from '../src/model/scope.ts';
import { DEFAULT_LAYOUT } from '../src/config/columns.ts';
import { activeColumns, cellSource, cellText, wholeText, columnFacets, documentPanel, filterRows, isPackageScope, licenseNotes, offersValues, scopeIndex, searchRows, shownRows, showsIdentifier, COLUMN_PROPERTY, propertyColumnId, visibleColumns, TAB_IDS, tabCounts, tableFacts, tabOfClass, tabProperties, tabRows, withFilter, type Cell, type ColumnFilters, type ColumnId, type GridTab, type KnownColumnId, type Row } from '../src/model/tables.ts';
import { fixture } from './fixture.ts';

function documentOf(graph: unknown[]): SpdxDocument {
  return parseDocument(JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': graph }));
}

function rel(id: string, from: string, relationshipType: string, to: string[], extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { type: 'Relationship', spdxId: id, from, relationshipType, to, ...extra };
}

function at(doc: SpdxDocument, id: string): number {
  const found = graphOf(doc).findIndex((obj) => obj['spdxId'] === id || obj['@id'] === id);
  assert.ok(found >= 0, id);
  return found;
}

function names(doc: SpdxDocument, indexes: Iterable<number>): string[] {
  return [...indexes].map((index) => String(graphOf(doc)[index]?.['name']));
}

function rowOf(rows: readonly Row[], name: string): Row {
  const row = rows.find((item) => cellText(item.cells.name) === name);
  assert.ok(row, name);
  return row;
}

function labels(cell: Cell | undefined): string[] {
  assert.equal(cell?.kind, 'chips');
  return cell.kind === 'chips' ? cell.chips.map((chip) => chip.label) : [];
}

const NESTED = [
  { type: 'CreationInfo', '@id': '_:info', created: '2026-01-01T00:00:00Z', createdBy: ['urn:ann'], specVersion: '3.0.1' },
  { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'doc', creationInfo: '_:info', rootElement: ['urn:sbom'], dataLicense: 'urn:cc0' },
  { type: 'SpdxDocument', spdxId: 'urn:doc2', name: 'second document' },
  { type: 'Person', spdxId: 'urn:ann', name: 'Ann' },
  { type: 'software_Sbom', spdxId: 'urn:sbom', name: 'sbom', rootElement: ['urn:fw'], element: ['urn:fw', 'urn:loose'] },
  { type: 'software_Package', spdxId: 'urn:fw', name: 'firmware', suppliedBy: 'urn:ann', software_copyrightText: 'Copyright firmware', software_packageUrl: 'pkg:generic/fw@1' },
  { type: 'software_Package', spdxId: 'urn:lib', name: 'library', software_copyrightText: 'NOASSERTION', software_attributionText: ['Thanks to the library authors'] },
  { type: 'ai_AIPackage', spdxId: 'urn:model', name: 'model' },
  { type: 'dataset_DatasetPackage', spdxId: 'urn:data', name: 'data' },
  { type: 'software_File', spdxId: 'urn:fw-file', name: 'boot.bin', software_copyrightText: 'Copyright boot' },
  { type: 'software_File', spdxId: 'urn:lib-file', name: 'lib.c', software_copyrightText: 'Copyright lib' },
  { type: 'software_File', spdxId: 'urn:loose', name: 'loose.txt', software_copyrightText: 'NONE' },
  { type: 'software_File', spdxId: 'urn:stray', name: 'stray.txt' },
  { type: 'software_Snippet', spdxId: 'urn:snip', name: 'snippet', software_snippetFromFile: 'urn:lib-file' },
  { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:mit', name: 'MIT License', simplelicensing_licenseExpression: 'MIT' },
  { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:cc0', simplelicensing_licenseExpression: 'CC0-1.0' },
  { type: 'expandedlicensing_CustomLicense', spdxId: 'urn:custom', name: 'Custom', simplelicensing_licenseText: 'text' },
  rel('urn:r1', 'urn:fw', 'contains', ['urn:fw-file', 'urn:lib']),
  rel('urn:r2', 'urn:lib', 'contains', ['urn:lib-file']),
  rel('urn:r3', 'urn:fw', 'dependsOn', ['urn:lib']),
  rel('urn:r4', 'urn:lib', 'dependsOn', ['urn:model']),
  rel('urn:r5', 'urn:fw', 'hasDeclaredLicense', ['urn:mit']),
  rel('urn:r6', 'urn:lib', 'hasDeclaredLicense', ['urn:mit']),
  rel('urn:r7', 'urn:fw', 'hasConcludedLicense', ['https://spdx.org/rdf/3.0.1/terms/Licensing/NoAssertionLicense']),
  { type: 'LifecycleScopedRelationship', spdxId: 'urn:r8', from: 'urn:data', relationshipType: 'hasPrerequisite', to: ['urn:fw'], scope: 'build' },
];

describe('tabs', () => {
  const doc = documentOf(NESTED);
  const facts = tableFacts(doc);
  const tab = (id: string): string | undefined => facts.tabOf[at(doc, id)];

  it('puts every object in exactly one tab', () => {
    assert.equal(tab('urn:fw'), 'packages');
    assert.equal(tab('urn:model'), 'packages');
    assert.equal(tab('urn:data'), 'other');
    assert.equal(tab('urn:lib-file'), 'files');
    assert.equal(tab('urn:snip'), 'files');
    assert.equal(tab('urn:mit'), 'licenses');
    assert.equal(tab('urn:custom'), 'licenses');
    assert.equal(tab('urn:r8'), 'relationships');
    assert.equal(tab('urn:doc'), 'document');
    assert.equal(tab('urn:doc2'), 'other');
    assert.equal(tab('_:info'), 'other');
    assert.equal(tab('urn:sbom'), 'other');
    assert.equal(facts.tabOf.length, graphOf(doc).length);
    const held = TAB_IDS.filter((id) => id !== 'relationships').reduce((sum, id) => sum + facts.counts[id], 0);
    assert.equal(held + graphOf(doc).filter((obj) => 'relationshipType' in obj).length, graphOf(doc).length);
  });

  it('counts the rows of each tab, one for each pair of a from and a to', () => {
    assert.deepEqual(tabCounts(doc, null), { packages: 3, vulnerabilities: 0, files: 5, licenses: 3, relationships: 9, document: 1, other: 5 });
    for (const id of TAB_IDS) {
      if (id !== 'document') assert.equal(tabRows(doc, id, null).length, facts.counts[id], id);
    }
    assert.deepEqual(tabRows(doc, 'relationships', null).filter((row) => cellText(row.cells.id) === 'urn:r1').map((row) => row.key).length, 2);
  });

  it('gives each row a cell for every column of its tab', () => {
    for (const id of Object.keys(DEFAULT_LAYOUT) as GridTab[]) {
      for (const row of tabRows(doc, id, null)) {
        for (const column of DEFAULT_LAYOUT[id].columns) assert.equal(row.cells[column.id]?.kind, column.kind, `${id}.${column.id}`);
      }
    }
  });

  it('returns the same row array while the document and the scope are the same', () => {
    assert.equal(tabRows(doc, 'files', null), tabRows(doc, 'files', null));
    assert.notEqual(tabRows(doc, 'files', at(doc, 'urn:fw')), tabRows(doc, 'files', null));
  });
});

describe('package rollups', () => {
  const doc = documentOf(NESTED);
  const facts = tableFacts(doc);
  const packages = tabRows(doc, 'packages', null);

  it('stops the own contents of a package at a nested package', () => {
    assert.deepEqual(names(doc, facts.contents.get(at(doc, 'urn:fw')) ?? []), ['library', 'boot.bin']);
    assert.deepEqual(names(doc, facts.contents.get(at(doc, 'urn:lib')) ?? []), ['lib.c', 'snippet']);
    assert.equal(cellText(rowOf(packages, 'firmware').cells.files), '1');
    assert.equal(cellText(rowOf(packages, 'library').cells.files), '2');
  });

  it('lists a repeated target once, in the order it was first named', () => {
    const repeated = documentOf([
      ...NESTED,
      rel('urn:r9', 'urn:fw', 'contains', ['urn:lib', 'urn:fw-file', 'urn:lib']),
      rel('urn:r10', 'urn:fw', 'dependsOn', ['urn:model', 'urn:lib', 'urn:model']),
      rel('urn:r11', 'urn:fw', 'hasDeclaredLicense', ['urn:custom', 'urn:mit']),
    ]);
    const again = tableFacts(repeated);
    assert.deepEqual(names(repeated, again.contents.get(at(repeated, 'urn:fw')) ?? []), ['library', 'boot.bin']);
    assert.deepEqual(names(repeated, again.dependencies.get(at(repeated, 'urn:fw')) ?? []), ['library', 'model']);
    assert.deepEqual(again.declared.get(at(repeated, 'urn:fw')), ['urn:mit', 'urn:custom']);
  });

  it('rolls the notice up from the package and its own contents and leaves out NONE and NOASSERTION', () => {
    const notice = rowOf(packages, 'firmware').cells.notice;
    assert.deepEqual(notice, { kind: 'overflow', first: 'Copyright firmware', values: ['Copyright firmware', 'Thanks to the library authors', 'Copyright boot'] });
    assert.deepEqual(rowOf(packages, 'library').cells.notice, { kind: 'overflow', first: 'Thanks to the library authors', values: ['Thanks to the library authors', 'Copyright lib'] });
  });

  it('names licenses by expression, agents by name, and an individual by its meaning', () => {
    const firmware = rowOf(packages, 'firmware');
    assert.deepEqual(labels(firmware.cells.declared), ['MIT']);
    assert.deepEqual(firmware.cells.concluded, { kind: 'chips', unowned: false, chips: [{ index: null, id: 'https://spdx.org/rdf/3.0.1/terms/Licensing/NoAssertionLicense', label: 'NOASSERTION' }] });
    assert.deepEqual(labels(firmware.cells.supplier), ['Ann']);
    assert.deepEqual(labels(firmware.cells.dependencies), ['library']);
    assert.equal(cellText(firmware.cells.dependencyCount), '1');
    assert.equal(cellText(firmware.cells.purl), 'pkg:generic/fw@1');
    assert.deepEqual(firmware.cells.name, { kind: 'jump', text: 'firmware' });
  });

  it('reads the package URL, the CPE, and the hashes of the rich sample', () => {
    const rich = parseDocument(fixture('rich-sample.spdx.json'));
    const kernel = rowOf(tabRows(rich, 'packages', null), 'aurora-kernel');
    assert.equal(cellText(kernel.cells.purl), 'pkg:generic/aurora-example/aurora-kernel@6.6.42');
    assert.match(cellText(kernel.cells.cpe), /^cpe:2\.3:a:aurora-example:aurora-kernel/);
    const hashes = kernel.cells.hashes;
    assert.equal(hashes?.kind, 'overflow');
    if (hashes?.kind === 'overflow') {
      assert.equal(hashes.first, 'sha256: dd0bd7e164f0…');
      assert.equal(hashes.values.length, 2);
      assert.match(hashes.values[1] ?? '', /^sha512: [0-9a-f]{128}$/);
    }
    assert.equal(tableFacts(rich).counts.packages, 34);
    assert.equal(tabRows(rich, 'packages', null).some((row) => cellText(row.cells.id).includes('/dataset/')), false);
  });
});

describe('file owners', () => {
  const doc = documentOf(NESTED);
  const files = tabRows(doc, 'files', null);

  it('names the owning package, the collection for a file no package owns, and nothing for a stray file', () => {
    assert.deepEqual(labels(rowOf(files, 'boot.bin').cells.package), ['firmware']);
    assert.deepEqual(labels(rowOf(files, 'lib.c').cells.package), ['library']);
    assert.deepEqual(labels(rowOf(files, 'loose.txt').cells.package), ['sbom']);
    assert.deepEqual(rowOf(files, 'stray.txt').cells.package, { kind: 'chips', chips: [], unowned: true });
  });

  it('gives a snippet the owners of its file and marks its kind', () => {
    const snippet = rowOf(files, 'snippet');
    assert.deepEqual(labels(snippet.cells.package), ['library']);
    assert.deepEqual(labels(snippet.cells.fromFile), ['lib.c']);
    assert.equal(cellText(snippet.cells.kind), 'snippet');
    assert.equal(cellText(rowOf(files, 'lib.c').cells.kind), 'file');
  });
});

describe('licenses, relationships, and the other tab', () => {
  const doc = documentOf(NESTED);

  it('counts the distinct elements that point at a license by a relationship or a property', () => {
    const licenses = tabRows(doc, 'licenses', null);
    assert.equal(cellText(rowOf(licenses, 'MIT').cells.usedBy), '2');
    assert.equal(cellText(rowOf(licenses, 'CC0-1.0').cells.usedBy), '1');
    assert.equal(cellText(rowOf(licenses, 'Custom').cells.usedBy), '0');
    assert.equal(cellText(rowOf(licenses, 'Custom').cells.text), 'licenseText');
    assert.equal(cellText(rowOf(licenses, 'MIT').cells.kind), 'simplelicensing_LicenseExpression');
  });

  it('flattens a relationship to one row for each target and fills the scope and the class', () => {
    const rows = tabRows(doc, 'relationships', null);
    const contains = rows.filter((row) => cellText(row.cells.id) === 'urn:r1');
    assert.deepEqual(contains.map((row) => [cellText(row.cells.from), cellText(row.cells.relationshipType), cellText(row.cells.to)]), [
      ['firmware', 'contains', 'boot.bin'],
      ['firmware', 'contains', 'library'],
    ]);
    assert.equal(new Set(contains.map((row) => row.index)).size, 1);
    assert.equal(new Set(contains.map((row) => row.key)).size, 2);
    const scoped = rows.find((row) => cellText(row.cells.id) === 'urn:r8');
    assert.equal(cellText(scoped?.cells.scope), 'build');
    assert.equal(cellText(scoped?.cells.class), 'LifecycleScopedRelationship');
    assert.equal(cellText(rows.find((row) => cellText(row.cells.id) === 'urn:r7')?.cells.to), 'NOASSERTION');
  });

  it('starts the other tab sorted by profile and then by type', () => {
    const rows = tabRows(doc, 'other', null);
    assert.deepEqual(rows.map((row) => [cellText(row.cells.profile), cellText(row.cells.type)]), [
      ['Core', 'CreationInfo'],
      ['Core', 'Person'],
      ['Core', 'SpdxDocument'],
      ['Software', 'software_Sbom'],
      ['Dataset', 'dataset_DatasetPackage'],
    ]);
  });
});

describe('search and sort of rows', () => {
  const doc = documentOf(NESTED);
  const packages = tabRows(doc, 'packages', null);

  it('finds a package by the text of a derived cell', () => {
    const found = shownRows(doc, packages, { query: 'mit', type: '' }, null);
    assert.deepEqual(found.map((row) => cellText(row.cells.name)), ['firmware', 'library']);
    assert.deepEqual(shownRows(doc, packages, { query: 'pkg:generic', type: '' }, null).map((row) => cellText(row.cells.name)), ['firmware']);
  });

  it('keeps the rows of the chosen type', () => {
    assert.deepEqual(shownRows(doc, packages, { query: '', type: 'ai_AIPackage' }, null).map((row) => cellText(row.cells.name)), ['model']);
  });

  it('sorts a number column by value and puts empty cells last in both directions', () => {
    const byFiles = shownRows(doc, packages, { query: '', type: '' }, { column: 'files', direction: 'desc' });
    assert.deepEqual(byFiles.map((row) => cellText(row.cells.name)), ['library', 'firmware', 'model']);
    for (const direction of ['asc', 'desc'] as const) {
      const bySupplier = shownRows(doc, packages, { query: '', type: '' }, { column: 'supplier', direction });
      assert.equal(cellText(bySupplier[0]?.cells.name), 'firmware', direction);
    }
    assert.equal(shownRows(doc, packages, { query: '', type: '' }, null), packages);
  });
});

describe('identifier cells', () => {
  const outside = 'https://example.org/spdx/elsewhere/package/outside';
  const doc = documentOf([
    { type: 'software_Package', spdxId: 'urn:named', name: 'named' },
    { type: 'software_Package', spdxId: 'urn:bare-package' },
    { type: 'software_File', spdxId: 'urn:bare-file' },
    { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:mit', simplelicensing_licenseExpression: 'MIT' },
    { type: 'expandedlicensing_CustomLicense', spdxId: 'urn:bare-license', simplelicensing_licenseText: 'text' },
    { type: 'Person', spdxId: 'urn:ann', name: 'Ann' },
    { type: 'Annotation', spdxId: 'urn:note', statement: 'reviewed', subject: 'urn:named' },
    { type: 'x_Custom', '@id': 'urn:custom' },
    rel('urn:r', 'urn:named', 'contains', ['urn:bare-file', outside]),
  ]);
  const identifiers = (tab: GridTab): string[] => tabRows(doc, tab, null).flatMap((row) =>
    Object.entries(row.cells).flatMap(([column, cell]) => ((cell?.kind === 'text' || cell?.kind === 'jump') && cell.identifier === true ? [`${column} ${cell.text}`] : [])));

  it('marks the spdxId or the @id of every row, and a name that falls back to it', () => {
    assert.deepEqual(identifiers('packages'), ['id urn:named', 'name urn:bare-package', 'id urn:bare-package']);
    assert.deepEqual(identifiers('files'), ['name urn:bare-file', 'id urn:bare-file']);
    assert.deepEqual(identifiers('licenses'), ['id urn:mit', 'name urn:bare-license', 'id urn:bare-license']);
    assert.deepEqual(identifiers('relationships'), ['id urn:r', 'id urn:r']);
    assert.deepEqual(identifiers('other').sort(), ['id urn:ann', 'id urn:custom', 'id urn:note', 'name urn:custom', 'name urn:note']);
  });

  it('tells a chip that shows the identifier of its element from one that shows a name or a shortened identifier', () => {
    const shown = tabRows(doc, 'relationships', null).flatMap((row) => [row.cells.from, row.cells.to])
      .flatMap((cell) => (cell?.kind === 'chips' ? cell.chips : []))
      .map((chip) => `${chip.label} ${showsIdentifier(chip)}`);
    assert.deepEqual(shown, ['named false', 'urn:bare-file true', 'named false', `${outside} true`]);
  });

  it('keeps a reference to the one-license and to the other-license element outside the document apart', () => {
    const [gpl, lgpl] = ['https://example.org/spdx/elsewhere/license/GPL-2.0-only', 'https://example.org/spdx/elsewhere/license/LGPL-2.0-only'];
    const licensed = documentOf([
      { type: 'software_Package', spdxId: 'urn:p', name: 'p' },
      rel('urn:d', 'urn:p', 'hasDeclaredLicense', [gpl, lgpl, 'https://spdx.org/rdf/3.0.1/terms/ExpandedLicensing/NoAssertionLicense']),
    ]);
    const rows = tabRows(licensed, 'packages', null);
    assert.deepEqual(labels(rows[0]?.cells.declared), [gpl, lgpl, 'NOASSERTION']);
    assert.deepEqual(columnFacets(rows, 'declared'), [{ value: gpl, count: 1, identifier: true }, { value: lgpl, count: 1, identifier: true }, { value: 'NOASSERTION', count: 1 }]);
    assert.deepEqual(columnFacets(rows, 'name'), [{ value: 'p', count: 1 }]);
    assert.deepEqual(columnFacets(tabRows(doc, 'other', null), 'name').filter((facet) => facet.identifier).map((facet) => facet.value), ['urn:custom', 'urn:note']);
  });
});

describe('package scope', () => {
  const doc = documentOf(NESTED);
  const firmware = at(doc, 'urn:fw');
  const library = at(doc, 'urn:lib');

  it('resolves only the identifier of a Packages, a Files, or a Licenses row', () => {
    assert.equal(scopeIndex(doc, 'urn:fw'), firmware);
    assert.equal(scopeIndex(doc, 'urn:lib-file'), at(doc, 'urn:lib-file'));
    assert.equal(scopeIndex(doc, 'urn:snip'), at(doc, 'urn:snip'));
    assert.equal(scopeIndex(doc, 'urn:mit'), at(doc, 'urn:mit'));
    assert.equal(scopeIndex(doc, 'urn:data'), null);
    assert.equal(scopeIndex(doc, 'urn:r1'), null);
    assert.equal(scopeIndex(doc, 'urn:missing'), null);
    assert.equal(scopeIndex(doc, null), null);
  });

  it('makes the first cell of a Files and of a Licenses row the jump to the graph of its element', () => {
    for (const tab of ['packages', 'files', 'licenses'] as const) assert.equal(DEFAULT_LAYOUT[tab].columns[0]?.kind, 'jump', tab);
    const files = tabRows(doc, 'files', null);
    assert.deepEqual(rowOf(files, 'lib.c').cells.name, { kind: 'jump', text: 'lib.c' });
    assert.equal(rowOf(files, 'lib.c').index, at(doc, 'urn:lib-file'));
    assert.deepEqual(rowOf(files, 'snippet').cells.name, { kind: 'jump', text: 'snippet' });
    assert.equal(rowOf(files, 'snippet').index, at(doc, 'urn:snip'));
    const licenses = tabRows(doc, 'licenses', null);
    assert.deepEqual(rowOf(licenses, 'MIT').cells.name, { kind: 'jump', text: 'MIT' });
    assert.equal(rowOf(licenses, 'MIT').index, at(doc, 'urn:mit'));
    assert.deepEqual(rowOf(licenses, 'Custom').cells.name, { kind: 'jump', text: 'Custom' });
    assert.equal(rowOf(licenses, 'Custom').index, at(doc, 'urn:custom'));
  });

  it('marks the row of a file or a license that is the scope and narrows no tab', () => {
    const file = at(doc, 'urn:lib-file');
    const license = at(doc, 'urn:mit');
    assert.equal(isPackageScope(doc, firmware), true);
    assert.equal(isPackageScope(doc, file), false);
    assert.equal(isPackageScope(doc, null), false);
    assert.deepEqual(tabCounts(doc, file), tabCounts(doc, null));
    assert.deepEqual(tabCounts(doc, license), tabCounts(doc, null));
    assert.deepEqual(tabRows(doc, 'files', file).filter((row) => row.marked).map((row) => cellText(row.cells.name)), ['lib.c']);
    assert.equal(tabRows(doc, 'files', file).length, tabRows(doc, 'files', null).length);
    assert.deepEqual(tabRows(doc, 'licenses', license).filter((row) => row.marked).map((row) => cellText(row.cells.name)), ['MIT']);
    assert.equal(tabRows(doc, 'relationships', license).length, tabRows(doc, 'relationships', null).length);
  });

  it('draws a file or a license with the elements one relationship away', () => {
    assert.deepEqual(names(doc, [...scopeMembers(doc, at(doc, 'urn:lib-file'))].sort((left, right) => left - right)), ['library', 'lib.c']);
    assert.deepEqual(names(doc, [...scopeMembers(doc, at(doc, 'urn:mit'))].sort((left, right) => left - right)), ['firmware', 'library', 'MIT License']);
  });

  it('narrows Files and Relationships to the package and its own contents and marks its row', () => {
    assert.deepEqual(tabRows(doc, 'files', library).map((row) => cellText(row.cells.name)), ['lib.c', 'snippet']);
    assert.deepEqual(tabRows(doc, 'files', firmware).map((row) => cellText(row.cells.name)), ['boot.bin']);
    assert.deepEqual(tabRows(doc, 'relationships', library).map((row) => cellText(row.cells.id)), ['urn:r1', 'urn:r2', 'urn:r3', 'urn:r4', 'urn:r6']);
    assert.deepEqual(tabCounts(doc, library), { packages: 3, vulnerabilities: 0, files: 2, licenses: 3, relationships: 5, document: 1, other: 5 });
    assert.deepEqual(tabRows(doc, 'packages', library).filter((row) => row.marked).map((row) => cellText(row.cells.name)), ['library']);
    assert.deepEqual(tabRows(doc, 'licenses', library), tabRows(doc, 'licenses', null));
  });

  it('draws the package, its contents, its dependencies at any distance, and its neighbors', () => {
    assert.deepEqual(names(doc, [...scopeMembers(doc, firmware)].sort((left, right) => left - right)), ['firmware', 'library', 'model', 'data', 'boot.bin', 'MIT License']);
    assert.deepEqual(names(doc, [...scopeMembers(doc, library)].sort((left, right) => left - right)), ['firmware', 'library', 'model', 'lib.c', 'snippet', 'MIT License']);
  });

  it('makes the package the root of the scoped graph in both views', () => {
    const withDocumentEdge = documentOf([...NESTED, rel('urn:r9', 'urn:doc', 'describes', ['urn:lib'])]);
    const scope = at(withDocumentEdge, 'urn:lib');
    for (const canvas of ['human', 'graph'] as const) {
      const whole = graphElements(withDocumentEdge, { query: '', type: '' }, { canvas });
      const scoped = scopeElements(withDocumentEdge, whole, scope);
      assert.deepEqual(scoped.nodes.filter((node) => node.data.order === 0).map((node) => node.data.label), ['library'], canvas);
      assert.equal(depthOf(scoped).depth.get(`n${scope}`), 0, canvas);
      assert.ok(scoped.nodes.some((node) => node.data.label === 'doc'), canvas);
      assert.equal(scoped.nodes.some((node) => node.data.label === 'boot.bin'), false, canvas);
      assert.ok(scoped.edges.every((edge) => scoped.nodes.some((node) => node.data.id === edge.data.source) && scoped.nodes.some((node) => node.data.id === edge.data.target)), canvas);
    }
    const pure = scopeElements(withDocumentEdge, graphElements(withDocumentEdge, { query: '', type: '' }, { canvas: 'graph' }), scope);
    assert.ok(pure.nodes.some((node) => node.data.index === at(withDocumentEdge, 'urn:r2')));
    assert.equal(pure.nodes.some((node) => node.data.index === at(withDocumentEdge, 'urn:r8')), false);
  });

  it('keeps the individual that a scoped license relationship names', () => {
    const scoped = scopeElements(doc, graphElements(doc, { query: '', type: '' }, { canvas: 'human' }), firmware);
    assert.ok(scoped.nodes.some((node) => node.data.index < 0 && node.data.label === 'NOASSERTION'));
  });
});

describe('document panel', () => {
  it('shows the first document, its creation information, and the objects by profile', () => {
    const panel = documentPanel(documentOf(NESTED));
    assert.deepEqual(panel.map((section) => section.id), ['document', 'creation', 'profiles', 'root']);
    const value = (section: number, key: string): string => cellText(panel[section]?.rows.find((row) => row.key === key)?.cell);
    assert.equal(value(0, 'name'), 'doc');
    assert.equal(value(0, 'dataLicense'), 'CC0-1.0');
    assert.equal(value(0, 'rootElement'), 'sbom');
    assert.equal(value(1, 'created'), '2026-01-01T00:00:00Z');
    assert.equal(value(1, 'createdBy'), 'Ann');
    assert.equal(value(2, 'Core'), '12');
    assert.equal(value(2, 'Software'), '8');
    assert.equal(value(2, 'Simple Licensing'), '2');
    const total = panel[2]?.rows.reduce((sum, row) => sum + Number(cellText(row.cell)), 0);
    assert.equal(total, NESTED.length);
  });

  it('counts the profiles of a document that has no SpdxDocument', () => {
    const panel = documentPanel(documentOf([{ type: 'software_Package', spdxId: 'urn:a', name: 'alpha' }]));
    assert.deepEqual(panel.map((section) => section.id), ['profiles', 'root']);
  });
});

describe('purpose column', () => {
  const doc = documentOf([
    { type: 'software_Package', spdxId: 'urn:p1', name: 'installer', software_primaryPurpose: 'install' },
    { type: 'software_Package', spdxId: 'urn:p2', name: 'plain' },
    { type: 'software_File', spdxId: 'urn:f1', name: 'a.tar', software_primaryPurpose: 'archive' },
    { type: 'dataset_DatasetPackage', spdxId: 'urn:d1', name: 'corpus', software_primaryPurpose: 'data' },
    { type: 'Person', spdxId: 'urn:ann', name: 'Ann' },
  ]);

  it('is a column of the Packages, the Files, and the Other tab', () => {
    for (const tab of ['packages', 'files', 'other'] as const) assert.ok(DEFAULT_LAYOUT[tab].columns.some((column) => column.id === 'purpose'), tab);
  });

  it('holds the primary purpose of a package, a file, and an element of the Other tab, and is empty without one', () => {
    const packages = tabRows(doc, 'packages', null);
    assert.equal(cellText(rowOf(packages, 'installer').cells.purpose), 'install');
    assert.equal(cellText(rowOf(packages, 'plain').cells.purpose), '');
    assert.equal(cellText(rowOf(tabRows(doc, 'files', null), 'a.tar').cells.purpose), 'archive');
    const other = tabRows(doc, 'other', null);
    assert.equal(cellText(rowOf(other, 'corpus').cells.purpose), 'data');
    assert.equal(cellText(rowOf(other, 'Ann').cells.purpose), '');
  });
});

describe('column filters', () => {
  const doc = documentOf([
    { type: 'Organization', spdxId: 'urn:acme', name: 'Acme' },
    { type: 'Organization', spdxId: 'urn:blue', name: 'Blue' },
    { type: 'software_Package', spdxId: 'urn:p1', name: 'installer', software_primaryPurpose: 'install', suppliedBy: 'urn:acme', software_packageVersion: '1.0' },
    { type: 'software_Package', spdxId: 'urn:p2', name: 'libfoo', software_primaryPurpose: 'library', suppliedBy: 'urn:acme', software_packageVersion: '2.0' },
    { type: 'software_Package', spdxId: 'urn:p3', name: 'libbar', software_primaryPurpose: 'library', suppliedBy: 'urn:blue', software_packageVersion: '10.0' },
    { type: 'software_Package', spdxId: 'urn:p4', name: 'plain' },
    rel('urn:r1', 'urn:p1', 'dependsOn', ['urn:p2', 'urn:p3']),
  ]);
  const rows = tabRows(doc, 'packages', null);
  const shown = (filters: ColumnFilters, except?: ColumnId): string[] => filterRows(rows, filters, except).map((row) => cellText(row.cells.name));

  it('lists the distinct values of a column with their counts, the empty value last', () => {
    assert.deepEqual(columnFacets(rows, 'purpose'), [{ value: 'install', count: 1 }, { value: 'library', count: 2 }, { value: '', count: 1 }]);
    assert.deepEqual(columnFacets(rows, 'version').map((facet) => facet.value), ['1.0', '2.0', '10.0', '']);
  });

  it('counts a row of chips under each chip and under the empty value without one', () => {
    assert.deepEqual(columnFacets(rows, 'dependencies'), [{ value: 'libbar', count: 1 }, { value: 'libfoo', count: 1 }, { value: '', count: 3 }]);
    assert.deepEqual(shown({ dependencies: { contains: '', values: ['libbar'] } }), ['installer']);
    assert.deepEqual(shown({ supplier: { contains: '', values: [''] } }), ['plain']);
  });

  it('keeps the rows whose value is checked or whose text contains the input, without case', () => {
    assert.deepEqual(shown({ purpose: { contains: '', values: ['library'] } }), ['libfoo', 'libbar']);
    assert.deepEqual(shown({ name: { contains: 'LIB', values: null } }), ['libfoo', 'libbar']);
    assert.deepEqual(shown({ purpose: { contains: '', values: [] } }), []);
    assert.equal(filterRows(rows, {}), rows);
  });

  it('combines the filters of several columns and leaves one out for its own popup', () => {
    const filters: ColumnFilters = { purpose: { contains: '', values: ['library'] }, supplier: { contains: '', values: ['Acme'] } };
    assert.deepEqual(shown(filters), ['libfoo']);
    assert.deepEqual(shown(filters, 'purpose'), ['installer', 'libfoo']);
    assert.deepEqual(columnFacets(filterRows(rows, filters, 'purpose'), 'purpose'), [{ value: 'install', count: 1 }, { value: 'library', count: 1 }]);
  });

  it('drops a filter that asks nothing and names the columns that narrow', () => {
    let filters = withFilter({}, 'purpose', { contains: '  ', values: ['library'] });
    filters = withFilter(filters, 'name', { contains: ' lib ', values: null });
    assert.deepEqual(activeColumns(filters).sort(), ['name', 'purpose']);
    assert.equal(filters.name?.contains, 'lib');
    filters = withFilter(filters, 'name', { contains: '', values: null });
    filters = withFilter(filters, 'purpose', null);
    assert.deepEqual(filters, {});
  });

  it('offers a value list for a short column and text only for a long one', () => {
    const offered = (tab: GridTab): string[] => DEFAULT_LAYOUT[tab].columns.filter((column) => !offersValues(column)).map((column) => column.id);
    assert.deepEqual(offered('packages'), ['id', 'download', 'hashes', 'homePage', 'copyright', 'purl', 'cpe', 'notice']);
    assert.deepEqual(offered('relationships'), ['comment', 'id']);
  });
});

describe('columns in the manner of a spreadsheet', () => {
  const ids = (tab: GridTab): string[] => DEFAULT_LAYOUT[tab].columns.map((column) => column.id);
  const level = (tab: GridTab, wanted: string): string[] => DEFAULT_LAYOUT[tab].columns.filter((column) => column.level === wanted).map((column) => column.id);

  it('orders the Packages tab as SPDX 2.3 orders the fields of a package, with the derived columns last', () => {
    assert.deepEqual(ids('packages'), [
      'name', 'id', 'type', 'version', 'supplier', 'originator', 'download', 'hashes', 'homePage',
      'concluded', 'declared', 'copyright', 'purl', 'cpe', 'notice', 'purpose',
      'files', 'dependencyCount', 'dependencies', 'vulnerabilities',
    ]);
  });

  it('heads a column with the SPDX name and gives a derived column none', () => {
    const named = (tab: GridTab): (string | undefined)[] => DEFAULT_LAYOUT[tab].columns.map((column) => COLUMN_PROPERTY[column.id as KnownColumnId]);
    assert.deepEqual(named('packages'), [
      'name', 'spdxId', 'type', 'software_packageVersion', 'suppliedBy', 'originatedBy', 'software_downloadLocation', 'verifiedUsing',
      'software_homePage', 'hasConcludedLicense', 'hasDeclaredLicense',
      'software_copyrightText', 'software_packageUrl', undefined, undefined, 'software_primaryPurpose', undefined, undefined, undefined, undefined,
    ]);
    assert.deepEqual(named('relationships'), ['from', 'relationshipType', 'to', 'scope', 'type', 'comment', 'spdxId']);
    const doc = documentOf([{ type: 'software_Package', spdxId: 'urn:p', name: 'p', software_packageVersion: '1', software_homePage: 'https://p.example', software_copyrightText: 'c', software_downloadLocation: 'https://d.example', software_primaryPurpose: 'library' }]);
    const row = rowOf(tabRows(doc, 'packages', null), 'p');
    for (const column of DEFAULT_LAYOUT.packages.columns) {
      const cell = row.cells[column.id];
      const key = cellSource(cell)?.key;
      if (key !== undefined) assert.equal(key, COLUMN_PROPERTY[column.id as KnownColumnId], column.id);
    }
  });

  it('marks what the Lite profile and the model require of a package, what Lite recommends, and leaves a derived column unmarked', () => {
    assert.deepEqual(level('packages', 'required'), ['name', 'id', 'version', 'supplier', 'concluded', 'declared', 'copyright']);
    assert.deepEqual(level('packages', 'recommended'), ['originator', 'download', 'hashes', 'homePage', 'purl']);
    assert.deepEqual(level('packages', 'optional'), ['type', 'purpose']);
    assert.deepEqual(DEFAULT_LAYOUT.packages.columns.filter((column) => column.level === undefined).map((column) => column.id), ['cpe', 'notice', 'files', 'dependencyCount', 'dependencies', 'vulnerabilities']);
    assert.deepEqual(level('files', 'required'), ['name', 'id']);
    assert.deepEqual(level('relationships', 'required'), ['from', 'relationshipType', 'id']);
  });

  const LICENSE_CLASSES = CONCRETE_CLASSES.filter((type) => ['simplelicensing', 'expandedlicensing'].includes(classAssignment(type)?.profile ?? ''));
  const needs = (keys: readonly string[]): Map<string, boolean> => {
    const found = new Map<string, boolean>();
    for (const type of LICENSE_CLASSES) {
      for (const field of classFields(type)) if (keys.includes(field.key)) found.set(`${type}.${field.key}`, field.required);
    }
    return found;
  };

  it('marks on the Licenses tab the columns whose need the schema and the model fix for every class of the tab', () => {
    assert.ok(LICENSE_CLASSES.length >= 10, String(LICENSE_CLASSES.length));
    assert.deepEqual(level('licenses', 'required'), ['text', 'id']);
    assert.deepEqual(level('licenses', 'recommended'), []);
    assert.deepEqual(level('licenses', 'optional'), []);
    const texts = needs(['simplelicensing_licenseText', 'expandedlicensing_additionText']);
    assert.deepEqual([...texts.keys()].sort(), [
      'expandedlicensing_CustomLicense.simplelicensing_licenseText',
      'expandedlicensing_CustomLicenseAddition.expandedlicensing_additionText',
      'expandedlicensing_ListedLicense.simplelicensing_licenseText',
      'expandedlicensing_ListedLicenseException.expandedlicensing_additionText',
      'simplelicensing_SimpleLicensingText.simplelicensing_licenseText',
    ]);
    assert.deepEqual(new Set(texts.values()), new Set([true]));
    assert.deepEqual(new Set(needs(['simplelicensing_licenseExpression', 'name']).values()), new Set([true, false]));
    assert.deepEqual(DEFAULT_LAYOUT.licenses.columns.filter((column) => column.level === undefined).map((column) => column.id), ['name', 'kind', 'usedBy']);
  });

  it('shows the class, the home page, and the copyright text of a package, and keeps the comments of its license relationships for the inspector', () => {
    const doc = documentOf([
      { type: 'ai_AIPackage', spdxId: 'urn:p', name: 'p', software_homePage: 'https://p.example', software_copyrightText: 'Copyright p\nAll rights reserved' },
      { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:mit', simplelicensing_licenseExpression: 'MIT' },
      rel('urn:r1', 'urn:p', 'hasConcludedLicense', ['urn:mit'], { comment: 'Read from the headers' }),
      rel('urn:r2', 'urn:p', 'hasDeclaredLicense', ['urn:mit'], { comment: 'From the manifest' }),
      rel('urn:r3', 'urn:p', 'hasDeclaredLicense', ['urn:mit'], { comment: 'Also in COPYING' }),
    ]);
    const cells = rowOf(tabRows(doc, 'packages', null), 'p').cells;
    assert.equal(cellText(cells.type), 'ai_AIPackage');
    assert.equal(cellText(cells.homePage), 'https://p.example');
    assert.equal(cellText(cells.copyright), 'Copyright p');
    assert.equal(DEFAULT_LAYOUT.packages.columns.some((column) => /comment/i.test(column.id)), false);
    assert.deepEqual(licenseNotes(doc, 0).map((note) => [note.relationship, note.type, note.licenses.map((chip) => chip.label), note.comment]), [
      [2, 'hasConcludedLicense', ['MIT'], 'Read from the headers'],
      [3, 'hasDeclaredLicense', ['MIT'], 'From the manifest'],
      [4, 'hasDeclaredLicense', ['MIT'], 'Also in COPYING'],
    ]);
    assert.deepEqual(licenseNotes(doc, 1), []);
    assert.deepEqual(cells.homePage?.kind === 'text' ? cells.homePage.source : null, { index: 0, key: 'software_homePage' });
  });

  it('leaves out the hidden columns and always keeps the first', () => {
    const shown = visibleColumns(DEFAULT_LAYOUT.files.columns, new Set<ColumnId>(['name', 'kind', 'id'])).map((column) => column.id);
    assert.deepEqual(shown, ['name', 'purpose', 'package', 'fromFile', 'contentType', 'hashes', 'concluded', 'declared', 'copyright']);
  });
});

describe('the tab of a class and the properties a tab can carry', () => {
  it('puts each kind of element on the tab that its rows appear on', () => {
    const types = ['software_Package', 'ai_AIPackage', 'dataset_DatasetPackage', 'software_File', 'software_Snippet', 'simplelicensing_LicenseExpression', 'expandedlicensing_CustomLicense', 'Relationship', 'LifecycleScopedRelationship', 'Person', 'SpdxDocument'];
    const doc = documentOf(types.map((type, number) => ({ type, spdxId: `urn:e${number}`, name: type })));
    const placed = new Map<string, GridTab>();
    for (const tab of TAB_IDS) {
      if (tab === 'document') continue;
      for (const row of tabRows(doc, tab, null)) placed.set(String(graphOf(doc)[row.index ?? -1]?.['type']), tab);
    }
    for (const type of types.filter((name) => name !== 'SpdxDocument')) assert.equal(tabOfClass(type), placed.get(type), type);
  });

  it('offers every property of a class on its tab, and none of another kind of element', () => {
    for (const type of IN_SCOPE_CLASSES) {
      const offered = tabProperties(tabOfClass(type));
      assert.deepEqual(classFields(type).map((field) => field.key).filter((key) => !offered.has(key)), [], type);
    }
    assert.ok(tabProperties('packages').has('software_attributionText'));
    assert.ok(tabProperties('packages').has('builtTime'));
    assert.ok(tabProperties('packages').has('ai_limitation'));
    assert.equal(tabProperties('packages').has('simplelicensing_licenseText'), false);
    assert.ok(tabProperties('licenses').has('expandedlicensing_isOsiApproved'));
    assert.equal(tabProperties('licenses').has('builtTime'), false);
    assert.ok(tabProperties('relationships').has('completeness'));
    assert.equal(tabProperties('files').has('software_packageVersion'), false);
  });
});

describe('property columns', () => {
  const doc = documentOf([
    { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'doc', rootElement: ['urn:p1'] },
    { type: 'software_Package', spdxId: 'urn:p1', name: 'one', builtTime: '2026-03-01T00:00:00Z', software_attributionText: ['Thanks to A', 'Thanks to B'], software_contentIdentifier: [{ type: 'software_ContentIdentifier', software_contentIdentifierType: 'gitoid', software_contentIdentifierValue: 'gitoid:blob:sha1:abc' }] },
    { type: 'software_Package', spdxId: 'urn:p2', name: 'two', builtTime: '2025-01-01T00:00:00Z', software_attributionText: 'Only one notice' },
    { type: 'software_Package', spdxId: 'urn:p3', name: 'three' },
    { type: 'software_Package', spdxId: 'urn:p4', name: 'four', builtTime: ['2024-01-01', '2024-02-02'], releaseTime: 20240101, standardName: 7, ai_energyConsumption: { notes: { deep: true } } },
    { type: 'software_Package', spdxId: 'urn:p5', name: 'five', builtTime: { when: 'yesterday' } },
    { type: 'software_File', spdxId: 'urn:f1', name: 'a.c', software_byteRange: { type: 'PositiveIntegerRange', beginIntegerRange: 1, endIntegerRange: 9, tags: ['a', 'b'], deep: { x: 1 } } },
    { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:mit', simplelicensing_licenseExpression: 'MIT', expandedlicensing_isOsiApproved: true },
    { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:odd', simplelicensing_licenseExpression: 'ODD', expandedlicensing_isOsiApproved: false },
    rel('urn:r1', 'urn:p1', 'dependsOn', ['urn:p2'], { security_score: 7.5, comment: 'c' }),
    rel('urn:r2', 'urn:p1', 'dependsOn', ['urn:p3'], { security_score: 2 }),
    rel('urn:r3', 'urn:p2', 'dependsOn', ['urn:p3']),
    { type: 'Annotation', spdxId: 'urn:a1', subject: 'urn:p1', statement: 'reviewed' },
    { type: 'Annotation', spdxId: 'urn:a2', subject: 'urn:nowhere', statement: 'stale' },
    { type: 'software_Sbom', spdxId: 'urn:sbom', name: 'sbom', rootElement: ['urn:p1', 'urn:gone'] },
  ]);
  const cellOf = (tab: GridTab, name: string, id: string, keys: string[]): Cell | undefined =>
    tabRows(doc, tab, null, keys).find((row) => cellText(row.cells.name) === name || cellText(row.cells.id) === name)?.cells[propertyColumnId(id)];

  it('shows a single scalar as text, and a missing property as a blank cell that can still be edited', () => {
    assert.deepEqual(cellOf('packages', 'one', 'builtTime', ['builtTime']), { kind: 'text', text: '2026-03-01T00:00:00Z', source: { index: 1, key: 'builtTime' } });
    assert.deepEqual(cellOf('packages', 'three', 'builtTime', ['builtTime']), { kind: 'text', text: '', source: { index: 3, key: 'builtTime' } });
    assert.deepEqual(cellOf('packages', 'three', 'software_attributionText', ['software_attributionText']), { kind: 'overflow', first: '', values: [], source: { index: 3, key: 'software_attributionText' } });
  });

  it('shows a boolean as true or false and a number as a number, and leaves a missing number blank', () => {
    const osi = tabRows(doc, 'licenses', null, ['expandedlicensing_isOsiApproved']).map((row) => cellText(row.cells[propertyColumnId('expandedlicensing_isOsiApproved')]));
    assert.deepEqual(osi, ['true', 'false']);
    const scores = tabRows(doc, 'relationships', null, ['security_score']).map((row) => row.cells[propertyColumnId('security_score')]);
    assert.deepEqual(scores.map((cell) => cell?.kind), ['number', 'number', 'text']);
    assert.deepEqual(scores.map(cellText), ['7.5', '2', '']);
  });

  it('shows many scalars as the first value and a count, with the full list kept for the popup', () => {
    const cell = cellOf('packages', 'one', 'software_attributionText', ['software_attributionText']);
    assert.deepEqual(cell, { kind: 'overflow', first: 'Thanks to A', values: ['Thanks to A', 'Thanks to B'], source: { index: 1, key: 'software_attributionText' } });
  });

  it('resolves a reference to the label of its target and keeps the identifier of one that is not in the document', () => {
    const rows = tabRows(doc, 'other', null, ['subject', 'rootElement']);
    const chips = (id: string, key: string): readonly { label: string; index: number | null }[] => {
      const cell = rows.find((row) => cellText(row.cells.id) === id)?.cells[propertyColumnId(key)];
      assert.equal(cell?.kind, 'chips');
      return cell?.kind === 'chips' ? cell.chips.map(({ label, index }) => ({ label, index })) : [];
    };
    assert.deepEqual(chips('urn:a1', 'subject'), [{ label: 'one', index: 1 }]);
    assert.deepEqual(chips('urn:a2', 'subject'), [{ label: 'urn:nowhere', index: null }]);
    assert.deepEqual(chips('urn:sbom', 'rootElement'), [{ label: 'one', index: 1 }, { label: 'urn:gone', index: null }]);
  });

  it('shows an object as one line with its type and scalar fields, many of them as a list', () => {
    const single = cellOf('files', 'a.c', 'software_byteRange', ['software_byteRange']);
    assert.deepEqual(single, { kind: 'text', text: 'PositiveIntegerRange (beginIntegerRange: 1, endIntegerRange: 9, tags: [a, b])', whole: 'PositiveIntegerRange (beginIntegerRange: 1, endIntegerRange: 9, tags: [a, b], deep: {x: 1})', source: { index: 6, key: 'software_byteRange' } });
    const many = cellOf('packages', 'one', 'software_contentIdentifier', ['software_contentIdentifier']);
    assert.equal(many?.kind, 'overflow');
    assert.deepEqual(many?.kind === 'overflow' ? many.values : [], ['software_ContentIdentifier (software_contentIdentifierType: gitoid, software_contentIdentifierValue: gitoid:blob:sha1:abc)']);
  });

  it('renders a value whose shape contradicts the schema instead of failing', () => {
    const shown = (name: string, key: string): Cell | undefined => cellOf('packages', name, key, [key]);
    assert.deepEqual(shown('two', 'software_attributionText'), { kind: 'overflow', first: 'Only one notice', values: ['Only one notice'], source: { index: 2, key: 'software_attributionText' } });
    const list = shown('four', 'builtTime');
    assert.deepEqual(list?.kind === 'overflow' ? list.values : null, ['2024-01-01', '2024-02-02']);
    assert.equal(cellText(shown('four', 'releaseTime')), '20240101');
    assert.equal(cellText(shown('four', 'standardName')), '7');
    assert.equal(cellText(shown('five', 'builtTime')), '{when: yesterday}');
    assert.equal(cellText(shown('four', 'ai_energyConsumption')), '{…}');
  });

  it('is built once for the same document, tab, scope and properties, and not mixed with another set of properties', () => {
    const first = tabRows(doc, 'packages', null, ['builtTime', 'releaseTime']);
    assert.equal(tabRows(doc, 'packages', null, ['releaseTime', 'builtTime', 'builtTime']), first);
    assert.notEqual(tabRows(doc, 'packages', null, ['builtTime']), first);
    assert.deepEqual(Object.keys(tabRows(doc, 'packages', null)[0]?.cells ?? {}).filter((id) => id.startsWith('property:')), []);
    assert.deepEqual(Object.keys(tabRows(doc, 'packages', null, ['builtTime'])[0]?.cells ?? {}).filter((id) => id.startsWith('property:')), ['property:builtTime']);
  });

  it('sorts, filters, searches and counts a property column like any other', () => {
    const column = propertyColumnId('builtTime');
    const rows = tabRows(doc, 'packages', null, ['builtTime']);
    const order = (sort: 'asc' | 'desc'): string[] => shownRows(doc, rows, { query: '', type: '' }, { column, direction: sort }).map((row) => cellText(row.cells.name));
    assert.deepEqual(order('asc'), ['five', 'four', 'two', 'one', 'three']);
    assert.deepEqual(order('desc'), ['one', 'two', 'four', 'five', 'three']);
    const filtered = filterRows(rows, { [column]: { contains: '2025', values: null } });
    assert.deepEqual(filtered.map((row) => cellText(row.cells.name)), ['two']);
    assert.deepEqual(searchRows(rows, 'yesterday').map((row) => cellText(row.cells.name)), ['five']);
    assert.deepEqual(columnFacets(rows, column).map((facet) => facet.value).filter((value) => value.startsWith('2026') || value === ''), ['2026-03-01T00:00:00Z', '']);
    const scores = tabRows(doc, 'relationships', null, ['security_score']);
    const byScore = shownRows(doc, scores, { query: '', type: '' }, { column: propertyColumnId('security_score'), direction: 'asc' }).map((row) => cellText(row.cells[propertyColumnId('security_score')]));
    assert.deepEqual(byScore, ['2', '7.5', '']);
    assert.equal(tabCounts(doc, null, { packages: ['builtTime'], vulnerabilities: [], files: [], licenses: [], relationships: [], other: [] }).packages, 5);
  });

  it('does not change the cells of the known columns', () => {
    const plain = tabRows(doc, 'packages', null);
    const withProperties = tabRows(doc, 'packages', null, ['builtTime', 'software_attributionText']);
    assert.deepEqual(withProperties.map((row) => Object.fromEntries(Object.entries(row.cells).filter(([id]) => !id.startsWith('property:')))), plain.map((row) => row.cells));
  });
});

describe('the copy text of a cell', () => {
  it('holds every line of a copyright and a comment that the cell cuts to its first line', () => {
    const doc = documentOf([
      { type: 'software_File', spdxId: 'urn:file', name: 'boot.bin', software_copyrightText: 'one\ntwo' },
      { type: 'software_Package', spdxId: 'urn:pkg', name: 'firmware', software_copyrightText: 'single' },
      rel('urn:r1', 'urn:pkg', 'contains', ['urn:file'], { comment: 'first\r\nsecond' }),
    ]);
    const file = rowOf(tabRows(doc, 'files', null), 'boot.bin');
    assert.equal(cellText(file.cells.copyright), 'one');
    assert.equal(wholeText(file.cells.copyright), 'one\ntwo');
    const [relationship] = tabRows(doc, 'relationships', null);
    assert.equal(cellText(relationship?.cells.comment), 'first');
    assert.equal(wholeText(relationship?.cells.comment), 'first\r\nsecond');
    assert.equal(wholeText(rowOf(tabRows(doc, 'packages', null), 'firmware').cells.copyright), 'single');
  });

  it('holds every field and the whole of each long value of an object that a property cell summarizes', () => {
    const long = 'x'.repeat(60);
    const doc = documentOf([
      { type: 'software_Package', spdxId: 'urn:pkg', name: 'firmware', externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'other', identifier: long, comment: 'c', issuingAuthority: 'a', identifierLocator: ['l'] }] },
    ]);
    const cell = rowOf(tabRows(doc, 'packages', null, ['externalIdentifier']), 'firmware').cells[propertyColumnId('externalIdentifier')];
    const whole = wholeText(cell);
    assert.ok(!cellText(cell).includes(long));
    assert.ok(whole.includes(`identifier: ${long}`), whole);
    assert.ok(whole.includes('identifierLocator: [l]'), whole);
    assert.ok(!whole.includes('…'), whole);
  });

  it('holds the fields of an object inside an object that a property cell leaves out', () => {
    const doc = documentOf([
      { type: 'software_Package', spdxId: 'urn:pkg', name: 'firmware', extension: [{ type: 'ex_Extension', inner: { type: 'ex_Inner', depth: 2 }, list: [{ code: 'A' }, { code: 'B' }], nothing: null }] },
    ]);
    const cell = rowOf(tabRows(doc, 'packages', null, ['extension']), 'firmware').cells[propertyColumnId('extension')];
    assert.equal(cellText(cell), 'ex_Extension');
    assert.equal(wholeText(cell), 'ex_Extension (inner: ex_Inner (depth: 2), list: [{code: A}, {code: B}])');
  });
});
