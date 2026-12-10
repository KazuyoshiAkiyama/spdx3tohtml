import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { graphOf, parseDocument, serializeDocument, type SpdxDocument } from '../src/model/document.ts';
import { assignRelationships, createElement, createRelationship, deleteImpact, removeElementCascade, setProperty } from '../src/model/edit.ts';
import type { JsonObject } from '../src/model/json.ts';
import { stampEdited } from '../src/model/stamp.ts';
import { validateDocument } from '../src/model/validate.ts';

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
    const next = createElement(listed(), { type: 'Person', name: 'p' }, counter('urn:new'));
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

  it('report the collections that the delete leaves with members and no root, by their place in the new graph', () => {
    const doc = listed();
    // The Sbom loses its one root and keeps a member. The bundle keeps a root.
    const first = removeElementCascade(doc, at(doc, 'urn:a'));
    assert.deepEqual(first.rootless, [at(first.document, 'urn:sbom')]);
    assert.deepEqual(plain(find(first.document, 'urn:sbom')['rootElement']), []);
    // A collection that loses its last member with its root is not asked about.
    const second = removeElementCascade(first.document, at(first.document, 'urn:b'));
    assert.deepEqual(plain(find(second.document, 'urn:bundle')['element']), []);
    assert.deepEqual(second.rootless, []);
    // A root list that was empty before the delete is not reported again.
    const again = removeElementCascade(first.document, at(first.document, 'urn:ann'));
    assert.deepEqual(again.rootless, []);
    // The place counts the objects that are left, not the ones that were there.
    const late = documentOf([A, B, { type: 'Bundle', spdxId: 'urn:bundle', element: ['urn:a', 'urn:b'], rootElement: ['urn:a'] }]);
    assert.deepEqual(removeElementCascade(late, 0).rootless, [1]);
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

describe('profileConformance on a creation', () => {
  const declared = (profiles?: string[]): SpdxDocument =>
    documentOf([INFO, ANN, { type: 'SpdxDocument', spdxId: 'urn:doc', creationInfo: '_:info', ...(profiles ? { profileConformance: profiles } : {}), rootElement: ['urn:a'] }, A]);

  it('takes the profile of a created element that the declaration lacks, in the spelling of the schema', () => {
    const doc = declared(['core', 'software']);
    const next = createElement(doc, { type: 'security_Vulnerability' }, counter('urn:new'));
    assert.deepEqual(plain(find(next, 'urn:doc')['profileConformance']), ['core', 'software', 'security']);
    assert.deepEqual(Object.keys(find(next, 'urn:doc')), ['type', 'spdxId', 'creationInfo', 'profileConformance', 'rootElement']);
    const license = createElement(doc, { type: 'expandedlicensing_ListedLicense' }, counter('urn:new'));
    assert.deepEqual(plain(find(license, 'urn:doc')['profileConformance']), ['core', 'software', 'expandedLicensing']);
    const simple = createElement(doc, { type: 'simplelicensing_LicenseExpression' }, counter('urn:new'));
    assert.deepEqual(tail(find(simple, 'urn:doc')['profileConformance'], 1), ['simpleLicensing']);
    // A declared profile is not written twice, and the document is the same but for the new element.
    const same = createElement(doc, { type: 'software_File' }, counter('urn:new'));
    assert.equal(find(same, 'urn:doc'), find(doc, 'urn:doc'));
    // A declaration that lacks core gets it with a core element.
    const core = createElement(declared(['software']), { type: 'Person' }, counter('urn:new'));
    assert.deepEqual(plain(find(core, 'urn:doc')['profileConformance']), ['software', 'core']);
  });

  it('takes the profile of a created relationship, and of each relationship that Relate creates', () => {
    const doc = declared(['core', 'software']);
    const one = createRelationship(doc, { from: 'urn:a', to: ['urn:ann'], relationshipType: 'affects', type: 'security_VexAffectedVulnAssessmentRelationship' }, counter('urn:rel'));
    assert.deepEqual(plain(find(one, 'urn:doc')['profileConformance']), ['core', 'software', 'security']);
    const many = assignRelationships(declared(['software']), { selected: [3], target: 1, relationshipType: 'other', direction: 'out' }, counter('urn:rel'));
    assert.deepEqual(plain(find(many.document, 'urn:doc')['profileConformance']), ['software', 'core']);
  });

  it('never takes a profile out, and tells neither lite nor the profile of an unknown class', () => {
    const doc = declared(['lite', 'ai', 'dataset']);
    const next = createElement(doc, { type: 'software_File' }, counter('urn:new'));
    assert.deepEqual(plain(find(next, 'urn:doc')['profileConformance']), ['lite', 'ai', 'dataset', 'software']);
    const { document } = removeElementCascade(next, at(next, 'urn:new1'));
    assert.deepEqual(plain(find(document, 'urn:doc')['profileConformance']), ['lite', 'ai', 'dataset', 'software']);
    const unknown = createElement(doc, { type: 'https://example.org/Thing' }, counter('urn:new'));
    assert.deepEqual(plain(find(unknown, 'urn:doc')['profileConformance']), ['lite', 'ai', 'dataset']);
    const guessed = createElement(doc, { type: 'security_NoSuchClass' }, counter('urn:new'));
    assert.deepEqual(plain(find(guessed, 'urn:doc')['profileConformance']), ['lite', 'ai', 'dataset']);
  });

  it('starts a declaration with core for an element of another profile, and none for a core element', () => {
    const next = createElement(declared(), { type: 'software_File' }, counter('urn:new'));
    assert.deepEqual(plain(find(next, 'urn:doc')['profileConformance']), ['core', 'software']);
    const core = createElement(declared(), { type: 'Person' }, counter('urn:new'));
    assert.equal(Object.hasOwn(find(core, 'urn:doc'), 'profileConformance'), false);
    // A document without an SpdxDocument has no declaration to keep up.
    const bare = createElement(documentOf([A]), { type: 'security_Vulnerability' }, counter('urn:new'));
    assert.equal(serializeDocument(bare).includes('profileConformance'), false);
  });
});

describe('import on a reference to an element of another document', () => {
  const MAP = { type: 'ExternalMap', externalSpdxId: 'urn:ext:known', locationHint: 'https://example.org/known.spdx.json' };
  const base = (more: Obj = {}): SpdxDocument =>
    documentOf([INFO, ANN, { type: 'SpdxDocument', spdxId: 'urn:doc', creationInfo: '_:info', rootElement: ['urn:a'], ...more }, A, B]);

  it('gets an ExternalMap with externalSpdxId alone, in a list that is made when the document has none', () => {
    const doc = base();
    const next = setProperty(doc, at(doc, 'urn:a'), 'suppliedBy', 'urn:ext:agent');
    assert.equal(find(next, 'urn:a')['suppliedBy'], 'urn:ext:agent');
    assert.deepEqual(plain(find(next, 'urn:doc')['import']), [{ type: 'ExternalMap', externalSpdxId: 'urn:ext:agent' }]);
    assert.deepEqual(Object.keys(find(next, 'urn:doc')), ['type', 'spdxId', 'creationInfo', 'rootElement', 'import']);
    assert.deepEqual(validateDocument(next), validateDocument(doc));
  });

  it('gets one map for each new identifier of a list, and none for one that it maps already', () => {
    const doc = base({ import: [MAP] });
    const listed = setProperty(doc, at(doc, 'urn:a'), 'originatedBy', ['urn:ann', 'urn:ext:known', 'urn:ext:one', 'urn:ext:one', 'urn:ext:two']);
    assert.deepEqual(plain(find(listed, 'urn:doc')['import']), [MAP, { type: 'ExternalMap', externalSpdxId: 'urn:ext:one' }, { type: 'ExternalMap', externalSpdxId: 'urn:ext:two' }]);
    // An identifier that the property named before the edit brings nothing in.
    const cleared = setProperty(listed, at(listed, 'urn:doc'), 'import', []);
    const again = setProperty(cleared, at(cleared, 'urn:a'), 'originatedBy', ['urn:ext:one', 'urn:ext:three']);
    assert.deepEqual(plain(find(again, 'urn:doc')['import']), [{ type: 'ExternalMap', externalSpdxId: 'urn:ext:three' }]);
    // The same reference from a second object is mapped once.
    const second = setProperty(listed, at(listed, 'urn:b'), 'suppliedBy', 'urn:ext:one');
    assert.equal(find(second, 'urn:doc'), find(listed, 'urn:doc'));
  });

  it('gets no map for a placeholder, a blank node, an individual, an element of the graph, or an empty text', () => {
    const doc = base();
    const inside = ['urn:spdx:spdx3tohtml:todo', 'urn:spdx:spdx3tohtml:todo:2', '_:b0', 'NoAssertionElement', 'NoneElement', 'SpdxOrganization', 'https://spdx.org/rdf/3.0.1/terms/Core/NoneElement', 'https://spdx.org/rdf/3.0.1/terms/ExpandedLicensing/NoAssertionLicense', 'urn:ann', '', ' '];
    const next = setProperty(doc, at(doc, 'urn:a'), 'originatedBy', inside);
    assert.equal(Object.hasOwn(find(next, 'urn:doc'), 'import'), false);
    const license = setProperty(doc, at(doc, 'urn:doc'), 'dataLicense', 'expandedlicensing_NoAssertionLicense');
    assert.equal(Object.hasOwn(find(license, 'urn:doc'), 'import'), false);
    // An element that is written inline inside another object is defined in the document.
    const inline = documentOf([{ type: 'SpdxDocument', spdxId: 'urn:doc' }, { ...A, suppliedBy: { type: 'Person', spdxId: 'urn:inline', name: 'In' } }, B]);
    const named = setProperty(inline, 2, 'suppliedBy', 'urn:inline');
    assert.equal(Object.hasOwn(find(named, 'urn:doc'), 'import'), false);
  });

  it('gets no map for a property that is not a reference, or for an element that is written inline', () => {
    const doc = base();
    for (const key of ['name', 'comment', 'spdxId', 'creationInfo', 'software_packageUrl']) {
      const next = setProperty(doc, at(doc, 'urn:a'), key, 'urn:ext:text');
      assert.equal(Object.hasOwn(find(next, 'urn:doc') ?? {}, 'import'), false, key);
    }
    const inline = setProperty(doc, at(doc, 'urn:a'), 'suppliedBy', { type: 'Person', spdxId: 'urn:ext:inline', name: 'In' });
    assert.equal(Object.hasOwn(find(inline, 'urn:doc'), 'import'), false);
  });

  it('gets a map for an end of a relationship, on an edit and on a creation', () => {
    const doc = base();
    const created = createRelationship(doc, { from: 'urn:a', to: ['urn:b', 'urn:ext:lib'], relationshipType: 'dependsOn' }, counter('urn:rel'));
    assert.deepEqual(plain(find(created, 'urn:doc')['import']), [{ type: 'ExternalMap', externalSpdxId: 'urn:ext:lib' }]);
    const edited = setProperty(created, at(created, 'urn:rel1'), 'from', 'urn:ext:app');
    assert.deepEqual(tail(find(edited, 'urn:doc')['import'], 1), [{ type: 'ExternalMap', externalSpdxId: 'urn:ext:app' }]);
    const related = assignRelationships(doc, { selected: [at(doc, 'urn:a')], target: at(doc, 'urn:b'), relationshipType: 'dependsOn', direction: 'out' }, counter('urn:rel'));
    assert.equal(Object.hasOwn(find(related.document, 'urn:doc'), 'import'), false);
  });

  it('gets no map from the placeholders of a created element', () => {
    const doc = base();
    const note = createElement(doc, { type: 'Annotation' }, counter('urn:new'));
    assert.equal(find(note, 'urn:new1')['subject'], 'NoAssertionElement');
    assert.equal(Object.hasOwn(find(note, 'urn:doc'), 'import'), false);
    const snippet = createElement(doc, { type: 'software_Snippet' }, counter('urn:new'));
    assert.equal(find(snippet, 'urn:new1')['software_snippetFromFile'], 'urn:spdx:spdx3tohtml:todo');
    assert.equal(Object.hasOwn(find(snippet, 'urn:doc'), 'import'), false);
    const about = createElement(doc, { type: 'Annotation', about: at(doc, 'urn:a') }, counter('urn:new'));
    assert.equal(find(about, 'urn:new1')['subject'], 'urn:a');
    assert.equal(Object.hasOwn(find(about, 'urn:doc'), 'import'), false);
  });

  it('is left alone where the document has no SpdxDocument or keeps something else under import', () => {
    const bare = documentOf([A]);
    assert.equal(serializeDocument(setProperty(bare, 0, 'suppliedBy', 'urn:ext:agent')).includes('ExternalMap'), false);
    const odd = base({ import: 'urn:odd' });
    const next = setProperty(odd, at(odd, 'urn:a'), 'suppliedBy', 'urn:ext:agent');
    assert.equal(find(next, 'urn:doc')['import'], 'urn:odd');
  });
});
