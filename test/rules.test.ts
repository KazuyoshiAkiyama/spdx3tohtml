import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { deleteImpact, removeElementCascade } from '../src/model/edit.ts';
import { legalRelationshipTypes, relationshipRule } from '../src/model/relationship-rules.ts';
import { relationshipTypeValues } from '../src/model/validate.ts';

const doc = parseDocument(JSON.stringify({
  '@context': 'c',
  '@graph': [
    { type: 'CreationInfo', '@id': '_:info', specVersion: '3.0.1' },
    { type: 'software_Package', spdxId: 'pkg', name: 'pkg', creationInfo: '_:info' },
    { type: 'software_File', spdxId: 'file', name: 'file' },
    { type: 'simplelicensing_LicenseExpression', spdxId: 'mit', name: 'MIT' },
    { type: 'security_Vulnerability', spdxId: 'cve', name: 'CVE-1' },
    { type: 'Person', spdxId: 'ann', name: 'Ann' },
    { type: 'build_Build', spdxId: 'build', name: 'build' },
    { type: 'SpdxDocument', spdxId: 'doc', name: 'doc', rootElement: ['pkg'] },
    { type: 'vendor_Widget', spdxId: 'widget', name: 'widget' },
    { type: 'Relationship', spdxId: 'r1', relationshipType: 'contains', from: 'pkg', to: ['file', 'widget'] },
    { type: 'Relationship', spdxId: 'r2', relationshipType: 'hasDeclaredLicense', from: 'pkg', to: ['mit'] },
    { type: 'Relationship', spdxId: 'r3', relationshipType: 'dependsOn', from: 'file', to: 'pkg' },
  ],
}));
const at = (id: string): number => graphOf(doc).findIndex((obj) => obj['spdxId'] === id || obj['@id'] === id);
const legal = (from: string, to: string): string[] => legalRelationshipTypes(doc, at(from), at(to));

describe('legal relationship types', () => {
  it('offers a license relationship only from a software artifact to a license', () => {
    assert.equal(legal('file', 'mit').includes('hasDeclaredLicense'), true);
    assert.equal(legal('file', 'mit').includes('hasConcludedLicense'), true);
    assert.equal(legal('mit', 'file').includes('hasDeclaredLicense'), false);
    assert.equal(legal('ann', 'mit').includes('hasDeclaredLicense'), false);
    assert.equal(legal('file', 'pkg').includes('hasDeclaredLicense'), false);
  });

  it('follows the direction of the vulnerability, build, and agent rules', () => {
    assert.equal(legal('cve', 'pkg').includes('affects'), true);
    assert.equal(legal('pkg', 'cve').includes('affects'), false);
    assert.equal(legal('pkg', 'cve').includes('hasAssociatedVulnerability'), true);
    assert.equal(legal('cve', 'ann').includes('reportedBy'), true);
    assert.equal(legal('cve', 'pkg').includes('reportedBy'), false);
    assert.equal(legal('build', 'file').includes('hasOutput'), true);
    assert.equal(legal('file', 'build').includes('hasOutput'), false);
    assert.equal(legal('pkg', 'ann').includes('invokedBy'), true);
    assert.equal(legal('doc', 'pkg').includes('serializedInArtifact'), true);
    assert.equal(legal('pkg', 'doc').includes('serializedInArtifact'), false);
    assert.equal(legal('ann', 'pkg').includes('delegatedTo'), false);
    assert.equal(legal('ann', 'r1').includes('delegatedTo'), true);
  });

  it('puts the common types first and leaves out a type that already connects the pair', () => {
    assert.deepEqual(legal('pkg', 'file').slice(0, 2), ['dependsOn', 'describes']);
    assert.equal(legal('pkg', 'file').includes('contains'), false);
    assert.equal(legal('file', 'pkg')[0], 'contains');
    assert.equal(legal('file', 'pkg').includes('dependsOn'), false);
    assert.equal(legal('pkg', 'mit').includes('hasDeclaredLicense'), false);
    assert.equal(legal('pkg', 'mit')[0], 'contains');
  });

  it('refuses a CreationInfo, a self connection, and a missing object', () => {
    assert.deepEqual(legal('pkg', '_:info'), []);
    assert.deepEqual(legal('_:info', 'pkg'), []);
    assert.deepEqual(legal('pkg', 'pkg'), []);
    assert.deepEqual(legalRelationshipTypes(doc, at('pkg'), 99), []);
  });

  it('treats a type outside the schema as an Element', () => {
    assert.equal(legal('widget', 'pkg').includes('dependsOn'), true);
    assert.equal(legal('widget', 'mit').includes('hasDeclaredLicense'), false);
    assert.equal(legal('cve', 'widget').includes('affects'), true);
  });

  it('has a rule for every type of the schema and only for those', () => {
    for (const type of relationshipTypeValues()) {
      const rule = relationshipRule(type);
      assert.ok(rule.from !== '' && rule.to !== '', type);
    }
    assert.deepEqual(relationshipRule('contains'), { from: 'Element', to: 'Element' });
    assert.deepEqual(relationshipRule('hasHost'), { from: 'build_Build', to: 'Element' });
  });
});

