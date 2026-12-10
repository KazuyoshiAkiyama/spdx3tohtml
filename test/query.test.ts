import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { elementId, endpoints, graphOf, isRelationship, parseDocument } from '../src/model/document.ts';
import { visibleGraph } from '../src/model/query.ts';
import { shownRows, tabRows } from '../src/model/tables.ts';
import { graphElements, DEFAULT_EDGE_COLOR, detailElements, detailGraph, edgeColor, FAMILY_COLOR, legendEntries, nodeShape, nodeSize, popupCard, shortenId, typeFamily } from '../src/model/presentation.ts';
import { fixture } from './fixture.ts';

describe('visibleGraph', () => {
  it('draws only contains edges for the AGL package document', () => {
    const doc = parseDocument(fixture('agl-base-files.spdx.json'));
    const graph = graphOf(doc);
    const view = visibleGraph(doc, { query: '', type: '' });
    const relationships = graph.filter((obj) => isRelationship(obj)).length;
    assert.equal(view.nodes.length, graph.length - relationships);
    assert.equal(view.edges.length, 12);
    assert.equal(view.edges.every((edge) => graph[edge.index]?.['relationshipType'] === 'contains'), true);
    assert.equal(view.nodes.some((index) => graph[index]?.['type'] === 'LifecycleScopedRelationship'), false);
  });

  it('shows a matched file, the package, and the single connecting edge', () => {
    const doc = parseDocument(fixture('agl-base-files.spdx.json'));
    const graph = graphOf(doc);
    const fstab = graph.findIndex((obj) => obj['name'] === 'etc/fstab');
    const pkg = graph.findIndex((obj) => obj['type'] === 'software_Package');
    const view = visibleGraph(doc, { query: 'FSTAB', type: '' });
    assert.deepEqual(view.nodes, [pkg, fstab].sort((a, b) => a - b));
    assert.equal(view.edges.length, 1);
    assert.equal(view.edges[0]?.source, pkg);
    assert.equal(view.edges[0]?.target, fstab);
  });

  it('limits table rows by type while the graph keeps the connected package', () => {
    const doc = parseDocument(fixture('agl-base-files.spdx.json'));
    const graph = graphOf(doc);
    const filter = { query: '', type: 'software_File' };
    const rows = shownRows(doc, tabRows(doc, 'files', null), filter, { column: 'name', direction: 'asc' });
    assert.equal(rows.length, 12);
    assert.equal(graph[rows[0]?.index ?? -1]?.['name'], 'etc/fstab');
    assert.equal(shownRows(doc, tabRows(doc, 'packages', null), filter, null).length, 0);
    const view = visibleGraph(doc, filter);
    assert.equal(view.nodes.some((index) => graph[index]?.['type'] === 'software_Package'), true);
  });
});

