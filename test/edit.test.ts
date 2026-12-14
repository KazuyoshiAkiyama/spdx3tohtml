import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { graphOf, parseDocument } from '../src/model/document.ts';
import {
  assignRelationships,
  createElement,
  createRelationship,
  deleteImpact,
  deleteReferrers,
  EditError,
  removeElement,
  removeElementCascade,
  removeProperty,
  setProperty,
} from '../src/model/edit.ts';
import type { JsonObject } from '../src/model/json.ts';
import { fixture } from './fixture.ts';

function agl(): ReturnType<typeof parseDocument> {
  return parseDocument(fixture('agl-base-files.spdx.json'));
}

describe('edits', () => {
  it('replaces one property and keeps extension keys and sibling objects', () => {
    const doc = agl();
    const graph = graphOf(doc);
    const index = graph.findIndex((obj) => obj['type'] === 'software_Package');
    const next = setProperty(doc, index, 'name', 'base-files-renamed');
    const updated = graphOf(next)[index] as JsonObject;
    assert.equal(updated['name'], 'base-files-renamed');
    assert.deepEqual(updated['extension'], graph[index]?.['extension']);
    assert.equal(graphOf(next)[0], graph[0]);
    assert.equal(graph[index]?.['name'], 'base-files');
  });

  it('does not rewrite references when spdxId changes', () => {
    const doc = agl();
    const graph = graphOf(doc);
    const index = graph.findIndex((obj) => obj['type'] === 'software_Package');
    const oldId = graph[index]?.['spdxId'];
    const next = setProperty(doc, index, 'spdxId', 'urn:changed');
    const contains = graphOf(next).find((obj) => obj['relationshipType'] === 'contains');
    assert.equal(contains?.['from'], oldId);
  });

  it('keeps an array from when a different property is set', () => {
    const doc = parseDocument(JSON.stringify({
      '@context': 'c',
      '@graph': [{
        type: 'Relationship',
        spdxId: 'urn:r',
        from: ['urn:a', 'urn:b'],
        to: 'urn:c',
        relationshipType: 'other',
      }],
    }));
    const next = setProperty(doc, 0, 'name', 'named');
    const rel = graphOf(next)[0] as JsonObject;
    assert.deepEqual(rel['from'], ['urn:a', 'urn:b']);
    assert.equal(rel['to'], 'urn:c');
  });

  it('removes a property without removing the object', () => {
    const doc = agl();
    const index = graphOf(doc).findIndex((obj) => obj['name'] === 'etc/fstab');
    const next = removeProperty(doc, index, 'name');
    assert.equal(graphOf(next)[index]?.['name'], undefined);
    assert.equal(Object.hasOwn(graphOf(next)[index] as object, 'name'), false);
    assert.equal(removeProperty(doc, index, 'missing'), doc);
  });

  it('deletes one element and leaves relationships in the graph', () => {
    const doc = agl();
    const index = graphOf(doc).findIndex((obj) => obj['name'] === 'etc/fstab');
    const next = removeElement(doc, index);
    assert.equal(graphOf(next).length, graphOf(doc).length - 1);
    assert.equal(graphOf(next).some((obj) => obj['relationshipType'] === 'contains'), true);
    assert.equal(graphOf(next).some((obj) => obj['name'] === 'etc/fstab'), false);
  });

  it('appends an element and copies the first CreationInfo id', () => {
    const doc = agl();
    const next = createElement(doc, { type: 'software_File', name: 'extra' }, () => 'urn:new');
    const created = graphOf(next).at(-1) as JsonObject;
    assert.equal(created['type'], 'software_File');
    assert.equal(created['spdxId'], 'urn:new');
    assert.equal(created['name'], 'extra');
    assert.equal(created['creationInfo'], '_:CreationInfo0');
    assert.equal(graphOf(next).length, graphOf(doc).length + 1);
  });

  it('omits creationInfo when the document has none and still seeds the name the model requires', () => {
    const doc = parseDocument(JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': [{ type: 'software_Package', spdxId: 'urn:p', name: 'p' }],
    }));
    const next = createElement(doc, { type: 'software_File' }, () => 'urn:f');
    const created = graphOf(next).at(-1) as JsonObject;
    assert.equal(Object.hasOwn(created, 'creationInfo'), false);
    assert.equal(created['name'], 'TODO');
  });

  it('appends a relationship with a string from and an array to', () => {
    const doc = agl();
    const next = createRelationship(
      doc,
      { from: 'urn:a', to: ['urn:b', 'urn:c'], relationshipType: 'dependsOn' },
      () => 'urn:rel',
    );
    const rel = graphOf(next).at(-1) as JsonObject;
    assert.equal(rel['type'], 'Relationship');
    assert.equal(rel['spdxId'], 'urn:rel');
    assert.equal(rel['from'], 'urn:a');
    assert.deepEqual(rel['to'], ['urn:b', 'urn:c']);
    assert.equal(rel['relationshipType'], 'dependsOn');
    assert.equal(rel['creationInfo'], '_:CreationInfo0');
  });

  it('assigns one relationship per selected element and skips a pair that already exists', () => {
    const doc = parseDocument(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'CreationInfo', '@id': '_:c', created: '2020-01-01T00:00:00Z', specVersion: '3.0.1' },
        { type: 'software_Package', name: 'a', spdxId: 'a' },
        { type: 'software_Package', name: 'b', spdxId: 'b' },
        { type: 'Relationship', spdxId: 'existing', relationshipType: 'dependsOn', from: 'a', to: ['b'] },
        { type: 'software_Package', name: 'c', spdxId: 'c' },
      ],
    }));
    const graph = graphOf(doc);
    const indexOf = (name: string): number => graph.findIndex((obj) => obj['name'] === name);
    const result = assignRelationships(doc, {
      selected: [indexOf('a'), indexOf('b'), indexOf('c'), indexOf('a')],
      target: indexOf('b'),
      relationshipType: 'dependsOn',
      direction: 'out',
    }, () => 'urn:made');
    assert.equal(result.created, 1);
    assert.equal(result.skipped, 2);
    const created = graphOf(result.document).at(-1) as JsonObject;
    assert.equal(created['type'], 'Relationship');
    assert.equal(created['spdxId'], 'urn:made');
    assert.equal(created['from'], 'c');
    assert.deepEqual(created['to'], ['b']);
    assert.equal(created['relationshipType'], 'dependsOn');
    assert.equal(created['creationInfo'], '_:c');
    assert.equal(graphOf(doc).length, 5);

    const inward = assignRelationships(result.document, {
      selected: [indexOf('a')],
      target: indexOf('c'),
      relationshipType: 'contains',
      direction: 'in',
    }, () => 'urn:in');
    const back = graphOf(inward.document).at(-1) as JsonObject;
    assert.equal(back['from'], 'c');
    assert.deepEqual(back['to'], ['a']);
    assert.equal(inward.created, 1);
    assert.equal(inward.skipped, 0);

    const missing = assignRelationships(doc, {
      selected: [indexOf('a')],
      target: 99,
      relationshipType: 'dependsOn',
      direction: 'out',
    });
    assert.equal(missing.created, 0);
    assert.equal(missing.skipped, 1);
    assert.equal(missing.document, doc);
    assert.throws(() => assignRelationships(doc, {
      selected: [indexOf('a')],
      target: indexOf('b'),
      relationshipType: '  ',
      direction: 'out',
    }), (error: unknown) => error instanceof EditError && error.failure === 'empty-relationship-type');
  });
});

