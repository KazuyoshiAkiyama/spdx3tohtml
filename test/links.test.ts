import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { graphOf, parseDocument, type SpdxDocument } from '../src/model/document.ts';
import { indexPart } from '../src/model/part-index.ts';
import { elementColumnsBuilder, linked } from '../src/model/element-columns.ts';
import { documentIndex, type DocumentIndex } from '../src/model/index.ts';
import { buildLinks, eachReferrer, edgesFrom, FROM, idOf, keyOf, relationshipsOf, TO, type Links, type NamedLinks } from '../src/model/links.ts';
import { SAMPLES, presentOrSkip, sampleText } from './corpus.ts';
import { linkMaps } from './support/link-maps.ts';

interface Derived {
  relationships: Map<string, number[]>;
  referrers: Map<string, { index: number; key: string }[]>;
}

function derive(links: NamedLinks, graph: DocumentIndex['graph']): Derived {
  const relationships = new Map<string, number[]>();
  const referrers = new Map<string, { index: number; key: string }[]>();
  for (let source = 0; source < graph.length; source++) {
    const { start, end } = edgesFrom(links, source);
    for (let edge = start; edge < end; edge++) {
      const id = idOf(links, graph, links.target[edge]!)!;
      const code = links.code[edge]!;
      if (code === FROM || code === TO) {
        const list = relationships.get(id) ?? [];
        if (list.at(-1) !== source) list.push(source);
        relationships.set(id, list);
      } else {
        const list = referrers.get(id) ?? [];
        list.push({ index: source, key: keyOf(code) });
        referrers.set(id, list);
      }
    }
  }
  return { relationships, referrers };
}

function referrersOf(index: DocumentIndex, id: string): { index: number; key: string }[] {
  const found: { index: number; key: string }[] = [];
  eachReferrer(index, id, (source, key) => found.push({ index: source, key }));
  return found;
}

// The parts interleave, as they do on a page, whose parts hold one kind of element each.
function linksInParts(graph: DocumentIndex['graph'], parts: number): Links {
  const builder = elementColumnsBuilder(graph.length);
  for (let part = 0; part < parts; part++) {
    const keys = Uint32Array.from([...graph.keys()].filter((position) => position % parts === part));
    builder.add(part, keys, indexPart(Array.from(keys, (position) => graph[position]!)));
  }
  return linked(builder.done().unlinked).links!;
}

function assertSameInParts(index: DocumentIndex, parts: number): void {
  const { unknown, unknownAt, ...whole } = index.links;
  assert.deepEqual(linksInParts(index.graph, parts), whole);
}

function assertSameAsMaps(doc: SpdxDocument): void {
  const index = documentIndex(doc);
  const links = index.links;
  for (const parts of [1, 3]) assertSameInParts(index, parts);
  const derived = derive(links, index.graph);
  const { relationshipsById, referrersById } = linkMaps(index.graph);
  assert.deepEqual(derived.relationships, relationshipsById);
  assert.deepEqual(derived.referrers, referrersById);
  for (const id of new Set([...index.byId.keys(), ...relationshipsById.keys(), ...referrersById.keys(), 'urn:t:nobody-names-this'])) {
    assert.deepEqual(relationshipsOf(index, id), relationshipsById.get(id) ?? [], id);
    assert.deepEqual(referrersOf(index, id), referrersById.get(id) ?? [], id);
  }
}

