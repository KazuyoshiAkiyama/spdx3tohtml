import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseDocument, serializeDocument } from '../src/model/document.ts';
import { relationshipTypeValues, validateDocument } from '../src/model/validate.ts';
import { fixture } from './fixture.ts';

describe('validateDocument', () => {
  it('accepts the official example and the AGL package document', () => {
    assert.deepEqual(validateDocument(parseDocument(fixture('example13.spdx3.json'))), []);
    assert.deepEqual(validateDocument(parseDocument(fixture('agl-base-files.spdx.json'))), []);
  });

  it('reports a graph index and still serializes the invalid document', () => {
    const doc = parseDocument(JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': [{ type: 'software_Package', name: 'x' }],
    }));
    const issues = validateDocument(doc);
    assert.ok(issues.length > 0);
    assert.equal(issues[0]?.graphIndex, 0);
    assert.match(issues[0]?.instancePath ?? '', /^\/@graph\/0/);
    const again = parseDocument(serializeDocument(doc));
    assert.equal(again.root['@graph'] && Array.isArray(again.root['@graph'])
      ? again.root['@graph'].length
      : 0, 1);
  });

  it('lists relationship types from the vendored schema', () => {
    const values = relationshipTypeValues();
    assert.ok(values.includes('contains'));
    assert.ok(values.includes('hasDeclaredLicense'));
    assert.ok(values.includes('dependsOn'));
  });
});
