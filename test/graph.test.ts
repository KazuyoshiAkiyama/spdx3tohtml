import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { elementId, graphOf, parseDocument } from '../src/model/document.ts';
import { depthOf } from '../src/model/depth.ts';
import { graphElements, FAMILY_COLOR, type GraphElements, type GraphNodeData, type NodeShape } from '../src/model/presentation.ts';
import { indexesInRect, isClick, nearestNode } from '../src/app/hit.ts';
import { DAGRE_BUDGET, flowDirection, hierarchyCost, layoutEngine, layoutPositions } from '../src/app/layout.ts';
import { DASH, HALO, HALO_COLOR, HALO_OPACITY, INK } from '../src/app/paint.ts';
import { NODE_SHAPES, SHAPE_OUTLINE, shapeName } from '../src/app/shapes.ts';
import { fixture, repoPath } from './fixture.ts';

function node(id: string, index: number, more: Partial<GraphNodeData> = {}): { data: GraphNodeData } {
  return { data: { id, label: id, color: '#4d5560', shape: 'ellipse', size: 30, index, degree: 1, order: 5, ...more } };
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
    assert.equal(HALO, `rgba(${channel(HALO_COLOR, 0)}, ${channel(HALO_COLOR, 1)}, ${channel(HALO_COLOR, 2)}, ${HALO_OPACITY})`);
    for (const fill of Object.values(FAMILY_COLOR)) {
      const behind = blend(HALO_COLOR, HALO_OPACITY, fill);
      assert.ok(contrast(INK, behind) >= 4.5, fill);
    }
  });

  it('draws a solid structure edge and dashes the other kinds', () => {
    assert.deepEqual(DASH.structure, { dash: 0, gap: 0 });
    assert.ok(DASH.provenance.gap > 0);
    assert.ok(DASH.property.gap > 0);
    assert.notDeepEqual(DASH.provenance, DASH.property);
  });

  it('has one shader shape and one outline for every node shape', () => {
    const shapes: NodeShape[] = ['round-rectangle', 'rectangle', 'tag', 'ellipse', 'diamond', 'hexagon', 'rhomboid'];
    assert.deepEqual(NODE_SHAPES.map((shape) => shape.name).sort(), shapes.map(shapeName).sort());
    for (const shape of shapes) {
      assert.match(SHAPE_OUTLINE[shape], /^M/);
      const source = NODE_SHAPES.find((entry) => entry.name === shapeName(shape));
      assert.match(source?.glsl ?? '', new RegExp(`float sdf_${shapeName(shape)}\\(vec2 uv, float size\\)`));
    }
  });

  it('clips a popup value and reveals the full text on focus', () => {
    const css = readFileSync(repoPath('src/app/style.css'), 'utf8');
    assert.match(css, /\.graph-popup dd \{[^}]*text-overflow: ellipsis;/s);
    assert.match(css, /\.graph-popup dd:focus \{[^}]*white-space: normal;/s);
    const legend = zIndexOf(css, '.legend-host');
    const popup = zIndexOf(css, '.popup-host');
    assert.doesNotMatch(css, /#graph\s*\{[^}]*z-index/s);
    assert.ok(legend < zIndexOf(css, '.connect-handle'));
    assert.ok(legend < popup);
    assert.match(css, /\.graph-stage\s*\{[^}]*position:\s*relative/s);
    assert.match(css, /\.popup-host\s*\{[^}]*top:\s*8px/s);
    assert.match(css, /\.popup-host\s*\{[^}]*bottom:\s*8px/s);
    assert.match(css, /\.graph-popup\s*\{[^}]*max-height:\s*100%/s);
    assert.match(css, /\.popup-title\s*\{[^}]*color:\s*var\(--ink\)/s);
    assert.doesNotMatch(css, /#graph-pane p\s*\{/);
  });
});