function inline(graph: object[]): SpdxDocument {
  return parseDocument(JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': graph }));
}

const info = { type: 'CreationInfo', specVersion: '3.0.1', created: '2026-01-01T00:00:00Z', createdBy: ['urn:t:ann'] };

describe('the links of a document, read whole and in parts', () => {
  it('give the same links as the simple implementation in test/support/link-maps.ts, for every document of the corpus', (t) => {
    for (const sample of SAMPLES) {
      if (sample.expect.exit === 0 && presentOrSkip(sample, t)) assertSameAsMaps(parseDocument(sampleText(sample)));
    }
  });

  it('keep one edge per end, repeats and self-relationships included, number unknown ids in edge order, and give a relationship once to each id it names', () => {
    const doc = inline([
      { type: 'Person', spdxId: 'urn:t:ann', name: 'Ann', creationInfo: info },
      { type: 'Relationship', spdxId: 'urn:t:r1', creationInfo: info, relationshipType: 'contains', from: 'urn:t:ann', to: ['urn:t:zed', 'urn:t:zed', 'urn:t:abe'] },
      { type: 'Relationship', spdxId: 'urn:t:r2', creationInfo: info, relationshipType: 'other', from: 'urn:t:r2', to: ['urn:t:r2'] },
    ]);
    const index = documentIndex(doc);
    const links = index.links;
    const n = index.graph.length;
    const r1 = index.first('urn:t:r1')!;
    const { start, end } = edgesFrom(links, r1);
    assert.deepEqual([...links.target.subarray(start, end)], [index.first('urn:t:ann'), n, n, n + 1, index.first('urn:t:ann')]);
    assert.deepEqual([...links.code.subarray(start, end)].map(keyOf), ['from', 'to', 'to', 'to', 'createdBy']);
    assert.deepEqual(links.unknown, ['urn:t:zed', 'urn:t:abe']);
    assert.equal(idOf(links, index.graph, n + 1), 'urn:t:abe');
    const r2 = index.first('urn:t:r2')!;
    assert.deepEqual([...links.incoming.subarray(links.incomingStart[r2], links.incomingStart[r2 + 1])], [r2, r2]);
    assert.deepEqual(relationshipsOf(index, 'urn:t:r2'), [r2]);
    assert.deepEqual(relationshipsOf(index, 'urn:t:zed'), [r1]);
    assert.deepEqual(referrersOf(index, 'urn:t:ann'), [0, r1, r2].map((at) => ({ index: at, key: 'createdBy' })));
    assert.deepEqual(relationshipsOf(index, 'urn:t:nobody'), []);
    assert.deepEqual(referrersOf(index, 'urn:t:nobody'), []);
    assertSameAsMaps(doc);
  });

  it('point a duplicate spdxId at the first element that has it, and byId gives every element that has it', () => {
    const doc = inline([
      { type: 'Person', spdxId: 'urn:t:twin', name: 'One', creationInfo: info },
      { type: 'Person', spdxId: 'urn:t:twin', name: 'Two', creationInfo: info },
      { type: 'Relationship', spdxId: 'urn:t:r', creationInfo: info, relationshipType: 'other', from: 'urn:t:twin', to: ['urn:t:twin'] },
    ]);
    const index = documentIndex(doc);
    const links = index.links;
    const r = index.first('urn:t:r')!;
    const { start } = edgesFrom(links, r);
    const first = links.target[start]!;
    assert.equal(first, index.byId.get('urn:t:twin')![0]);
    assert.deepEqual(index.byId.get(idOf(links, index.graph, first)!), index.byId.get('urn:t:twin'));
    assert.equal(index.byId.get('urn:t:twin')!.length, 2);
    assert.deepEqual(relationshipsOf(index, 'urn:t:twin'), [r]);
    assertSameAsMaps(doc);
  });

  it('give a nested reference to its top element, and one edge to each element an SpdxDocument lists', () => {
    const elements = ['urn:t:ann', 'urn:t:pkg', 'urn:t:doc'];
    const doc = inline([
      { type: 'Person', spdxId: 'urn:t:ann', name: 'Ann', creationInfo: info },
      { type: 'software_Package', spdxId: 'urn:t:pkg', name: 'p', creationInfo: { ...info, createdBy: ['urn:t:ann', 'urn:t:ann'] }, originatedBy: ['urn:t:ann'] },
      { type: 'SpdxDocument', spdxId: 'urn:t:doc', creationInfo: info, element: elements, rootElement: ['urn:t:pkg'] },
    ]);
    const index = documentIndex(doc);
    const links = index.links;
    const pkg = index.first('urn:t:pkg')!;
    const { start, end } = edgesFrom(links, pkg);
    assert.deepEqual([...links.code.subarray(start, end)].map(keyOf).sort(), ['createdBy', 'originatedBy']);
    const docAt = index.first('urn:t:doc')!;
    const listed = edgesFrom(links, docAt);
    const elementEdges = [...links.code.subarray(listed.start, listed.end)].flatMap((code, at) => (keyOf(code) === 'element' ? [links.target[listed.start + at]] : []));
    assert.deepEqual(elementEdges, elements.map((id) => index.first(id)));
    assertSameAsMaps(doc);
  });

  it('give the same links as the simple implementation in test/support/link-maps.ts, for 400 generated documents with repeated, shared, nested and odd ids', () => {
    let seed = 20261225;
    const below = (limit: number): number => {
      seed = (seed + 0x6d2b79f5) | 0;
      let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
      return ((mixed ^ (mixed >>> 14)) >>> 0) % limit;
    };
    const pick = <T>(list: readonly T[]): T => list[below(list.length)]!;
    for (let round = 0; round < 400; round++) {
      const ids = ['urn:g:0', 'urn:g:1', 'urn:g:2', '_:b', '', '__proto__'].slice(0, 2 + below(5));
      const ref = (depth: number): unknown => pick([pick(ids), pick(ids), { '@id': pick(ids) }, 7, ...(depth < 2 ? [{ type: 'Person', spdxId: pick(ids), createdBy: [ref(depth + 1)] }] : [])]);
      const refs = (): unknown => (below(2) === 0 ? ref(0) : Array.from({ length: below(4) }, () => ref(0)));
      const graph = Array.from({ length: 1 + below(9) }, () => {
        const obj: Record<string, unknown> = { type: pick(['Person', 'software_Package', 'SpdxDocument', 'Relationship', 'Relationship']), [pick(['spdxId', 'spdxId', '@id'])]: pick(ids) };
        if (obj['type'] === 'Relationship') {
          const twice = pick(ids);
          obj['from'] = pick([refs(), obj['spdxId'] ?? twice]);
          obj['to'] = pick([refs(), [twice, twice], obj['from']]);
        }
        for (let more = below(3); more > 0; more--) obj[pick(['createdBy', 'element', 'rootElement', 'creationInfo', 'subject'])] = refs();
        return obj;
      });
      assertSameAsMaps(inline(graph));
    }
  });

  it('build the same arrays twice', () => {
    const doc = parseDocument(sampleText(SAMPLES.find((sample) => sample.file.endsWith('cycles.json'))!));
    const index = documentIndex(doc);
    assert.deepEqual(buildLinks(graphOf(doc), index.byId), buildLinks(graphOf(doc), index.byId));
  });
});
