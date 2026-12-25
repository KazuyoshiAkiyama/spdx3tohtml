import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { indexPart, hashId } from '../src/model/part-index.ts';
import { elementColumnsBuilder, linked, linkedBuffers, positionsOf, relationshipRowCount, type ElementColumns } from '../src/model/element-columns.ts';
import type { JsonObject } from '../src/model/json.ts';

const pkg = (id: string): JsonObject => ({ type: 'software_Package', spdxId: id, name: id });

type PositionedPart = [position: number, element: JsonObject][];

function columnsOf(parts: PositionedPart[]): ElementColumns {
  const builder = elementColumnsBuilder(parts.flat().length);
  parts.forEach((part, at) => builder.add(at, Uint32Array.from(part.map(([position]) => position)), indexPart(part.map(([, obj]) => obj))));
  const { columns, unlinked } = builder.done();
  return { ...columns, ...linked(unlinked) };
}

describe('the element columns of a document read in parts', () => {
  it('counts a row for each pair of ends of a relationship, in input order across parts, and finds no position for an id the document does not define', () => {
    const relationship = (id: string, to: string[]): JsonObject => ({ type: 'Relationship', spdxId: id, relationshipType: 'contains', from: 'a', to });
    const columns = columnsOf([[[3, relationship('r2', [])]], [[0, relationship('r1', ['b', 'missing'])], [1, pkg('a')], [2, pkg('b')]]]);
    assert.deepEqual([...columns.relationshipRowEnds], [2, 3]);
    assert.equal(relationshipRowCount(columns), 3);
    assert.deepEqual(positionsOf(columns, 'missing'), []);
  });

  it('keeps two elements of one id apart, in input order', () => {
    const columns = columnsOf([[[2, pkg('twin')]], [[0, pkg('twin')], [1, pkg('other')]]]);
    assert.deepEqual(positionsOf(columns, 'twin'), [0, 2]);
    assert.deepEqual([...columns.tabRows.packages], [0, 1, 2]);
    assert.deepEqual([...columns.partOf], [1, 1, 0]);
  });

  it('keeps two ids apart whose hashes share the first 32 bits', () => {
    const [carried, missing] = ['urn:t:4630', 'urn:t:38477'];
    const hashes = new Uint32Array(4);
    [carried, missing].forEach((id, at) => hashId(id, hashes, at * 2));
    assert.equal(hashes[0], hashes[2]);
    const columns = columnsOf([[[0, pkg(carried)], [1, { type: 'Relationship', spdxId: 'r', from: carried, to: [missing] }]]]);
    assert.deepEqual([positionsOf(columns, carried), positionsOf(columns, missing)], [[0], []]);
    assert.deepEqual([...columns.links!.target], [0, 2]);
  });

  it('still finds an element by its id when memory does not suffice for the links', () => {
    const builder = elementColumnsBuilder(1);
    const partIndex = indexPart([pkg('a')]);
    const edges = { ...partIndex.edges, get start(): never { throw new RangeError('Array buffer allocation failed'); } };
    builder.add(0, Uint32Array.of(0), { ...partIndex, edges });
    const columns = linked(builder.done().unlinked);
    assert.equal(columns.links, null);
    assert.deepEqual(positionsOf(columns, 'a'), [0]);
    assert.equal(linkedBuffers(columns).length, 2);
  });

  it('puts only the first SpdxDocument on the Document tab', () => {
    const doc = (id: string): JsonObject => ({ type: 'SpdxDocument', spdxId: id });
    const columns = columnsOf([[[1, doc('second')]], [[0, doc('first')]]]);
    assert.deepEqual([[...columns.tabRows.document], [...columns.tabRows.other]], [[0], [1]]);
  });
});