describe('graph layout', () => {
  it('follows the canvas: left to right when wide, top to bottom when tall', () => {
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
    const wide = layoutPositions(elements, 'detail', 'LR');
    assert.ok(at(wide, 'l').x < at(wide, 'c').x);
    assert.ok(at(wide, 'c').x < at(wide, 'r').x);
    const tall = layoutPositions(elements, 'detail', 'TB');
    assert.ok(at(tall, 'l').y < at(tall, 'c').y);
    assert.ok(at(tall, 'c').y < at(tall, 'r').y);
  });

  it('places the SpdxDocument above the other roots and to the left of its CreationInfo', () => {
    const doc = parseDocument(fixture('agl-base-files.spdx.json'));
    const graph = graphOf(doc);
    const elements = graphElements(doc, { query: '', type: '' });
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

  it('gives way to depth columns above the budget', () => {
    const star = (leaves: number): GraphElements => {
      const nodes = [node('root', 0, { order: 0 })];
      const edges: GraphElements['edges'] = [];
      for (let index = 1; index <= leaves; index += 1) {
        nodes.push(node(`n${index}`, index));
        edges.push(edge(`e${index}`, 'root', `n${index}`));
      }
      return { nodes, edges };
    };
    const within = star(DAGRE_BUDGET - 1);
    const { nodes, edges } = star(DAGRE_BUDGET);
    assert.equal(hierarchyCost(within), DAGRE_BUDGET);
    assert.equal(layoutEngine('dagre', within), 'dagre');
    assert.equal(layoutEngine('dagre', { nodes, edges }), 'columns');
    assert.equal(layoutEngine('concentric', { nodes, edges }), 'columns');
    assert.equal(layoutEngine('concentric', star(10)), 'rings');
    assert.equal(layoutEngine('detail', { nodes, edges }), 'detail');
    const positions = layoutPositions({ nodes, edges }, 'dagre', 'LR');
    assert.equal(positions.size, nodes.length);
    assert.ok(at(positions, 'root').x < at(positions, 'n1').x);
    assert.equal(at(positions, 'n1').x, at(positions, 'n2').x);
    assert.ok(at(positions, 'n1').y < at(positions, 'n2').y);
  });

  it('counts the ranks that an edge crosses, and leaves a long chain with skip edges to depth columns', () => {
    const chain = (length: number): GraphElements => {
      const nodes = Array.from({ length }, (_, index) => node(`c${index}`, index));
      const edges = nodes.slice(1).map((_, index) => edge(`e${index}`, `c${index}`, `c${index + 1}`));
      return { nodes, edges };
    };
    const short = chain(4);
    assert.equal(hierarchyCost(short), 4);
    short.edges.push(edge('skip', 'c0', 'c3'));
    assert.equal(hierarchyCost(short), 6);
    short.edges.push(edge('back', 'c3', 'c0'), edge('self', 'c1', 'c1'), edge('lost', 'c1', 'missing'));
    assert.equal(hierarchyCost(short), 8);

    const long = chain(400);
    assert.equal(layoutEngine('dagre', long), 'dagre');
    for (let index = 0; index < 40; index += 1) long.edges.push(edge(`s${index}`, `c${index}`, `c${index + 300}`));
    assert.equal(long.nodes.length < DAGRE_BUDGET, true);
    assert.equal(hierarchyCost(long), 400 + 40 * 299);
    assert.equal(layoutEngine('dagre', long), 'columns');
    assert.equal(layoutEngine('concentric', long), 'rings');
    const started = performance.now();
    const positions = layoutPositions(long, 'dagre', 'LR');
    assert.ok(performance.now() - started < 2000);
    assert.equal(positions.size, 400);
  });

  it('keeps the hierarchy layout for the whole rich sample', () => {
    const doc = parseDocument(fixture('rich-sample.spdx.json'));
    const whole = graphElements(doc, { query: '', type: '' }, { canvas: 'human' });
    assert.ok(whole.nodes.length > 300);
    assert.ok(hierarchyCost(whole) < DAGRE_BUDGET);
    assert.equal(layoutEngine('dagre', whole), 'dagre');
  });
});

describe('depth', () => {
  it('measures distance from the document and falls back for unreachable nodes', () => {
    const elements: GraphElements = {
      nodes: [node('doc', 0, { order: 0 }), node('pkg', 1), node('file', 2), node('agent', 3), node('lone', 4), node('pair', 5)],
      edges: [edge('e1', 'doc', 'pkg'), edge('e2', 'pkg', 'file'), edge('e3', 'agent', 'doc'), edge('e4', 'lone', 'pair')],
    };
    const info = depthOf(elements);
    assert.deepEqual(Object.fromEntries(info.depth), { doc: 0, pkg: 1, file: 2, agent: 1, lone: 1, pair: 2 });
    assert.equal(info.parent.get('file'), 'pkg');
    assert.equal(info.parent.get('agent'), 'doc');
    assert.equal(info.parent.has('lone'), false);
    assert.equal(info.max, 2);
  });

  it('roots at the nodes with no incoming edge when there is no document', () => {
    const info = depthOf({ nodes: [node('a', 0), node('b', 1)], edges: [edge('e', 'a', 'b')] });
    assert.deepEqual(Object.fromEntries(info.depth), { a: 0, b: 1 });
  });
});

describe('pointer geometry', () => {
  const nodes = [
    { id: 'n0', index: 0, x: 10, y: 10 },
    { id: 'n1', index: 1, x: 50, y: 50 },
    { id: 'n2', index: 2, x: 200, y: 200 },
    { id: 'x0', index: -1, x: 20, y: 20 },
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

function zIndexOf(css: string, selector: string): number {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const block = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  assert.ok(block?.[1], selector);
  const zIndex = /z-index:\s*(\d+)/.exec(block[1]);
  assert.ok(zIndex?.[1], selector);
  return Number(zIndex[1]);
}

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
