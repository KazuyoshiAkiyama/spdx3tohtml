import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isDragPress, layoutPlace, nodeDrag, nodeUnder, PICK_PADDING, type PlacedNode, type Point } from '../src/app/hit.ts';

const toGraph = (at: Point): Point => ({ x: at.x / 2, y: -at.y / 2 });

describe('dragging a node', () => {
  it('stays a click inside the tolerance and moves nothing', () => {
    const drag = nodeDrag(toGraph);
    drag.press('a', { x: 100, y: 100 }, { x: 10, y: 20 });
    assert.equal(drag.move({ x: 102, y: 101 }), null);
    assert.equal(drag.release(), 'clicked');
  });

  it('moves the node by the distance of the pointer in the plane of the nodes, with the grip kept', () => {
    const drag = nodeDrag(toGraph);
    drag.press('a', { x: 100, y: 100 }, { x: 10, y: 20 });
    assert.deepEqual(drag.move({ x: 140, y: 80 }), { id: 'a', at: { x: 30, y: 30 } });
    assert.deepEqual(drag.move({ x: 100, y: 100 }), { id: 'a', at: { x: 10, y: 20 } }, 'back at the start it is still a drag, not a click');
    assert.equal(drag.release(), 'dragged');
  });

  it('forgets the node after release, and ignores a move without a press', () => {
    const drag = nodeDrag(toGraph);
    assert.equal(drag.move({ x: 500, y: 500 }), null);
    drag.press('a', { x: 0, y: 0 }, { x: 0, y: 0 });
    assert.equal(drag.held(), true);
    drag.release();
    assert.equal(drag.held(), false);
    assert.equal(drag.move({ x: 500, y: 500 }), null);
    assert.equal(drag.release(), 'idle');
  });

  it('remembers how the last press ended, for the click that follows it, until the next press', () => {
    const drag = nodeDrag(toGraph);
    assert.equal(drag.ended(), 'idle');
    drag.press('a', { x: 0, y: 0 }, { x: 0, y: 0 });
    drag.move({ x: 40, y: 0 });
    drag.release();
    assert.equal(drag.ended(), 'dragged');
    drag.press('a', { x: 0, y: 0 }, { x: 0, y: 0 });
    assert.equal(drag.ended(), 'idle');
    drag.release();
    assert.equal(drag.ended(), 'clicked');
  });
});

describe('the node a press lands on', () => {
  const node = (id: string, x: number, y: number, radius: number): PlacedNode => ({ id, index: 0, x, y, radius });
  const nodes = [node('small', 100, 100, 8), node('large', 300, 100, 30)];

  it('is the node whose drawn radius and the padding of the picking hold the press', () => {
    assert.equal(nodeUnder(nodes, { x: 100, y: 100 + 8 + PICK_PADDING })?.id, 'small');
    assert.equal(nodeUnder(nodes, { x: 300 - 30 - PICK_PADDING, y: 100 })?.id, 'large');
  });

  it('is none for a press that is near a node but outside what is drawn of it, so a box can start there', () => {
    assert.equal(nodeUnder(nodes, { x: 100, y: 100 + 8 + PICK_PADDING + 1 }), undefined);
    assert.equal(nodeUnder(nodes, { x: 120, y: 100 }), undefined, '20 px from the centre of a small node is inside the old reach of 24 px');
    assert.equal(nodeUnder(nodes, { x: 200, y: 100 }), undefined);
  });

  it('is the nearer centre when two nodes hold the press', () => {
    const pair = [node('far', 100, 100, 30), node('near', 120, 100, 30)];
    assert.equal(nodeUnder(pair, { x: 112, y: 100 })?.id, 'near');
    assert.equal(nodeUnder(pair, { x: 104, y: 100 })?.id, 'far');
  });
});

describe('a press that may start a drag', () => {
  const handle = globalThis.document.createElement('button');
  handle.className = 'connect-handle';
  const inside = globalThis.document.createElement('span');
  handle.append(inside);
  const plain = globalThis.document.createElement('canvas');

  it('is the primary button, or one finger', () => {
    assert.equal(isDragPress({ target: plain, button: 0 }), true);
    assert.equal(isDragPress({ target: plain, touches: { length: 1 } }), true);
  });

  it('is not another button, a second finger, or a press on the connect handle', () => {
    assert.equal(isDragPress({ target: plain, button: 2 }), false);
    assert.equal(isDragPress({ target: plain, touches: { length: 2 } }), false);
    assert.equal(isDragPress({ target: handle, button: 0 }), false);
    assert.equal(isDragPress({ target: inside, touches: { length: 1 } }), false, 'a press inside the handle counts as on it');
  });
});

describe('the place of a node in the layout', () => {
  it('runs the y of the layout, which runs up, down the plane of the nodes', () => {
    assert.deepEqual(layoutPlace({ x: 3, y: 4 }), { x: 3, y: -4 });
  });
});
