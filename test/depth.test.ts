import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseDocument } from '../src/model/document.ts';
import { ancestorsOf, collapseAt, depthFactor, depthOf, expandMore, EXPANSION_CAP, levelOpacity, limitDepth, NO_EXPANSION, sameDepthScene, snapDepth, splitDepth, startLimit, stepLimit, wholeIfNear, withDepth, withoutGhosts, type Expansion } from '../src/model/depth.ts';
import { graphElements, tierSize, typeLegend, type GraphElements, type GraphNodeData } from '../src/model/presentation.ts';
import { depthSteps, depthValueText, placeOfValue, thumbPlace, valueAtPlace } from '../src/app/depth-control.ts';
import { DAGRE_BUDGET } from '../src/app/layout.ts';
import { labelDepth } from '../src/app/paint.ts';
import { domEvent, page } from './support/graph-page.ts';
import { documentJson, largeGraph } from './support/large-graph.ts';

function node(id: string, index: number, more: Partial<GraphNodeData> = {}): { data: GraphNodeData } {
  return { data: { id, key: id, label: id, color: '#4d5560', shape: 'ellipse', size: 30, index, degree: 1, order: 5, type: 'software_File', ...more } };
}

function edge(source: string, target: string): GraphElements['edges'][number] {
  return { data: { id: `${source}-${target}`, source, target, label: 'contains', color: '#2a9d8f', kind: 'structure' } };
}

const tree: GraphElements = {
  nodes: [
    node('doc', 0, { order: 0, type: 'SpdxDocument' }),
    node('pkg', 1, { type: 'software_Package' }),
    node('lib', 2, { type: 'software_Package' }),
    node('a', 3),
    node('b', 4),
    node('deep', 5),
  ],
  edges: [edge('doc', 'pkg'), edge('doc', 'lib'), edge('pkg', 'a'), edge('pkg', 'b'), edge('a', 'deep'), edge('lib', 'b')],
};

describe('depth level of detail', () => {
  it('sizes a node by its tier and its depth, not by its degree', () => {
    const info = depthOf(tree);
    const sized = withDepth(tree, info);
    const byId = new Map(sized.nodes.map((entry) => [entry.data.id, entry.data]));
    assert.equal(byId.get('doc')?.size, tierSize('SpdxDocument'));
    assert.equal(byId.get('pkg')?.size, byId.get('lib')?.size);
    assert.ok((byId.get('a')?.size ?? 0) < tierSize('software_File'));
    assert.equal(byId.get('deep')?.depth, 3);
    assert.ok((byId.get('deep')?.size ?? 0) < (byId.get('a')?.size ?? 0));
    const factors = [0, 1, 2, 3, 4, 5, 9].map(depthFactor);
    assert.equal(factors[0], 1);
    factors.forEach((factor, depth) => {
      assert.ok(factor > 0 && factor <= (factors[depth - 1] ?? 1), `depth ${depth}`);
    });
  });

  it('gives every node of a graph with many separate parts the depth and parent of a level-by-level walk', () => {
    const walk = (elements: GraphElements): { depth: Map<string, number>; parent: Map<string, string> } => {
      const ids = elements.nodes.map((entry) => entry.data.id);
      const links = (directed: boolean): Map<string, string[]> => {
        const map = new Map(ids.map((id) => [id, [] as string[]]));
        for (const { data } of elements.edges) {
          if (data.source === data.target) continue;
          map.get(data.source)?.push(data.target);
          if (!directed) map.get(data.target)?.push(data.source);
        }
        return map;
      };
      const depth = new Map<string, number>();
      const parent = new Map<string, string>();
      const levels: string[][] = [];
      const reach = (id: string, level: number, from?: string): void => {
        depth.set(id, level);
        if (from !== undefined) parent.set(id, from);
        (levels[level] ??= []).push(id);
      };
      const all = (map: Map<string, string[]>, start: number): void => {
        for (let level = start; level < levels.length; level += 1) {
          for (const id of levels[level] ?? []) for (const next of map.get(id) ?? []) if (!depth.has(next)) reach(next, level + 1, id);
        }
      };
      const targets = new Set(elements.edges.filter(({ data }) => data.source !== data.target).map(({ data }) => data.target));
      const documents = elements.nodes.filter((entry) => entry.data.order === 0);
      for (const root of documents.length > 0 ? documents : elements.nodes.filter((entry) => !targets.has(entry.data.id))) reach(root.data.id, 0);
      all(links(true), 0);
      all(links(false), 0);
      for (const id of ids) {
        if (depth.has(id)) continue;
        reach(id, 1);
        all(links(false), 1);
      }
      return { depth, parent };
    };
    let seed = 7;
    const random = (below: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % below;
    };
    for (let round = 0; round < 40; round += 1) {
      const count = 5 + random(60);
      const nodes = Array.from({ length: count }, (_, index) => node(`n${index}`, index, round % 3 === 0 && index === 0 ? { order: 0 } : {}));
      const edges = Array.from({ length: random(count) }, () => edge(`n${random(count)}`, `n${random(count)}`));
      const unique = [...new Map(edges.map((entry) => [entry.data.id, entry])).values()];
      const graph = { nodes, edges: unique };
      const info = depthOf(graph);
      const expected = walk(graph);
      assert.deepEqual(new Map([...info.depth].sort()), new Map([...expected.depth].sort()), `round ${round}`);
      assert.deepEqual(new Map([...info.parent].sort()), new Map([...expected.parent].sort()), `round ${round}`);
    }
  });

  it('makes one more depth eligible for a label at each halving of the camera ratio', () => {
    assert.equal(labelDepth(2, 1), 2);
    assert.equal(labelDepth(2, 2), 2);
    assert.equal(labelDepth(2, 0.5), 3);
    assert.equal(labelDepth(2, 0.26), 3);
    assert.equal(labelDepth(2, 0.25), 4);
  });
});

