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

  describe('root-level issues', () => {
    const CONTEXT = 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld';
    const info = { type: 'CreationInfo', '@id': '_:ci', specVersion: '3.0.1', created: '2026-01-01T00:00:00Z', createdBy: ['urn:x:agent'] };
    const agent = { type: 'Person', spdxId: 'urn:x:agent', name: 'a', creationInfo: '_:ci' };
    const good = { type: 'software_Package', spdxId: 'urn:x:p', name: 'p', creationInfo: '_:ci' };
    const bad = { ...good, name: 5 };
    const lines = (root: object): string[] => validateDocument(parseDocument(JSON.stringify(root))).map((issue) => `[${issue.instancePath}] ${issue.message}`);
    const GRAPH_LINES = [
      '[/@graph/1/name] must be string',
      '[/@graph/1] must NOT have unevaluated properties: type',
      '[/@graph/1] must NOT have unevaluated properties: spdxId',
      '[/@graph/1] must NOT have unevaluated properties: name',
      '[/@graph/1] must NOT have unevaluated properties: creationInfo',
    ];
    const MISSING = "[] must have required property '@context'";
    const WRONG = `[/@context] must be equal to constant: ${CONTEXT}`;
    const UNKNOWN = '[] must NOT have unevaluated properties: foo';

    it('reports a property that the class of a member does not have, and the properties of a member of no class', () => {
      assert.deepEqual(lines({ '@context': CONTEXT, '@graph': [info, { ...good, bogus: 1 }, agent] }), ['[/@graph/1] must NOT have unevaluated properties: bogus']);
      assert.deepEqual(lines({ '@context': CONTEXT, '@graph': [info, { ...good, type: 'NotAType' }, agent] }), [
        '[/@graph/1] must NOT have unevaluated properties: type',
        '[/@graph/1] must NOT have unevaluated properties: spdxId',
        '[/@graph/1] must NOT have unevaluated properties: name',
        '[/@graph/1] must NOT have unevaluated properties: creationInfo',
      ]);
    });

    it('reports a member of no class after a member of a class as it reports the member alone', () => {
      const stray = { ...good, type: 'NotAType' };
      const alone = lines({ '@context': CONTEXT, '@graph': [stray] }).map((line) => line.replace('/@graph/0', '/@graph/1'));
      assert.deepEqual(lines({ '@context': CONTEXT, '@graph': [info, stray] }), alone);
    });

    it('reports a graph error without the echo of it at the root', () => {
      assert.deepEqual(lines({ '@context': CONTEXT, '@graph': [info, bad, agent] }), GRAPH_LINES);
    });

    it('keeps a missing @context next to a graph error', () => {
      assert.deepEqual([...lines({ '@graph': [info, bad, agent] })].sort(), [...GRAPH_LINES, MISSING].sort());
    });

    it('keeps a wrong @context next to a graph error', () => {
      assert.deepEqual([...lines({ '@context': 'https://example.com/x', '@graph': [info, bad, agent] })].sort(), [...GRAPH_LINES, WRONG].sort());
    });

    it('keeps an unknown root key next to a graph error', () => {
      assert.deepEqual([...lines({ '@context': CONTEXT, foo: 1, '@graph': [info, bad, agent] })].sort(), [...GRAPH_LINES, UNKNOWN].sort());
    });

    it('reports a missing or a wrong @context alone', () => {
      assert.deepEqual(lines({ '@graph': [info, good, agent] }), [MISSING]);
      assert.deepEqual(lines({ '@context': 'https://example.com/x', '@graph': [info, good, agent] }), [WRONG]);
    });

    it('gives a root-level issue no graph index', () => {
      const issues = validateDocument(parseDocument(JSON.stringify({ '@graph': [info, bad, agent] })));
      assert.deepEqual(issues.filter((issue) => issue.graphIndex === null).map((issue) => issue.message), ["must have required property '@context'"]);
    });
  });

  it('lists relationship types from the vendored schema', () => {
    const values = relationshipTypeValues();
    assert.ok(values.includes('contains'));
    assert.ok(values.includes('hasDeclaredLicense'));
    assert.ok(values.includes('dependsOn'));
  });
});