describe('graphElements', () => {
  it('draws contains as an edge, records degree, and assigns no parent', () => {
    const doc = parseDocument(JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': [
        { type: 'software_Package', name: 'pkg', spdxId: 'pkg' },
        { type: 'software_File', name: 'a', spdxId: 'a' },
        { type: 'software_File', name: 'b', spdxId: 'b' },
        { type: 'Relationship', spdxId: 'r1', relationshipType: 'contains', from: 'pkg', to: ['a', 'b'] },
        { type: 'Relationship', spdxId: 'r2', relationshipType: 'generatedBy', from: 'a', to: ['b'] },
      ],
    }));
    const elements = graphElements(doc, { query: '', type: '' });
    const byLabel = new Map(elements.nodes.map((node) => [node.data.label, node.data]));
    const pkg = byLabel.get('pkg');
    const a = byLabel.get('a');
    const b = byLabel.get('b');
    assert.ok(pkg);
    assert.ok(a);
    assert.ok(b);
    assert.equal(elements.nodes.every((node) => !Object.hasOwn(node.data, 'parent')), true);
    assert.equal(pkg.degree, 2);
    assert.equal(a.degree, 2);
    assert.equal(b.degree, 2);
    assert.equal(pkg.shape, 'round-rectangle');
    assert.equal(a.shape, 'rectangle');
    assert.ok(pkg.size > a.size);
    const contains = elements.edges.find((edge) => edge.data.label === 'contains');
    const generated = elements.edges.find((edge) => edge.data.label === 'generatedBy');
    assert.equal(contains?.data.kind, 'structure');
    assert.equal(contains?.data.color, edgeColor('contains'));
    assert.equal(generated?.data.kind, 'provenance');
    assert.equal(generated?.data.color, edgeColor('generatedBy'));
  });

  it('keeps nested contains as edges', () => {
    const nested = graphElements(parseDocument(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'software_Package', name: 'outer', spdxId: 'outer' },
        { type: 'software_Package', name: 'inner', spdxId: 'inner' },
        { type: 'software_File', name: 'leaf', spdxId: 'leaf' },
        { type: 'Relationship', relationshipType: 'contains', from: 'outer', to: ['inner'] },
        { type: 'Relationship', relationshipType: 'contains', from: 'inner', to: ['leaf'] },
      ],
    })), { query: '', type: '' });
    assert.equal(nested.nodes.every((node) => !Object.hasOwn(node.data, 'parent')), true);
    assert.equal(nested.edges.filter((edge) => edge.data.label === 'contains').length, 2);
  });

  it('draws the AGL package and files as flat nodes', () => {
    const doc = parseDocument(fixture('agl-base-files.spdx.json'));
    const elements = graphElements(doc, { query: '', type: '' });
    const pkg = elements.nodes.find((node) => node.data.label === 'base-files');
    const fstab = elements.nodes.find((node) => node.data.label === 'etc/fstab');
    const info = elements.nodes.find((node) => node.data.shape === 'diamond');
    assert.ok(pkg);
    assert.ok(fstab);
    assert.ok(info);
    assert.equal(elements.nodes.every((node) => !Object.hasOwn(node.data, 'parent')), true);
    assert.equal(pkg.data.degree, 13);
    assert.equal(fstab.data.degree, 1);
    assert.equal(pkg.data.shape, 'round-rectangle');
    assert.equal(fstab.data.shape, 'rectangle');
    assert.ok(pkg.data.size > fstab.data.size);
    assert.ok(fstab.data.size > info.data.size);
    assert.equal(elements.nodes.every((node) => Number.isInteger(node.data.degree)), true);
  });
});

describe('document node', () => {
  it('draws a creationInfo edge from the SpdxDocument only', () => {
    const doc = parseDocument(fixture('agl-base-files.spdx.json'));
    const graph = graphOf(doc);
    const elements = graphElements(doc, { query: '', type: '' });
    const documentIndex = graph.findIndex((obj) => obj['type'] === 'SpdxDocument');
    const documentNode = elements.nodes.find((node) => node.data.index === documentIndex);
    assert.ok(documentNode);
    assert.equal(documentNode.data.order, 0);
    assert.equal(documentNode.data.color, FAMILY_COLOR.document);
    const infoValue = graph[documentIndex]?.['creationInfo'];
    assert.equal(typeof infoValue, 'string');
    const infoIndex = graph.findIndex((obj) => elementId(obj) === infoValue);
    const provenance = elements.edges.filter((item) => item.data.label === 'creationInfo');
    assert.equal(provenance.length, 1);
    assert.equal(provenance[0]?.data.source, documentNode.data.id);
    assert.equal(provenance[0]?.data.target, `n${infoIndex}`);
    assert.equal(provenance[0]?.data.kind, 'provenance');
    const infoNode = elements.nodes.find((node) => node.data.index === infoIndex);
    assert.equal(infoNode?.data.color, FAMILY_COLOR.core);
    const pure = graphElements(doc, { query: '', type: '' }, { canvas: 'graph' });
    const packageIndex = graph.findIndex((obj) => obj['name'] === 'base-files');
    assert.equal(pure.edges.some((item) => item.data.label === 'creationInfo' && item.data.source === `n${packageIndex}`), true);
  });

  it('leaves CreationInfo out of a file search', () => {
    const doc = parseDocument(fixture('agl-base-files.spdx.json'));
    const elements = graphElements(doc, { query: 'fstab', type: '' });
    const fstab = elements.nodes.find((node) => node.data.label === 'etc/fstab');
    assert.ok(fstab);
    assert.equal(elements.nodes.some((node) => node.data.shape === 'diamond'), false);
    assert.equal(elements.edges.some((edge) => edge.data.label === 'creationInfo'), false);
    assert.equal(elements.nodes.every((node) => !Object.hasOwn(node.data, 'parent')), true);
  });
});