describe('depth limit', () => {
  const info = depthOf(tree);

  it('hides the nodes below the limit and counts them on the nearest drawn ancestor', () => {
    const cut = limitDepth(tree, info, 1);
    assert.deepEqual(cut.elements.nodes.map((entry) => entry.data.id), ['doc', 'pkg', 'lib']);
    assert.deepEqual(Object.fromEntries(cut.badges), { pkg: 3 });
    assert.equal(cut.elements.nodes.find((entry) => entry.data.id === 'pkg')?.data.badge, 3);
    assert.equal(cut.hidden, 3);
    assert.deepEqual(cut.elements.edges.map((entry) => entry.data.id), ['doc-pkg', 'doc-lib']);
    assert.equal(limitDepth(tree, info, null).elements, tree);
  });

  it('draws the children of an expanded node and moves the rest of the count down', () => {
    const cut = limitDepth(tree, info, 1, expandMore(NO_EXPANSION, 'pkg'));
    assert.deepEqual(cut.elements.nodes.map((entry) => entry.data.id), ['doc', 'pkg', 'lib', 'a', 'b']);
    assert.deepEqual(Object.fromEntries(cut.badges), { a: 1 });
    assert.equal(cut.elements.nodes.find((entry) => entry.data.id === 'a')?.data.zone, 'revealed');
    assert.ok(cut.elements.edges.some((entry) => entry.data.id === 'lib-b'));
    assert.deepEqual(ancestorsOf(info, 'deep'), ['a', 'pkg', 'doc']);
  });

  it('reveals an expansion a capped number of children at a time and says how many are left', () => {
    const many: GraphElements = {
      nodes: [node('doc', 0, { order: 0, type: 'SpdxDocument' }), node('pkg', 1, { type: 'software_Package' })],
      edges: [edge('doc', 'pkg')],
    };
    for (let file = 0; file < EXPANSION_CAP + 30; file += 1) {
      many.nodes.push(node(`f${file}`, 2 + file));
      many.edges.push(edge('pkg', `f${file}`));
    }
    const wide = depthOf(many);
    const closed = limitDepth(many, wide, 1);
    assert.equal(closed.elements.nodes.find((entry) => entry.data.id === 'pkg')?.data.collapsed, EXPANSION_CAP + 30);
    const once = limitDepth(many, wide, 1, expandMore(NO_EXPANSION, 'pkg'));
    assert.equal(once.elements.nodes.length, 2 + EXPANSION_CAP);
    assert.equal(once.elements.nodes.find((entry) => entry.data.id === 'pkg')?.data.collapsed, 30);
    const twice = limitDepth(many, wide, 1, expandMore(expandMore(NO_EXPANSION, 'pkg'), 'pkg'));
    assert.equal(twice.elements.nodes.length, many.nodes.length);
    assert.equal(twice.elements.nodes.find((entry) => entry.data.id === 'pkg')?.data.collapsed, undefined);
  });

  it('expands only the children over one relationship type and direction', () => {
    const typed = (source: string, target: string, label: string): GraphElements['edges'][number] => ({ data: { ...edge(source, target).data, id: `${source}-${label}-${target}`, label } });
    const mixed: GraphElements = {
      nodes: [node('doc', 0, { order: 0, type: 'SpdxDocument' }), node('pkg', 1, { type: 'software_Package' }), node('f1', 2), node('f2', 3), node('dep', 4), node('tool', 5)],
      edges: [edge('doc', 'pkg'), edge('pkg', 'f1'), edge('pkg', 'f2'), typed('pkg', 'f2', 'generates'), typed('pkg', 'dep', 'dependsOn'), typed('tool', 'pkg', 'generates')],
    };
    const levels = depthOf(mixed);
    assert.equal(levels.parent.get('tool'), 'pkg');
    const closed = limitDepth(mixed, levels, 1).elements.nodes.find((entry) => entry.data.id === 'pkg')?.data;
    assert.equal(closed?.collapsed, 4);
    assert.deepEqual(closed?.collapsedBy, [
      { type: 'contains', direction: 'out', count: 2 },
      { type: 'dependsOn', direction: 'out', count: 1 },
      { type: 'generates', direction: 'in', count: 1 },
      { type: 'generates', direction: 'out', count: 1 },
    ]);
    const ids = (cut: GraphElements): string[] => cut.nodes.map((entry) => entry.data.id);
    const contains = limitDepth(mixed, levels, 1, expandMore(NO_EXPANSION, 'pkg', { type: 'contains', direction: 'out' })).elements;
    assert.deepEqual(ids(contains), ['doc', 'pkg', 'f1', 'f2']);
    assert.deepEqual(contains.nodes.find((entry) => entry.data.id === 'pkg')?.data.collapsedBy, [
      { type: 'dependsOn', direction: 'out', count: 1 },
      { type: 'generates', direction: 'in', count: 1 },
    ]);
    assert.deepEqual(ids(limitDepth(mixed, levels, 1, expandMore(NO_EXPANSION, 'pkg', { type: 'generates', direction: 'in' })).elements), ['doc', 'pkg', 'tool']);
    assert.deepEqual(ids(limitDepth(mixed, levels, 1, expandMore(NO_EXPANSION, 'pkg', { type: 'generates', direction: 'out' })).elements), ['doc', 'pkg', 'f2']);
    assert.deepEqual(ids(limitDepth(mixed, levels, 1, expandMore(NO_EXPANSION, 'pkg')).elements), ids(mixed));
  });

  it('tells apart a node whose name starts with the name of another', () => {
    const prefix: GraphElements = {
      nodes: [node('doc', 0, { order: 0, type: 'SpdxDocument' }), node('n1', 1), node('n12', 2), node('c1', 3), node('c12', 4)],
      edges: [edge('doc', 'n1'), edge('doc', 'n12'), edge('n1', 'c1'), edge('n12', 'c12')],
    };
    const other = expandMore(NO_EXPANSION, 'n12', { type: 'contains', direction: 'out' });
    const drawn = (expansion: Expansion): string[] => limitDepth(prefix, depthOf(prefix), 1, expansion).elements.nodes.map((entry) => entry.data.id);
    assert.deepEqual(drawn(other), ['doc', 'n1', 'n12', 'c12']);
    assert.deepEqual(drawn(collapseAt(other, 'n1')), ['doc', 'n1', 'n12', 'c12']);
    assert.deepEqual(drawn(collapseAt(other, 'n12')), ['doc', 'n1', 'n12']);
  });

  it('counts each legend type in the scene and in the whole view', () => {
    const cut = limitDepth(tree, info, 1).elements;
    assert.deepEqual(typeLegend(cut, tree).map((entry) => [entry.type, entry.count, entry.total]), [['software_Package', 2, 2], ['SpdxDocument', 1, 1]]);
    assert.deepEqual(typeLegend(tree, tree).find((entry) => entry.type === 'software_File'), { type: 'software_File', color: '#4d5560', shape: 'ellipse', count: 3, total: 3 });
    assert.equal(typeLegend(cut)[0]?.total, undefined);
  });

  it('keeps a pinned node clear below the depth value', () => {
    const cut = limitDepth(tree, info, 1, { counts: new Map(), pinned: new Set(['a', 'deep']) });
    assert.deepEqual(cut.elements.nodes.map((entry) => entry.data.id), ['doc', 'pkg', 'lib', 'a', 'deep']);
    assert.ok(cut.elements.edges.some((entry) => entry.data.id === 'a-deep'));
  });

  it('draws no ghost at a whole depth value', () => {
    for (const value of [1, 2]) {
      const cut = limitDepth(tree, info, value);
      assert.equal(cut.ghosts, 0);
      assert.equal(cut.elements.nodes.some((entry) => entry.data.zone === 'ghost'), false);
      assert.equal(withoutGhosts(cut.elements), cut.elements);
    }
    assert.deepEqual(limitDepth(tree, info, 2).elements.nodes.map((entry) => entry.data.id), ['doc', 'pkg', 'lib', 'a', 'b']);
    assert.deepEqual(Object.fromEntries(limitDepth(tree, info, 2).badges), { a: 1 });
  });

  it('draws the next depth as ghosts while the value has a fraction and puts the badges on them', () => {
    for (const value of [1.1, 1.5, 1.9]) {
      const cut = limitDepth(tree, info, value);
      assert.deepEqual(cut.elements.nodes.filter((entry) => entry.data.zone === 'ghost').map((entry) => entry.data.id), ['a', 'b']);
      assert.equal(cut.ghosts, 2);
      assert.equal(cut.hidden, 1);
      assert.deepEqual(Object.fromEntries(cut.badges), { a: 1 });
      assert.equal(cut.elements.nodes.find((entry) => entry.data.id === 'a')?.data.badge, 1);
      assert.equal(cut.elements.nodes.find((entry) => entry.data.id === 'pkg')?.data.badge, undefined);
      assert.equal(cut.elements.nodes.find((entry) => entry.data.id === 'pkg')?.data.collapsed, 2);
      assert.deepEqual(cut.elements.edges.map((entry) => entry.data.id), ['doc-pkg', 'doc-lib', 'pkg-a', 'pkg-b', 'lib-b']);
      assert.deepEqual(withoutGhosts(cut.elements).nodes.map((entry) => entry.data.id), ['doc', 'pkg', 'lib']);
      assert.deepEqual(withoutGhosts(cut.elements).edges.map((entry) => entry.data.id), ['doc-pkg', 'doc-lib']);
    }
    assert.equal(withoutGhosts(tree), tree);
  });

  it('keeps a pinned or an expanded node of the next depth clear while the others are ghosts', () => {
    const pinned = limitDepth(tree, info, 1.5, { counts: new Map(), pinned: new Set(['a']) });
    assert.equal(pinned.elements.nodes.find((entry) => entry.data.id === 'a')?.data.zone, 'revealed');
    assert.equal(pinned.elements.nodes.find((entry) => entry.data.id === 'b')?.data.zone, 'ghost');
    const expanded = limitDepth(tree, info, 1.5, expandMore(NO_EXPANSION, 'pkg'));
    assert.equal(expanded.ghosts, 0);
    assert.equal(expanded.elements.nodes.find((entry) => entry.data.id === 'b')?.data.zone, 'revealed');
  });

  it('maps a depth value to the opacity of each depth: clear, faded under the fraction, or not drawn', () => {
    const at = (value: number | null): string[] => [0, 1, 2, 3, 4].map((level) => {
      const opacity = levelOpacity(level, value);
      return opacity === 1 ? 'clear' : opacity === 0 ? 'hidden' : 'faded';
    });
    assert.deepEqual(at(1), ['clear', 'clear', 'hidden', 'hidden', 'hidden']);
    assert.deepEqual(at(1.1), ['clear', 'clear', 'faded', 'hidden', 'hidden']);
    assert.deepEqual(at(1.9), ['clear', 'clear', 'faded', 'hidden', 'hidden']);
    assert.deepEqual(at(2), ['clear', 'clear', 'clear', 'hidden', 'hidden']);
    assert.deepEqual(at(2.25), ['clear', 'clear', 'clear', 'faded', 'hidden']);
    assert.deepEqual(at(0.5), ['clear', 'faded', 'hidden', 'hidden', 'hidden']);
    assert.deepEqual(at(null), ['clear', 'clear', 'clear', 'clear', 'clear']);
    const ramp = [0.1, 0.25, 0.5, 0.75, 0.9].map((fraction) => levelOpacity(2, 1 + fraction));
    ramp.forEach((opacity, place) => {
      assert.ok(opacity > (ramp[place - 1] ?? 0));
      assert.ok(opacity < [0.1, 0.25, 0.5, 0.75, 0.9][place]!);
    });
    assert.deepEqual(splitDepth(1), { whole: 1, fraction: 0, frontier: 1 });
    assert.deepEqual(splitDepth(1.5), { whole: 1, fraction: 0.5, frontier: 2 });
    assert.deepEqual(splitDepth(2), { whole: 2, fraction: 0, frontier: 2 });
  });

  it('asks for a new scene only when the value reaches or leaves a whole depth', () => {
    assert.equal(sameDepthScene(1.1, 1.9), true);
    assert.equal(sameDepthScene(1, 1), true);
    assert.equal(sameDepthScene(1, 1.1), false);
    assert.equal(sameDepthScene(1.9, 2), false);
    assert.equal(sameDepthScene(1.9, 2.1), false);
    assert.equal(sameDepthScene(null, null), true);
    assert.equal(wholeIfNear(2.0000000000000004), 2);
    assert.equal(wholeIfNear(1.9999999999), 2);
    assert.equal(wholeIfNear(1.999), 1.999);
    assert.equal(sameDepthScene(2, null), false);
  });

  it('settles a continuous value on the nearest whole depth', () => {
    assert.equal(snapDepth(1.4, 5), 1);
    assert.equal(snapDepth(1.5, 5), 2);
    assert.equal(snapDepth(4.6, 5), null);
    assert.equal(snapDepth(0.2, 5), 1);
  });

  it('opens a large document at the deepest limit that stays under the cap', () => {
    assert.equal(startLimit(info), null);
    assert.equal(startLimit(info, 5), 2);
    assert.equal(startLimit(info, 3), 1);
    assert.equal(startLimit(info, 1), 1);
  });

  it('steps between 1 and All', () => {
    assert.equal(stepLimit(null, -1, 5), 4);
    assert.equal(stepLimit(4, 1, 5), null);
    assert.equal(stepLimit(1, -1, 5), 1);
    assert.equal(stepLimit(null, 1, 5), null);
    assert.equal(stepLimit(null, -1, 1), null);
  });
});

