import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFile } from 'node:fs/promises';
import { boxesCollide, chooseLabels, labelBox, LABEL_GAP, LABEL_SIZE, RANK_HOVERED, RANK_NEIGHBOR, RANK_PLAIN, RANK_SELECTED, SHORTEST_LABEL, type LabelBox, type LabelCandidate } from '../src/app/labels.ts';
import { layoutPositions } from '../src/app/layout.ts';
import type { GraphElements } from '../src/model/presentation.ts';
import { repoPath } from './fixture.ts';

const STAGE = { left: 48, right: 386 };

function labelCollisions(boxes: readonly LabelBox[]): [string, string][] {
  const found: [string, string][] = [];
  const byLeft = [...boxes].sort((left, right) => left.left - right.left);
  byLeft.forEach((box, place) => {
    for (let next = place + 1; next < byLeft.length; next += 1) {
      const other = byLeft[next];
      if (!other || other.left >= box.right) break;
      if (boxesCollide(box, other)) found.push([box.id, other.id]);
    }
  });
  return found;
}

function candidate(id: string, x: number, y: number, more: Partial<LabelCandidate> = {}): LabelCandidate {
  return { id, x, y, radius: 6, width: 80, rank: RANK_PLAIN, depth: 2, degree: 1, ...more };
}

function column(zoom: number): LabelCandidate[] {
  const found: LabelCandidate[] = [];
  for (let lane = 0; lane < 12; lane += 1) {
    for (let row = 0; row < 40; row += 1) {
      const place = lane * 40 + row;
      found.push(candidate(`f${place}`, lane * 37 * zoom, row * 9 * zoom, { radius: 3 * zoom, width: 40 + (place % 7) * 23, depth: 1 + (place % 4), degree: place % 5 }));
    }
  }
  return found;
}

describe('label selection', () => {
  it('draws a label below its node with room for the background', () => {
    const box = labelBox(candidate('a', 100, 50));
    assert.deepEqual(box, { id: 'a', side: 'below', width: 80, left: 58, top: 59, right: 142, bottom: 59 + LABEL_SIZE + 4 });
  });

  it('draws a label that the left edge of the stage would cut to the right of its node', () => {
    const box = labelBox(candidate('a', 72, 50), STAGE);
    assert.deepEqual(box, { id: 'a', side: 'right', width: 80, left: 81, top: 42, right: 165, bottom: 58 });
    assert.equal(labelBox(candidate('a', 100, 50), STAGE).side, 'below');
  });

  it('draws a label that the right edge of the stage would cut to the left of its node', () => {
    const box = labelBox(candidate('a', 370, 50), STAGE);
    assert.deepEqual(box, { id: 'a', side: 'left', width: 80, left: 277, top: 42, right: 361, bottom: 58 });
  });

  it('gives a label that no side holds whole the widest room, and that room is inside the stage', () => {
    const box = labelBox(candidate('wide', 120, 50, { width: 400 }), STAGE);
    assert.equal(box.side, 'right');
    assert.equal(box.left, 129);
    assert.equal(box.right, STAGE.right);
    assert.equal(box.width, STAGE.right - 129 - 4);
    const centered = labelBox(candidate('wide', 217, 50, { width: 400 }), STAGE);
    assert.deepEqual([centered.side, centered.left, centered.right], ['below', STAGE.left, STAGE.right]);
  });

  it('leaves the label of a node outside the stage below it, at its whole width', () => {
    const box = labelBox(candidate('gone', -30, 50), STAGE);
    assert.deepEqual([box.side, box.width], ['below', 80]);
  });

  it('keeps every chosen label of a node on the stage inside the stage, without a collision', () => {
    const boxes = chooseLabels(column(1), false, STAGE);
    const onStage = new Set(column(1).filter((entry) => entry.x >= STAGE.left + SHORTEST_LABEL && entry.x <= STAGE.right - SHORTEST_LABEL).map((entry) => entry.id));
    assert.ok(boxes.some((box) => box.side !== 'below'));
    assert.ok(boxes.some((box) => onStage.has(box.id)));
    for (const box of boxes.filter((entry) => onStage.has(entry.id))) assert.ok(box.left >= STAGE.left && box.right <= STAGE.right, box.id);
    assert.deepEqual(labelCollisions(boxes), []);
  });

  it('never draws two labels that collide, at any zoom', () => {
    for (const zoom of [0.05, 0.2, 0.5, 1, 2, 4, 8, 16, 50]) {
      const boxes = chooseLabels(column(zoom));
      assert.ok(boxes.length > 0, `no label at zoom ${zoom}`);
      assert.deepEqual(labelCollisions(boxes), [], `zoom ${zoom}`);
      for (const [place, box] of boxes.entries()) {
        for (const other of boxes.slice(place + 1)) assert.equal(boxesCollide(box, other, LABEL_GAP - 0.001), false, `zoom ${zoom}: ${box.id} and ${other.id}`);
      }
    }
    assert.equal(chooseLabels(column(50)).length, column(50).length);
    assert.ok(chooseLabels(column(0.05)).length < 10);
  });

  it('hides the label of lower priority when two collide', () => {
    const drawn = (candidates: LabelCandidate[]): string[] => chooseLabels(candidates).map((box) => box.id);
    assert.deepEqual(drawn([candidate('deep', 0, 0, { depth: 3 }), candidate('shallow', 10, 4, { depth: 1 })]), ['shallow']);
    assert.deepEqual(drawn([candidate('leaf', 0, 0, { degree: 1 }), candidate('hub', 10, 4, { degree: 9 })]), ['hub']);
    assert.deepEqual(drawn([candidate('b', 0, 0), candidate('a', 10, 4)]), ['a']);
    assert.deepEqual(drawn([candidate('shallow', 0, 0, { depth: 0, degree: 9 }), candidate('near', 10, 4, { rank: RANK_NEIGHBOR, depth: 5 })]), ['near']);
    assert.deepEqual(drawn([candidate('near', 0, 0, { rank: RANK_NEIGHBOR, depth: 0 }), candidate('hover', 10, 4, { rank: RANK_HOVERED, depth: 5 })]), ['hover']);
    assert.deepEqual(drawn([candidate('hover', 0, 0, { rank: RANK_HOVERED, depth: 0, degree: 9 }), candidate('picked', 10, 4, { rank: RANK_SELECTED, depth: 5, degree: 0 })]), ['picked']);
    assert.deepEqual(drawn([candidate('left', 0, 0), candidate('right', 200, 0)]), ['left', 'right']);
  });

  it('always draws the label of the selected node', () => {
    const crowd = column(0.2).map((entry) => ({ ...entry, depth: 0, degree: 99 }));
    const boxes = chooseLabels([...crowd, candidate('picked', 60, 40, { rank: RANK_SELECTED, depth: 9, degree: 0 })]);
    assert.equal(boxes[0]?.id, 'picked');
    assert.deepEqual(labelCollisions(boxes), []);
  });

  it('reports the boxes that overlap', () => {
    const boxes = [labelBox(candidate('a', 0, 0)), labelBox(candidate('b', 10, 4)), labelBox(candidate('c', 400, 0))];
    assert.deepEqual(labelCollisions(boxes), [['a', 'b']]);
  });

  it('hands every node label to the page and sets one label size', async () => {
    const source = await readFile(repoPath('src', 'app', 'graph.ts'), 'utf8');
    assert.match(source, /labelSize: LABEL_SIZE/);
    assert.match(source, /labelVisibility: 'visible' as const, labelPosition: shown\.side, label: shown\.text/);
    assert.doesNotMatch(source, /labelVisibility: 'visible', backdropVisibility/);
  });
});

