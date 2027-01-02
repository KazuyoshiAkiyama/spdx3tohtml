import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chooseLabels, comparePriority, LABEL_GAP, LABEL_SIZE, SHORTEST_LABEL, type LabelBox, type LabelCandidate, type LabelPriority } from '../src/app/labels.ts';
import { LABEL_DEPTH } from '../src/model/depth.ts';
import { layoutPositions } from '../src/app/layout.ts';
import type { GraphElements } from '../src/model/presentation.ts';
import { FakeSigma } from './support/fake-sigma.ts';

const AREA = { left: 48, right: 386 };
const PLANE = { left: -Infinity, right: Infinity };

function labelsCloserThan(boxes: readonly LabelBox[], gap: number): [string, string][] {
  const found: [string, string][] = [];
  for (const [place, box] of boxes.entries()) {
    for (const other of boxes.slice(place + 1)) {
      if (box.left < other.right + gap && other.left < box.right + gap && box.top < other.bottom + gap && other.top < box.bottom + gap) found.push([box.id, other.id]);
    }
  }
  return found;
}

function boxOf(entry: LabelCandidate, area: { left: number; right: number }): LabelBox | undefined {
  return chooseLabels([entry], area)[0];
}

function candidate(id: string, x: number, y: number, more: Partial<LabelCandidate> = {}): LabelCandidate {
  return { id, x, y, radius: 6, width: 80, ...more };
}

function column(zoom: number): LabelCandidate[] {
  const found: LabelCandidate[] = [];
  for (let lane = 0; lane < 12; lane += 1) {
    for (let row = 0; row < 40; row += 1) {
      const place = lane * 40 + row;
      found.push(candidate(`f${place}`, lane * 37 * zoom, row * 9 * zoom, { radius: 3 * zoom, width: 40 + (place % 7) * 23 }));
    }
  }
  return found;
}

describe('label selection', () => {
  it('draws a label below its node with room for the background', () => {
    const box = boxOf(candidate('a', 100, 50), PLANE);
    assert.deepEqual(box, { id: 'a', side: 'below', width: 80, left: 58, top: 59, right: 142, bottom: 59 + LABEL_SIZE + 4 });
  });

  it('draws a label that the left edge of the graph area would cut to the right of its node', () => {
    const box = boxOf(candidate('a', 72, 50), AREA);
    assert.deepEqual(box, { id: 'a', side: 'right', width: 80, left: 81, top: 42, right: 165, bottom: 58 });
    assert.equal(boxOf(candidate('a', 100, 50), AREA)?.side, 'below');
  });

  it('draws a label that the right edge of the graph area would cut to the left of its node', () => {
    const box = boxOf(candidate('a', 370, 50), AREA);
    assert.deepEqual(box, { id: 'a', side: 'left', width: 80, left: 277, top: 42, right: 361, bottom: 58 });
  });

  it('gives a label that no side holds whole the widest room, and that room is inside the graph area', () => {
    const box = boxOf(candidate('wide', 120, 50, { width: 400 }), AREA);
    assert.deepEqual([box?.side, box?.left, box?.right, box?.width], ['right', 129, AREA.right, AREA.right - 129 - 4]);
    const centered = boxOf(candidate('wide', 217, 50, { width: 400 }), AREA);
    assert.deepEqual([centered?.side, centered?.left, centered?.right], ['below', AREA.left, AREA.right]);
  });

  it('leaves the label of a node outside the graph area below it, at its whole width', () => {
    const box = boxOf(candidate('gone', -30, 50), AREA);
    assert.deepEqual([box?.side, box?.width], ['below', 80]);
  });

  it('keeps every chosen label of a node in the graph area inside that area, without a collision', () => {
    const boxes = chooseLabels(column(1), AREA);
    const inArea = new Set(column(1).filter((entry) => entry.x >= AREA.left + SHORTEST_LABEL && entry.x <= AREA.right - SHORTEST_LABEL).map((entry) => entry.id));
    assert.ok(boxes.some((box) => box.side !== 'below'));
    assert.ok(boxes.some((box) => inArea.has(box.id)));
    for (const box of boxes.filter((entry) => inArea.has(entry.id))) assert.ok(box.left >= AREA.left && box.right <= AREA.right, box.id);
    assert.deepEqual(labelsCloserThan(boxes, 0), []);
  });

  it('never draws two labels that collide, at any zoom', () => {
    for (const zoom of [0.05, 0.2, 0.5, 1, 2, 4, 8, 16, 50]) {
      const boxes = chooseLabels(column(zoom), PLANE);
      assert.ok(boxes.length > 0, `no label at zoom ${zoom}`);
      assert.deepEqual(labelsCloserThan(boxes, LABEL_GAP - 0.001), [], `zoom ${zoom}`);
    }
    assert.equal(chooseLabels(column(50), PLANE).length, column(50).length);
    assert.ok(chooseLabels(column(0.05), PLANE).length < 10);
  });

  it('hides the later label when two collide', () => {
    const drawn = (candidates: LabelCandidate[]): string[] => chooseLabels(candidates, PLANE).map((box) => box.id);
    assert.deepEqual(drawn([candidate('first', 10, 4), candidate('second', 0, 0)]), ['first']);
    assert.deepEqual(drawn([candidate('second', 0, 0), candidate('first', 10, 4)]), ['second']);
    assert.deepEqual(drawn([candidate('left', 0, 0), candidate('right', 200, 0)]), ['left', 'right']);
  });

  it('orders the labels by depth, then by degree, then by id', () => {
    const ordered = (...entries: LabelPriority[]): string[] => entries.sort(comparePriority).map((entry) => entry.id);
    assert.deepEqual(ordered({ id: 'deep', depth: 3, degree: 9 }, { id: 'shallow', depth: 1, degree: 1 }), ['shallow', 'deep']);
    assert.deepEqual(ordered({ id: 'leaf', depth: 2, degree: 1 }, { id: 'center', depth: 2, degree: 9 }), ['center', 'leaf']);
    assert.deepEqual(ordered({ id: 'b', depth: 2, degree: 1 }, { id: 'a', depth: 2, degree: 1 }), ['a', 'b']);
    assert.deepEqual(ordered({ id: 'a', depth: 2, degree: 1 }, { id: 'B', depth: 2, degree: 1 }), ['B', 'a']);
  });

  it('always draws the label of the first candidate', () => {
    const boxes = chooseLabels([candidate('picked', 60, 40), ...column(0.2)], PLANE);
    assert.equal(boxes[0]?.id, 'picked');
    assert.deepEqual(labelsCloserThan(boxes, 0), []);
  });
});

