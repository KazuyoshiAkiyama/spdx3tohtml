import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { renderOpenvexValidator, renderSpdxSchemaFacts, renderSpdxValidator } from '../scripts/validator-source.mjs';
import { parseDocument } from '../src/model/document.ts';
import { repoPath } from './fixture.ts';
import { validateDocument } from './support/validation.ts';

const INFO = { type: 'CreationInfo', '@id': '_:c', created: '2026-01-01T00:00:00Z', createdBy: ['urn:a'], specVersion: '3.0.1' };

function issuesOf(to: unknown[]): string[] {
  const doc = parseDocument(JSON.stringify({
    '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
    '@graph': [INFO, { type: 'Person', spdxId: 'urn:a', creationInfo: '_:c', name: 'a' }, { type: 'Relationship', spdxId: 'urn:r', creationInfo: '_:c', from: 'urn:a', relationshipType: 'contains', to }],
  }));
  return validateDocument(doc).map(({ instancePath, message }) => `${instancePath} ${message}`);
}

describe('the schema check of the targets of a relationship', () => {
  it('gives each target that is no reference the issues of every branch, at its own index, whatever the references around it', () => {
    const bad = ['no reference', 7, { type: 'Person' }, ''];
    const alone = issuesOf(bad);
    assert.ok(alone.includes('/@graph/2/to/0 must match pattern "^(?!_:).+:.+"'));
    assert.ok(alone.includes('/@graph/2/to/1 must be string'));
    assert.ok(alone.includes("/@graph/2/to/2 must have required property 'spdxId'"));
    const among = issuesOf(['urn:t', '_:b', 'NoneElement', ...bad]);
    assert.deepEqual(among, alone.map((issue) => issue.replace(/^\/@graph\/2\/to\/(\d+)/, (_, at: string) => `/@graph/2/to/${Number(at) + 3}`)));
  });

  it('passes as many references as a relationship holds', () => {
    assert.deepEqual(issuesOf(Array.from({ length: 20_000 }, (_, at) => (at % 2 === 0 ? `urn:t${at}` : `_:b${at}`))), []);
  });
});

describe('the schema check of the members of an element', () => {
  it('reports a property that the class does not have, also with the name of a method of every object', () => {
    const issues = (name: string) => validateDocument(parseDocument(JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': [INFO, { type: 'Person', spdxId: 'urn:a', creationInfo: '_:c', name: 'a', [name]: 'x' }],
    }))).map(({ message }) => message?.replace(name, 'NAME'));
    assert.ok(issues('other').includes('must NOT have unevaluated properties: NAME'));
    for (const name of ['toString', 'constructor']) assert.deepEqual(issues(name), issues('other'), name);
  });
});

describe('the generated validators', () => {
  it('are the output of the generator', () => {
    for (const [file, render] of [['validate-spdx.generated.js', renderSpdxValidator], ['schema-facts.generated.ts', renderSpdxSchemaFacts], ['validate-openvex.generated.js', renderOpenvexValidator]] as const) {
      assert.equal(readFileSync(repoPath('src', 'model', file), 'utf8'), render(), `run npm run generate-validator: ${file}`);
    }
  });
});
