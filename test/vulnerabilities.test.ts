import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseOpenVex } from '../src/model/openvex.ts';
import { DEFAULT_LAYOUT, resolveLayout } from '../src/config/columns.ts';
import { graphOf, parseDocument, type SpdxDocument } from '../src/model/document.ts';
import { popupModel } from '../src/model/popup.ts';
import { cellSource, cellText, propertyColumnId, wholeText, type Row } from '../src/model/tables.ts';
import { filterRows, shownRows } from './today/table-view.ts';
import { TAB_IDS } from '../src/model/tabs.ts';
import type { Cell } from '../src/model/cell.ts';
import { NO_VEX } from '../src/model/vex.ts';
import { fixture } from './fixture.ts';
import { scopeIndex, tabCounts, tabRows } from './today/tables.ts';

const doc = parseDocument(fixture('vex/sbom.spdx.json'));
const vex = [
  ...parseOpenVex(fixture('vex/vendor.openvex.json'), 'vendor.openvex.json'),
  ...parseOpenVex(fixture('vex/distributor.openvex.json'), 'distributor.openvex.json'),
];
const BOTH_KEYS = { packages: [], vulnerabilities: [], files: [], licenses: [], relationships: [], other: [] };

function indexOf(of: SpdxDocument, name: string): number {
  const found = graphOf(of).findIndex((obj) => obj['name'] === name);
  assert.ok(found >= 0, name);
  return found;
}

function overflow(row: Row, column: 'conflict' | 'details' | 'assessments'): string[] {
  const cell = row.cells()[column];
  assert.equal(cell?.kind, 'overflow');
  return cell?.kind === 'overflow' ? [...cell.values] : [];
}

function summary(row: Row): string {
  const [vulnerability, product, status, conflict, source] = (['vulnerability', 'product', 'status', 'conflict', 'source'] as const).map((column) => cellText(row.cells()[column]).replaceAll('\n', ' ; '));
  return [vulnerability, product, status, conflict, source].join(' | ');
}

const rows = tabRows(doc, 'vulnerabilities', null, [], vex);