describe('edge and shape classification', () => {
  it('colors the major relationship types and leaves the rest neutral', () => {
    assert.equal(edgeColor('contains'), '#2a9d8f');
    assert.notEqual(edgeColor('contains'), edgeColor('dependsOn'));
    assert.equal(edgeColor('notARealRelationship'), DEFAULT_EDGE_COLOR);
    for (const name of ['agl-base-files.spdx.json', 'example13.spdx3.json']) {
      const doc = parseDocument(fixture(name));
      for (const obj of graphOf(doc)) {
        const relationshipType = obj['relationshipType'];
        if (typeof relationshipType !== 'string') continue;
        assert.notEqual(edgeColor(relationshipType), DEFAULT_EDGE_COLOR, `${name} ${relationshipType}`);
      }
    }
    const entries = legendEntries(['dependsOn', 'mystery', 'contains', 'contains']);
    assert.deepEqual(entries.map((entry) => entry.type), ['contains', 'dependsOn', 'mystery']);
    assert.equal(entries.find((entry) => entry.type === 'mystery')?.color, DEFAULT_EDGE_COLOR);
  });

  it('maps primary elements, files, licenses, agents, and CreationInfo to shapes and sizes', () => {
    assert.equal(nodeShape('SpdxDocument'), 'round-rectangle');
    assert.equal(nodeShape('software_Package'), 'round-rectangle');
    assert.equal(nodeShape('software_File'), 'rectangle');
    assert.equal(nodeShape('simplelicensing_LicenseExpression'), 'tag');
    assert.equal(nodeShape('Person'), 'ellipse');
    assert.equal(nodeShape('Organization'), 'ellipse');
    assert.equal(nodeShape('SoftwareAgent'), 'ellipse');
    assert.equal(nodeShape('Tool'), 'ellipse');
    assert.equal(nodeShape('CreationInfo'), 'diamond');
    assert.equal(nodeShape('software_Sbom'), 'round-rectangle');
    assert.equal(nodeShape('ai_AIPackage'), 'round-rectangle');
    assert.equal(nodeShape('dataset_DatasetPackage'), 'round-rectangle');
    assert.equal(nodeShape('software_Snippet'), 'rectangle');
    assert.equal(nodeShape('build_Build'), 'hexagon');
    assert.equal(nodeShape('Relationship'), 'rhomboid');
    assert.ok(nodeSize('build_Build', 0) > nodeSize('software_File', 10));
    assert.ok(nodeSize('SpdxDocument', 0) > nodeSize('build_Build', 0));
    assert.ok(nodeSize('SpdxDocument', 0) > nodeSize('software_File', 10));
    assert.ok(nodeSize('software_File', 0) > nodeSize('CreationInfo', 10));
    assert.ok(nodeSize('software_File', 10) > nodeSize('software_File', 0));
    assert.equal(nodeSize('Person', 3), nodeSize('software_File', 3));
    assert.equal(nodeSize('simplelicensing_LicenseExpression', 3), nodeSize('software_File', 3));
  });
});

