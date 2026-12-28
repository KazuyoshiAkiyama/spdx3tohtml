import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { elementId, graphOf, parseDocument } from '../src/model/document.ts';
import { FAMILY_COLOR, type GraphElements, type GraphNodeData } from '../src/model/presentation.ts';
import { indexesInRect, isClick, nearestNode } from '../src/app/hit.ts';
import { DAGRE_NODE_LIMIT, flowDirection, layoutEngine, layoutPositions } from '../src/app/layout.ts';
import { DASH, HALO_COLOR, HALO_OPACITY, INK } from '../src/app/paint.ts';
import { fixture } from './fixture.ts';
import { graphElements } from './today/presentation.ts';

function node(id: string, index: number, more: Partial<GraphNodeData> = {}): { data: GraphNodeData } {
  return { data: { id, key: id, label: id, color: '#4d5560', shape: 'ellipse', size: 30, index, degree: 1, order: 5, ...more } };
}

function edge(id: string, source: string, target: string): GraphElements['edges'][number] {
  return { data: { id, source, target, label: 'dependsOn', color: '#1f4b99', kind: 'structure' } };
}

function at(positions: Map<string, { x: number; y: number }>, id: string): { x: number; y: number } {
  const found = positions.get(id);
  assert.ok(found, id);
  return found;
}

describe('graph labels', () => {
  it('keeps a light halo behind labels on every family color', () => {
    assert.ok(HALO_OPACITY >= 0.9);
    for (const fill of Object.values(FAMILY_COLOR)) {
      const behind = blend(HALO_COLOR, HALO_OPACITY, fill);
      assert.ok(contrast(INK, behind) >= 4.5, fill);
    }
  });

  it('draws a solid structure edge and dashes the other kinds', () => {
    assert.equal(DASH.structure.gap, 0);
    assert.ok(DASH.provenance.gap > 0);
    assert.ok(DASH.property.gap > 0);
    assert.notDeepEqual(DASH.provenance, DASH.property);
  });
});