describe('the Vulnerabilities tab', () => {
  it('stands right after Packages, and holds no Security element in Other', () => {
    assert.deepEqual(TAB_IDS, ['packages', 'vulnerabilities', 'files', 'licenses', 'relationships', 'document', 'other']);
    const other = tabRows(doc, 'other', null).map((row) => cellText(row.cells().type));
    assert.equal(other.includes('security_Vulnerability'), false);
    assert.equal(tabRows(doc, 'relationships', null).some((row) => cellText(row.cells().class).startsWith('security_Vex')), true);
  });

  it('is there, and empty, for a document without a vulnerability', () => {
    const plain = parseDocument(JSON.stringify({ '@context': 'c', '@graph': [{ type: 'software_Package', spdxId: 'urn:p', name: 'p' }] }));
    assert.deepEqual(tabRows(plain, 'vulnerabilities', null), []);
    assert.equal(tabCounts(plain, null).vulnerabilities, 0);
  });

  it('has a row for each vulnerability and product pair, with the status of the last claim', () => {
    assert.deepEqual(rows.map(summary), [
      'CVE-2026-1001 | beta | not_affected |  | SPDX',
      'CVE-2026-1001 | alpha | not_affected | affected · vendor.openvex.json | distributor.openvex.json',
      'CVE-2026-1001 | pkg:npm/epsilon@5.0.1 | affected |  | vendor.openvex.json',
      'CVE-2026-1001 | eta | not_affected |  | distributor.openvex.json',
      'CVE-2026-1002 | alpha | fixed | affected · SPDX | vendor.openvex.json',
      'CVE-2026-1002 | beta | under_investigation |  | vendor.openvex.json',
      'CVE-2026-1002 | pkg:npm/zeta | under_investigation |  | vendor.openvex.json',
      'VULN-1003 | gamma | not_affected |  | vendor.openvex.json',
      'VULN-1003 |  | not_affected |  | vendor.openvex.json',
      'VULN-1003 | delta | affected |  | distributor.openvex.json',
      'CVE-2026-1004 |  |  |  | ',
      'CVE-2026-1005 | epsilon |  |  | ',
      'CVE-2026-2001 | alpha | under_investigation |  | distributor.openvex.json',
    ]);
  });

  it('counts its rows, and the rows of one package when a package is the scope', () => {
    assert.equal(tabCounts(doc, null, BOTH_KEYS, vex).vulnerabilities, 13);
    assert.equal(tabCounts(doc, null, BOTH_KEYS).vulnerabilities, 5);
    const alpha = scopeIndex(doc, 'https://example.org/spdx/vex/package/alpha');
    assert.equal(alpha, indexOf(doc, 'alpha'));
    assert.deepEqual(tabRows(doc, 'vulnerabilities', alpha, [], vex).map((row) => cellText(row.cells().vulnerability)), ['CVE-2026-1001', 'CVE-2026-1002', 'CVE-2026-2001']);
    assert.equal(tabCounts(doc, alpha, BOTH_KEYS, vex).vulnerabilities, 3);
  });

  it('lists the claims that the last claim overrides, the first one marked, and leaves the cell empty when none is', () => {
    const [, fromTwoFiles, , , fromDocument] = rows;
    assert.ok(fromTwoFiles && fromDocument);
    assert.deepEqual(overflow(fromTwoFiles, 'conflict'), ['affected · vendor.openvex.json']);
    const conflict = fromTwoFiles.cells().conflict;
    assert.equal(conflict?.kind === 'overflow' ? conflict.first : '', '⚠ affected · vendor.openvex.json');
    assert.deepEqual(overflow(fromDocument, 'conflict'), ['affected · SPDX']);
    const none = rows[0]?.cells().conflict;
    assert.equal(none?.kind === 'overflow' ? none.first : 'x', '');
  });

  it('gives the other order of the files the other winner', () => {
    const swapped = tabRows(doc, 'vulnerabilities', null, [], [...vex.filter((statement) => statement.source === 'distributor.openvex.json'), ...vex.filter((statement) => statement.source === 'vendor.openvex.json')]);
    const alpha = swapped.find((row) => cellText(row.cells().vulnerability) === 'CVE-2026-1001' && cellText(row.cells().product) === 'alpha');
    assert.equal(cellText(alpha?.cells().status), 'affected');
    assert.deepEqual(alpha ? overflow(alpha, 'conflict') : [], ['not_affected · distributor.openvex.json']);
  });

  it('shows the justification, the details, and the assessments of the pair', () => {
    const detail = (name: string, product: string): Row => {
      const found = rows.find((row) => cellText(row.cells().vulnerability) === name && cellText(row.cells().product) === product);
      assert.ok(found, `${name} ${product}`);
      return found;
    };
    assert.equal(cellText(detail('CVE-2026-1001', 'beta').cells().justification), 'vulnerableCodeNotPresent');
    assert.deepEqual(overflow(detail('CVE-2026-1001', 'beta'), 'details'), ['The parser is not linked.']);
    assert.equal(cellText(detail('VULN-1003', 'gamma').cells().justification), 'component_not_present');
    assert.deepEqual(overflow(detail('VULN-1003', 'delta'), 'details'), ['Apply the distributor patch 4.0.0-1.']);
    assert.deepEqual(overflow(detail('CVE-2026-1005', 'epsilon'), 'assessments'), ['CVSS v3 7.5 high', 'EPSS 0.04 percentile 0.87', 'SSVC attend', 'Exploit catalog kev exploited']);
  });

  it('links to the package, and marks a product that matches no package', () => {
    const productOf = (product: string): Cell | undefined => rows.find((row) => cellText(row.cells().product) === product)?.cells().product;
    assert.deepEqual(productOf('alpha'), { kind: 'link', text: 'alpha', target: indexOf(doc, 'alpha') });
    assert.deepEqual(productOf('pkg:npm/zeta'), { kind: 'link', text: 'pkg:npm/zeta', target: null });
    assert.deepEqual(rows.find((row) => cellText(row.cells().vulnerability) === 'CVE-2026-1004')?.cells().product, { kind: 'text', text: '' });
  });

  it('writes a product that is no package as text, and an element outside the document as an identifier', () => {
    const odd = parseDocument(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'security_Vulnerability', spdxId: 'urn:v', name: 'V-1' },
        { type: 'Person', spdxId: 'urn:ann', name: 'Ann' },
        { type: 'security_VexFixedVulnAssessmentRelationship', spdxId: 'urn:r1', from: 'urn:v', relationshipType: 'fixedIn', to: ['urn:ann', 'urn:elsewhere'] },
      ],
    }));
    assert.deepEqual(tabRows(odd, 'vulnerabilities', null).map((row) => row.cells().product), [
      { kind: 'text', text: 'Ann' },
      { kind: 'text', text: 'urn:elsewhere', identifier: true },
    ]);
  });

  it('ties a row to the vulnerability of the document, and gives a row that only OpenVEX names no element', () => {
    const indexes = rows.map((row) => row.index);
    assert.deepEqual(indexes.slice(0, 4), new Array<number>(4).fill(indexOf(doc, 'CVE-2026-1001')));
    assert.equal(indexes[7], indexOf(doc, 'VULN-1003'));
    assert.equal(indexes[12], null);
    assert.deepEqual(rows.map((row) => cellText(row.cells().id)).slice(10, 13), ['https://example.org/spdx/vex/vulnerability/CVE-2026-1004', 'https://example.org/spdx/vex/vulnerability/CVE-2026-1005', '']);
  });

  it('has no cell with a source, property columns included', () => {
    const withProperties = tabRows(doc, 'vulnerabilities', null, ['summary', 'security_publishedTime', 'externalIdentifier'], vex);
    assert.ok(withProperties.some((row) => cellText(row.cells()[propertyColumnId('summary')]) === 'Heap overflow in the parser'));
    for (const row of withProperties) for (const cell of Object.values(row.cells())) assert.equal(cellSource(cell), undefined);
  });

  it('gives each row a key of its own', () => {
    assert.equal(new Set(rows.map((row) => row.key)).size, rows.length);
  });
});

