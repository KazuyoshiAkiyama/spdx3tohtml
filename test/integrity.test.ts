import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { graphOf, parseDocument, serializeDocument, type SpdxDocument } from '../src/model/document.ts';
import { assignRelationships, createElement, createRelationship, deleteImpact, removeElementCascade } from '../src/model/edit.ts';
import type { JsonObject } from '../src/model/json.ts';
import { stampEdited } from '../src/model/stamp.ts';

type Obj = Record<string, unknown>;

function documentOf(graph: Obj[]): SpdxDocument {
  return parseDocument(JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': graph }));
}

function find(doc: SpdxDocument, id: string): JsonObject {
  const found = graphOf(doc).find((obj) => obj['spdxId'] === id || obj['@id'] === id);
  assert.ok(found, id);
  return found;
}

function at(doc: SpdxDocument, id: string): number {
  return graphOf(doc).findIndex((obj) => obj['spdxId'] === id || obj['@id'] === id);
}

// Plain values, so that an object of the document compares with a literal.
function plain(value: unknown): unknown {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

// The last entries of a list of the document.
function tail(value: unknown, count: number): unknown[] {
  const list = plain(value);
  return Array.isArray(list) ? list.slice(-count) : [];
}

function counter(prefix: string): () => string {
  let next = 0;
  return () => `${prefix}${(next += 1)}`;
}

const INFO: Obj = { type: 'CreationInfo', '@id': '_:info', created: '2026-01-01T00:00:00Z', createdBy: ['urn:ann'], specVersion: '3.0.1' };
const ANN: Obj = { type: 'Person', spdxId: 'urn:ann', creationInfo: '_:info', name: 'Ann' };
const A: Obj = { type: 'software_Package', spdxId: 'urn:a', creationInfo: '_:info', name: 'a' };
const B: Obj = { type: 'software_Package', spdxId: 'urn:b', creationInfo: '_:info', name: 'b' };

// A document that lists its elements, with an Sbom and a Bundle that list theirs.
function listed(): SpdxDocument {
  return documentOf([
    INFO,
    ANN,
    { type: 'SpdxDocument', spdxId: 'urn:doc', creationInfo: '_:info', element: ['urn:ann', 'urn:a', 'urn:b', 'urn:sbom', 'urn:bundle'], rootElement: ['urn:sbom'] },
    { type: 'software_Sbom', spdxId: 'urn:sbom', creationInfo: '_:info', element: ['urn:a', 'urn:b'], rootElement: ['urn:a'] },
    { type: 'Bundle', spdxId: 'urn:bundle', creationInfo: '_:info', element: ['urn:b', 'urn:a'], rootElement: ['urn:b', 'urn:a'] },
    A,
    B,
  ]);
}

// The same document without any list on the SpdxDocument.
function unlisted(): SpdxDocument {
  return documentOf([INFO, ANN, { type: 'SpdxDocument', spdxId: 'urn:doc', creationInfo: '_:info', rootElement: ['urn:a'] }, A, B]);
}

describe('the element list of the SpdxDocument on a creation', () => {
  it('takes the identifier of a created element, at its end and once', () => {
    const next = createElement(listed(), { type: 'software_File', name: 'f' }, counter('urn:new'));
    assert.deepEqual(plain(find(next, 'urn:doc')['element']), ['urn:ann', 'urn:a', 'urn:b', 'urn:sbom', 'urn:bundle', 'urn:new1']);
    // The keys of the SpdxDocument keep their order.
    assert.deepEqual(Object.keys(find(next, 'urn:doc')), ['type', 'spdxId', 'creationInfo', 'element', 'rootElement']);
    // An identifier that the list already holds is not written twice.
    const again = createElement(listed(), { type: 'software_File' }, () => 'urn:a');
    assert.deepEqual(plain(find(again, 'urn:doc')['element']), ['urn:ann', 'urn:a', 'urn:b', 'urn:sbom', 'urn:bundle']);
  });

  it('takes the identifier of a created relationship, and of each relationship that Relate creates', () => {
    const one = createRelationship(listed(), { from: 'urn:a', to: ['urn:b'], relationshipType: 'dependsOn' }, counter('urn:rel'));
    assert.deepEqual(tail(find(one, 'urn:doc')['element'], 1), ['urn:rel1']);
    const doc = listed();
    const many = assignRelationships(doc, { selected: [at(doc, 'urn:a'), at(doc, 'urn:b')], target: at(doc, 'urn:ann'), relationshipType: 'other', direction: 'out' }, counter('urn:rel'));
    assert.equal(many.created, 2);
    assert.deepEqual(tail(find(many.document, 'urn:doc')['element'], 2), ['urn:rel1', 'urn:rel2']);
  });

  it('leaves the lists of an Sbom and a Bundle alone, and adds no list to a document without one', () => {
    const next = createElement(listed(), { type: 'software_File' }, counter('urn:new'));
    assert.deepEqual(plain(find(next, 'urn:sbom')['element']), ['urn:a', 'urn:b']);
    assert.deepEqual(plain(find(next, 'urn:bundle')['element']), ['urn:b', 'urn:a']);
    const bare = createElement(unlisted(), { type: 'software_File' }, counter('urn:new'));
    assert.equal(Object.hasOwn(find(bare, 'urn:doc'), 'element'), false);
    // The SpdxDocument is no element of itself.
    const second = createElement(documentOf([{ type: 'SpdxDocument', spdxId: 'urn:doc', element: [] }]), { type: 'software_File' }, () => 'urn:doc');
    assert.deepEqual(plain(graphOf(second)[0]?.['element']), []);
  });

  it('takes the agent and the tool that a save adds, in the copy that is written', () => {
    const initial = listed();
    const edited = createElement(initial, { type: 'software_File', name: 'f' }, counter('urn:new'));
    const stamp = stampEdited(initial, edited, { now: new Date('2027-01-02T03:04:05Z'), version: '9.9.9' });
    assert.ok(stamp);
    const added = graphOf(stamp.document).slice(-2).map((obj) => obj['spdxId']);
    assert.deepEqual(graphOf(stamp.document).slice(-2).map((obj) => obj['type']), ['SoftwareAgent', 'Tool']);
    assert.deepEqual(plain(find(stamp.document, 'urn:doc.edited')['element']), ['urn:ann', 'urn:a', 'urn:b', 'urn:sbom.edited', 'urn:bundle', 'urn:new1', ...added]);
    // The CreationInfo is not an element and is in no list.
    assert.equal(serializeDocument(stamp.document).includes('"_:spdx3tohtmlCreationInfo",\n        "urn'), false);
    // The document of the page is not changed.
    assert.deepEqual(tail(find(edited, 'urn:doc')['element'], 1), ['urn:new1']);
    // A document without the list gets none from the save.
    const bare = unlisted();
    const bareStamp = stampEdited(bare, createElement(bare, { type: 'software_File' }, counter('urn:new')), { now: new Date('2027-01-02T03:04:05Z'), version: '9.9.9' });
    assert.ok(bareStamp);
    assert.equal(Object.hasOwn(find(bareStamp.document, 'urn:doc.edited'), 'element'), false);
  });
});

describe('the element and rootElement lists on a delete', () => {
  it('lose the removed identifier in every collection, and keep their other entries in order', () => {
    const doc = listed();
    assert.deepEqual(deleteImpact(doc, at(doc, 'urn:a')), { removed: 0, changed: 0, properties: 0, listed: 3 });
    const { document, impact } = removeElementCascade(doc, at(doc, 'urn:a'));
    assert.deepEqual(impact, { removed: 0, changed: 0, properties: 0, listed: 3 });
    assert.deepEqual(plain(find(document, 'urn:doc')['element']), ['urn:ann', 'urn:b', 'urn:sbom', 'urn:bundle']);
    assert.deepEqual(plain(find(document, 'urn:doc')['rootElement']), ['urn:sbom']);
    assert.deepEqual(plain(find(document, 'urn:sbom')['element']), ['urn:b']);
    assert.deepEqual(plain(find(document, 'urn:sbom')['rootElement']), []);
    assert.deepEqual(plain(find(document, 'urn:bundle')['element']), ['urn:b']);
    assert.deepEqual(plain(find(document, 'urn:bundle')['rootElement']), ['urn:b']);
    assert.equal(serializeDocument(document).includes('urn:a"'), false);
    // The document that was edited is as it was.
    assert.deepEqual(plain(find(doc, 'urn:sbom')['rootElement']), ['urn:a']);
  });

  it('lose a relationship that goes with the removed element', () => {
    const doc = documentOf([
      { type: 'SpdxDocument', spdxId: 'urn:doc', element: ['urn:a', 'urn:b', 'urn:r'], rootElement: ['urn:a'] },
      A,
      B,
      { type: 'Relationship', spdxId: 'urn:r', from: 'urn:a', to: ['urn:b'], relationshipType: 'dependsOn' },
    ]);
    const { document, impact } = removeElementCascade(doc, at(doc, 'urn:a'));
    assert.deepEqual(impact, { removed: 1, changed: 0, properties: 0, listed: 1 });
    assert.deepEqual(plain(find(document, 'urn:doc')['element']), ['urn:b']);
    assert.deepEqual(plain(find(document, 'urn:doc')['rootElement']), []);
  });

  it('keep an identifier that two objects carry, and leave every other property that names the element', () => {
    const twice = documentOf([{ type: 'SpdxDocument', spdxId: 'urn:doc', element: ['urn:a'], rootElement: ['urn:a'] }, A, A]);
    const kept = removeElementCascade(twice, 1);
    assert.deepEqual(plain(find(kept.document, 'urn:doc')['element']), ['urn:a']);
    const doc = documentOf([
      { type: 'SpdxDocument', spdxId: 'urn:doc', element: ['urn:a'], rootElement: ['urn:a'] },
      A,
      { type: 'Annotation', spdxId: 'urn:n', annotationType: 'review', subject: 'urn:a' },
    ]);
    const { document, impact } = removeElementCascade(doc, at(doc, 'urn:a'));
    assert.deepEqual(impact, { removed: 0, changed: 0, properties: 1, listed: 1 });
    assert.equal(find(document, 'urn:n')['subject'], 'urn:a');
  });
});