describe('depth control', () => {
  it('shows at most seven numbered steps and All, and rests the thumb on the last numbered step', () => {
    assert.deepEqual(depthSteps(3), [1, 2, null]);
    assert.deepEqual(depthSteps(1), [null]);
    assert.deepEqual(depthSteps(12), [1, 2, 3, 4, 5, 6, 7, null]);
    const steps = depthSteps(12);
    assert.equal(thumbPlace(steps, 3), 2);
    assert.equal(thumbPlace(steps, 9), 6);
    assert.equal(thumbPlace(steps, null), 7);
    assert.equal(valueAtPlace(steps, 12, 0), 1);
    assert.equal(valueAtPlace(steps, 12, 2.5), 3.5);
    assert.equal(valueAtPlace(steps, 12, 6), 7);
    assert.equal(valueAtPlace(steps, 12, 6.5), 9.5);
    assert.equal(valueAtPlace(steps, 12, 7), 12);
    for (const value of [1, 3.5, 7, 9.5, 12]) assert.equal(valueAtPlace(steps, 12, placeOfValue(steps, 12, value)), value);
    assert.equal(placeOfValue(steps, 12, null), 7);
    assert.equal(depthValueText('en', { max: 5, limit: 2, disabled: false }), 'Depth 2 of 5');
    assert.equal(depthValueText('en', { max: 5, limit: null, disabled: false }), 'All depths');
    assert.equal(depthValueText('ja', { max: 5, limit: null, disabled: false }), 'すべての深さ');
  });

  it('opens a large document reduced, follows the control, expands a node, and reveals a table row', (t) => {
    const source = parseDocument(largeGraph());
    assert.equal(graphElements(source, { query: '', type: '' }).nodes.length, 1051);
    const { document, root, seen, fades, click, drawn, ghosts, node, pick, wheel, slider } = page(largeGraph());
    const counts = (): string => root.querySelector('[data-role="counts"]')?.textContent ?? '';

    assert.equal(drawn(), 71);
    assert.equal(ghosts(), 0);
    assert.equal(fades.at(-1), 2);
    assert.equal(slider.getAttribute('role'), 'slider');
    assert.equal(slider.getAttribute('aria-valuetext'), 'Depth 2 of 3');
    assert.equal(slider.getAttribute('aria-disabled'), 'false');
    assert.equal(slider.textContent, '');
    assert.deepEqual(steps(root), ['1', '2', 'all']);
    assert.equal(root.querySelector('[data-role="depth-step"][data-current="true"]')?.getAttribute('data-step'), '2');
    assert.match(counts(), /Showing 71 of 1,?051 nodes · depth 2/);
    const badged = seen.at(-1)?.nodes.filter((entry) => entry.data.badge === 20).map((entry) => entry.data.label);
    assert.equal(badged?.length, 49);
    assert.equal(badged?.includes('pkg-0'), false);
    assert.match(counts(), /^Nodes 71 \/ edges 70 · /);

    click('[data-role="depth-step"][data-step="1"]');
    assert.equal(drawn(), 2);
    assert.equal(ghosts(), 0);
    assert.equal(seen.at(-1)?.nodes.length, 2);
    assert.equal(fades.at(-1), 1);
    assert.match(counts(), /Showing 2 of 1,?051 nodes · depth 1/);
    assert.equal(slider.getAttribute('aria-valuetext'), 'Depth 1 of 3');

    t.mock.timers.enable({ apis: ['setTimeout'] });
    notch(slider);
    assert.equal(fades.at(-1), 1.25);
    assert.equal(seen.at(-1)?.nodes.length, 71);
    assert.equal(ghosts(), 69);
    assert.match(counts(), /Showing 2 of 1,?051 nodes · depth 1/);
    const laidOut = seen.length;
    notch(slider);
    assert.equal(fades.at(-1), 1.5);
    assert.equal(seen.length, laidOut);
    assert.equal(slider.getAttribute('data-moving'), 'true');
    assert.equal(slider.getAttribute('aria-valuetext'), 'Depth 1 of 3');
    t.mock.timers.runAll();
    t.mock.timers.reset();
    assert.equal(slider.getAttribute('data-moving'), 'false');
    assert.equal(slider.getAttribute('aria-valuetext'), 'Depth 2 of 3');
    assert.equal(fades.at(-1), 2);
    click('[data-role="depth-step"][data-step="1"]');
    slider.dispatchEvent(Object.assign(domEvent(document, 'keydown', { cancelable: true }), { key: 'ArrowUp' }));
    assert.equal(slider.getAttribute('aria-valuetext'), 'Depth 1 of 3');
    t.mock.timers.enable({ apis: ['setTimeout'] });
    for (let step = 0; step < 4; step += 1) notch(slider);
    t.mock.timers.reset();
    assert.equal(fades.at(-1), 2);
    assert.equal(ghosts(), 0);
    assert.equal(drawn(), 71);
    wheel(1);
    assert.equal(drawn(), 71);
    assert.equal(root.querySelector('[data-role="depth-step"][data-current="true"]')?.getAttribute('data-step'), '2');
    wheel(1);
    assert.equal(drawn(), 1051);
    assert.equal(fades.at(-1), null);
    assert.equal(slider.getAttribute('aria-valuetext'), 'All depths');
    assert.doesNotMatch(counts(), /depth/);
    click('button[data-lang="ja"]');
    assert.equal(slider.getAttribute('aria-valuetext'), 'すべての深さ');
    click('button[data-lang="en"]');
    click('[data-role="depth-step"][data-step="2"]');

    pick('pkg-3');
    const expand = root.querySelector('button[data-role="popup-expand"]');
    assert.equal(expand?.textContent, 'Expand +20');
    click('button[data-role="popup-expand"]');
    assert.equal(drawn(), 91);
    assert.equal(root.querySelector('button[data-role="popup-expand"]'), null);
    const legendCount = (type: string): Element | null | undefined => root.querySelector(`[data-role="legend-type"][data-node-type="${type}"]`)?.querySelector('.legend-count');
    assert.equal(legendCount('software_File')?.textContent, '40 / 1,000');
    assert.equal(legendCount('software_File')?.getAttribute('title'), '40 of 1,000 shown');
    assert.equal(legendCount('software_Package')?.textContent, '50');
    t.mock.timers.enable({ apis: ['setTimeout'] });
    notch(slider);
    t.mock.timers.reset();
    assert.equal(node('file-3-0')?.zone, 'revealed');
    assert.equal(node('file-4-0')?.zone, 'ghost');
    click('[data-role="depth-step"][data-step="2"]');

    pick('pkg-5');
    assert.equal(root.querySelector('button[data-role="popup-expand"]')?.textContent, 'Expand +20');
    click('button[data-role="mode-edit"]');
    assert.equal(root.querySelector('[data-role="graph-popup"]'), null);
    assert.equal(root.querySelector('#inspector button[data-role="inspector-expand"]')?.textContent, 'Expand +20');
    click('#inspector button[data-role="inspector-expand"]');
    assert.equal(drawn(), 111);
    assert.equal(root.querySelector('#inspector button[data-role="inspector-expand"]'), null);
    click('button[data-role="undo"]');
    assert.equal(drawn(), 91);
    click('button[data-role="mode-view"]');
    assert.equal(root.querySelector('button[data-role="popup-expand"]')?.textContent, 'Expand +20');

    const search = root.querySelector('input[data-role="search"]') as HTMLInputElement;
    search.value = 'file-7-4';
    search.dispatchEvent(domEvent(document, 'input'));
    assert.equal(slider.getAttribute('aria-disabled'), 'true');
    assert.ok(node('file-7-4'));
    click('button[data-role="tab"][data-tab="files"]');
    const fileRow = root.querySelector('tbody tr');
    assert.ok(fileRow);
    fileRow.dispatchEvent(domEvent(document, 'click', { bubbles: true }));
    search.value = '';
    search.dispatchEvent(domEvent(document, 'input'));
    assert.equal(slider.getAttribute('aria-disabled'), 'false');
    assert.equal(drawn(), 92);
    assert.equal(node('file-7-4')?.zone, 'revealed');

    click('[data-role="depth-step"][data-step="1"]');
    click('[data-role="depth-step"][data-step="2"]');
    assert.equal(drawn(), 71);
    click('button[data-role="view-graph"]');
    assert.equal(slider.getAttribute('aria-disabled'), 'true');
    assert.ok(drawn() > DAGRE_BUDGET);
    assert.equal(fades.at(-1), null);
    const layout = root.querySelector('select[data-role="layout"]') as HTMLSelectElement;
    const radial = layout.querySelector<HTMLOptionElement>('option[value="concentric"]');
    assert.ok(radial);
    radial.selected = true;
    layout.dispatchEvent(domEvent(document, 'change'));
    assert.match(counts(), /Too large for the chosen layout, so drawn in depth columns/);
  });

  it('shows at most seven numbered steps and All', () => {
    const chain: Record<string, unknown>[] = Array.from({ length: 13 }, (_, at) => ({ type: 'software_Package', spdxId: `urn:p${at}`, name: `p${at}` }));
    for (let at = 0; at < 12; at += 1) chain.push({ type: 'Relationship', spdxId: `urn:c${at}`, relationshipType: 'contains', from: `urn:p${at}`, to: [`urn:p${at + 1}`] });
    const { document, root, slider, node, click } = page(documentJson([{ type: 'SpdxDocument', spdxId: 'urn:doc', name: 'doc', rootElement: ['urn:p0'] }, ...chain]));
    const current = (): string | null | undefined => root.querySelector('[data-role="depth-step"][data-current="true"]')?.getAttribute('data-step');
    assert.deepEqual(steps(root), ['1', '2', '3', '4', '5', '6', '7', 'all']);
    assert.equal(current(), 'all');
    const sizes = Array.from({ length: 13 }, (_, at) => node(`p${at}`)?.size ?? 0);
    sizes.forEach((size, at) => {
      assert.ok(size > 0 && size <= (sizes[at - 1] ?? size), `p${at}: ${sizes.join(', ')}`);
    });
    slider.dispatchEvent(Object.assign(domEvent(document, 'keydown', { cancelable: true }), { key: 'ArrowUp' }));
    assert.equal(slider.getAttribute('aria-valuetext'), 'Depth 12 of 13');
    assert.equal(current(), '7');
    click('[data-role="depth-step"][data-step="1"]');
    click('button[data-role="tab"][data-tab="packages"]');
    const row = [...root.querySelectorAll('tbody tr')].find((entry) => entry.textContent?.includes('p5'));
    assert.ok(row);
    row.dispatchEvent(domEvent(document, 'click', { bubbles: true }));
    assert.deepEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].map((label) => node(label)?.zone), ['revealed', 'revealed', 'revealed', 'revealed', 'revealed', undefined]);
  });

  it('draws the next depth as ghosts while the wheel moves, with the count of each hidden subtree', (t) => {
    const { root, click, node, ghosts, slider } = page(threeDeep);
    click('[data-role="depth-step"][data-step="1"]');
    t.mock.timers.enable({ apis: ['setTimeout'] });
    notch(slider);
    t.mock.timers.reset();
    assert.equal(ghosts(), 2);
    assert.equal(node('a')?.zone, 'ghost');
    assert.equal(node('a')?.badge, 2);
    assert.equal(node('r')?.collapsed, 2);
    assert.match(root.querySelector('[data-role="counts"]')?.textContent ?? '', /^Nodes 2 \/ edges 1 · .*Showing 2 of 6 nodes · depth 1/);
    assert.equal(thumbTop(root), thumbPercentOfPlace(0.25));
  });

  it('follows a pointer slide between the steps and settles on the nearest depth', () => {
    const { document, slider, fades, ghosts, root } = page(threeDeep);
    const pointer = (type: string, clientY: number): void => {
      slider.dispatchEvent(Object.assign(domEvent(document, type), { clientY, pointerId: 1 }));
    };
    const rectOffWholeDepth = { top: 100.5, height: 90.3 };
    slider.getBoundingClientRect = () => rectOffWholeDepth as DOMRect;
    pointer('pointerdown', rectOffWholeDepth.top + rectOffWholeDepth.height / 2);
    assert.equal(fades.at(-1), 2);
    assert.equal(ghosts(), 0);
    slider.getBoundingClientRect = () => ({ top: 0, height: THREE_DEEP_STEPS * STEP_PX }) as DOMRect;
    pointer('pointermove', clientYOfPlace(0.5));
    assert.equal(fades.at(-1), 1.5);
    pointer('pointermove', clientYOfPlace(2.4));
    assert.ok(Math.abs(thumbTop(root) - thumbPercentOfPlace(2)) < 1e-6, String(thumbTop(root)));
    pointer('pointermove', clientYOfPlace(1.2));
    assert.ok(Math.abs((fades.at(-1) ?? 0) - 2.2) < 1e-9, String(fades.at(-1)));
    assert.ok(Math.abs(thumbTop(root) - thumbPercentOfPlace(1.2)) < 1e-6, String(thumbTop(root)));
    pointer('pointerup', clientYOfPlace(1.2));
    assert.equal(slider.getAttribute('aria-valuetext'), 'Depth 2 of 3');
  });

  it('counts each legend type in the scene and in the whole document', () => {
    const { root, click } = page(threeDeep);
    click('[data-role="depth-step"][data-step="2"]');
    const legendCount = (type: string): Element | null | undefined => root.querySelector(`[data-role="legend-type"][data-node-type="${type}"]`)?.querySelector('.legend-count');
    assert.equal(legendCount('software_File')?.textContent, '2 / 4');
    assert.equal(legendCount('software_File')?.getAttribute('title'), '2 of 4 shown');
    assert.equal(legendCount('software_Package')?.textContent, '1');
  });
});

