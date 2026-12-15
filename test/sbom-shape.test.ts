import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { shape } from '../scripts/sbom-shape.mjs';

const pkg = (id: string) => ({ type: 'software_Package', spdxId: id, name: id });
const file = (id: string) => ({ type: 'software_File', spdxId: id, name: id });
const rel = (id: string, from: string, to: string[]) => ({ type: 'Relationship', spdxId: id, from, relationshipType: 'contains', to });

describe('the shape report of an SBOM', () => {
  const graph = [
    { type: 'SpdxDocument', spdxId: 'doc' },
    pkg('A'), pkg('B'), file('f1'), file('shared'), file('lonely'), file('x'), file('y'),
    rel('r1', 'A', ['f1', 'shared']),
    rel('r2', 'B', ['shared']),
    rel('r3', 'x', ['y']),
  ];
  const report = shape(graph);

  it('counts elements, relationships and tabs', () => {
    assert.equal(report.elements, 11);
    assert.equal(report.relationships.elements, 3);
    assert.equal(report.relationships.toLength.max, 2);
    assert.equal(report.byTab['relationships']?.elements, 3);
    assert.equal(report.byTab['packages']?.elements, 2);
    assert.equal(report.byTab['document']?.elements, 1);
    assert.equal(report.byProfile['core']?.elements, 4);
  });

  it('walks package subtrees, finds the shared and the unowned', () => {
    assert.equal(report.packages.count, 2);
    assert.equal(report.packages.subtreeElements.max, 4); // A, r1, f1, shared
    assert.equal(report.packages.subtreeElements.min, 3); // B, r2, shared
    assert.equal(report.packages.shared.elements, 1);
    assert.equal(report.packages.unowned.elements, 5); // doc, lonely, x, y, r3
  });

  it('finds the weakly connected components', () => {
    assert.deepEqual(report.components, { count: 4, largestElements: 6, largestShare: 6 / 11 });
  });
});
