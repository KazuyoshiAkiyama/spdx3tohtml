import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { digestPart, FROM, TO } from '../src/model/digest.ts';
import { factsBuilder, NO_POSITION, positionsOf, relationshipRows, type Facts } from '../src/model/facts.ts';
import type { JsonObject } from '../src/model/json.ts';

const pkg = (id: string): JsonObject => ({ type: 'software_Package', spdxId: id, name: id });

// Each part is a list of [position, element], so a part can hold positions out of order with the others.
function factsOf(parts: [number, JsonObject][][]): Facts {
  const builder = factsBuilder(parts.flat().length);
  parts.forEach((part, at) => builder.add(at, Uint32Array.from(part.map(([position]) => position)), digestPart(part.map(([, obj]) => obj))));
  return builder.done();
}

const targets = (facts: Facts, position: number): { key: number; target: number }[] =>
  Array.from({ length: (facts.links.start[position + 1] ?? 0) - (facts.links.start[position] ?? 0) }, (_, at) => {
    const link = (facts.links.start[position] ?? 0) + at;
    return { key: facts.links.key[link] ?? -1, target: facts.links.target[link] ?? -2 };
  });

describe('the facts of a document read in parts', () => {
  it('resolves a reference to an element of a later part, and gives an id that the document does not define no position', () => {
    const relationship = { type: 'Relationship', spdxId: 'r', relationshipType: 'contains', from: 'a', to: ['b', 'missing'] };
    const facts = factsOf([[[0, relationship]], [[1, pkg('a')], [2, pkg('b')]]]);
    assert.deepEqual(targets(facts, 0), [{ key: FROM, target: 1 }, { key: TO, target: 2 }, { key: TO, target: NO_POSITION }]);
    assert.equal(relationshipRows(facts), 2);
    assert.deepEqual(positionsOf(facts, 'missing'), []);
  });

  it('keeps two elements of one id apart, in input order', () => {
    const facts = factsOf([[[2, pkg('twin')]], [[0, pkg('twin')], [1, pkg('other')]]]);
    assert.deepEqual(positionsOf(facts, 'twin'), [0, 2]);
    assert.deepEqual([...facts.tabRows.packages], [0, 1, 2]);
    assert.deepEqual([...facts.partOf], [1, 1, 0]);
  });

  it('puts only the first SpdxDocument on the Document tab', () => {
    const doc = (id: string): JsonObject => ({ type: 'SpdxDocument', spdxId: id });
    const facts = factsOf([[[1, doc('second')]], [[0, doc('first')]]]);
    assert.deepEqual([[...facts.tabRows.document], [...facts.tabRows.other]], [[0], [1]]);
  });
});