describe('minimum elements', () => {
  it('formats the enriched package and keeps creationInfo off that node', () => {
    const doc = parseDocument(fixture('minimum-elements.spdx.json'));
    const graph = graphOf(doc);
    const index = graph.findIndex((obj) => obj['name'] === 'enriched-app');
    const card = popupCard(doc, index);
    assert.ok(card);
    assert.equal(card.title, 'enriched-app');
    assert.equal(card.type, 'software_Package');
    assert.deepEqual(card.core.map((field) => field.key), [
      'spdxId',
      'software_packageVersion',
      'suppliedBy',
      'software_downloadLocation',
      'hasConcludedLicense',
      'hasDeclaredLicense',
      'software_copyrightText',
      'verifiedUsing',
      'externalIdentifier',
      'externalIdentifier',
      'software_packageUrl',
      'software_primaryPurpose',
    ]);
    assert.equal(card.core.find((field) => field.key === 'software_packageVersion')?.text, '1.2.3');
    assert.equal(card.core.find((field) => field.key === 'suppliedBy')?.text, 'Example Supplier Inc.');
    assert.equal(card.core.find((field) => field.key === 'suppliedBy')?.title, 'Example Supplier Inc. (https://example.org/spdx/minimum-elements/agent/example-supplier)');
    assert.equal(card.core.find((field) => field.key === 'software_downloadLocation')?.text, 'https://example.org/dist/enriched-app-1.2.3.tar.gz');
    assert.equal(card.core.find((field) => field.key === 'hasConcludedLicense')?.text, 'Apache-2.0');
    assert.equal(card.core.find((field) => field.key === 'hasConcludedLicense')?.title, 'https://example.org/spdx/minimum-elements/license/Apache-2.0');
    assert.equal(card.core.find((field) => field.key === 'hasDeclaredLicense')?.text, 'Apache-2.0');
    assert.equal(card.core.find((field) => field.key === 'hasDeclaredLicense')?.title, 'https://example.org/spdx/minimum-elements/license/Apache-2.0');
    assert.equal(card.core.find((field) => field.key === 'software_copyrightText')?.text, 'Copyright (c) 2026 Example Supplier Inc.');
    const hash = card.core.find((field) => field.key === 'verifiedUsing');
    assert.equal(hash?.text, 'sha256: dad6bcaca591…');
    assert.equal(hash?.title, 'sha256: dad6bcaca5911cff8d7c9b8c9c681635298dc1f89d6ca72fc711e5b780a54c17');
    assert.deepEqual(card.core.filter((field) => field.key === 'externalIdentifier').map((field) => field.text), [
      'packageUrl: pkg:generic/enriched-app@1.2.3',
      'cpe23: cpe:2.3:a:example:enriched-app:1.2.3:*:*:*:*:*:*:*',
    ]);
    assert.equal(card.creation.find((field) => field.key === 'created')?.text, '2026-12-09T00:00:00Z');
    assert.equal(card.creation.find((field) => field.key === 'createdBy')?.text, 'Example Maintainer');
    assert.equal(card.creation.find((field) => field.key === 'createdBy')?.title, 'Example Maintainer (https://example.org/spdx/minimum-elements/agent/example-maintainer)');
    assert.deepEqual(card.relations.map((relation) => relation.text), ['contains → 2', 'dependsOn → 1', 'hasConcludedLicense → 1', 'hasDeclaredLicense → 1']);
    assert.deepEqual(card.rest.map((field) => field.key), ['summary', 'description']);
    assert.equal(card.core.find((field) => field.key === 'software_packageUrl')?.text, 'pkg:generic/enriched-app@1.2.3');
    const human = graphElements(doc, { query: '', type: '' });
    assert.equal(human.edges.filter((edge) => edge.data.label === 'creationInfo').length, 1);
    assert.equal(human.edges.some((edge) => edge.data.label === 'creationInfo' && edge.data.source === `n${index}`), false);
    const pure = graphElements(doc, { query: '', type: '' }, { canvas: 'graph' });
    const rel = graph.findIndex((obj) => obj['relationshipType'] === 'dependsOn');
    assert.equal(pure.edges.some((edge) => edge.data.label === 'creationInfo' && edge.data.source === `n${rel}`), true);
  });

  it('drills from the package to the in-graph license and not to MIT', () => {
    const doc = parseDocument(fixture('minimum-elements.spdx.json'));
    const graph = graphOf(doc);
    const index = graph.findIndex((obj) => obj['name'] === 'enriched-app');
    const detail = detailGraph(doc, index);
    const side = new Map(detail.nodes.map((node) => [graph[node.index]?.['name'], node.side]));
    assert.equal(side.get('enriched-app'), 'center');
    assert.equal(side.get('Apache-2.0'), 'out');
    assert.equal(side.has('MIT'), false);
    assert.equal(side.get('src/main.c'), 'out');
    assert.equal(side.get('src/util.c'), 'out');
    assert.equal(side.get('enriched-lib'), 'out');
    assert.equal(side.get('Example Supplier Inc.'), 'out');
    assert.equal(side.get('Example Maintainer'), 'out');
    assert.equal(side.get('example-sbom-generator 1.0'), 'out');
    assert.equal(side.get('enriched-app SBOM'), 'in');
    const elements = detailElements(doc, index);
    const appId = `n${index}`;
    const licenseId = elements.nodes.find((node) => node.data.label === 'Apache-2.0')?.data.id;
    assert.equal(elements.edges.filter((edge) => edge.data.label === 'hasConcludedLicense' && edge.data.source === appId && edge.data.target === licenseId).length, 1);
    assert.equal(elements.edges.filter((edge) => edge.data.label === 'hasDeclaredLicense' && edge.data.source === appId && edge.data.target === licenseId).length, 1);
    assert.equal(elements.nodes.find((node) => node.data.label === 'Apache-2.0')?.data.shape, 'tag');
    assert.equal(elements.nodes.every((node) => !Object.hasOwn(node.data, 'parent')), true);
    assert.equal(elements.nodes.some((node) => node.data.label.includes('dad6bcaca591')), false);
  });

  it('draws each minimum-element tier with its shape', () => {
    const doc = parseDocument(fixture('minimum-elements.spdx.json'));
    const human = graphElements(doc, { query: '', type: '' });
    const shapeOf = new Map(human.nodes.map((node) => [node.data.label, node.data.shape]));
    const sizeOf = new Map(human.nodes.map((node) => [node.data.label, node.data.size]));
    assert.equal(shapeOf.get('Minimum elements example'), 'round-rectangle');
    assert.equal(shapeOf.get('enriched-app'), 'round-rectangle');
    assert.equal(shapeOf.get('enriched-lib'), 'round-rectangle');
    assert.equal(shapeOf.get('src/main.c'), 'rectangle');
    assert.equal(shapeOf.get('src/util.c'), 'rectangle');
    assert.equal(shapeOf.get('Apache-2.0'), 'tag');
    assert.equal(shapeOf.get('MIT'), 'tag');
    assert.equal(shapeOf.get('Example Maintainer'), 'ellipse');
    assert.equal(shapeOf.get('Example Supplier Inc.'), 'ellipse');
    assert.equal(shapeOf.get('example-sbom-generator 1.0'), 'ellipse');
    assert.equal(shapeOf.get('enriched-app SBOM'), 'round-rectangle');
    assert.equal(shapeOf.get('_:CreationInfo0'), 'diamond');
    assert.ok((sizeOf.get('enriched-app') ?? 0) > (sizeOf.get('src/main.c') ?? 0));
    assert.ok((sizeOf.get('src/main.c') ?? 0) > (sizeOf.get('_:CreationInfo0') ?? 0));
  });
});