describe('the VEX column of the Packages tab', () => {
  const packages = tabRows(doc, 'packages', null, [], vex);
  const badge = (name: string): string => cellText(packages.find((row) => cellText(row.cells().name) === name)?.cells().vex);

  it('counts the pairs of a package by the status of the last claim, the most severe first', () => {
    assert.equal(badge('alpha'), 'under_investigation 1, fixed 1, not_affected 1');
    assert.equal(badge('beta'), 'under_investigation 1, not_affected 1');
    assert.equal(badge('gamma'), 'not_affected 1');
    assert.equal(badge('delta'), 'affected 1');
    assert.equal(badge('eta'), 'not_affected 1');
  });

  it('is empty for a package that no claim names, and for every package when there is no statement', () => {
    for (const name of ['epsilon', 'zeta', 'theta']) assert.equal(badge(name), '', name);
    const plain = tabRows(doc, 'packages', null).map((row) => cellText(row.cells().vex));
    assert.deepEqual(plain.filter((text) => text !== ''), ['affected 1', 'not_affected 1']);
  });

  it('filters by status', () => {
    const named = (status: string): string[] => filterRows(packages, { vex: { contains: '', values: [status] } }).map((row) => cellText(row.cells().name));
    assert.deepEqual(named('affected'), ['delta']);
    assert.deepEqual(named('under_investigation'), ['alpha', 'beta']);
    assert.deepEqual(named('not_affected'), ['alpha', 'beta', 'gamma', 'eta']);
  });

  it('keeps the whole text of a badge for a copy', () => {
    assert.equal(wholeText(packages.find((row) => cellText(row.cells().name) === 'delta')?.cells().vex), 'affected 1');
  });

  it('reads the package URL and the hashes of a package that writes them as references', () => {
    const referring = parseDocument(JSON.stringify({ '@graph': [
      { type: 'software_Package', spdxId: 'urn:lib', name: 'lib', externalIdentifier: ['_:purl'], verifiedUsing: [{ '@id': '_:hash' }] },
      { type: 'ExternalIdentifier', '@id': '_:purl', externalIdentifierType: 'packageUrl', identifier: 'pkg:npm/lib@2.0' },
      { type: 'Hash', '@id': '_:hash', algorithm: 'sha256', hashValue: 'ab' },
    ] }));
    const statements = parseOpenVex(JSON.stringify({ '@context': 'https://openvex.dev/ns/v0.2.0', '@id': 'https://example.org/vex', author: 'a', timestamp: '2026-01-01T00:00:00Z', version: 1, statements: [{ vulnerability: { name: 'CVE-2026-1001' }, products: [{ '@id': 'pkg:npm/lib@2.0' }], status: 'fixed' }] }), 'v.json');
    const [lib] = tabRows(referring, 'packages', null, [], statements);
    assert.deepEqual([cellText(lib?.cells().purl), cellText(lib?.cells().hashes), cellText(lib?.cells().vex)], ['pkg:npm/lib@2.0', 'sha256: ab', 'fixed 1']);
    assert.deepEqual(popupModel(referring, 0)?.core.filter(({ key }) => key !== 'spdxId').map(({ text }) => text), ['sha256: ab', 'packageUrl: pkg:npm/lib@2.0']);
  });

  it('reads an external identifier of the non-SPDX type purl as a package URL', () => {
    const purlTyped = parseDocument(JSON.stringify({ '@graph': [
      { type: 'software_Package', spdxId: 'urn:lib', name: 'lib', externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'purl', identifier: 'pkg:npm/lib@2.0' }] },
    ] }));
    const statements = parseOpenVex(JSON.stringify({ '@context': 'https://openvex.dev/ns/v0.2.0', '@id': 'https://example.org/vex', author: 'a', timestamp: '2026-01-01T00:00:00Z', version: 1, statements: [{ vulnerability: { name: 'CVE-2026-1001' }, products: [{ '@id': 'pkg:npm/lib@2.0' }], status: 'fixed' }] }), 'v.json');
    const [lib] = tabRows(purlTyped, 'packages', null, [], statements);
    assert.deepEqual([cellText(lib?.cells().purl), cellText(lib?.cells().vex)], ['pkg:npm/lib@2.0', 'fixed 1']);
  });

  it('is no column of the default layout, and a configuration can name it', () => {
    assert.equal(DEFAULT_LAYOUT.packages.columns.some((column) => column.id === 'vex'), false);
    const configured = resolveLayout({ version: 1, tables: { packages: { columns: { name: {}, vex: {} } } } });
    assert.deepEqual(configured.packages.columns.map((column) => column.id), ['name', 'vex']);
  });
});

