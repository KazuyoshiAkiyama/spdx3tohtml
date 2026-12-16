import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DocumentError,
  elementId,
  endpoints,
  graphOf,
  isRelationship,
  parseDocument,
  serializeDocument,
  serializeWhole,
} from '../src/model/document.ts';
import { setProperty } from '../src/model/edit.ts';
import { isJsonObject, type Json } from '../src/model/json.ts';
import { fixture } from './fixture.ts';

describe('parseDocument', () => {
  it('reports the same numbers as a reviver that sees every number, wherever the number stands', () => {
    let seed = 11;
    const random = (below: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % below;
    };
    const pick = <T>(items: readonly T[]): T => items[random(items.length)] as T;
    const space = (): string => pick(['', ' ', '\n  ', '\t', '\r\n']);
    const digits = (count: number): string => Array.from({ length: count }, (_, at) => String(at === 0 ? 1 + random(9) : random(10))).join('');
    const number = (): string => `${pick(['', '-'])}${digits(1 + random(22))}${pick(['', `.${digits(1 + random(3))}`])}${pick(['', '', `${pick(['e', 'E'])}${pick(['', '+', '-'])}${digits(1 + random(3))}`])}`;
    const value = (depth: number): string => {
      const kind = depth > 2 ? random(3) : random(5);
      if (kind === 0) return number();
      if (kind === 1) return JSON.stringify(`x: ${number()}, ${pick(['', 'Version: 29.9ef079ed'])}`);
      if (kind === 2) return pick(['true', 'null', '"a"']);
      if (kind === 3) return `[${space()}${Array.from({ length: random(4) }, () => value(depth + 1)).join(`${space()},${space()}`)}${space()}]`;
      return `{${space()}${Array.from({ length: random(4) }, (_, at) => `"k${at}"${space()}:${space()}${value(depth + 1)}`).join(`${space()},${space()}`)}${space()}}`;
    };
    const changes = (text: string): number => {
      let count = 0;
      JSON.parse(text, (_key, parsed: unknown, context?: { source?: string }) => {
        const source = context?.source;
        if (typeof parsed === 'number' && typeof source === 'string' && (!Number.isFinite(parsed) || (/^-?\d+$/.test(source) && BigInt(source) !== BigInt(parsed)))) count += 1;
        return parsed;
      });
      return count;
    };
    let reported = 0;
    for (let round = 0; round < 400; round += 1) {
      const text = `{${space()}"@graph"${space()}:${space()}[${space()}{"n":${space()}${value(0)}${space()}}${space()}],${space()}"x":${space()}${value(0)}${space()}}`;
      let count = 0;
      parseDocument(text, { onInexactNumber: () => { count += 1; } });
      assert.equal(count, changes(text), text);
      reported += count;
    }
    assert.ok(reported > 20, `only ${reported} changed numbers were generated`);
  });

  it('keeps every AGL object, the context, and relationship shapes', () => {
    const original = JSON.parse(fixture('agl-base-files.spdx.json')) as {
      '@context': string;
      '@graph': unknown[];
    };
    const doc = parseDocument(fixture('agl-base-files.spdx.json'));
    const again = parseDocument(serializeDocument(doc));

    assert.equal(again.root['@context'], original['@context']);
    assert.equal(graphOf(again).length, original['@graph'].length);
    assert.deepEqual(graphOf(again), graphOf(doc));

    const contains = graphOf(doc).find((obj) => obj['relationshipType'] === 'contains');
    assert.ok(contains);
    assert.equal(typeof contains['from'], 'string');
    assert.ok(Array.isArray(contains['to']));
    assert.equal((contains['to'] as unknown[]).length, 12);

    const scoped = graphOf(doc).find((obj) => obj['type'] === 'LifecycleScopedRelationship');
    assert.ok(scoped);
    assert.equal(scoped['scope'], 'build');
    assert.ok(Array.isArray(scoped['extension']));
  });

  it('round-trips the official example without dropping elements', () => {
    const original = JSON.parse(fixture('example13.spdx3.json')) as { '@graph': unknown[] };
    const doc = parseDocument(fixture('example13.spdx3.json'));
    const again = parseDocument(serializeDocument(doc));
    assert.equal(graphOf(again).length, original['@graph'].length);
    assert.deepEqual(graphOf(again), graphOf(doc));
  });

  it('keeps a __proto__ key without polluting Object.prototype', () => {
    const doc = parseDocument(`{
      "@context": "https://spdx.org/rdf/3.0.1/spdx-context.jsonld",
      "@graph": [{
        "type": "software_Package",
        "spdxId": "urn:a",
        "__proto__": { "polluted": true },
        "name": "n"
      }]
    }`);
    const obj = graphOf(doc)[0];
    assert.ok(obj);
    assert.equal(Object.getPrototypeOf(obj), null);
    assert.equal(Object.getPrototypeOf({}).polluted, undefined);
    const stored = obj['__proto__'];
    assert.ok(isJsonObject(stored));
    assert.equal(Object.getPrototypeOf(stored), null);
    assert.equal(stored['polluted'], true);
    assert.equal(obj['name'], 'n');
  });

  it('preserves an array from and a string to when another property changes', () => {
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
    assert.deepEqual(endpoints(graphOf(doc)[0]!), { from: ['urn:a', 'urn:b'], to: ['urn:c'] });
  });

  it('rejects documents that are not a graph', () => {
    assert.throws(() => parseDocument('['), DocumentError);
    assert.throws(() => parseDocument('[]'), DocumentError);
    assert.throws(() => parseDocument('{"type":"software_Package"}'), DocumentError);
    assert.throws(() => parseDocument('{"@graph":[1]}'), DocumentError);
  });

  it('writes the other root keys back in input order, also a key placed before @context, and also after an edit', () => {
    const source = '{"x-first":1,"@context":"c","note":{"b":1,"a":2},"@graph":[{"type":"Person","spdxId":"urn:p","name":"a"}],"x-last":[3]}';
    const doc = parseDocument(source);
    const written = JSON.parse(serializeDocument(doc)) as Record<string, unknown>;
    assert.deepEqual(Object.keys(written), ['x-first', '@context', 'note', '@graph', 'x-last']);
    assert.deepEqual(Object.keys(written['note'] as object), ['b', 'a']);
    const edited = setProperty(doc, 0, 'name', 'b');
    const again = JSON.parse(serializeDocument(edited)) as Record<string, unknown>;
    assert.deepEqual(Object.keys(again), ['x-first', '@context', 'note', '@graph', 'x-last']);
    assert.deepEqual(again['x-last'], [3]);
    assert.equal((again['@graph'] as { name: string }[])[0]?.name, 'b');
  });

  it('treats only type values ending in Relationship as relationships', () => {
    const relationship = { type: 'Relationship' };
    const scoped = { type: 'LifecycleScopedRelationship' };
    const mixed = { type: ['Annotation', 'Relationship'] };
    const named = { type: 'software_Package', relationshipType: 'contains' };
    assert.equal(isRelationship(relationship), true);
    assert.equal(isRelationship(scoped), true);
    assert.equal(isRelationship(mixed), true);
    assert.equal(isRelationship(named), false);
    assert.equal(elementId({ spdxId: 'urn:s', '@id': 'urn:other' }), 'urn:s');
    assert.equal(elementId({ '@id': '_:creationinfo' }), '_:creationinfo');
    assert.equal(elementId({ name: 'none' }), undefined);
  });
});

describe('serializeWhole', () => {
  const doc = parseDocument('{"@graph":[]}');

  it('writes the indented JSON of a document that one string holds', () => {
    assert.equal(serializeWhole(doc, 99), serializeDocument(doc));
  });

  it('says that the indented JSON is too large when JSON.stringify passes the string limit', (t) => {
    t.mock.method(JSON, 'stringify', () => { throw new RangeError('Invalid string length'); });
    assert.throws(() => serializeWhole(doc, 99), new DocumentError('The indented JSON of the document is too large for one string. A string holds at most 99 characters'));
  });

  it('leaves a stack overflow to the caller', () => {
    let deep: Json = [];
    for (let depth = 0; depth < 1_000_000; depth += 1) deep = [deep];
    assert.throws(() => serializeWhole({ root: { '@graph': deep } }, 99), { name: 'RangeError', message: /call stack/ });
  });
});