describe('depth on the graph page', () => {
  it('sizes a node by its tier and its depth, never by its edge count', () => {
    const { node } = page(documentJson([
      { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'doc', rootElement: ['urn:r'] },
      ...['r', 'p', 'q'].map((name) => ({ type: 'software_Package', spdxId: `urn:${name}`, name })),
      ...['h', 'g', 'x'].map((name) => ({ type: 'software_File', spdxId: `urn:${name}`, name })),
      { type: 'Relationship', spdxId: 'urn:r-dep', relationshipType: 'dependsOn', from: 'urn:r', to: ['urn:p', 'urn:q'] },
      { type: 'Relationship', spdxId: 'urn:r-h', relationshipType: 'contains', from: 'urn:r', to: ['urn:h'] },
      { type: 'Relationship', spdxId: 'urn:p-g', relationshipType: 'contains', from: 'urn:p', to: ['urn:g'] },
      { type: 'Relationship', spdxId: 'urn:q-x', relationshipType: 'generates', from: 'urn:q', to: ['urn:x', 'urn:h', 'urn:g'] },
    ]));
    const size = (label: string): number => node(label)?.size ?? 0;
    assert.equal(size('doc'), tierSize('SpdxDocument'));
    assert.equal(size('p'), size('q'), 'q has two more edges than p');
    assert.ok(size('r') > size('p'));
    assert.ok(size('g') < size('h'));
  });

  it('draws a node that the document does not reach one depth below the document, and reveals its row without pinning another part', () => {
    const { document, root, click, node } = page(documentJson([
      { type: 'software_File', spdxId: 'urn:x', name: 'x' },
      { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'doc', rootElement: ['urn:r'] },
      { type: 'software_Package', spdxId: 'urn:r', name: 'r' },
      ...['lone', 'pair', 'pair-child'].map((name) => ({ type: 'software_File', spdxId: `urn:${name}`, name })),
      { type: 'Relationship', spdxId: 'urn:r-x', relationshipType: 'contains', from: 'urn:r', to: ['urn:x'] },
      { type: 'Relationship', spdxId: 'urn:lone-pair', relationshipType: 'contains', from: 'urn:lone', to: ['urn:pair'] },
      { type: 'Relationship', spdxId: 'urn:pair-child', relationshipType: 'contains', from: 'urn:pair', to: ['urn:pair-child'] },
    ]));
    assert.deepEqual(['lone', 'pair', 'pair-child'].map((label) => node(label)?.depth), [1, 2, 3]);
    assert.deepEqual(steps(root), ['1', '2', 'all']);
    click('[data-role="depth-step"][data-step="1"]');
    assert.equal(node('lone')?.badge, 2);
    assert.equal(node('pair'), undefined);
    assert.equal(node('r')?.badge, 1);
    click('button[data-role="tab"][data-tab="files"]');
    const row = [...root.querySelectorAll('tbody tr')].find((entry) => entry.textContent?.includes('pair-child'));
    assert.ok(row);
    row.dispatchEvent(domEvent(document, 'click', { bubbles: true }));
    assert.deepEqual(['pair', 'pair-child'].map((label) => node(label)?.zone), ['revealed', 'revealed']);
    assert.equal(node('x'), undefined, 'x comes first in @graph, but no edge joins it to lone');
  });

  it('roots at the nodes with no incoming edge when there is no document', () => {
    const { root, node } = page(documentJson([
      ...['a', 'b', 'c', 'd', 'e'].map((name) => ({ type: 'software_File', spdxId: `urn:${name}`, name })),
      { type: 'Relationship', spdxId: 'urn:a-b', relationshipType: 'contains', from: 'urn:a', to: ['urn:b'] },
      { type: 'Relationship', spdxId: 'urn:b-c', relationshipType: 'contains', from: 'urn:b', to: ['urn:c'] },
      { type: 'Relationship', spdxId: 'urn:d-c', relationshipType: 'contains', from: 'urn:d', to: ['urn:c'] },
      { type: 'Relationship', spdxId: 'urn:c-e', relationshipType: 'contains', from: 'urn:c', to: ['urn:e'] },
    ]));
    assert.deepEqual(['a', 'b', 'c', 'd', 'e'].map((label) => node(label)?.depth), [0, 1, 1, 0, 2]);
    assert.deepEqual(steps(root), ['1', 'all']);
  });

  it('expands a capped count, one relationship type and direction, and collapses only the node it names', () => {
    const files = Array.from({ length: EXPANSION_CAP + 10 }, (_, at) => ({ type: 'software_File', spdxId: `urn:f${at}`, name: `f${at}` }));
    const { document, root, seen, click, drawn, node, pick } = page(documentJson([
      { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'doc', rootElement: ['urn:r', 'urn:q'] },
      { type: 'software_Package', spdxId: 'urn:r', name: 'r' },
      ...files.slice(0, 8),
      { type: 'software_Package', spdxId: 'urn:q', name: 'q' },
      ...files.slice(8),
      { type: 'software_Package', spdxId: 'urn:tool', name: 'tool' },
      { type: 'software_File', spdxId: 'urn:g', name: 'g' },
      { type: 'software_File', spdxId: 'urn:deep', name: 'deep' },
      { type: 'Relationship', spdxId: 'urn:r-files', relationshipType: 'contains', from: 'urn:r', to: files.map((file) => file.spdxId) },
      { type: 'Relationship', spdxId: 'urn:f0-deep', relationshipType: 'contains', from: 'urn:f0', to: ['urn:deep'] },
      { type: 'Relationship', spdxId: 'urn:q-g', relationshipType: 'contains', from: 'urn:q', to: ['urn:g'] },
      { type: 'Relationship', spdxId: 'urn:tool-q', relationshipType: 'generates', from: 'urn:tool', to: ['urn:q'] },
      { type: 'software_File', spdxId: 'urn:o1', name: 'o1' },
      { type: 'software_File', spdxId: 'urn:o2', name: 'o2' },
      { type: 'Relationship', spdxId: 'urn:q-o', relationshipType: 'generates', from: 'urn:q', to: ['urn:o1', 'urn:o2'] },
    ]));
    const expandText = (): string | null | undefined => root.querySelector('button[data-role="popup-expand"]')?.textContent;
    const choice = (): HTMLSelectElement | null => root.querySelector('select[data-role="popup-expand-type"]');
    click('[data-role="depth-step"][data-step="1"]');
    assert.equal(drawn(), 3);

    pick('r');
    assert.equal(expandText(), `Expand +${EXPANSION_CAP}`);
    click('button[data-role="popup-expand"]');
    assert.equal(drawn(), 3 + EXPANSION_CAP);
    assert.equal(expandText(), 'Expand +10');
    pick('f0');
    click('button[data-role="popup-expand"]');
    assert.ok(node('deep'));

    const expandOver = (option: string): void => {
      const wanted = [...(choice()?.querySelectorAll('option') ?? [])].find((entry) => entry.textContent === option);
      wanted?.setAttribute('selected', '');
      choice()?.dispatchEvent(domEvent(document, 'change'));
      click('button[data-role="popup-expand"]');
    };
    const options = (): (string | null)[] => [...(choice()?.querySelectorAll('option') ?? [])].map((option) => option.textContent);
    pick('q');
    assert.deepEqual(options(), ['Any relationship (4)', 'generates → (2)', 'contains → (1)', '← generates (1)']);
    expandOver('← generates (1)');
    assert.ok(seen.at(-1)?.edges.some((entry) => entry.data.source === node('tool')?.id && entry.data.target === node('q')?.id));
    assert.equal(node('g'), undefined);
    assert.equal(node('o1'), undefined);
    assert.equal(expandText(), 'Expand +3');
    expandOver('generates → (2)');
    assert.ok(node('o1'));
    assert.equal(expandText(), 'Expand +1');
    assert.equal(choice(), null);

    assert.ok(node('q')?.id.startsWith(node('r')?.id ?? '-'), 'the id of q starts with the id of r');
    pick('r');
    click('button[data-role="popup-collapse"]');
    assert.equal(node('f0'), undefined);
    assert.equal(node('deep'), undefined);
    assert.ok(node('tool'));
    pick('q');
    click('button[data-role="popup-collapse"]');
    assert.equal(node('tool'), undefined);
  });
});

