import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { elementId, endpoints, graphOf, parseDocument, serializeDocument, type SpdxDocument } from '../src/model/document.ts';
import { createElement, createRelationship } from '../src/model/edit.ts';
import { stampEdited } from '../src/model/stamp.ts';
import { fixture } from './fixture.ts';

const RICH = 'https://example.org/spdx/rich-sample/spdx3tohtml-';
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';

function rich(): SpdxDocument {
  return parseDocument(fixture('rich-sample.spdx.json'));
}

function last(doc: SpdxDocument): string {
  return String(graphOf(doc).at(-1)?.['spdxId']);
}

function rootOf(doc: SpdxDocument): string {
  const sbom = graphOf(doc).find((obj) => obj['type'] === 'software_Sbom');
  return String((sbom?.['rootElement'] as string[])[0]);
}

describe('the spdxId of a created object', () => {
  it('lies in the namespace of the document', () => {
    const id = last(createElement(rich(), { type: 'software_Package', name: 'added' }));
    assert.match(id, new RegExp(`^${RICH}${UUID}$`));
  });

  it('falls back to the urn form when the ids of the document are not IRIs', () => {
    const doc = parseDocument(JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': [
        { type: 'SpdxDocument', spdxId: 'SPDXRef-DOCUMENT', rootElement: ['SPDXRef-RootPackage'] },
        { type: 'software_Package', spdxId: 'SPDXRef-RootPackage', name: 'root' },
      ],
    }));
    assert.match(last(createElement(doc, { type: 'software_File' })), new RegExp(`^urn:spdx:spdx3tohtml:${UUID}$`));
  });

  for (const [label, document, root, expected] of [
    ['uuid urns', 'urn:uuid:5f0c7f8e-1b1e-4f4e-9c55-6a0c6a8e1d11', 'urn:uuid:0b6c1c55-8f0a-4c1b-9b8e-2f9f6f2e7a10', `^urn:spdx:spdx3tohtml:${UUID}$`],
    ['ids on two hosts', 'https://one.example/doc', 'https://two.example/pkg', `^urn:spdx:spdx3tohtml:${UUID}$`],
    ['a urn with a fragment', 'urn:cdxgen:spdx:d867#SPDXRef-DOCUMENT', 'urn:cdxgen:spdx:d867#SPDXRef-pkg', `^urn:cdxgen:spdx:d867#spdx3tohtml-${UUID}$`],
  ]) {
    it(`gives a valid id for ${label}`, () => {
      const doc = parseDocument(JSON.stringify({
        '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
        '@graph': [
          { type: 'SpdxDocument', spdxId: document, rootElement: [root] },
          { type: 'software_Package', spdxId: root, name: 'root' },
        ],
      }));
      assert.match(last(createElement(doc, { type: 'software_File' })), new RegExp(expected ?? ''));
    });
  }

  it('lies in the namespace of the document for a created relationship too', () => {
    const doc = rich();
    const id = last(createRelationship(doc, { from: rootOf(doc), to: [rootOf(doc)], relationshipType: 'other' }));
    assert.match(id, new RegExp(`^${RICH}${UUID}$`));
  });

  it('survives a save and a reload with its references intact', () => {
    const initial = rich();
    const withPackage = createElement(initial, { type: 'software_Package', name: 'added' });
    const id = last(withPackage);
    const edited = createRelationship(withPackage, { from: rootOf(initial), to: [id], relationshipType: 'contains' });
    const relId = last(edited);
    const stamp = stampEdited(initial, edited, { now: new Date('2027-01-02T03:04:05Z'), version: '0.9.0' });
    assert.ok(stamp);
    const reloaded = graphOf(parseDocument(serializeDocument(stamp.document)));
    const created = reloaded.filter((obj) => elementId(obj) === id);
    assert.equal(created.length, 1);
    assert.ok(reloaded.some((obj) => obj['type'] === 'CreationInfo' && obj['@id'] === created[0]?.['creationInfo']));
    const rel = reloaded.find((obj) => elementId(obj) === relId);
    assert.ok(rel);
    assert.deepEqual(endpoints(rel), { from: [rootOf(initial)], to: [id] });
  });
});
