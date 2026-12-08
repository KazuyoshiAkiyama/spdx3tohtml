import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { graphOf, parseDocument } from '../src/model/document.ts';
import {
  createElement,
  createRelationship,
  removeElement,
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

  it('omits creationInfo when the document has none', () => {
    const doc = parseDocument(JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': [{ type: 'software_Package', spdxId: 'urn:p', name: 'p' }],
    }));
    const next = createElement(doc, { type: 'software_File' }, () => 'urn:f');
    const created = graphOf(next).at(-1) as JsonObject;
    assert.equal(Object.hasOwn(created, 'creationInfo'), false);
    assert.equal(Object.hasOwn(created, 'name'), false);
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
});