describe('rank folding', () => {
  const star = (files: number): GraphElements => {
    const node = (id: string, index: number, order: number): GraphElements['nodes'][number] => ({ data: { id, key: id, label: id, color: '#000000', shape: 'rectangle', size: 30, index, degree: 1, order } });
    const elements: GraphElements = { nodes: [node('doc', 0, 0), node('pkg', 1, 1)], edges: [{ data: { id: 'doc-pkg', source: 'doc', target: 'pkg', label: 'contains', color: '#000000', kind: 'structure' } }] };
    for (let file = 0; file < files; file += 1) {
      elements.nodes.push(node(`f${file}`, 2 + file, 5));
      elements.edges.push({ data: { id: `pkg-f${file}`, source: 'pkg', target: `f${file}`, label: 'contains', color: '#000000', kind: 'structure' } });
    }
    return elements;
  };
  const extent = (positions: Map<string, { x: number; y: number }>): { width: number; height: number } => {
    const all = [...positions.values()];
    return { width: Math.max(...all.map((at) => at.x)), height: Math.max(...all.map((at) => at.y)) };
  };

  it('folds a long rank into lanes, so the layout keeps the proportions of the screen', () => {
    const elements = star(120);
    const wide = layoutPositions(elements, 'dagre', 'LR');
    const wideExtent = extent(wide);
    assert.ok(wideExtent.width > wideExtent.height, JSON.stringify(wideExtent));
    assert.ok(wideExtent.width < wideExtent.height * 4, JSON.stringify(wideExtent));
    const tall = layoutPositions(elements, 'dagre', 'TB');
    const tallExtent = extent(tall);
    assert.ok(tallExtent.height > tallExtent.width, JSON.stringify(tallExtent));
    assert.ok(tallExtent.height < tallExtent.width * 4, JSON.stringify(tallExtent));
    const places = new Set([...wide.values()].map((at) => `${Math.round(at.x)}:${Math.round(at.y)}`));
    assert.equal(places.size, wide.size);
    assert.ok((wide.get('doc')?.x ?? 0) < (wide.get('pkg')?.x ?? 0));
    assert.ok((wide.get('pkg')?.x ?? 0) < Math.min(...[...wide].filter(([id]) => id.startsWith('f')).map(([, at]) => at.x)));
  });

  it('leaves a graph alone when no rank is over the capacity', () => {
    const small = star(6);
    const positions = layoutPositions(small, 'dagre', 'LR');
    const files = [...positions].filter(([id]) => id.startsWith('f')).map(([, at]) => at);
    assert.equal(new Set(files.map((at) => at.x)).size, 1);
  });
});
