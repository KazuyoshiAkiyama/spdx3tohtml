import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { elementId, graphOf, isRelationship, parseDocument } from '../src/model/document.ts';
import { orderedIndexes, visibleGraph } from '../src/model/query.ts';
import { cytoscapeElements, detailElements, detailGraph, FAMILY_COLOR, popupFields, typeFamily } from '../src/model/presentation.ts';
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
    const rows = orderedIndexes(doc, filter, { column: 'name', direction: 'asc' });
    assert.equal(rows.length, 12);
    assert.equal(rows.every((index) => graph[index]?.['type'] === 'software_File'), true);
    assert.equal(graph[rows[0]!]?.['name'], 'etc/fstab');
    const view = visibleGraph(doc, filter);
    assert.equal(view.nodes.some((index) => graph[index]?.['type'] === 'software_Package'), true);
  });
});

describe('cytoscapeElements', () => {
  it('assigns compound parents from contains and records degree', () => {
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
    const elements = cytoscapeElements(doc, { query: '', type: '' }, 'boxed');
    const byLabel = new Map(elements.nodes.map((node) => [node.data.label, node.data]));
    const pkg = byLabel.get('pkg');
    const a = byLabel.get('a');
    const b = byLabel.get('b');
    assert.ok(pkg);
    assert.ok(a);
    assert.ok(b);
    assert.equal(a.parent, pkg.id);
    assert.equal(b.parent, pkg.id);
    assert.equal(pkg.parent, undefined);
    assert.equal(pkg.degree, 2);
    assert.equal(a.degree, 2);
    assert.equal(b.degree, 2);
    assert.equal(elements.nodes.findIndex((node) => node.data.id === pkg.id) < elements.nodes.findIndex((node) => node.data.id === a.id), true);
    assert.equal(elements.edges.find((edge) => edge.data.label === 'contains')?.data.kind, 'structure');
    assert.equal(elements.edges.find((edge) => edge.data.label === 'generatedBy')?.data.kind, 'provenance');
  });

  it('nests contains and refuses a cycle', () => {
    const nested = cytoscapeElements(parseDocument(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'software_Package', name: 'outer', spdxId: 'outer' },
        { type: 'software_Package', name: 'inner', spdxId: 'inner' },
        { type: 'software_File', name: 'leaf', spdxId: 'leaf' },
        { type: 'Relationship', relationshipType: 'contains', from: 'outer', to: ['inner'] },
        { type: 'Relationship', relationshipType: 'contains', from: 'inner', to: ['leaf'] },
      ],
    })), { query: '', type: '' }, 'boxed');
    const byLabel = new Map(nested.nodes.map((node) => [node.data.label, node.data]));
    assert.equal(byLabel.get('inner')?.parent, byLabel.get('outer')?.id);
    assert.equal(byLabel.get('leaf')?.parent, byLabel.get('inner')?.id);
    assert.equal(byLabel.get('outer')?.parent, undefined);

    const cycle = cytoscapeElements(parseDocument(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'software_Package', name: 'left', spdxId: 'left' },
        { type: 'software_Package', name: 'right', spdxId: 'right' },
        { type: 'Relationship', relationshipType: 'contains', from: 'left', to: ['right'] },
        { type: 'Relationship', relationshipType: 'contains', from: 'right', to: ['left'] },
      ],
    })), { query: '', type: '' }, 'boxed');
    const cycled = new Map(cycle.nodes.map((node) => [node.data.label, node.data]));
    assert.equal(cycled.get('right')?.parent, cycled.get('left')?.id);
    assert.equal(cycled.get('left')?.parent, undefined);
  });

  it('makes the AGL package the parent of each contained file', () => {
    const doc = parseDocument(fixture('agl-base-files.spdx.json'));
    const elements = cytoscapeElements(doc, { query: '', type: '' }, 'boxed');
    const pkg = elements.nodes.find((node) => node.data.label === 'base-files');
    const fstab = elements.nodes.find((node) => node.data.label === 'etc/fstab');
    assert.ok(pkg);
    assert.ok(fstab);
    assert.equal(fstab.data.parent, pkg.data.id);
    assert.equal(pkg.data.parent, undefined);
    assert.equal(pkg.data.degree, 13);
    assert.equal(fstab.data.degree, 2);
    assert.equal(elements.nodes.every((node) => Number.isInteger(node.data.degree)), true);
    const pkgAt = elements.nodes.findIndex((node) => node.data.id === pkg.data.id);
    const fstabAt = elements.nodes.findIndex((node) => node.data.id === fstab.data.id);
    assert.equal(pkgAt < fstabAt, true);
  });
});