describe('the labels that the graph gives to its renderer', () => {
  it('are those of the boxes, on the side and in the room of each, in the measured size, and every other label is hidden', async () => {
    const { attachSigma } = await import('../src/app/graph.ts');
    const host = globalThis.document.createElement('div');
    Object.defineProperties(host, { clientWidth: { value: 600 }, clientHeight: { value: 400 } });
    const long = `start${'x'.repeat(60)}end`, labels = ['short', long, 'too deep for a label'];
    const nodes = labels.map((label, at): GraphElements['nodes'][number] => ({ data: { id: `n${at}`, key: label, label, color: '#000000', shape: 'rectangle', size: 30, index: at, degree: 1, order: 5, depth: at === 2 ? LABEL_DEPTH + 1 : 1 } }));
    const graph = attachSigma(host, () => {}, () => {}, () => {}, { probe: () => false, complete() {}, label: () => '' }, () => {});
    for (const _ of graph.draw({ nodes, edges: [] }, 'dagre', { picked: [], fade: null }, { view: null, grows: false }));
    const { options } = FakeSigma.last, drawn = FakeSigma.last.drawn(), [short, shortened, deep] = nodes.map(({ data }) => drawn.get(data.id));
    const boxes = (host as unknown as { labelBoxes(): LabelBox[] }).labelBoxes();
    assert.deepEqual(boxes.map(({ id, side }) => [id, side]), [['n0', 'below'], ['n1', 'right']]);
    assert.deepEqual([short, shortened].map((label) => [label?.labelVisibility, label?.labelPosition]), [['visible', 'below'], ['visible', 'right']]);
    assert.equal(short?.label, 'short');
    assert.match(shortened!.label!, /^startx+…x+end$/);
    assert.ok(shortened!.label!.length < long.length);
    assert.deepEqual([deep?.labelVisibility, deep?.label], ['hidden', '']);
    assert.deepEqual([options.styles.nodes.labelSize, options.primitives.nodes.label.font.size], [LABEL_SIZE, LABEL_SIZE]);
  });
});

describe('long ranks', () => {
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

  it('wraps a long rank into several rows, so the layout keeps the proportions of the screen', () => {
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
