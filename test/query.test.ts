import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { elementId, graphOf, isRelationship, parseDocument } from '../src/model/document.ts';
import { orderedIndexes, visibleGraph } from '../src/model/query.ts';
import { cytoscapeElements, DEFAULT_EDGE_COLOR, detailElements, detailGraph, edgeColor, FAMILY_COLOR, legendEntries, nodeShape, nodeSize, popupFields, typeFamily } from '../src/model/presentation.ts';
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
    const elements = cytoscapeElements(doc, { query: '', type: '' });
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
    const nested = cytoscapeElements(parseDocument(JSON.stringify({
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
    const elements = cytoscapeElements(doc, { query: '', type: '' });
    const pkg = elements.nodes.find((node) => node.data.label === 'base-files');
    const fstab = elements.nodes.find((node) => node.data.label === 'etc/fstab');
    const info = elements.nodes.find((node) => node.data.shape === 'diamond');
    assert.ok(pkg);
    assert.ok(fstab);
    assert.ok(info);
    assert.equal(elements.nodes.every((node) => !Object.hasOwn(node.data, 'parent')), true);
    assert.equal(pkg.data.degree, 13);
    assert.equal(fstab.data.degree, 2);
    assert.equal(pkg.data.shape, 'round-rectangle');
    assert.equal(fstab.data.shape, 'rectangle');
    assert.ok(pkg.data.size > fstab.data.size);
    assert.ok(fstab.data.size > info.data.size);
    assert.equal(elements.nodes.every((node) => Number.isInteger(node.data.degree)), true);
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
    assert.equal(nodeShape('software_Sbom'), 'ellipse');
    assert.ok(nodeSize('SpdxDocument', 0) > nodeSize('software_File', 10));
    assert.ok(nodeSize('software_File', 0) > nodeSize('CreationInfo', 10));
    assert.ok(nodeSize('software_File', 10) > nodeSize('software_File', 0));
    assert.equal(nodeSize('Person', 3), nodeSize('software_File', 3));
    assert.equal(nodeSize('simplelicensing_LicenseExpression', 3), nodeSize('software_File', 3));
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
    assert.equal(typeFamily('CreationInfo'), 'other');
  });
});