describe('a row with no element of the document', () => {
  const onlyOpenVex = rows.filter((row) => row.index === null);

  it('is found by the search of the cells, and hidden by a type filter', () => {
    assert.equal(onlyOpenVex.length, 1);
    const found = shownRows(doc, rows, { query: 'CVE-2026-2001', type: '' }, null);
    assert.deepEqual(found.map((row) => row.index), [null]);
    assert.equal(shownRows(doc, rows, { query: '', type: 'security_Vulnerability' }, null).length, 12);
    assert.equal(shownRows(doc, rows, { query: 'CVE-2026-2001', type: 'security_Vulnerability' }, null).length, 0);
  });

  it('sorts with the others', () => {
    const sorted = shownRows(doc, rows, { query: '', type: '' }, { column: 'status', direction: 'asc' });
    assert.deepEqual(sorted.slice(0, 2).map((row) => cellText(row.cells().status)), ['affected', 'affected']);
    assert.deepEqual(sorted.slice(-2).map((row) => cellText(row.cells().status)), ['', '']);
  });
});

describe('a document without a statement', () => {
  it('still lists the vulnerabilities, with the claims of the document', () => {
    assert.deepEqual(tabRows(doc, 'vulnerabilities', null, [], NO_VEX).map((row) => `${cellText(row.cells().vulnerability)} | ${cellText(row.cells().product)} | ${cellText(row.cells().status)}`), [
      'CVE-2026-1001 | beta | not_affected',
      'CVE-2026-1002 | alpha | affected',
      'VULN-1003 |  | ',
      'CVE-2026-1004 |  | ',
      'CVE-2026-1005 | epsilon | ',
    ]);
  });
});
