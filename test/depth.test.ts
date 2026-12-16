import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseDocument } from '../src/model/document.ts';
import { ancestorsOf, depthFactor, depthOf, expandMore, EXPANSION_CAP, levelOpacity, limitDepth, NO_EXPANSION, sameDepthScene, snapDepth, splitDepth, startLimit, stepLimit, wholeIfNear, withDepth, withoutGhosts } from '../src/model/depth.ts';
import { graphElements, tierSize, typeLegend, type GraphElements, type GraphNodeData } from '../src/model/presentation.ts';
import { depthSteps, depthValueText, placeOfValue, thumbPlace, valueAtPlace } from '../src/app/depth-control.ts';
import { mount } from '../src/app/mount.ts';
import { labelDepth } from '../src/app/paint.ts';
import { noticesJson } from './fixture.ts';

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

  it('opens a large document reduced, follows the control, expands a node, and reveals a table row', async () => {
    const graph: Record<string, unknown>[] = [
      { type: 'SpdxDocument', spdxId: 'doc', name: 'doc', rootElement: ['pkg-0'] },
    ];
    for (let pkg = 0; pkg < 50; pkg += 1) {
      graph.push({ type: 'software_Package', spdxId: `pkg-${pkg}`, name: `pkg-${pkg}` });
      if (pkg > 0) graph.push({ type: 'Relationship', spdxId: `dep-${pkg}`, relationshipType: 'dependsOn', from: 'pkg-0', to: [`pkg-${pkg}`] });
      for (let file = 0; file < 20; file += 1) {
        graph.push({ type: 'software_File', spdxId: `file-${pkg}-${file}`, name: `file-${pkg}-${file}` });
        graph.push({ type: 'Relationship', spdxId: `rel-${pkg}-${file}`, relationshipType: 'contains', from: `pkg-${pkg}`, to: [`file-${pkg}-${file}`] });
        if (pkg === 5 && file < 5) graph.push({ type: 'Relationship', spdxId: `gen-${file}`, relationshipType: 'generates', from: 'pkg-5', to: [`file-5-${file}`] });
      }
    }
    const source = parseDocument(JSON.stringify({ '@context': 'c', '@graph': graph }));
    assert.equal(graphElements(source, { query: '', type: '' }).nodes.length, 1051);
    const document = globalThis.document;
    document.body.replaceChildren();
    const root = document.createElement('div');
    document.body.append(root);
    const seen: GraphElements[] = [];
    const fades: (number | null)[] = [];
    let wheel: (delta: number) => void = () => {};
    let onSelect: (index: number | null, origin: 'node' | 'edge' | 'canvas') => void = () => {};
    mount({
      root,
      document: source,
      parts: { title: 'spdx3tohtml', css: '', js: '', notices: noticesJson() },
      page: 'graph',
      searchDelay: 0,
      confirm: () => false,
      attachGraph: (_container, elements, _layout, select, _box, onDepthWheel) => {
        seen.push(elements);
        onSelect = select;
        if (onDepthWheel) wheel = onDepthWheel;
        return { update: (next) => void seen.push(next), show() {}, setBoxSelect() {}, setDepthFade: (next) => void fades.push(next), destroy() {} };
      },
    });
    const view = document.defaultView;
    assert.ok(view);
    const click = (selector: string): void => {
      const target = root.querySelector(selector);
      assert.ok(target, selector);
      target.dispatchEvent(new view.Event('click', { bubbles: true }));
    };
    const slider = root.querySelector('[data-role="depth"]');
    assert.ok(slider);
    const drawn = (): number => seen.at(-1)?.nodes.filter((entry) => entry.data.zone !== 'ghost').length ?? 0;
    const ghosts = (): number => seen.at(-1)?.nodes.filter((entry) => entry.data.zone === 'ghost').length ?? 0;

    assert.equal(drawn(), 71);
    assert.equal(ghosts(), 0);
    assert.equal(fades.at(-1), 2);
    assert.equal(slider.getAttribute('role'), 'slider');
    assert.equal(slider.getAttribute('aria-valuetext'), 'Depth 2 of 3');
    assert.equal(slider.getAttribute('aria-disabled'), 'false');
    assert.equal(slider.textContent, '');
    assert.deepEqual([...root.querySelectorAll('[data-role="depth-step"]')].map((step) => step.getAttribute('data-step')), ['1', '2', 'all']);
    assert.equal(root.querySelector('[data-role="depth-step"][data-current="true"]')?.getAttribute('data-step'), '2');
    assert.match(root.querySelector('[data-role="counts"]')?.textContent ?? '', /Showing 71 of 1,?051 nodes · depth 2/);
    const badged = seen.at(-1)?.nodes.filter((entry) => entry.data.badge === 20).map((entry) => entry.data.label);
    assert.equal(badged?.length, 49);
    assert.equal(badged?.includes('pkg-0'), false);

    click('[data-role="depth-step"][data-step="1"]');
    assert.equal(drawn(), 2);
    assert.equal(ghosts(), 0);
    assert.equal(seen.at(-1)?.nodes.length, 2);
    assert.equal(fades.at(-1), 1);
    assert.match(root.querySelector('[data-role="counts"]')?.textContent ?? '', /Showing 2 of 1,?051 nodes · depth 1/);
    assert.equal(slider.getAttribute('aria-valuetext'), 'Depth 1 of 3');

    const notch = (): void => {
      slider.dispatchEvent(Object.assign(new view.Event('wheel', { cancelable: true }), { deltaY: 100 }));
    };
    notch();
    assert.equal(fades.at(-1), 1.25);
    assert.equal(seen.at(-1)?.nodes.length, 71);
    assert.equal(ghosts(), 69);
    assert.match(root.querySelector('[data-role="counts"]')?.textContent ?? '', /Showing 2 of 1,?051 nodes · depth 1/);
    const laidOut = seen.length;
    notch();
    assert.equal(fades.at(-1), 1.5);
    assert.equal(seen.length, laidOut);
    assert.equal(slider.getAttribute('data-moving'), 'true');
    assert.equal(slider.getAttribute('aria-valuetext'), 'Depth 1 of 3');
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(slider.getAttribute('data-moving'), 'false');
    assert.equal(slider.getAttribute('aria-valuetext'), 'Depth 2 of 3');
    assert.equal(fades.at(-1), 2);
    click('[data-role="depth-step"][data-step="1"]');
    wheel(1);
    assert.equal(drawn(), 71);
    assert.equal(root.querySelector('[data-role="depth-step"][data-current="true"]')?.getAttribute('data-step'), '2');
    wheel(1);
    assert.equal(drawn(), 1051);
    assert.equal(fades.at(-1), null);
    assert.equal(slider.getAttribute('aria-valuetext'), 'All depths');
    assert.doesNotMatch(root.querySelector('[data-role="counts"]')?.textContent ?? '', /depth/);
    click('[data-role="depth-step"][data-step="2"]');

    const pkg3 = seen.at(-1)?.nodes.find((entry) => entry.data.label === 'pkg-3');
    assert.ok(pkg3);
    onSelect(pkg3.data.index, 'node');
    const expand = root.querySelector('button[data-role="popup-expand"]');
    assert.equal(expand?.textContent, 'Expand +20');
    click('button[data-role="popup-expand"]');
    assert.equal(drawn(), 91);
    assert.equal(root.querySelector('button[data-role="popup-expand"]'), null);
    const legendCount = (type: string): Element | null | undefined => root.querySelector(`[data-role="legend-type"][data-node-type="${type}"]`)?.querySelector('.legend-count');
    assert.equal(legendCount('software_File')?.textContent, '40 / 1,000');
    assert.equal(legendCount('software_File')?.getAttribute('title'), '40 of 1,000 shown');
    assert.equal(legendCount('software_Package')?.textContent, '50');

    const pkg5 = seen.at(-1)?.nodes.find((entry) => entry.data.label === 'pkg-5');
    assert.ok(pkg5);
    onSelect(pkg5.data.index, 'node');
    const choice = root.querySelector('select[data-role="popup-expand-type"]') as HTMLSelectElement;
    assert.deepEqual([...choice.querySelectorAll('option')].map((option) => option.textContent), ['Any relationship (20)', 'contains → (20)', 'generates → (5)']);
    choice.querySelectorAll('option')[2]?.setAttribute('selected', '');
    choice.dispatchEvent(new view.Event('change'));
    assert.equal(root.querySelector('button[data-role="popup-expand"]')?.textContent, 'Expand +5');
    click('button[data-role="popup-expand"]');
    assert.equal(drawn(), 96);
    assert.equal(root.querySelector('button[data-role="popup-expand"]')?.textContent, 'Expand +15');
    assert.equal(root.querySelector('select[data-role="popup-expand-type"]'), null);

    click('button[data-role="mode-edit"]');
    assert.equal(root.querySelector('[data-role="graph-popup"]'), null);
    assert.equal(root.querySelector('#inspector button[data-role="inspector-expand"]')?.textContent, 'Expand +15');
    click('#inspector button[data-role="inspector-expand"]');
    assert.equal(drawn(), 111);
    assert.equal(root.querySelector('#inspector button[data-role="inspector-expand"]'), null);
    click('button[data-role="undo"]');
    assert.equal(drawn(), 96);
    click('button[data-role="mode-view"]');
    assert.equal(root.querySelector('button[data-role="popup-expand"]')?.textContent, 'Expand +15');

    const search = root.querySelector('input[data-role="search"]') as HTMLInputElement;
    search.value = 'file-7-4';
    search.dispatchEvent(new view.Event('input'));
    assert.equal(slider.getAttribute('aria-disabled'), 'true');
    assert.ok(seen.at(-1)?.nodes.some((entry) => entry.data.label === 'file-7-4'));
    click('button[data-role="tab"][data-tab="files"]');
    const fileRow = root.querySelector('tbody tr');
    assert.ok(fileRow);
    fileRow.dispatchEvent(new view.Event('click', { bubbles: true }));
    search.value = '';
    search.dispatchEvent(new view.Event('input'));
    assert.equal(slider.getAttribute('aria-disabled'), 'false');
    assert.ok(seen.at(-1)?.nodes.some((entry) => entry.data.label === 'file-7-4'));
    assert.equal(drawn(), 97);
    assert.equal(seen.at(-1)?.nodes.find((entry) => entry.data.label === 'file-7-4')?.data.zone, 'revealed');

    click('[data-role="depth-step"][data-step="1"]');
    click('[data-role="depth-step"][data-step="2"]');
    assert.equal(drawn(), 71);
    click('button[data-role="view-graph"]');
    assert.equal(slider.getAttribute('aria-disabled'), 'true');
    assert.ok(drawn() > 1051);
    assert.equal(fades.at(-1), null);
  });
});