describe('popupCard', () => {
  it('resolves licenses and agents and truncates a long checksum', () => {
    const doc = parseDocument(JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': [
        { type: 'CreationInfo', '@id': '_:c', created: '2020-01-01T00:00:00Z', createdBy: ['person'], specVersion: '3.0.1' },
        { type: 'Person', name: 'Ada', spdxId: 'person' },
        { type: 'Organization', name: 'Org', spdxId: 'org' },
        { type: 'simplelicensing_LicenseExpression', name: 'Apache-2.0', spdxId: 'apache' },
        {
          type: 'software_Package',
          name: 'app',
          spdxId: 'app',
          creationInfo: '_:c',
          software_packageVersion: '1.2.3',
          suppliedBy: 'org',
          software_downloadLocation: 'https://example.test/app',
          software_copyrightText: 'Copyright Ada',
          verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: '0123456789abcdefEXTRA' }],
          externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'cpe23', identifier: 'cpe:test' }],
          summary: 'hello',
        },
        { type: 'software_Package', name: 'lib', spdxId: 'lib' },
        { type: 'Relationship', spdxId: 'r1', relationshipType: 'hasConcludedLicense', from: 'app', to: ['apache'] },
        { type: 'Relationship', spdxId: 'r2', relationshipType: 'hasDeclaredLicense', from: 'app', to: ['http://external.example/mit'] },
        { type: 'Relationship', spdxId: 'r3', relationshipType: 'dependsOn', from: 'lib', to: ['app'] },
      ],
    }));
    const index = graphOf(doc).findIndex((obj) => obj['name'] === 'app');
    const card = popupCard(doc, index);
    assert.ok(card);
    assert.equal(card.title, 'app');
    assert.equal(card.type, 'software_Package');
    assert.deepEqual(card.core.map((field) => field.key), [
      'spdxId',
      'software_packageVersion',
      'suppliedBy',
      'software_downloadLocation',
      'hasConcludedLicense',
      'hasDeclaredLicense',
      'software_copyrightText',
      'verifiedUsing',
      'externalIdentifier',
    ]);
    assert.equal(card.core.find((field) => field.key === 'suppliedBy')?.text, 'Org');
    assert.equal(card.core.find((field) => field.key === 'suppliedBy')?.title, 'Org (org)');
    assert.equal(card.core.find((field) => field.key === 'hasConcludedLicense')?.text, 'Apache-2.0');
    assert.equal(card.core.find((field) => field.key === 'hasConcludedLicense')?.title, 'apache');
    assert.equal(card.core.find((field) => field.key === 'hasDeclaredLicense')?.text, 'http://external.example/mit');
    const hash = card.core.find((field) => field.key === 'verifiedUsing');
    assert.equal(hash?.text, 'sha256: 0123456789ab…');
    assert.equal(hash?.title, 'sha256: 0123456789abcdefEXTRA');
    assert.equal(card.creation.find((field) => field.key === 'createdBy')?.text, 'Ada');
    assert.deepEqual(card.relations.map((relation) => relation.text), ['hasConcludedLicense → 1', 'hasDeclaredLicense → 1', '← dependsOn 1']);
    assert.deepEqual(card.rest.map((field) => field.key), ['summary']);
    const short = popupCard(parseDocument(JSON.stringify({
      '@context': 'c',
      '@graph': [{ type: 'software_File', spdxId: 'f', verifiedUsing: [{ algorithm: 'sha1', hashValue: 'abc' }] }],
    })), 0);
    assert.equal(short?.core.find((field) => field.key === 'verifiedUsing')?.text, 'sha1: abc');
  });
});