describe('document node', () => {
  it('draws the SpdxDocument and a creationInfo edge for every node that names one', () => {
    const doc = parseDocument(fixture('agl-base-files.spdx.json'));
    const graph = graphOf(doc);
    const elements = cytoscapeElements(doc, { query: '', type: '' });
    const documentIndex = graph.findIndex((obj) => obj['type'] === 'SpdxDocument');
    const documentNode = elements.nodes.find((node) => node.data.index === documentIndex);
    assert.ok(documentNode);
    assert.equal(documentNode.data.order, 0);
    assert.equal(documentNode.data.color, FAMILY_COLOR.document);
    const infoValue = graph[documentIndex]?.['creationInfo'];
    assert.equal(typeof infoValue, 'string');
    const infoIndex = graph.findIndex((obj) => elementId(obj) === infoValue);
    const edge = elements.edges.find((item) => item.data.source === documentNode.data.id && item.data.label === 'creationInfo');
    assert.equal(edge?.data.target, `n${infoIndex}`);
    assert.equal(edge?.data.kind, 'provenance');
    const infoNode = elements.nodes.find((node) => node.data.index === infoIndex);
    assert.equal(infoNode?.data.color, FAMILY_COLOR.other);
    for (const [index, obj] of graph.entries()) {
      if (isRelationship(obj) || typeof obj['creationInfo'] !== 'string') continue;
      const target = graph.findIndex((item) => elementId(item) === obj['creationInfo']);
      if (target < 0) continue;
      const found = elements.edges.some((item) => item.data.label === 'creationInfo'
        && item.data.source === `n${index}`
        && item.data.target === `n${target}`);
      assert.equal(found, true);
    }
  });

  it('keeps the CreationInfo node when a filter would otherwise hide it', () => {
    const doc = parseDocument(fixture('agl-base-files.spdx.json'));
    const graph = graphOf(doc);
    const elements = cytoscapeElements(doc, { query: 'fstab', type: '' });
    const info = graph.findIndex((obj) => obj['@id'] === '_:CreationInfo1');
    const fstab = elements.nodes.find((node) => node.data.label === 'etc/fstab');
    assert.ok(fstab);
    assert.equal(elements.nodes.some((node) => node.data.index === info), true);
    assert.equal(elements.edges.some((edge) => edge.data.label === 'creationInfo'
      && edge.data.source === fstab.data.id
      && edge.data.target === `n${info}`), true);
    assert.equal(elements.nodes.every((node) => node.data.parent === undefined), true);
  });
});

describe('flat graph', () => {
  it('draws contains as an edge and assigns a parent only in boxed mode', () => {
    const doc = parseDocument(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'software_Package', name: 'pkg', spdxId: 'pkg' },
        { type: 'software_File', name: 'a', spdxId: 'a' },
        { type: 'Relationship', relationshipType: 'contains', from: 'pkg', to: ['a'] },
      ],
    }));
    const flat = cytoscapeElements(doc, { query: '', type: '' });
    assert.equal(flat.nodes.every((node) => node.data.parent === undefined), true);
    assert.equal(flat.edges.some((edge) => edge.data.label === 'contains'), true);
    const boxed = cytoscapeElements(doc, { query: '', type: '' }, 'boxed');
    const pkg = boxed.nodes.find((node) => node.data.label === 'pkg');
    const file = boxed.nodes.find((node) => node.data.label === 'a');
    assert.ok(pkg);
    assert.ok(file);
    assert.equal(file.data.parent, pkg.data.id);
    assert.equal(pkg.data.parent, undefined);
  });
});

describe('popupFields', () => {
  it('lists name, type, and spdxId first and compacts nested values', () => {
    const fields = popupFields({
      checksum: { algorithm: 'sha256', checksumValue: 'abcd' },
      spdxId: 'file',
      software_packageVersion: '1.2.3',
      name: 'main.c',
      type: 'software_File',
    });
    assert.deepEqual(fields.map((field) => field.key), [
      'name',
      'type',
      'spdxId',
      'checksum',
      'software_packageVersion',
    ]);
    assert.equal(fields.find((field) => field.key === 'checksum')?.text, '{"algorithm":"sha256","checksumValue":"abcd"}');
    assert.equal(fields.find((field) => field.key === 'software_packageVersion')?.text, '1.2.3');
    assert.equal(fields.find((field) => field.key === 'name')?.text, 'main.c');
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
    assert.equal(elements.nodes.every((node) => node.data.parent === undefined), true);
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
    assert.equal(typeFamily('CreationInfo'), 'other');
  });
});
