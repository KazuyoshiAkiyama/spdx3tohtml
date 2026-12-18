import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { classFields } from '../src/model/catalog.ts';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { deleteImpact, removeElementCascade } from '../src/model/edit.ts';
import { relationshipRule } from '../src/model/relationship-rules.ts';
import { CLASS_PARENTS, CONCRETE_CLASSES, RELATIONSHIP_TYPES } from '../src/model/schema-facts.generated.ts';
import { SPDX2_FIELDS } from '../src/model/spdx2-fields.ts';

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

describe('connect rules', () => {
  it('name only classes of the schema', () => {
    const known = new Set(CLASS_PARENTS.map(([name]) => name));
    for (const type of RELATIONSHIP_TYPES) {
      const rule = relationshipRule(type);
      assert.ok(known.has(rule.from) && known.has(rule.to), type);
    }
  });
});

describe('SPDX 2.3 field names', () => {
  it('hold only classes of the schema and only properties that the schema gives them', () => {
    for (const [type, fields] of Object.entries(SPDX2_FIELDS)) {
      assert.ok(CONCRETE_CLASSES.includes(type), type);
      const known = new Set([...classFields(type).map((field) => field.key), 'spdxId']);
      for (const key of Object.keys(fields)) assert.ok(known.has(key), `${type}.${key}`);
    }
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