describe('the title of a card for an element without a name', () => {
  const titleOf = (id: string): string | undefined => {
    const doc = parseDocument(JSON.stringify({ '@context': 'c', '@graph': [{ type: 'software_File', spdxId: id }] }));
    return popupCard(doc, 0)?.title;
  };

  it('shows an id of 28 characters or fewer whole', () => {
    const exact = `urn:${'a'.repeat(24)}`;
    assert.equal(exact.length, 28);
    assert.equal(titleOf(exact), exact);
    assert.equal(shortenId(exact), exact);
    assert.equal(titleOf('urn:short'), 'urn:short');
  });

  it('shows a longer id as its first 12 characters, an ellipsis, and its last 8', () => {
    const id = 'urn:spdx:0123456789abcdefghij-0123456789';
    assert.equal(id.length > 28, true);
    assert.equal(titleOf(id), 'urn:spdx:012…23456789');
    assert.equal(shortenId(id), 'urn:spdx:012…23456789');
    const onePast = `urn:${'a'.repeat(25)}`;
    assert.equal(onePast.length, 29);
    assert.equal(titleOf(onePast), `urn:aaaaaaaa…${'a'.repeat(8)}`);
  });
});

describe('the lines of a card for the draft keys of SPDX 2', () => {
  it('reads versionInfo, supplier, downloadLocation, copyrightText, checksums and externalIdentifiers when the SPDX 3 key is absent', () => {
    const doc = parseDocument(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'Organization', name: 'Org', spdxId: 'org' },
        {
          type: 'software_Package',
          name: 'old',
          spdxId: 'old',
          versionInfo: '2.0',
          supplier: 'org',
          downloadLocation: 'https://example.test/old',
          copyrightText: 'Copyright Old',
          checksums: [{ type: 'Hash', algorithm: 'sha1', hashValue: 'abc' }],
          externalIdentifiers: [{ type: 'ExternalIdentifier', externalIdentifierType: 'cpe23', identifier: 'cpe:old' }],
        },
      ],
    }));
    const card = popupCard(doc, 1);
    assert.ok(card);
    const text = (key: string): string | undefined => card.core.find((field) => field.key === key)?.text;
    assert.equal(text('versionInfo'), '2.0');
    assert.equal(text('supplier'), 'Org');
    assert.equal(text('downloadLocation'), 'https://example.test/old');
    assert.equal(text('copyrightText'), 'Copyright Old');
    assert.equal(text('checksums'), 'sha1: abc');
    assert.equal(text('externalIdentifiers'), 'cpe23: cpe:old');
    assert.deepEqual(card.rest, []);
  });

  it('shows the SPDX 3 supplier and not the draft one when both are present', () => {
    const doc = parseDocument(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'Organization', name: 'New', spdxId: 'new' },
        { type: 'Organization', name: 'Draft', spdxId: 'draft' },
        { type: 'software_Package', name: 'p', spdxId: 'p', suppliedBy: 'new', supplier: 'draft' },
      ],
    }));
    const card = popupCard(doc, 2);
    assert.ok(card);
    assert.equal(card.core.find((field) => field.key === 'suppliedBy')?.text, 'New');
    assert.equal(card.core.some((field) => field.key === 'supplier' && field.text === 'Draft'), false);
  });
});

