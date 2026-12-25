import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { digestPart, hashId } from '../src/model/digest.ts';
import { factsBuilder, linked, linkedBuffers, positionsOf, relationshipRowCount, type Facts } from '../src/model/facts.ts';
import type { JsonObject } from '../src/model/json.ts';

const pkg = (id: string): JsonObject => ({ type: 'software_Package', spdxId: id, name: id });

type PositionedPart = [position: number, element: JsonObject][];

function factsOf(parts: PositionedPart[]): Facts {
  const builder = factsBuilder(parts.flat().length);
  parts.forEach((part, at) => builder.add(at, Uint32Array.from(part.map(([position]) => position)), digestPart(part.map(([, obj]) => obj))));
  const { facts, unlinked } = builder.done();
  return { ...facts, ...linked(unlinked) };
}

describe('the facts of a document read in parts', () => {
  it('counts a row for each pair of ends of a relationship, in input order across parts, and finds no position for an id the document does not define', () => {
    const relationship = (id: string, to: string[]): JsonObject => ({ type: 'Relationship', spdxId: id, relationshipType: 'contains', from: 'a', to });
    const facts = factsOf([[[3, relationship('r2', [])]], [[0, relationship('r1', ['b', 'missing'])], [1, pkg('a')], [2, pkg('b')]]]);
    assert.deepEqual([...facts.relationshipRowEnds], [2, 3]);
    assert.equal(relationshipRowCount(facts), 3);
    assert.deepEqual(positionsOf(facts, 'missing'), []);
  });

  it('keeps two elements of one id apart, in input order', () => {
    const facts = factsOf([[[2, pkg('twin')]], [[0, pkg('twin')], [1, pkg('other')]]]);
    assert.deepEqual(positionsOf(facts, 'twin'), [0, 2]);
    assert.deepEqual([...facts.tabRows.packages], [0, 1, 2]);
    assert.deepEqual([...facts.partOf], [1, 1, 0]);
  });

  it('keeps two ids apart whose hashes share the first 32 bits', () => {
    const [carried, missing] = ['urn:t:4630', 'urn:t:38477'];
    const hashes = new Uint32Array(4);
    [carried, missing].forEach((id, at) => hashId(id, hashes, at * 2));
    assert.equal(hashes[0], hashes[2]);
    const facts = factsOf([[[0, pkg(carried)], [1, { type: 'Relationship', spdxId: 'r', from: carried, to: [missing] }]]]);
    assert.deepEqual([positionsOf(facts, carried), positionsOf(facts, missing)], [[0], []]);
    assert.deepEqual([...facts.links!.target], [0, 2]);
  });

  it('still finds an element by its id when memory does not suffice for the links', () => {
    const builder = factsBuilder(1);
    const digest = digestPart([pkg('a')]);
    const edges = { ...digest.edges, get start(): never { throw new RangeError('Array buffer allocation failed'); } };
    builder.add(0, Uint32Array.of(0), { ...digest, edges });
    const facts = linked(builder.done().unlinked);
    assert.equal(facts.links, null);
    assert.deepEqual(positionsOf(facts, 'a'), [0]);
    assert.equal(linkedBuffers(facts).length, 2);
  });

  it('puts only the first SpdxDocument on the Document tab', () => {
    const doc = (id: string): JsonObject => ({ type: 'SpdxDocument', spdxId: id });
    const facts = factsOf([[[1, doc('second')]], [[0, doc('first')]]]);
    assert.deepEqual([[...facts.tabRows.document], [...facts.tabRows.other]], [[0], [1]]);
  });
});
