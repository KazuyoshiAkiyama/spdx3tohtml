import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkModelConformance } from '../src/model/conformance.ts';
import { elementId, graphOf, parseDocument, serializeDocument, type SpdxDocument } from '../src/model/document.ts';
import { CLIPBOARD_KEY, copyFragment, pasteFragment } from '../src/model/fragment.ts';
import { isJsonObject, type JsonObject } from '../src/model/json.ts';
import { validateDocument } from '../src/model/validate.ts';
import { fixture } from './fixture.ts';

const CONTEXT = 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld';

function source(): SpdxDocument {
  return parseDocument(JSON.stringify({
    '@context': CONTEXT,
    '@graph': [
      { type: 'CreationInfo', '@id': '_:ci', specVersion: '3.0.1', created: '2026-01-01T00:00:00Z', createdBy: ['urn:src:ann'] },
      { type: 'SpdxDocument', spdxId: 'urn:src:doc', creationInfo: '_:ci', name: 'source', rootElement: ['urn:src:app'], element: ['urn:src:app', 'urn:src:lib', 'urn:src:ann'] },
      { type: 'Person', spdxId: 'urn:src:ann', creationInfo: '_:ci', name: 'Ann' },
      { type: 'software_Package', spdxId: 'urn:src:app', creationInfo: '_:ci', name: 'app', suppliedBy: 'urn:src:ann', verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: 'a'.repeat(64) }], extension: '_:note' },
      { type: 'software_Package', spdxId: 'urn:src:lib', creationInfo: '_:ci', name: 'lib' },
      { type: 'software_Package', spdxId: 'urn:src:other', creationInfo: '_:ci', name: 'other' },
      { type: 'Relationship', spdxId: 'urn:src:r1', creationInfo: '_:ci', from: 'urn:src:app', relationshipType: 'dependsOn', to: ['urn:src:lib', 'urn:src:other'] },
      { type: 'Relationship', spdxId: 'urn:src:r2', creationInfo: '_:ci', from: 'urn:src:app', relationshipType: 'dependsOn', to: ['urn:src:other'] },
      { type: 'security_Vulnerability', spdxId: 'urn:src:vuln', creationInfo: '_:ci', name: 'CVE-1' },
      { type: 'Annotation', '@id': '_:note', annotationType: 'other', subject: 'urn:src:app' },
    ],
  }));
}

function target(): SpdxDocument {
  return parseDocument(JSON.stringify({
    '@context': CONTEXT,
    '@graph': [
      { type: 'CreationInfo', '@id': '_:tci', specVersion: '3.0.1', created: '2026-06-01T00:00:00Z', createdBy: ['urn:dst:bob'] },
      { type: 'SpdxDocument', spdxId: 'https://dst.example/doc/main', creationInfo: '_:tci', name: 'target', rootElement: ['https://dst.example/doc/pkg'], element: ['https://dst.example/doc/pkg'], profileConformance: ['core'] },
      { type: 'Person', spdxId: 'urn:src:ann', creationInfo: '_:tci', name: 'Ann (target)' },
      { type: 'software_Package', spdxId: 'https://dst.example/doc/pkg', creationInfo: '_:tci', name: 'pkg' },
    ],
  }));
}

const index = (doc: SpdxDocument, id: string): number => graphOf(doc).findIndex((obj) => elementId(obj) === id);
const fragment = (text: string): { '@graph': JsonObject[] } & JsonObject => JSON.parse(text);

describe('copy of a fragment', () => {
  it('holds the chosen elements, the relationships among them with their targets cut to the chosen ones, and the blank nodes in use', () => {
    const doc = source();
    const copied = copyFragment(doc, ['urn:src:app', 'urn:src:lib'].map((id) => index(doc, id)));
    const parsed = fragment(copied.text);
    assert.equal(parsed['@context'], CONTEXT);
    assert.deepEqual(parsed[CLIPBOARD_KEY], { version: 1 });
    const ids = parsed['@graph'].map((obj) => obj['spdxId'] ?? obj['@id']);
    assert.deepEqual(ids, ['_:ci', 'urn:src:app', 'urn:src:lib', 'urn:src:r1', '_:note']);
    assert.deepEqual(parsed['@graph'].find((obj) => obj['spdxId'] === 'urn:src:r1')?.['to'], ['urn:src:lib']);
    assert.deepEqual([copied.elements, copied.relationships, copied.skipped], [2, 1, 0]);
  });

  it('leaves out a Security element of the chosen ones and counts it, unless the whole element is wanted', () => {
    const doc = source();
    const at = [index(doc, 'urn:src:lib'), index(doc, 'urn:src:vuln')];
    const copied = copyFragment(doc, at);
    assert.deepEqual([copied.elements, copied.skipped], [1, 1]);
    assert.ok(!copied.text.includes('urn:src:vuln'));
    assert.ok(copyFragment(doc, [at[1] ?? 0], false).text.includes('urn:src:vuln'));
  });

  it('copies nothing for an empty choice', () => {
    assert.equal(copyFragment(source(), []).text, '');
  });
});