describe('contains cycles', () => {
  it('keeps every contains relationship as an edge and gives no node a parent', () => {
    const doc = parseDocument(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'software_Package', name: 'first', spdxId: 'first' },
        { type: 'software_Package', name: 'second', spdxId: 'second' },
        { type: 'software_File', name: 'child', spdxId: 'child' },
        { type: 'software_Package', name: 'loop', spdxId: 'loop' },
        { type: 'Relationship', relationshipType: 'contains', from: 'first', to: ['child'] },
        { type: 'Relationship', relationshipType: 'contains', from: 'second', to: ['child'] },
        { type: 'Relationship', relationshipType: 'contains', from: 'loop', to: ['first'] },
        { type: 'Relationship', relationshipType: 'contains', from: 'first', to: ['loop'] },
      ],
    }));
    const flat = graphElements(doc, { query: '', type: '' });
    assert.equal(flat.nodes.every((node) => !Object.hasOwn(node.data, 'parent')), true);
    const contains = flat.edges.filter((edge) => edge.data.label === 'contains');
    assert.equal(contains.length, 4);
    assert.equal(contains.every((edge) => edge.data.color === edgeColor('contains')), true);
  });
});

describe('pure graph', () => {
  it('draws a relationship as a node and an external endpoint as a terminal', () => {
    const doc = parseDocument(fixture('agl-base-files.spdx.json'));
    const graph = graphOf(doc);
    const relIndex = graph.findIndex((obj) => obj['relationshipType'] === 'hasDeclaredLicense');
    const target = endpoints(graph[relIndex] ?? {}).to[0];
    assert.equal(typeof target, 'string');
    const human = graphElements(doc, { query: '', type: '' });
    const relationships = graph.flatMap((obj, index) => isRelationship(obj) ? [index] : []);
    assert.equal(relationships.length, 4);
    assert.equal(human.nodes.length, graph.length - relationships.length);
    assert.equal(human.nodes.some((node) => node.data.index === relIndex), false);
    const pure = graphElements(doc, { query: '', type: '' }, { canvas: 'graph' });
    assert.equal(pure.nodes.filter((node) => node.data.index >= 0).length, graph.length);
    for (const index of relationships) {
      assert.equal(pure.nodes.some((node) => node.data.index === index), true);
    }
    assert.equal(pure.nodes.some((node) => node.data.index === relIndex), true);
    assert.equal(pure.nodes.some((node) => node.data.external === target), true);
    assert.equal(pure.nodes.every((node) => !Object.hasOwn(node.data, 'parent')), true);
    const relId = `n${relIndex}`;
    assert.equal(pure.edges.some((edge) => edge.data.target === relId && edge.data.label === 'hasDeclaredLicense'), true);
    assert.equal(pure.edges.some((edge) => edge.data.source === relId && edge.data.label === 'hasDeclaredLicense'), true);
  });
});

