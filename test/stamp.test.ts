import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkModelConformance } from '../src/model/conformance.ts';
import { graphOf, parseDocument, serializeDocument, type SpdxDocument } from '../src/model/document.ts';
import { createElement, setProperty } from '../src/model/edit.ts';
import type { JsonObject } from '../src/model/json.ts';
import { sameDocument, stampEdited } from '../src/model/stamp.ts';
import { validateDocument } from '../src/model/validate.ts';
import { fixture } from './fixture.ts';

const NOW = new Date('2027-01-02T03:04:05.678Z');
const INPUT = { now: NOW, version: '9.9.9' };
const HASH = { type: 'Hash', algorithm: 'sha256', hashValue: 'ab'.repeat(32) };

function documentOf(graph: Record<string, unknown>[]): SpdxDocument {
  return parseDocument(JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': graph }));
}

const SOURCE = [
  { type: 'CreationInfo', '@id': '_:info', created: '2026-01-01T00:00:00Z', createdBy: ['urn:ann'], specVersion: '3.0.1' },
  { type: 'Person', spdxId: 'urn:ann', creationInfo: '_:info', name: 'Ann' },
  { type: 'SpdxDocument', spdxId: 'urn:doc', creationInfo: '_:info', name: 'doc', rootElement: ['urn:sbom'], verifiedUsing: [HASH] },
  { type: 'software_Sbom', spdxId: 'urn:sbom', creationInfo: '_:info', rootElement: ['urn:p'], element: ['urn:p'] },
  { type: 'software_Package', spdxId: 'urn:p', creationInfo: '_:info', name: 'pkg', software_packageVersion: '1.0', verifiedUsing: [HASH] },
  { type: 'Relationship', spdxId: 'urn:r', creationInfo: '_:info', from: 'urn:doc', relationshipType: 'describes', to: ['urn:sbom', 'urn:p'] },
  { type: 'Annotation', spdxId: 'urn:note', creationInfo: '_:info', annotationType: 'review', subject: 'urn:doc', statement: 'See urn:doc for details' },
];

function find(doc: SpdxDocument, id: string): JsonObject {
  const found = graphOf(doc).find((obj) => obj['spdxId'] === id || obj['@id'] === id);
  assert.ok(found, id);
  return found;
}

function edit(doc: SpdxDocument, id: string, key: string, value: string): SpdxDocument {
  return setProperty(doc, graphOf(doc).findIndex((obj) => obj['spdxId'] === id), key, value);
}

describe('the copy of an edited document that a save writes', () => {
  const initial = documentOf(SOURCE);
  const edited = edit(initial, 'urn:p', 'software_packageVersion', '2.0');

  it('leaves a document that was not edited alone, also after an edit was typed back', () => {
    assert.equal(stampEdited(initial, initial, INPUT), null);
    const back = edit(edited, 'urn:p', 'software_packageVersion', '1.0');
    assert.notEqual(back, initial);
    assert.equal(sameDocument(initial, back), true);
    assert.equal(stampEdited(initial, back, INPUT), null);
    assert.equal(sameDocument(initial, edited), false);
  });

  it('does not change the document of the page', () => {
    const before = serializeDocument(edited);
    stampEdited(initial, edited, INPUT);
    assert.equal(serializeDocument(edited), before);
  });

  it('gives the SpdxDocument a new CreationInfo: created at the save, by and with this tool, with the specVersion kept', () => {
    const stamp = stampEdited(initial, edited, INPUT);
    assert.ok(stamp);
    const document = find(stamp.document, 'urn:doc.edited');
    const info = find(stamp.document, String(document['creationInfo']));
    assert.notEqual(info['@id'], '_:info');
    assert.deepEqual({ ...info }, {
      type: 'CreationInfo',
      '@id': '_:spdx3tohtmlCreationInfo',
      created: '2027-01-02T03:04:05Z',
      createdBy: ['urn:doc.edited-spdx3tohtml-agent'],
      createdUsing: ['urn:doc.edited-spdx3tohtml-tool'],
      specVersion: '3.0.1',
      comment: 'Edited with spdx3tohtml 9.9.9. Original document: urn:doc',
    });
    assert.deepEqual({ ...find(stamp.document, 'urn:doc.edited-spdx3tohtml-agent') }, { type: 'SoftwareAgent', spdxId: 'urn:doc.edited-spdx3tohtml-agent', creationInfo: '_:spdx3tohtmlCreationInfo', name: 'spdx3tohtml' });
    assert.deepEqual({ ...find(stamp.document, 'urn:doc.edited-spdx3tohtml-tool') }, { type: 'Tool', spdxId: 'urn:doc.edited-spdx3tohtml-tool', creationInfo: '_:spdx3tohtmlCreationInfo', name: 'spdx3tohtml 9.9.9' });
    assert.deepEqual({ ...find(stamp.document, '_:info') }, SOURCE[0]);
    for (const id of ['urn:ann', 'urn:sbom.edited', 'urn:p', 'urn:r', 'urn:note']) assert.equal(find(stamp.document, id)['creationInfo'], '_:info', id);
    assert.equal(find(stamp.document, 'urn:p')['software_packageVersion'], '2.0');
  });

  it('gives the SpdxDocument and the Sbom a new identifier, and every reference inside the document follows', () => {
    const stamp = stampEdited(initial, edited, INPUT);
    assert.ok(stamp);
    assert.equal(stamp.formerId, 'urn:doc');
    assert.equal(stamp.documentId, 'urn:doc.edited');
    const ids = graphOf(stamp.document).map((obj) => obj['spdxId'] ?? obj['@id']);
    assert.equal(ids.includes('urn:doc'), false);
    assert.equal(ids.includes('urn:sbom'), false);
    assert.deepEqual(find(stamp.document, 'urn:doc.edited')['rootElement'], ['urn:sbom.edited']);
    const relationship = find(stamp.document, 'urn:r');
    assert.equal(relationship['from'], 'urn:doc.edited');
    assert.deepEqual(relationship['to'], ['urn:sbom.edited', 'urn:p']);
    const note = find(stamp.document, 'urn:note');
    assert.equal(note['subject'], 'urn:doc.edited');
    assert.equal(note['statement'], 'See urn:doc for details');
    const text = serializeDocument(stamp.document).replace('See urn:doc for details', '');
    assert.deepEqual(text.match(/urn:doc(?!\.edited)/g), ['urn:doc']);
    assert.match(text, /Original document: urn:doc"/);
  });

  it('takes the next number for a document that is already an edited one, and steps over an identifier that is taken', () => {
    const source = SOURCE.map((obj) => JSON.parse(JSON.stringify(obj).replaceAll('urn:doc', 'urn:doc.edited').replaceAll('urn:sbom', 'urn:sbom.edited-4')) as Record<string, unknown>);
    source.push({ type: 'software_Package', spdxId: 'urn:doc.edited-2', creationInfo: '_:info', name: 'in the way' }, { type: 'CreationInfo', '@id': '_:spdx3tohtmlCreationInfo', created: '2026-06-01T00:00:00Z', createdBy: ['urn:ann'], specVersion: '3.0.1' });
    const again = documentOf(source);
    const stamp = stampEdited(again, edit(again, 'urn:p', 'name', 'renamed'), INPUT);
    assert.ok(stamp);
    assert.equal(stamp.documentId, 'urn:doc.edited-3');
    assert.ok(find(stamp.document, 'urn:sbom.edited-5'));
    assert.equal(find(stamp.document, 'urn:doc.edited-3')['creationInfo'], '_:spdx3tohtmlCreationInfo-2');
    assert.match(String(find(stamp.document, '_:spdx3tohtmlCreationInfo-2')['comment']), /Original document: urn:doc\.edited$/);
    const ids = graphOf(stamp.document).map((obj) => obj['spdxId'] ?? obj['@id']);
    assert.equal(new Set(ids).size, ids.length);
  });

  it('points an element that was created in the page at the new CreationInfo, and no other', () => {
    const grown = createElement(edited, { type: 'software_File', name: 'new.c' }, () => 'urn:new');
    const stamp = stampEdited(initial, grown, INPUT);
    assert.ok(stamp);
    assert.equal(find(grown, 'urn:new')['creationInfo'], '_:info');
    assert.equal(find(stamp.document, 'urn:new')['creationInfo'], '_:spdx3tohtmlCreationInfo');
    assert.equal(find(stamp.document, 'urn:p')['creationInfo'], '_:info');
    const bare = documentOf([{ type: 'SpdxDocument', spdxId: 'urn:doc', name: 'doc' }]);
    const added = createElement(bare, { type: 'software_File', name: 'new.c' }, () => 'urn:new');
    const plain = stampEdited(bare, added, INPUT);
    assert.ok(plain);
    assert.equal(find(plain.document, 'urn:new')['creationInfo'], '_:spdx3tohtmlCreationInfo');
    assert.equal(find(plain.document, 'urn:doc.edited')['creationInfo'], '_:spdx3tohtmlCreationInfo');
    assert.equal(find(plain.document, '_:spdx3tohtmlCreationInfo')['specVersion'], '3.0.1');
  });

  it('counts an element whose identifier was rewritten in the page as created and points it at the new CreationInfo', () => {
    const renamed = edit(initial, 'urn:p', 'spdxId', 'urn:p-renamed');
    assert.equal(find(renamed, 'urn:p-renamed')['creationInfo'], '_:info');
    const stamp = stampEdited(initial, renamed, INPUT);
    assert.ok(stamp);
    assert.equal(find(stamp.document, 'urn:p-renamed')['creationInfo'], '_:spdx3tohtmlCreationInfo');
    assert.equal(find(stamp.document, 'urn:ann')['creationInfo'], '_:info');
    assert.equal(find(stamp.document, 'urn:note')['creationInfo'], '_:info');
  });

  it('changes no verifiedUsing, of the SpdxDocument or of a package, and tells whether the document holds one', () => {
    const stamp = stampEdited(initial, edited, INPUT);
    assert.ok(stamp);
    assert.equal(stamp.verified, true);
    assert.equal(JSON.stringify(find(stamp.document, 'urn:doc.edited')['verifiedUsing']), JSON.stringify([HASH]));
    assert.equal(JSON.stringify(find(stamp.document, 'urn:p')['verifiedUsing']), JSON.stringify([HASH]));
    const code = { type: 'PackageVerificationCode', algorithm: 'sha1', hashValue: 'ef'.repeat(20) };
    const coded = documentOf(SOURCE.map((obj) => ({ ...obj, verifiedUsing: obj.type === 'software_Package' ? [code] : undefined })));
    const kept = stampEdited(coded, edit(coded, 'urn:p', 'name', 'renamed'), INPUT);
    assert.equal(kept?.verified, true);
    assert.equal(JSON.stringify(kept ? find(kept.document, 'urn:p')['verifiedUsing'] : null), JSON.stringify([code]));
    const bare = documentOf(SOURCE.map((obj) => ({ ...obj, verifiedUsing: undefined })));
    assert.equal(stampEdited(bare, edit(bare, 'urn:p', 'name', 'renamed'), INPUT)?.verified, false);
  });

  it('restates nothing in a document that holds no SpdxDocument', () => {
    const loose = documentOf([{ type: 'software_Package', spdxId: 'urn:p', name: 'pkg' }]);
    assert.equal(stampEdited(loose, edit(loose, 'urn:p', 'name', 'renamed'), INPUT), null);
  });

  it('keeps the rich sample valid against the schema and the model', () => {
    const rich = parseDocument(fixture('rich-sample.spdx.json'));
    const at = graphOf(rich).findIndex((obj) => obj['type'] === 'software_Package');
    const stamp = stampEdited(rich, setProperty(rich, at, 'summary', 'edited'), INPUT);
    assert.ok(stamp);
    assert.deepEqual(validateDocument(stamp.document), []);
    assert.deepEqual(checkModelConformance(stamp.document), []);
    assert.equal(graphOf(stamp.document).length, graphOf(rich).length + 3);
  });
});
