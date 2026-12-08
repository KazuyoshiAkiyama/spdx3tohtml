import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { graphOf, isRelationship, parseDocument } from '../src/model/document.ts';
import { orderedIndexes, visibleGraph } from '../src/model/query.ts';
import { typeFamily } from '../src/model/presentation.ts';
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