describe('delete cascade across relationships', () => {
  const build = (extra: JsonObject[]): ReturnType<typeof parseDocument> => parseDocument(JSON.stringify({
    '@context': 'c',
    '@graph': [
      { type: 'software_Package', spdxId: 'urn:x:A', name: 'A' },
      { type: 'software_Package', spdxId: 'urn:x:B', name: 'B' },
      { type: 'Person', spdxId: 'urn:x:agent', name: 'agent' },
      { type: 'SpdxDocument', spdxId: 'urn:x:doc', rootElement: ['urn:x:A'] },
      { type: 'Relationship', spdxId: 'urn:x:R1', relationshipType: 'dependsOn', from: 'urn:x:A', to: ['urn:x:B'] },
      ...extra,
    ],
  }));
  const at = (doc: ReturnType<typeof parseDocument>, id: string): number => graphOf(doc).findIndex((obj) => obj['spdxId'] === id);
  const ids = (doc: ReturnType<typeof parseDocument>): unknown[] => graphOf(doc).map((obj) => obj['spdxId']);

  it('removes a relationship that names a removed relationship', () => {
    const doc = build([
      { type: 'Relationship', spdxId: 'urn:x:R2', relationshipType: 'delegatedTo', from: 'urn:x:agent', to: ['urn:x:R1'] },
    ]);
    assert.deepEqual(deleteImpact(doc, at(doc, 'urn:x:A')), { removed: 2, changed: 0, properties: 0, listed: 1 });
    const { document, impact } = removeElementCascade(doc, at(doc, 'urn:x:A'));
    assert.deepEqual(impact, { removed: 2, changed: 0, properties: 0, listed: 1 });
    assert.deepEqual(ids(document), ['urn:x:B', 'urn:x:agent', 'urn:x:doc']);
  });

  it('removes an assessment that names only the deleted package, and takes the package out of one that names another', () => {
    const assessment = (id: string, to: string[]): JsonObject => ({ type: 'security_VexAffectedVulnAssessmentRelationship', spdxId: id, relationshipType: 'affects', from: 'urn:x:V', to });
    const doc = build([{ type: 'security_Vulnerability', spdxId: 'urn:x:V' }, assessment('urn:x:S1', ['urn:x:A']), assessment('urn:x:S2', ['urn:x:A', 'urn:x:B'])]);
    const { document } = removeElementCascade(doc, at(doc, 'urn:x:A'));
    assert.deepEqual(ids(document), ['urn:x:B', 'urn:x:agent', 'urn:x:doc', 'urn:x:V', 'urn:x:S2']);
    assert.deepEqual(graphOf(document)[at(document, 'urn:x:S2')]?.['to'], ['urn:x:B']);
  });

  it('follows a chain of three relationships', () => {
    const doc = build([
      { type: 'Relationship', spdxId: 'urn:x:R2', relationshipType: 'delegatedTo', from: 'urn:x:agent', to: ['urn:x:R1'] },
      { type: 'Relationship', spdxId: 'urn:x:R3', relationshipType: 'other', from: 'urn:x:R2', to: ['urn:x:B', 'urn:x:agent'] },
    ]);
    const { document, impact } = removeElementCascade(doc, at(doc, 'urn:x:A'));
    assert.deepEqual(impact, { removed: 3, changed: 0, properties: 0, listed: 1 });
    assert.deepEqual(ids(document), ['urn:x:B', 'urn:x:agent', 'urn:x:doc']);
  });

  it('counts an annotation on a removed relationship among the properties that stay', () => {
    const doc = build([
      { type: 'Annotation', spdxId: 'urn:x:N', annotationType: 'review', subject: 'urn:x:R1' },
    ]);
    const { document, impact } = removeElementCascade(doc, at(doc, 'urn:x:A'));
    assert.deepEqual(impact, { removed: 1, changed: 0, properties: 1, listed: 1 });
    assert.equal(graphOf(document)[at(document, 'urn:x:N')]?.['subject'], 'urn:x:R1');
  });

  it('composes two removed ends of one relationship', () => {
    const doc = build([
      { type: 'Relationship', spdxId: 'urn:x:R4', relationshipType: 'other', from: 'urn:x:agent', to: ['urn:x:R1', 'urn:x:A', 'urn:x:B'] },
      { type: 'Relationship', spdxId: 'urn:x:R5', relationshipType: 'other', from: 'urn:x:agent', to: ['urn:x:A', 'urn:x:R1'] },
    ]);
    const { document, impact } = removeElementCascade(doc, at(doc, 'urn:x:A'));
    assert.deepEqual(impact, { removed: 2, changed: 1, properties: 0, listed: 1 });
    assert.deepEqual(ids(document), ['urn:x:B', 'urn:x:agent', 'urn:x:doc', 'urn:x:R4']);
    assert.deepEqual(graphOf(document)[3]?.['to'], ['urn:x:B']);
  });

  it('does not count a relationship whose end is written inline', () => {
    const inline = { type: 'software_Package', spdxId: 'urn:x:B', name: 'B' };
    const doc = parseDocument(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'software_Package', spdxId: 'urn:x:A', name: 'A' },
        { type: 'software_Package', spdxId: 'urn:x:B', name: 'B' },
        { type: 'software_Package', spdxId: 'urn:x:C', name: 'C' },
        { type: 'Relationship', spdxId: 'urn:x:R1', relationshipType: 'dependsOn', from: 'urn:x:A', to: [inline, 'urn:x:C'] },
        { type: 'Relationship', spdxId: 'urn:x:R3', relationshipType: 'dependsOn', from: 'urn:x:A', to: [inline] },
      ],
    }));
    const { document, impact } = removeElementCascade(doc, 1);
    assert.deepEqual(impact, { removed: 0, changed: 0, properties: 0, listed: 0 });
    assert.equal(graphOf(document)[2], graphOf(doc)[3]);
    assert.equal(graphOf(document)[3], graphOf(doc)[4]);
  });
});

