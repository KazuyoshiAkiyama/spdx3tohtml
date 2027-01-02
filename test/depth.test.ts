import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { text } from '../src/app/i18n.ts';
import { parseDocument } from '../src/model/document.ts';
import { depthOf, EXPANSION_LIMIT, levelOpacity } from '../src/model/depth.ts';
import { groupSize, type GraphElements, type GraphNodeData } from '../src/model/presentation.ts';
import { DAGRE_NODE_LIMIT } from '../src/app/layout.ts';
import { labelDepth } from '../src/app/paint.ts';
import { domEvent, page } from './support/graph-page.ts';
import { documentJson, largeGraph } from './support/large-graph.ts';
import { ROW } from './support/table-page.ts';
import { startLimit } from './today/depth.ts';
import { graphElements } from './today/presentation.ts';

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
  it('makes one more depth eligible for a label at each halving of the camera ratio', () => {
    assert.equal(labelDepth(2, 1), 2);
    assert.equal(labelDepth(2, 2), 2);
    assert.equal(labelDepth(2, 0.5), 3);
    assert.equal(labelDepth(2, 0.26), 3);
    assert.equal(labelDepth(2, 0.25), 4);
  });
});

describe('depth limit', () => {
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
  });

  it('opens a large document at the deepest limit that stays under the node limit', () => {
    const info = depthOf(tree);
    assert.equal(startLimit(info), null);
    assert.equal(startLimit(info, 5), 2);
    assert.equal(startLimit(info, 1), 1);
  });
});

