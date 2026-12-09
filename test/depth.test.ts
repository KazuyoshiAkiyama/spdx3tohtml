import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseDocument } from '../src/model/document.ts';
import { ancestorsOf, depthFactor, depthOf, limitDepth, startLimit, stepLimit, withDepth } from '../src/model/depth.ts';
import { graphElements, tierSize, type GraphElements, type GraphNodeData } from '../src/model/presentation.ts';
import { depthSteps, depthValueText, thumbPlace } from '../src/app/depth-control.ts';
import { mount } from '../src/app/mount.ts';
import { labelDepth } from '../src/app/paint.ts';

function node(id: string, index: number, more: Partial<GraphNodeData> = {}): { data: GraphNodeData } {
  return { data: { id, label: id, color: '#4d5560', shape: 'ellipse', size: 30, index, degree: 1, order: 5, type: 'software_File', ...more } };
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
    assert.equal(byId.get('a')?.size, Math.round(tierSize('software_File') * 0.85));
    assert.equal(byId.get('deep')?.depth, 3);
    assert.ok((byId.get('deep')?.size ?? 0) < (byId.get('a')?.size ?? 0));
    assert.deepEqual([0, 1, 2, 3, 4, 5, 9].map(depthFactor), [1, 1, 0.85, 0.72, 0.62, 0.55, 0.55]);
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
    const cut = limitDepth(tree, info, 1, new Set(['pkg']));
    assert.deepEqual(cut.elements.nodes.map((entry) => entry.data.id), ['doc', 'pkg', 'lib', 'a', 'b']);
    assert.deepEqual(Object.fromEntries(cut.badges), { a: 1 });
    assert.ok(cut.elements.edges.some((entry) => entry.data.id === 'lib-b'));
    assert.deepEqual(ancestorsOf(info, 'deep'), ['a', 'pkg', 'doc']);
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
    assert.equal(depthValueText('en', { max: 5, limit: 2, disabled: false }), 'Depth 2 of 5');
    assert.equal(depthValueText('en', { max: 5, limit: null, disabled: false }), 'All depths');
    assert.equal(depthValueText('ja', { max: 5, limit: null, disabled: false }), 'すべての深さ');
  });

  it('opens a large document reduced, follows the control, expands a node, and reveals a table row', () => {
    const graph: Record<string, unknown>[] = [
      { type: 'SpdxDocument', spdxId: 'doc', name: 'doc', rootElement: ['pkg-0'] },
    ];
    for (let pkg = 0; pkg < 20; pkg += 1) {
      graph.push({ type: 'software_Package', spdxId: `pkg-${pkg}`, name: `pkg-${pkg}` });
      if (pkg > 0) graph.push({ type: 'Relationship', spdxId: `dep-${pkg}`, relationshipType: 'dependsOn', from: 'pkg-0', to: [`pkg-${pkg}`] });
      for (let file = 0; file < 20; file += 1) {
        graph.push({ type: 'software_File', spdxId: `file-${pkg}-${file}`, name: `file-${pkg}-${file}` });
        graph.push({ type: 'Relationship', spdxId: `rel-${pkg}-${file}`, relationshipType: 'contains', from: `pkg-${pkg}`, to: [`file-${pkg}-${file}`] });
      }
    }
    const source = parseDocument(JSON.stringify({ '@context': 'c', '@graph': graph }));
    assert.equal(graphElements(source, { query: '', type: '' }).nodes.length, 421);
    const document = globalThis.document;
    document.body.replaceChildren();
    const root = document.createElement('div');
    document.body.append(root);
    const seen: GraphElements[] = [];
    let wheel: (delta: number) => void = () => {};
    let onSelect: (index: number | null, origin: 'node' | 'edge' | 'canvas') => void = () => {};
    mount({
      root,
      document: source,
      parts: { title: 'spdx3tohtml', css: '', js: '' },
      searchDelay: 0,
      confirm: () => false,
      attachGraph: (_container, elements, _layout, select, _box, onDepthWheel) => {
        seen.push(elements);
        onSelect = select;
        if (onDepthWheel) wheel = onDepthWheel;
        return { update: (next) => void seen.push(next), show() {}, setBoxSelect() {}, destroy() {} };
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
    const drawn = (): number => seen.at(-1)?.nodes.length ?? 0;

    assert.equal(drawn(), 41);
    assert.equal(slider.getAttribute('role'), 'slider');
    assert.equal(slider.getAttribute('aria-valuetext'), 'Depth 2 of 3');
    assert.equal(slider.getAttribute('aria-disabled'), 'false');
    assert.equal(slider.textContent, '');
    assert.deepEqual([...root.querySelectorAll('[data-role="depth-step"]')].map((step) => step.getAttribute('data-step')), ['1', '2', 'all']);
    assert.equal(root.querySelector('[data-role="depth-step"][data-current="true"]')?.getAttribute('data-step'), '2');
    assert.match(root.querySelector('[data-role="counts"]')?.textContent ?? '', /Showing 41 of 421 nodes · depth 2/);
    const badged = seen.at(-1)?.nodes.filter((entry) => entry.data.badge === 20).map((entry) => entry.data.label);
    assert.equal(badged?.length, 19);
    assert.equal(badged?.includes('pkg-0'), false);

    click('[data-role="depth-step"][data-step="1"]');
    assert.equal(drawn(), 2);
    assert.equal(slider.getAttribute('aria-valuetext'), 'Depth 1 of 3');
    wheel(1);
    assert.equal(drawn(), 41);
    assert.equal(root.querySelector('[data-role="depth-step"][data-current="true"]')?.getAttribute('data-step'), '2');
    wheel(1);
    assert.equal(drawn(), 421);
    assert.equal(slider.getAttribute('aria-valuetext'), 'All depths');
    assert.doesNotMatch(root.querySelector('[data-role="counts"]')?.textContent ?? '', /depth/);
    click('[data-role="depth-step"][data-step="2"]');

    const pkg3 = seen.at(-1)?.nodes.find((entry) => entry.data.label === 'pkg-3');
    assert.ok(pkg3);
    onSelect(pkg3.data.index, 'node');
    const expand = root.querySelector('button[data-role="popup-expand"]');
    assert.equal(expand?.textContent, 'Expand +20');
    click('button[data-role="popup-expand"]');
    assert.equal(drawn(), 61);
    assert.equal(root.querySelector('button[data-role="popup-expand"]'), null);

    const search = root.querySelector('input[data-role="search"]') as HTMLInputElement;
    search.value = 'file-7-4';
    search.dispatchEvent(new view.Event('input'));
    assert.equal(slider.getAttribute('aria-disabled'), 'true');
    assert.ok(seen.at(-1)?.nodes.some((entry) => entry.data.label === 'file-7-4'));
    const fileRow = [...root.querySelectorAll('tbody tr')].find((row) => row.firstElementChild?.textContent === 'software_File');
    assert.ok(fileRow);
    fileRow.dispatchEvent(new view.Event('click', { bubbles: true }));
    search.value = '';
    search.dispatchEvent(new view.Event('input'));
    assert.equal(slider.getAttribute('aria-disabled'), 'false');
    assert.ok(seen.at(-1)?.nodes.some((entry) => entry.data.label === 'file-7-4'));
    assert.equal(drawn(), 81);

    click('[data-role="depth-step"][data-step="1"]');
    click('[data-role="depth-step"][data-step="2"]');
    assert.equal(drawn(), 41);
    click('button[data-role="view-graph"]');
    assert.equal(slider.getAttribute('aria-disabled'), 'true');
    assert.ok(drawn() > 421);
  });
});