describe('delete with the objects that name the removed one', () => {
  type Doc = ReturnType<typeof parseDocument>;
  const INFO = { type: 'CreationInfo', '@id': '_:info', created: '2026-01-01T00:00:00Z', createdBy: ['urn:x:agent'], specVersion: '3.0.1' };
  const build = (extra: JsonObject[], head: JsonObject[] = []): Doc => parseDocument(JSON.stringify({
    '@context': 'c',
    '@graph': [
      ...head,
      { type: 'software_Package', spdxId: 'urn:x:A', name: 'A' },
      { type: 'software_Package', spdxId: 'urn:x:B', name: 'B' },
      { type: 'Person', spdxId: 'urn:x:agent', name: 'agent' },
      { type: 'SpdxDocument', spdxId: 'urn:x:doc', element: ['urn:x:A', 'urn:x:B'], rootElement: ['urn:x:A', 'urn:x:B'] },
      { type: 'Relationship', spdxId: 'urn:x:R1', relationshipType: 'dependsOn', from: 'urn:x:A', to: ['urn:x:B'] },
      ...extra,
    ],
  }));
  const at = (doc: Doc, id: string): number => graphOf(doc).findIndex((obj) => obj['spdxId'] === id || obj['@id'] === id);
  const ids = (doc: Doc): unknown[] => graphOf(doc).map((obj) => obj['spdxId'] ?? obj['@id']);
  const named = (doc: Doc, id: string): [unknown, string[]][] =>
    deleteReferrers(doc, at(doc, id)).map((entry) => [ids(doc)[entry.index], entry.keys]);
  const chain: JsonObject[] = [
    { type: 'Annotation', spdxId: 'urn:x:N', annotationType: 'review', subject: 'urn:x:A' },
    { type: 'Annotation', spdxId: 'urn:x:N2', annotationType: 'review', subject: 'urn:x:N' },
    { type: 'Relationship', spdxId: 'urn:x:R6', relationshipType: 'other', from: 'urn:x:N', to: ['urn:x:B'] },
    { type: 'Annotation', spdxId: 'urn:x:N3', annotationType: 'review', subject: 'urn:x:R6' },
    { type: 'Annotation', spdxId: 'urn:x:N4', annotationType: 'review', subject: 'urn:x:R1' },
    { type: 'Annotation', spdxId: 'urn:x:N5', annotationType: 'review', subject: 'urn:x:B' },
  ];

  it('closes the set over an object that names one of the set, and over a relationship that goes with one', () => {
    const doc = build(chain);
    assert.deepEqual(named(doc, 'urn:x:A'), [['urn:x:N', ['subject']], ['urn:x:N2', ['subject']], ['urn:x:N3', ['subject']], ['urn:x:N4', ['subject']]]);
    assert.deepEqual(named(doc, 'urn:x:N2'), []);
    assert.deepEqual(named(doc, 'urn:x:R6'), [['urn:x:N3', ['subject']]]);
  });

  it('removes the whole set with the object when it is asked to, and corrects the member lists', () => {
    const doc = build(chain);
    const { document, impact, referrers } = removeElementCascade(doc, at(doc, 'urn:x:A'), true);
    assert.deepEqual(ids(document), ['urn:x:B', 'urn:x:agent', 'urn:x:doc', 'urn:x:N5']);
    assert.deepEqual(impact, { removed: 2, changed: 0, properties: 0, listed: 1 });
    assert.equal(referrers, 4);
    assert.deepEqual(graphOf(document)[2]?.['element'], ['urn:x:B']);
    assert.deepEqual(graphOf(document)[2]?.['rootElement'], ['urn:x:B']);
    assert.deepEqual(named(document, 'urn:x:B'), [['urn:x:N5', ['subject']]]);
  });

  it('leaves the set in place when it is not asked to, as the delete did before', () => {
    const doc = build(chain);
    const plain = removeElementCascade(doc, at(doc, 'urn:x:A'));
    assert.deepEqual(plain, removeElementCascade(doc, at(doc, 'urn:x:A'), false));
    assert.deepEqual(ids(plain.document), ['urn:x:B', 'urn:x:agent', 'urn:x:doc', 'urn:x:N', 'urn:x:N2', 'urn:x:R6', 'urn:x:N3', 'urn:x:N4', 'urn:x:N5']);
    assert.deepEqual(plain.impact, { removed: 1, changed: 0, properties: 2, listed: 1 });
    assert.equal(plain.referrers, 0);
    assert.equal(graphOf(plain.document)[3]?.['subject'], 'urn:x:A');
  });

  it('gives every property of an object that names the removed one, and counts no collection that lists it', () => {
    const doc = build([
      { type: 'software_Package', spdxId: 'urn:x:C', name: 'C', suppliedBy: 'urn:x:agent', originatedBy: ['urn:x:agent', 'urn:x:other'] },
      { type: 'Bundle', spdxId: 'urn:x:bundle', element: ['urn:x:agent'], rootElement: ['urn:x:agent'] },
    ]);
    assert.deepEqual(named(doc, 'urn:x:agent'), [['urn:x:C', ['suppliedBy', 'originatedBy']]]);
    assert.deepEqual(named(doc, 'urn:x:B'), []);
    const { document } = removeElementCascade(doc, at(doc, 'urn:x:agent'), true);
    assert.deepEqual(ids(document), ['urn:x:A', 'urn:x:B', 'urn:x:doc', 'urn:x:R1', 'urn:x:bundle']);
    assert.deepEqual(graphOf(document)[4]?.['element'], []);
  });

  it('takes a relationship that names one of the set out of the changed ones', () => {
    const doc = build([
      { type: 'Annotation', spdxId: 'urn:x:N', annotationType: 'review', subject: 'urn:x:A' },
      { type: 'Relationship', spdxId: 'urn:x:R7', relationshipType: 'other', from: 'urn:x:agent', to: ['urn:x:A', 'urn:x:B'], originatedBy: ['urn:x:N'] },
    ]);
    assert.deepEqual(deleteImpact(doc, at(doc, 'urn:x:A')), { removed: 1, changed: 1, properties: 1, listed: 1 });
    assert.deepEqual(named(doc, 'urn:x:A'), [['urn:x:N', ['subject']], ['urn:x:R7', ['originatedBy']]]);
    const { document, impact, referrers } = removeElementCascade(doc, at(doc, 'urn:x:A'), true);
    assert.deepEqual(impact, { removed: 1, changed: 0, properties: 0, listed: 1 });
    assert.equal(referrers, 2);
    assert.deepEqual(ids(document), ['urn:x:B', 'urn:x:agent', 'urn:x:doc']);
  });

  it('treats a CreationInfo as any other object: the elements that name it are of the set', () => {
    const stamped = (obj: JsonObject): JsonObject => ({ ...obj, creationInfo: '_:info' });
    const doc = parseDocument(JSON.stringify({
      '@context': 'c',
      '@graph': [
        INFO,
        { type: 'CreationInfo', '@id': '_:other', created: '2026-01-01T00:00:00Z', createdBy: ['urn:x:else'], specVersion: '3.0.1' },
        stamped({ type: 'Person', spdxId: 'urn:x:agent', name: 'agent' }),
        stamped({ type: 'software_Package', spdxId: 'urn:x:A', name: 'A' }),
        { type: 'software_Package', spdxId: 'urn:x:B', name: 'B', creationInfo: '_:other' },
        { type: 'Relationship', spdxId: 'urn:x:R1', relationshipType: 'dependsOn', from: 'urn:x:B', to: ['urn:x:A'], creationInfo: '_:other' },
      ],
    }));
    assert.deepEqual(named(doc, '_:info'), [['urn:x:agent', ['creationInfo']], ['urn:x:A', ['creationInfo']]]);
    assert.deepEqual(named(doc, 'urn:x:agent'), [['_:info', ['createdBy']], ['urn:x:A', ['creationInfo']]]);
    const { document, impact, referrers } = removeElementCascade(doc, at(doc, '_:info'), true);
    assert.deepEqual(ids(document), ['_:other', 'urn:x:B']);
    assert.deepEqual(impact, { removed: 1, changed: 0, properties: 0, listed: 0 });
    assert.equal(referrers, 2);
    const plain = removeElementCascade(doc, at(doc, '_:info'));
    assert.deepEqual(plain.impact, { removed: 0, changed: 0, properties: 2, listed: 0 });
    assert.equal(graphOf(plain.document).length, 5);
  });

  it('has no set while two objects carry the identifier', () => {
    const doc = build([
      { type: 'software_Package', spdxId: 'urn:x:A', name: 'A again' },
      { type: 'Annotation', spdxId: 'urn:x:N', annotationType: 'review', subject: 'urn:x:A' },
    ]);
    assert.deepEqual(named(doc, 'urn:x:A'), []);
    assert.equal(removeElementCascade(doc, 0, true).referrers, 0);
  });
});