describe('depth control', () => {
  it('opens a large document reduced, follows the control, expands a node, and shows a table row', (t) => {
    const source = parseDocument(largeGraph());
    assert.equal(graphElements(source, { query: '', type: '' }, { graphStyle: 'simplified' }).nodes.length, 1051);
    const { document, root, seen, fades, click, drawn, fadingNodes, node, pick, wheel, slider } = page(largeGraph());
    const counts = (): string => root.querySelector('[data-role="counts"]')?.textContent ?? '';

    assert.equal(drawn(), 71);
    assert.equal(fadingNodes(), 0);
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
    assert.equal(fadingNodes(), 0);
    assert.equal(seen.at(-1)?.nodes.length, 2);
    assert.equal(fades.at(-1), 1);
    assert.match(counts(), /Showing 2 of 1,?051 nodes · depth 1/);
    assert.equal(slider.getAttribute('aria-valuetext'), 'Depth 1 of 3');

    t.mock.timers.enable({ apis: ['setTimeout'] });
    notch(slider);
    assert.equal(fades.at(-1), 1.25);
    assert.equal(seen.at(-1)?.nodes.length, 71);
    assert.equal(fadingNodes(), 69);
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
    assert.equal(fadingNodes(), 0);
    assert.equal(drawn(), 71);
    wheel(1);
    assert.equal(drawn(), 71);
    assert.equal(root.querySelector('[data-role="depth-step"][data-current="true"]')?.getAttribute('data-step'), '2');
    wheel(1);
    assert.equal(drawn(), 1051);
    assert.equal(fades.at(-1), null);
    assert.equal(slider.getAttribute('aria-valuetext'), text('en', 'depthAll'));
    assert.doesNotMatch(counts(), /depth/);
    click('button[data-lang="ja"]');
    assert.equal(slider.getAttribute('aria-valuetext'), text('ja', 'depthAll'));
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
    assert.equal(node('file-3-0')?.zone, 'expanded-child');
    assert.equal(node('file-4-0')?.zone, 'fading');
    click('[data-role="depth-step"][data-step="2"]');

    pick('pkg-5');
    assert.equal(root.querySelector('button[data-role="popup-expand"]')?.textContent, 'Expand +20');
    click('button[data-role="mode-edit"]');
    assert.equal(root.querySelector('[data-role="graph-popup"]'), null);
    assert.equal(root.querySelector('#details-panel button[data-role="details-expand"]')?.textContent, 'Expand +20');
    click('#details-panel button[data-role="details-expand"]');
    assert.equal(drawn(), 111);
    assert.equal(root.querySelector('#details-panel button[data-role="details-expand"]'), null);
    click('button[data-role="undo"]');
    assert.equal(drawn(), 91);
    click('button[data-role="mode-view"]');
    assert.equal(root.querySelector('button[data-role="popup-expand"]')?.textContent, 'Expand +20');

    const search = root.querySelector('input[data-role="search"]') as HTMLInputElement;
    search.value = 'file-7-4';
    search.dispatchEvent(domEvent(document, 'input'));
    assert.equal(slider.getAttribute('aria-disabled'), 'true');
    assert.ok(node('file-7-4'));
    click('button[data-role="table-view"]');
    click('button[data-role="tab"][data-tab="files"]');
    const fileRow = root.querySelector(ROW);
    assert.ok(fileRow);
    fileRow.dispatchEvent(domEvent(document, 'click', { bubbles: true }));
    click('button[data-role="graph-view"]');
    search.value = '';
    search.dispatchEvent(domEvent(document, 'input'));
    assert.equal(slider.getAttribute('aria-disabled'), 'false');
    assert.equal(drawn(), 92);
    assert.equal(node('file-7-4')?.zone, 'expanded-child');

    click('[data-role="depth-step"][data-step="1"]');
    click('[data-role="depth-step"][data-step="2"]');
    assert.equal(drawn(), 71);
    click('button[data-role="graph-full"]');
    assert.equal(slider.getAttribute('aria-disabled'), 'true');
    assert.ok(drawn() > DAGRE_NODE_LIMIT);
    assert.equal(fades.at(-1), null);
    const layout = root.querySelector('select[data-role="layout"]') as HTMLSelectElement;
    const radial = layout.querySelector<HTMLOptionElement>('option[value="concentric"]');
    assert.ok(radial);
    radial.selected = true;
    layout.dispatchEvent(domEvent(document, 'change'));
    assert.ok(counts().includes(text('en', 'layoutReplaced')));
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
    click('button[data-role="table-view"]');
    click('button[data-role="tab"][data-tab="packages"]');
    const row = [...root.querySelectorAll(ROW)].find((entry) => entry.textContent?.includes('p5'));
    assert.ok(row);
    row.dispatchEvent(domEvent(document, 'click', { bubbles: true }));
    click('button[data-role="graph-view"]');
    assert.deepEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].map((label) => node(label)?.zone), ['expanded-child', 'expanded-child', 'expanded-child', 'expanded-child', 'expanded-child', undefined]);
  });

  it('draws the nodes of the next depth faded while the wheel moves, with the count of each hidden subtree', (t) => {
    const { root, click, node, fadingNodes, slider } = page(threeDeep);
    click('[data-role="depth-step"][data-step="1"]');
    t.mock.timers.enable({ apis: ['setTimeout'] });
    notch(slider);
    t.mock.timers.reset();
    assert.equal(fadingNodes(), 2);
    assert.equal(node('a')?.zone, 'fading');
    assert.equal(node('a')?.badge, 2);
    assert.equal(node('r')?.collapsed, 2);
    assert.match(root.querySelector('[data-role="counts"]')?.textContent ?? '', /^Nodes 2 \/ edges 1 · .*Showing 2 of 6 nodes · depth 1/);
    assert.equal(thumbTop(root), thumbPercentOfPlace(0.25));
  });

  it('follows a pointer slide between the steps and settles on the nearest depth', () => {
    const { document, slider, fades, fadingNodes, root } = page(threeDeep);
    const pointer = (type: string, clientY: number): void => {
      slider.dispatchEvent(Object.assign(domEvent(document, type), { clientY, pointerId: 1 }));
    };
    const rectOffWholeDepth = { top: 100.5, height: 90.3 };
    slider.getBoundingClientRect = () => rectOffWholeDepth as DOMRect;
    pointer('pointerdown', rectOffWholeDepth.top + rectOffWholeDepth.height / 2);
    assert.equal(fades.at(-1), 2);
    assert.equal(fadingNodes(), 0);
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

  it('counts each legend type in the drawn graph and in the whole document', () => {
    const { root, click } = page(threeDeep);
    click('[data-role="depth-step"][data-step="2"]');
    const legendCount = (type: string): Element | null | undefined => root.querySelector(`[data-role="legend-type"][data-node-type="${type}"]`)?.querySelector('.legend-count');
    assert.equal(legendCount('software_File')?.textContent, '2 / 4');
    assert.equal(legendCount('software_File')?.getAttribute('title'), '2 of 4 shown');
    assert.equal(legendCount('software_Package')?.textContent, '1');
  });
});

describe('depth in the graph view', () => {
  it('sizes a node by its type and its depth, never by its edge count', () => {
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
    assert.equal(size('doc'), groupSize('SpdxDocument'));
    assert.equal(size('p'), size('q'), 'q has two more edges than p');
    assert.ok(size('r') > size('p'));
    assert.ok(size('g') < size('h'));
  });

  it('draws a node that the document does not reach one depth below the document, and shows its row without pinning another part', () => {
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
    click('button[data-role="table-view"]');
    click('button[data-role="tab"][data-tab="files"]');
    const row = [...root.querySelectorAll(ROW)].find((entry) => entry.textContent?.includes('pair-child'));
    assert.ok(row);
    row.dispatchEvent(domEvent(document, 'click', { bubbles: true }));
    click('button[data-role="graph-view"]');
    assert.deepEqual(['pair', 'pair-child'].map((label) => node(label)?.zone), ['expanded-child', 'expanded-child']);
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
    const files = Array.from({ length: EXPANSION_LIMIT + 10 }, (_, at) => ({ type: 'software_File', spdxId: `urn:f${at}`, name: `f${at}` }));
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
    assert.equal(expandText(), `Expand +${EXPANSION_LIMIT}`);
    click('button[data-role="popup-expand"]');
    assert.equal(drawn(), 3 + EXPANSION_LIMIT);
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