describe('graph layout', () => {
  it('follows the graph area: left to right when wide, top to bottom when tall', () => {
    assert.equal(flowDirection(1280, 800), 'LR');
    assert.equal(flowDirection(390, 700), 'TB');
    const elements: GraphElements = { nodes: [node('a', 0), node('b', 1)], edges: [edge('e', 'b', 'a')] };
    const wide = layoutPositions(elements, 'dagre', 'LR');
    assert.ok(at(wide, 'b').x < at(wide, 'a').x);
    const tall = layoutPositions(elements, 'dagre', 'TB');
    assert.ok(at(tall, 'b').y < at(tall, 'a').y);
    assert.deepEqual(layoutPositions(elements, 'dagre', 'LR'), wide);
  });

  it('places detail neighbors in incoming, center, and outgoing bands', () => {
    const elements: GraphElements = {
      nodes: [node('l', 0, { side: 'in' }), node('c', 1, { side: 'center' }), node('r', 2, { side: 'out' })],
      edges: [edge('e1', 'l', 'c'), edge('e2', 'c', 'r')],
    };
    const wide = layoutPositions(elements, 'neighbors', 'LR');
    assert.ok(at(wide, 'l').x < at(wide, 'c').x);
    assert.ok(at(wide, 'c').x < at(wide, 'r').x);
    const tall = layoutPositions(elements, 'neighbors', 'TB');
    assert.ok(at(tall, 'l').y < at(tall, 'c').y);
    assert.ok(at(tall, 'c').y < at(tall, 'r').y);
  });

  it('stacks the detail neighbors of one band in the order of the document, around the center', () => {
    const elements: GraphElements = {
      nodes: [node('r2', 2, { side: 'out' }), node('c', 0, { side: 'center' }), node('r1', 1, { side: 'out' })],
      edges: [edge('e1', 'c', 'r1'), edge('e2', 'c', 'r2')],
    };
    const wide = layoutPositions(elements, 'neighbors', 'LR');
    assert.ok(at(wide, 'r1').y < at(wide, 'r2').y);
    assert.equal(at(wide, 'c').y, (at(wide, 'r1').y + at(wide, 'r2').y) / 2);
    const tall = layoutPositions(elements, 'neighbors', 'TB');
    assert.ok(at(tall, 'r1').x < at(tall, 'r2').x);
    assert.equal(at(tall, 'c').x, (at(tall, 'r1').x + at(tall, 'r2').x) / 2);
  });

  it('lifts every SpdxDocument before the roots that the layout placed ahead of it, the first document first and each one gap apart', () => {
    const elements: GraphElements = {
      nodes: [node('a', 0), node('b', 1), node('d1', 2, { order: 0 }), node('d2', 3, { order: 0 }), node('x', 4), node('y', 5)],
      edges: [edge('e1', 'a', 'x'), edge('e2', 'd1', 'y'), edge('e3', 'a', 'y'), edge('e4', 'b', 'x'), edge('e5', 'd2', 'y')],
    };
    const wide = layoutPositions(elements, 'dagre', 'LR');
    assert.equal(new Set(['a', 'b', 'd1', 'd2'].map((id) => at(wide, id).x)).size, 1);
    assert.deepEqual(['a', 'b', 'd1', 'd2'].sort((left, right) => at(wide, left).y - at(wide, right).y), ['d1', 'd2', 'b', 'a']);
    assert.equal(at(wide, 'b').y - at(wide, 'd2').y, at(wide, 'd2').y - at(wide, 'd1').y);
    const tall = layoutPositions(elements, 'dagre', 'TB');
    assert.equal(new Set(['a', 'b', 'd1', 'd2'].map((id) => at(tall, id).y)).size, 1);
    assert.deepEqual(['a', 'b', 'd1', 'd2'].sort((left, right) => at(tall, left).x - at(tall, right).x), ['d1', 'd2', 'b', 'a']);
    assert.equal(at(tall, 'b').x - at(tall, 'd2').x, at(tall, 'd2').x - at(tall, 'd1').x);
  });

  it('places the SpdxDocument above the other roots and to the left of its CreationInfo', () => {
    const doc = parseDocument(fixture('agl-base-files.spdx.json'));
    const graph = graphOf(doc);
    const elements = graphElements(doc, { query: '', type: '' }, { graphStyle: 'simplified' });
    const positions = layoutPositions(elements, 'dagre', 'LR');
    const documentIndex = graph.findIndex((obj) => obj['type'] === 'SpdxDocument');
    const infoValue = graph[documentIndex]?.['creationInfo'];
    const infoIndex = graph.findIndex((obj) => elementId(obj) === infoValue);
    const documentAt = at(positions, `n${documentIndex}`);
    assert.ok(documentAt.x < at(positions, `n${infoIndex}`).x);
    for (const [id, place] of positions) {
      if (id === `n${documentIndex}` || Math.abs(place.x - documentAt.x) > 1) continue;
      assert.ok(documentAt.y < place.y, id);
    }
    for (const place of positions.values()) {
      assert.ok(place.x >= 0 && place.y >= 0);
    }
  });

  it('puts each depth on its own ring in the radial layout', () => {
    const elements: GraphElements = {
      nodes: [node('d', 0, { order: 0 }), node('a', 1), node('b', 2), node('c', 3)],
      edges: [edge('e1', 'd', 'a'), edge('e2', 'd', 'b'), edge('e3', 'a', 'c')],
    };
    const positions = layoutPositions(elements, 'concentric', 'LR');
    const center = at(positions, 'd');
    const radius = (id: string): number => Math.hypot(at(positions, id).x - center.x, at(positions, id).y - center.y);
    assert.ok(Math.abs(radius('a') - radius('b')) < 1e-6);
    assert.ok(radius('a') > 0);
    assert.ok(radius('c') > radius('a'));
  });

  it('gives way to depth columns above the limit', () => {
    const star = (leaves: number): GraphElements => {
      const nodes = [node('root', 0, { order: 0 })];
      const edges: GraphElements['edges'] = [];
      for (let index = 1; index <= leaves; index += 1) {
        nodes.push(node(`n${index}`, index));
        edges.push(edge(`e${index}`, 'root', `n${index}`));
      }
      return { nodes, edges };
    };
    const within = star(DAGRE_NODE_LIMIT - 1);
    const { nodes, edges } = star(DAGRE_NODE_LIMIT);
    assert.equal(layoutEngine('dagre', within), 'dagre');
    assert.equal(layoutEngine('dagre', { nodes, edges }), 'columns');
    assert.equal(layoutEngine('concentric', { nodes, edges }), 'columns');
    assert.equal(layoutEngine('concentric', star(10)), 'rings');
    assert.equal(layoutEngine('neighbors', { nodes, edges }), 'neighbors');
    const positions = layoutPositions({ nodes, edges }, 'dagre', 'LR');
    assert.equal(positions.size, nodes.length);
    assert.ok(at(positions, 'root').x < at(positions, 'n1').x);
    assert.equal(at(positions, 'n1').x, at(positions, 'n2').x);
    assert.ok(at(positions, 'n1').y < at(positions, 'n2').y);
  });

  it('counts the ranks that an edge crosses, without the edges that close a cycle, loop, or leave the graph', () => {
    const last = DAGRE_NODE_LIMIT / 2 - 1;
    const nodes = Array.from({ length: last + 1 }, (_, index) => node(`c${index}`, index));
    const chain = nodes.slice(1).map((_, index) => edge(`e${index}`, `c${index}`, `c${index + 1}`));
    const long = edge('long', 'c0', `c${last}`);
    const engine = (...more: GraphElements['edges']): string => layoutEngine('dagre', { nodes, edges: [...chain, long, ...more] });
    const one = edge('one', 'c0', 'c2');
    const uncounted = [edge('self', 'c1', 'c1'), edge('lost', 'c1', 'missing')];
    assert.equal(engine(edge('skip', 'c0', 'c3')), 'dagre');
    assert.equal(engine(edge('skip', 'c0', 'c3'), one), 'columns');
    assert.equal(engine(edge('back', 'c3', 'c0'), ...uncounted), 'dagre');
    assert.equal(engine(edge('back', 'c3', 'c0'), ...uncounted, one), 'columns');
  });
});