describe('detailGraph', () => {
  it('collects a license, an incoming container, and creationInfo agents', () => {
    const doc = parseDocument(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'Person', name: 'Ada', spdxId: 'ada' },
        { type: 'Tool', name: 'scanner', spdxId: 'scanner' },
        { type: 'CreationInfo', '@id': '_:info', createdBy: ['ada'], createdUsing: ['scanner'], specVersion: '3.0.1' },
        {
          type: 'software_File',
          name: 'main.c',
          spdxId: 'file',
          creationInfo: '_:info',
          software_packageVersion: '1.0',
          checksum: { algorithm: 'sha256', checksumValue: 'abcd' },
        },
        { type: 'simplelicensing_LicenseExpression', name: 'MIT', spdxId: 'mit' },
        { type: 'software_Package', name: 'pkg', spdxId: 'pkg' },
        { type: 'SpdxDocument', name: 'bom', spdxId: 'bom', rootElement: ['file'] },
        { type: 'Relationship', spdxId: 'c1', relationshipType: 'contains', from: 'pkg', to: ['file'] },
        { type: 'Relationship', spdxId: 'l1', relationshipType: 'hasDeclaredLicense', from: 'file', to: ['mit'] },
      ],
    }));
    const graph = graphOf(doc);
    const file = graph.findIndex((obj) => obj['name'] === 'main.c');
    const detail = detailGraph(doc, file);
    const side = new Map(detail.nodes.map((node) => [graph[node.index]?.['name'], node.side]));
    assert.equal(side.get('main.c'), 'center');
    assert.equal(side.get('pkg'), 'in');
    assert.equal(side.get('bom'), 'in');
    assert.equal(side.get('MIT'), 'out');
    assert.equal(side.get('Ada'), 'out');
    assert.equal(side.get('scanner'), 'out');
    assert.equal(side.has('abcd'), false);
    assert.equal(detail.edges.some((edge) => edge.label === 'hasDeclaredLicense'), true);
    assert.equal(detail.edges.some((edge) => edge.label === 'createdBy'), true);
    assert.equal(detail.edges.some((edge) => edge.label === 'createdUsing'), true);
    assert.equal(detail.edges.some((edge) => edge.label === 'checksum'), false);
    const elements = detailElements(doc, file);
    assert.equal(elements.nodes.every((node) => !Object.hasOwn(node.data, 'parent')), true);
    assert.equal(elements.nodes.find((node) => node.data.label === 'MIT')?.data.side, 'out');
    assert.equal(elements.nodes.find((node) => node.data.label === 'pkg')?.data.side, 'in');
    const licenseEdge = elements.edges.find((edge) => edge.data.label === 'hasDeclaredLicense');
    assert.equal(licenseEdge?.data.source, `n${file}`);
    assert.equal(licenseEdge?.data.target, elements.nodes.find((node) => node.data.label === 'MIT')?.data.id);
  });
});

describe('typeFamily', () => {
  it('classifies prefixes in the specified order', () => {
    assert.equal(typeFamily('software_File'), 'software');
    assert.equal(typeFamily('software_Sbom'), 'software');
    assert.equal(typeFamily('security_Vulnerability'), 'security');
    assert.equal(typeFamily('simplelicensing_LicenseExpression'), 'license');
    assert.equal(typeFamily('Person'), 'agent');
    assert.equal(typeFamily('Tool'), 'agent');
    assert.equal(typeFamily('SpdxDocument'), 'document');
    assert.equal(typeFamily('CreationInfo'), 'core');
    assert.equal(typeFamily('ai_AIPackage'), 'ai');
    assert.equal(typeFamily('dataset_DatasetPackage'), 'dataset');
    assert.equal(typeFamily('build_Build'), 'build');
    assert.equal(typeFamily('not-a-class'), 'other');
  });
});