describe('paste of a fragment', () => {
  const copyApp = (): string => {
    const doc = source();
    return copyFragment(doc, ['urn:src:app', 'urn:src:lib', 'urn:src:ann'].map((id) => index(doc, id))).text;
  };

  it('mints every identifier anew in the namespace of the target and rewrites the references among the pasted objects', () => {
    const result = pasteFragment(target(), copyApp());
    assert.ok(!('refused' in result));
    if ('refused' in result) return;
    const added = graphOf(result.document).slice(4);
    assert.equal(added.length, 5);
    for (const obj of added) {
      const id = String(obj['spdxId'] ?? obj['@id']);
      assert.ok(!id.startsWith('urn:src:'), id);
      assert.ok(id.startsWith('https://dst.example/doc/spdx3tohtml-') || id.startsWith('_:spdx3tohtml-'), id);
    }
    const app = added.find((obj) => obj['name'] === 'app');
    const lib = added.find((obj) => obj['name'] === 'lib');
    const ann = added.find((obj) => obj['name'] === 'Ann');
    const edge = added.find((obj) => obj['type'] === 'Relationship');
    assert.equal(app?.['suppliedBy'], ann?.['spdxId']);
    assert.equal(edge?.['from'], app?.['spdxId']);
    assert.deepEqual(edge?.['to'], [lib?.['spdxId']]);
    assert.deepEqual(JSON.parse(JSON.stringify(app?.['verifiedUsing'])), [{ type: 'Hash', algorithm: 'sha256', hashValue: 'a'.repeat(64) }]);
    const note = added.find((obj) => obj['type'] === 'Annotation');
    assert.equal(app?.['extension'], note?.['@id']);
    assert.equal(note?.['subject'], app?.['spdxId']);
    assert.deepEqual([result.elements, result.relationships, result.dropped, result.skipped], [3, 1, 0, 0]);
  });

  it('uses the CreationInfo of the target and not the copied one', () => {
    const result = pasteFragment(target(), copyApp());
    if ('refused' in result) return assert.fail('refused');
    const added = graphOf(result.document).slice(4);
    assert.ok(added.filter((obj) => obj['creationInfo'] !== undefined).every((obj) => obj['creationInfo'] === '_:tci'));
    assert.equal(graphOf(result.document).filter((obj) => obj['type'] === 'CreationInfo').length, 1);
  });

  it('lists the new elements in the SpdxDocument and keeps the old ones', () => {
    const result = pasteFragment(target(), copyApp());
    if ('refused' in result) return assert.fail('refused');
    const holder = graphOf(result.document)[1];
    const listed = holder?.['element'];
    assert.ok(Array.isArray(listed));
    assert.equal(listed.length, 1 + 4);
    assert.equal(holder?.['rootElement'] && (holder['rootElement'] as string[]).length, 1);
  });

  it('keeps a reference outside the fragment when the target defines it, and removes and counts it otherwise', () => {
    const doc = source();
    const text = copyFragment(doc, [index(doc, 'urn:src:app')]).text;
    const kept = pasteFragment(target(), text);
    if ('refused' in kept) return assert.fail('refused');
    assert.equal(graphOf(kept.document).find((obj) => obj['name'] === 'app')?.['suppliedBy'], 'urn:src:ann');
    assert.equal(kept.dropped, 0);
    const bare = parseDocument(JSON.stringify({ '@context': CONTEXT, '@graph': [{ type: 'SpdxDocument', spdxId: 'urn:dst:doc', name: 'bare' }] }));
    const dropped = pasteFragment(bare, text);
    if ('refused' in dropped) return assert.fail('refused');
    const app = graphOf(dropped.document).find((obj) => obj['name'] === 'app');
    assert.equal(app?.['suppliedBy'], undefined);
    assert.equal(dropped.dropped, 1);
    assert.equal(app?.['creationInfo'], undefined);
  });

  it('drops a relationship that loses its source, and refuses a paste that has nothing else', () => {
    const doc = source();
    const text = copyFragment(doc, [index(doc, 'urn:src:r1')], false).text;
    assert.deepEqual(pasteFragment(bare(), text), { refused: 'empty' });
    const both = copyFragment(doc, [index(doc, 'urn:src:r1'), index(doc, 'urn:src:lib')], false).text;
    const result = pasteFragment(bare(), both);
    if ('refused' in result) return assert.fail('refused');
    assert.deepEqual([result.elements, result.relationships, result.skipped], [1, 0, 1]);
  });

  it('skips Security elements and SpdxDocument elements, and says so when nothing is left', () => {
    const doc = source();
    const mixed = copyFragment(doc, [index(doc, 'urn:src:lib'), index(doc, 'urn:src:vuln'), index(doc, 'urn:src:doc')], false).text;
    const result = pasteFragment(target(), mixed);
    if ('refused' in result) return assert.fail('refused');
    assert.equal(result.skipped, 2);
    assert.equal(graphOf(result.document).filter((obj) => typeof obj['type'] === 'string' && obj['type'].startsWith('security_')).length, 0);
    assert.equal(graphOf(result.document).filter((obj) => obj['type'] === 'SpdxDocument').length, 1);
    const only = copyFragment(doc, [index(doc, 'urn:src:vuln')], false).text;
    assert.deepEqual(pasteFragment(target(), only), { refused: 'readonly' });
  });

  it('refuses text that is not this clipboard format, and changes nothing', () => {
    const doc = target();
    for (const text of ['', 'hello', '[1]', '{"a":1}', JSON.stringify({ '@graph': [] }), JSON.stringify({ '@graph': [{ type: 'Person', spdxId: 'urn:x' }] }), JSON.stringify({ '@graph': {}, [CLIPBOARD_KEY]: { version: 1 } }), JSON.stringify({ '@graph': [], [CLIPBOARD_KEY]: { version: 2 } })]) {
      assert.deepEqual(pasteFragment(doc, text), { refused: 'format' }, text);
    }
    assert.deepEqual(pasteFragment(doc, JSON.stringify({ '@graph': [], [CLIPBOARD_KEY]: { version: 1 } })), { refused: 'empty' });
    assert.equal(graphOf(doc).length, 4);
  });

  it('gives an element nested inside a pasted one the CreationInfo of the target', () => {
    const text = JSON.stringify({ '@context': CONTEXT, [CLIPBOARD_KEY]: { version: 1 }, '@graph': [
      { type: 'CreationInfo', '@id': '_:ci', specVersion: '3.0.1', created: '2026-01-01T00:00:00Z', createdBy: ['urn:src:ann'] },
      { type: 'Relationship', spdxId: 'urn:src:rx', creationInfo: '_:ci', relationshipType: 'contains', to: ['urn:src:in'],
        from: { type: 'software_Package', spdxId: 'urn:src:in', name: 'in', creationInfo: '_:ci' } },
    ] });
    const result = pasteFragment(target(), text);
    if ('refused' in result) return assert.fail('refused');
    const edge = graphOf(result.document).find((obj) => obj['type'] === 'Relationship');
    const inner = edge?.['from'];
    assert.ok(isJsonObject(inner));
    assert.equal(inner['creationInfo'], '_:tci');
    assert.equal(inner['spdxId'], (edge?.['to'] as string[])[0]);
  });

  it('renames a copied blank node only where a property refers to it, not in text that merely equals its id', () => {
    const text = JSON.stringify({ '@context': CONTEXT, [CLIPBOARD_KEY]: { version: 1 }, '@graph': [
      { type: 'software_Package', spdxId: 'urn:src:p', name: '_:b1', comment: '_:b1', externalIdentifier: ['_:b1'] },
      { type: 'ExternalIdentifier', '@id': '_:b1', externalIdentifierType: 'cpe23', identifier: 'cpe:x' },
    ] });
    const result = pasteFragment(target(), text);
    if ('refused' in result) return assert.fail('refused');
    const pkg = graphOf(result.document).find((obj) => obj['type'] === 'software_Package' && obj['comment'] !== undefined);
    const ident = graphOf(result.document).find((obj) => obj['type'] === 'ExternalIdentifier');
    assert.deepEqual([pkg?.['name'], pkg?.['comment']], ['_:b1', '_:b1']);
    assert.deepEqual(pkg?.['externalIdentifier'], [ident?.['@id']]);
    assert.notEqual(ident?.['@id'], '_:b1');
  });

  it('pastes the same copy twice into the same document without a clash of identifiers', () => {
    const text = copyApp();
    const first = pasteFragment(target(), text);
    if ('refused' in first) return assert.fail('refused');
    const second = pasteFragment(first.document, text);
    if ('refused' in second) return assert.fail('refused');
    const ids = graphOf(second.document).map((obj) => obj['spdxId'] ?? obj['@id']).filter((id) => typeof id === 'string');
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(graphOf(second.document).every(isJsonObject));
  });
});