describe('pointer geometry', () => {
  const nodes = [
    { id: 'n0', index: 0, x: 10, y: 10, radius: 8 },
    { id: 'n1', index: 1, x: 50, y: 50, radius: 8 },
    { id: 'n2', index: 2, x: 200, y: 200, radius: 8 },
    { id: 'x0', index: -1, x: 20, y: 20, radius: 8 },
  ];

  it('keeps the indexed nodes inside the rectangle whichever corner starts it', () => {
    assert.deepEqual(indexesInRect(nodes, { x: 0, y: 0 }, { x: 100, y: 100 }), [0, 1]);
    assert.deepEqual(indexesInRect(nodes, { x: 100, y: 100 }, { x: 0, y: 0 }), [0, 1]);
    assert.deepEqual(indexesInRect(nodes, { x: 300, y: 300 }, { x: 400, y: 400 }), []);
  });

  it('treats a short move as a click and finds the nearest node within reach', () => {
    assert.equal(isClick({ x: 5, y: 5 }, { x: 7, y: 6 }), true);
    assert.equal(isClick({ x: 5, y: 5 }, { x: 9, y: 9 }), false);
    assert.equal(nearestNode(nodes, { x: 46, y: 52 })?.id, 'n1');
    assert.equal(nearestNode(nodes, { x: 120, y: 120 }), undefined);
  });
});

function blend(halo: string, opacity: number, fill: string): string {
  const mixed = [0, 1, 2].map((index) => Math.round(opacity * channel(halo, index) + (1 - opacity) * channel(fill, index)));
  return `#${mixed.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

function channel(hex: string, index: number): number {
  return Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
}

function contrast(foreground: string, background: string): number {
  const left = luminance(foreground);
  const right = luminance(background);
  const lighter = Math.max(left, right);
  const darker = Math.min(left, right);
  return (lighter + 0.05) / (darker + 0.05);
}

function luminance(hex: string): number {
  const linear = [0, 1, 2].map((index) => {
    const value = channel(hex, index) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (linear[0] ?? 0) + 0.7152 * (linear[1] ?? 0) + 0.0722 * (linear[2] ?? 0);
}