const threeDeep = documentJson([
  { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'doc', rootElement: ['urn:r'] },
  { type: 'software_Package', spdxId: 'urn:r', name: 'r' },
  ...['a', 'b', 'a1', 'a2'].map((name) => ({ type: 'software_File', spdxId: `urn:${name}`, name })),
  { type: 'Relationship', spdxId: 'urn:r-ab', relationshipType: 'contains', from: 'urn:r', to: ['urn:a', 'urn:b'] },
  { type: 'Relationship', spdxId: 'urn:a-a12', relationshipType: 'contains', from: 'urn:a', to: ['urn:a1', 'urn:a2'] },
]);

const THREE_DEEP_STEPS = 3;
const STEP_PX = 10;
const clientYOfPlace = (place: number): number => (place + 0.5) * STEP_PX;
const thumbPercentOfPlace = (place: number): number => ((place + 0.5) / THREE_DEEP_STEPS) * 100;

function steps(root: HTMLElement): (string | null)[] {
  return [...root.querySelectorAll('[data-role="depth-step"]')].map((step) => step.getAttribute('data-step'));
}

function thumbTop(root: HTMLElement): number {
  return Number.parseFloat(root.querySelector<HTMLElement>('[data-role="depth-thumb"]')?.style.top ?? '');
}

function notch(slider: HTMLElement): void {
  const owner = slider.ownerDocument;
  slider.dispatchEvent(Object.assign(domEvent(owner, 'wheel', { cancelable: true }), { deltaY: 100 }));
}