describe('paste of a fragment that loses a required reference', () => {
  const rich = parseDocument(fixture('rich-sample.spdx.json'));
  const agl = (): SpdxDocument => parseDocument(fixture('agl-base-files.spdx.json'));
  const first = (type: string, has = ''): number => graphOf(rich).findIndex((obj) => obj['type'] === type && (has === '' || obj[has] !== undefined));
  const issues = (doc: SpdxDocument): unknown[] => {
    const saved = parseDocument(serializeDocument(doc));
    return [...validateDocument(saved), ...checkModelConformance(saved)];
  };
  const person = first('Person');

  for (const [type, key] of [
    ['Annotation', 'subject'],
    ['software_Snippet', 'software_snippetFromFile'],
    ['expandedlicensing_OrLaterOperator', 'expandedlicensing_subjectLicense'],
    ['expandedlicensing_WithAdditionOperator', 'expandedlicensing_subjectAddition'],
    ['expandedlicensing_ConjunctiveLicenseSet', 'expandedlicensing_member'],
    ['expandedlicensing_DisjunctiveLicenseSet', 'expandedlicensing_member'],
    ['ai_AIPackage', 'suppliedBy'],
    ['dataset_DatasetPackage', 'originatedBy'],
  ] as const) {
    it(`leaves out the ${type} whose ${key} points to an element the target lacks, counts it, and saves a valid document`, () => {
      const result = pasteFragment(agl(), copyFragment(rich, [first(type, key), person]).text);
      if ('refused' in result) return assert.fail('refused');
      assert.deepEqual([result.elements, result.skipped], [1, 1]);
      assert.deepEqual(issues(result.document), []);
    });
  }

  it('pastes every element whose dropped references are all optional', () => {
    const result = pasteFragment(agl(), copyFragment(rich, [first('software_Package', 'suppliedBy'), person]).text);
    if ('refused' in result) return assert.fail('refused');
    assert.deepEqual([result.elements, result.skipped], [2, 0]);
    assert.ok(result.dropped > 0);
    assert.deepEqual(issues(result.document), []);
  });

  it('leaves out an element that requires a left-out element', () => {
    const doc = parseDocument(JSON.stringify({
      '@context': CONTEXT,
      '@graph': [
        { type: 'CreationInfo', '@id': '_:ci', specVersion: '3.0.1', created: '2026-01-01T00:00:00Z', createdBy: ['urn:src:ann'] },
        { type: 'Person', spdxId: 'urn:src:ann', creationInfo: '_:ci', name: 'Ann' },
        { type: 'expandedlicensing_ListedLicense', spdxId: 'urn:src:gpl', creationInfo: '_:ci', simplelicensing_licenseText: 'GPL' },
        { type: 'expandedlicensing_OrLaterOperator', spdxId: 'urn:src:later', creationInfo: '_:ci', expandedlicensing_subjectLicense: 'urn:src:gpl' },
        { type: 'Annotation', spdxId: 'urn:src:note', creationInfo: '_:ci', annotationType: 'review', subject: 'urn:src:later' },
      ],
    }));
    const result = pasteFragment(bare(), copyFragment(doc, [1, 3, 4]).text);
    if ('refused' in result) return assert.fail('refused');
    assert.deepEqual([result.elements, result.skipped], [1, 2]);
    assert.deepEqual(graphOf(result.document).map((obj) => obj['type']), ['SpdxDocument', 'Person']);
  });

  it('leaves out an element whose required reference pointed to a Security element of the source', () => {
    const result = pasteFragment(agl(), copyFragment(rich, graphOf(rich).map((_, at) => at)).text);
    if ('refused' in result) return assert.fail('refused');
    assert.deepEqual(issues(result.document), []);
  });
});

function bare(): SpdxDocument {
  return parseDocument(JSON.stringify({ '@context': CONTEXT, '@graph': [{ type: 'SpdxDocument', spdxId: 'urn:dst:doc', name: 'bare' }] }));
}