describe('cascading delete', () => {
  it('removes a relationship that starts at the element and trims one that points at it', () => {
    assert.deepEqual(deleteImpact(doc, at('file')), { removed: 1, changed: 1, properties: 0, listed: 0 });
    const { document, impact } = removeElementCascade(doc, at('file'));
    assert.deepEqual(impact, { removed: 1, changed: 1, properties: 0, listed: 0 });
    const ids = graphOf(document).map((obj) => obj['spdxId'] ?? obj['@id']);
    assert.equal(ids.includes('file'), false);
    assert.equal(ids.includes('r3'), false);
    const contains = graphOf(document).find((obj) => obj['spdxId'] === 'r1');
    assert.deepEqual(contains?.['to'], ['widget']);
    assert.deepEqual(Object.keys(contains ?? {}), ['type', 'spdxId', 'relationshipType', 'from', 'to']);
    assert.deepEqual(graphOf(doc).find((obj) => obj['spdxId'] === 'r1')?.['to'], ['file', 'widget']);
  });

  it('removes a relationship whose last target goes, and counts the lists and the properties that name the element', () => {
    assert.deepEqual(deleteImpact(doc, at('mit')), { removed: 1, changed: 0, properties: 0, listed: 0 });
    assert.deepEqual(deleteImpact(doc, at('pkg')), { removed: 3, changed: 0, properties: 0, listed: 1 });
    assert.deepEqual(deleteImpact(doc, at('_:info')), { removed: 0, changed: 0, properties: 1, listed: 0 });
    assert.deepEqual(deleteImpact(doc, at('ann')), { removed: 0, changed: 0, properties: 0, listed: 0 });
    const { document } = removeElementCascade(doc, at('pkg'));
    assert.deepEqual(graphOf(document).filter((obj) => obj['type'] === 'Relationship'), []);
    // The root list of the document loses the removed package.
    assert.deepEqual(graphOf(document).find((obj) => obj['spdxId'] === 'doc')?.['rootElement'], []);
  });

  it('removes only the relationship when a relationship is deleted', () => {
    const { document, impact } = removeElementCascade(doc, at('r1'));
    assert.deepEqual(impact, { removed: 0, changed: 0, properties: 0, listed: 0 });
    assert.equal(graphOf(document).length, graphOf(doc).length - 1);
  });

  it('leaves the references alone while another object carries the same identifier', () => {
    const twin = parseDocument(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'software_File', spdxId: 'f', name: 'one' },
        { type: 'software_File', spdxId: 'f', name: 'two' },
        { type: 'software_Package', spdxId: 'p' },
        { type: 'Relationship', spdxId: 'r', relationshipType: 'contains', from: 'p', to: ['f'] },
      ],
    }));
    const { document, impact } = removeElementCascade(twin, 0);
    assert.deepEqual(impact, { removed: 0, changed: 0, properties: 0, listed: 0 });
    assert.equal(graphOf(document).length, 3);
  });
});
