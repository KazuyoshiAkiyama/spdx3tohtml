import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ancestorsIn, askGraph, cardOf, cardsOf, childrenOf, drawsElement, matchesOf, neighborsOf, pinsFor, removeNode, searchCards, type GraphAsk, type Kernel } from '../src/kernel/index.ts';
import { openText, runThrough } from '../src/kernel/node.ts';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { elementsToDraw } from './today/drawn-graph.ts';
import type { GraphElements } from '../src/model/presentation.ts';
import { makeRandom } from './random-edits.ts';
import { documents } from './support/expected.ts';
import { HALVES, HEAVY } from './support/kernel-documents.ts';
import { compareGraphs } from './support/kernel-graphs.ts';
import { openToday } from './support/today.ts';
import { cpuTime } from './support/cpu-time.ts';

const element = (type: string, spdxId: string, more: object = {}): object => ({ type, spdxId, name: spdxId, ...more });
const relation = (spdxId: string, from: string | string[], to: string | string[], relationshipType: string): object => ({ type: 'Relationship', spdxId, from, to, relationshipType });
const document = (graph: readonly object[]): string => JSON.stringify({ '@context': 'c', '@graph': graph });
const list = <T>(length: number, item: (at: number) => T): T[] => Array.from({ length }, (_, at) => item(at));

const compared = documents().filter(({ name }) => name !== HALVES && !HEAVY.includes(name));

// Parents, cycles, repeated ids and ids without an element, all by chance.
function randomDocument(seed: number, size: number): string {
  const { int } = makeRandom(seed), id = (): string => (int(12) === 0 ? OUTSIDE[int(OUTSIDE.length)]! : int(12) === 0 ? `r${size + int(size * 2)}` : `n${int(size)}`), ids = (): string[] => list(1 + int(3), id);
  return document(list(size * 3, (at) => {
    const own = int(20) === 0 ? 'n1' : `n${at}`;
    if (at < size) return element(['software_Package', 'software_File', 'SpdxDocument', 'CreationInfo', 'software_Sbom'][int(int(4) === 0 ? 5 : 2)]!, own, { creationInfo: id(), rootElement: ids(), createdBy: ids(), createdUsing: id(), ...(int(4) === 0 && { subject: id(), suppliedBy: ids() }) });
    return relation(`r${at}`, ids(), ids(), ['contains', 'dependsOn', 'creationInfo', 'rootElement'][int(4)]!);
  }));
}
const OUTSIDE = ['gone', 'https://spdx.org/rdf/3.0.1/terms/Core/NoneElement', 'https://spdx.org/rdf/3.0.1/terms/Licensing/NoneLicense', 'https://spdx.org/rdf/3.0.1/terms/Core/NoAssertionElement', 'https://spdx.org/rdf//terms/Core/NoneElement'];

const packages = (ids: readonly string[]): object[] => ids.map((id) => element('software_Package', id));
const DEEP = list(5000, (at) => `d${at}`), WIDE = list(20_000, (at) => `w${at}`);
const MADE: Readonly<Record<string, string>> = {
  'a chain of 5,000': document([element('SpdxDocument', 'doc', { rootElement: 'd0' }), ...packages(DEEP), ...DEEP.slice(1).map((id, at) => relation(`r${at}`, DEEP[at]!, id, 'dependsOn'))]),
  'one parent of 20,000': document([element('SpdxDocument', 'doc', { rootElement: 'p' }), ...packages(['p', ...WIDE]), relation('r', 'p', WIDE, 'contains')]),
  'a creationInfo that is there twice': document([element('SpdxDocument', 'doc', { creationInfo: ['c', 'c', 'e'] }), element('CreationInfo', 'c'), element('CreationInfo', 'e'), relation('r', 'doc', 'e', 'creationInfo')]),
  ...Object.fromEntries(list(12, (seed) => [`a random document, seed ${seed}`, randomDocument(seed + 1, 40)])),
};

describe('the graph in the kernel is that of src/model', () => {
  for (const [name, text] of Object.entries(MADE)) {
    it(`for random questions about ${name}`, () => {
      const doc = parseDocument(text);
      compareGraphs(name, doc, openText(text), graphOf(doc).map((_, at) => at), { asks: name.startsWith('a random document') ? 60 : 6, seed: 1 });
    });
  }
  for (const { name, text } of compared) {
    it(`for random questions about ${name}`, async () => {
      if (!await openToday(text)) return;
      const doc = parseDocument(text);
      compareGraphs(name, doc, openText(text), graphOf(doc).map((_, at) => at), { asks: 30, seed: 1 });
    });
  }
});

describe('a limit of the number of nodes', () => {
  const side = openText(MADE['one parent of 20,000']!), ask = (more: GraphAsk) => runThrough(askGraph(side, more)).elements;
  const node = (elements: GraphElements, id: string) => elements.nodes.find(({ data }) => data.id === id)!.data;

  it('counts the others at the node above them', () => {
    const elements = ask({ most: 1000 }), parent = node(elements, 'n1');
    assert.equal(elements.nodes.length, 1000);
    assert.equal(elements.edges.length, 999);
    // The document and the parent leave room for 998.
    assert.deepEqual([parent.badge, parent.collapsed, parent.collapsedBy], [19_002, 19_002, [{ type: 'contains', direction: 'out', count: 19_002 }]]);
  });

  it('does not count what is expanded and pinned', () => {
    const elements = ask({ most: 1000, expansion: { counts: new Map([['n1', 50]]), pinned: new Set(['n20001']) } });
    assert.equal(elements.nodes.length, 1051);
    assert.equal(node(elements, 'n1').badge, 18_951);
    assert.equal(node(elements, 'n20001').zone, 'expanded-child');
  });

  it('holds for the full graph and changes nothing if there is room', () => {
    assert.equal(ask({ style: 'full', most: 10 }).nodes.length, 10);
    assert.deepEqual(ask({ most: 20_002 }), ask({}));
  });

  it('holds for the fading nodes, which come last', () => {
    const { nodes } = ask({ most: 1000, depth: 1.5 });
    assert.equal(nodes.length, 1000);
    assert.equal(nodes.filter(({ data }) => data.zone === 'fading').length, 998);
  });

  it('gives the total, so that a caller can count what no badge does', () => {
    const loose = openText(document([element('SpdxDocument', 'doc', { rootElement: 'd0' }), ...packages(DEEP)]));
    const counts = (more: GraphAsk): number[] => {
      const { elements: { nodes }, total } = runThrough(askGraph(loose, { most: 1000, ...more }));
      return [nodes.length, nodes.reduce((sum, { data }) => sum + (data.badge ?? 0), 0), total];
    };
    assert.deepEqual(counts({}), [1000, 0, 5001]);
    assert.deepEqual(counts({ style: 'full' }), [1000, 0, 5001]);
    assert.deepEqual(counts({ query: 'd499' }), [11, 0, 11]);
    // The center, the relationship and the document, and 50 of the children.
    assert.equal(neighborsOf(side, 1).total, 20_002);
  });
});

describe('an element that is not there', () => {
  const side = openText(document([element('SpdxDocument', 'doc', { rootElement: 'a' }), ...packages(['a']), relation('r', 'a', 'b', 'contains'), relation('none', 'a', 'https://spdx.org/rdf/3.0.1/terms/Core/NoneElement', 'hasTestCase'), ...packages(['b'])]));
  // The last one, because the nodes without an element are numbered after it.
  removeNode(side, 4);
  for (const [name, gone] of [['was removed', 4], ['never was', 99]] as const) {
    it(`gives empty answers if it ${name}, and the kernel goes on`, () => {
      const nothing = { elements: { nodes: [], edges: [] }, total: 0, levels: [], types: new Map() };
      assert.deepEqual(neighborsOf(side, gone), nothing);
      for (const style of ['simplified', 'full'] as const) assert.deepEqual(runThrough(askGraph(side, { style, scope: gone })), nothing);
      assert.deepEqual([...runThrough(matchesOf(side, { scope: gone }))], []);
      assert.equal(runThrough(drawsElement(side, {}, gone)), false);
      assert.deepEqual(runThrough(pinsFor(side, { depth: 0 }, gone)), []);
      for (const id of [`n${gone}`, 'x0', '', `i${gone}-0-t-NONE`]) assert.deepEqual(runThrough(ancestorsIn(side, null, id)), []);
      assert.equal(runThrough(askGraph(side, {})).elements.nodes.length, 3);
    });
  }
});

it('the neighbors take no more time if a relationship names the element 40,000 times', () => {
  const side = openText(document([...packages(['a', 'b']), relation('r', list(40_000, () => 'a'), 'b', 'contains')])), start = cpuTime();
  assert.equal(neighborsOf(side, 0).elements.edges.length, 1);
  assert.ok(cpuTime() - start < 1000);
});

it('a fading node is not expanded, and a relationship without from is in no scope', () => {
  const chain = ['a', 'b', 'c', 'd'], text = document([element('SpdxDocument', 'doc', { rootElement: 'a' }), ...packages(chain), ...chain.slice(1).map((id, at) => relation(`r${at}`, chain[at]!, id, 'contains')), { type: 'Relationship', spdxId: 'none', to: ['a'], relationshipType: 'contains' }]);
  const side = openText(text), doc = parseDocument(text), expansion = { counts: new Map([['n2', 5]]), pinned: new Set<string>() };
  for (const ask of [{ depth: 1.5, expansion }, { style: 'full', scope: 1 }] as const) {
    const wanted = elementsToDraw({ doc, scope: null, graphStyle: 'simplified', center: null, filter: { query: '', type: '' }, depth: null, expansion, ...ask, ...('style' in ask && { graphStyle: ask.style }) });
    assert.deepEqual(runThrough(askGraph(side, ask)).elements, wanted);
  }
});

describe('the scope of a package', () => {
  const graphNodes = (side: Kernel, scope: number): number[] => runThrough(askGraph(side, { style: 'full', scope })).elements.nodes.flatMap(({ data: { index } }) => (index >= 0 ? [index] : []));
  // The cards that the tree leads to from a card, with it.
  const below = (side: Kernel, card: number): Set<number> => {
    const found = new Set([card]);
    for (const at of found) for (const child of childrenOf(side, at, 0, 1e6).items) found.add(child.card);
    return found;
  };
  for (const { name, text } of compared.filter(({ name }) => /yocto-like-sample\.|agl|zephyr|maven|ai\//.test(name))) {
    it(`has an element of each card below it in the package tree, and nothing of the other cards but what is next to it: ${name}`, () => {
      const side = openText(text), cards = searchCards(side, '', 0, 1e6).items;
      for (const { card, node } of cards.slice(0, 40)) {
        if (node === null) continue;
        const tree = below(side, card), shown = graphNodes(side, node), onCards = cardsOf(side, shown);
        for (const one of tree) assert.ok(onCards.some((of) => of.includes(one)), `card ${one} is below ${node}`);
        const near = new Set(neighborsOf(side, node).elements.nodes.map(({ data: { index } }) => index));
        const others = shown.filter((at, place) => !near.has(at) && cardOf(side, at) !== null && !onCards[place]!.some((one) => tree.has(one)));
        assert.deepEqual(others, [], `the graph of ${node}`);
      }
    });
  }

  it('has only the files that cause a need, and not the others of the same relationship', () => {
    const files = list(50, (at) => `g${at}`), ids = ['img', 'z', 'rec', 'app', 'ai', 'log', ...files];
    const side = openText(document([...packages(['img', 'z', 'rec', 'app']), element('ai_AIPackage', 'ai'), element('software_File', 'log'), ...files.map((id) => element('software_File', id)),
      relation('1', 'img', 'g0', 'contains'), relation('2', 'rec', files, 'generates'), relation('3', 'z', ['img', 'app'], 'dependsOn'), relation('4', 'app', ['ai', 'log'], 'hasDataFile')]));
    const shown = (id: string): string[] => graphNodes(side, ids.indexOf(id)).flatMap((node) => ids[node] ?? []).sort();
    assert.deepEqual(shown('z'), ['ai', 'app', 'g0', 'img', 'rec', 'z']);
  });

  it('follows files, recipes and Builds to what the package needs', () => {
    const ids = ['app', 'lib', 'app-r', 'lib-r', 'app.bin', 'lib.a', 'other', 'image'], at = (id: string): number => ids.indexOf(id);
    const side = openText(document([...packages(['app', 'lib']), ...['app-r', 'lib-r'].map((id) => element('software_Package', id, { software_primaryPurpose: 'specification' })), ...['app.bin', 'lib.a'].map((id) => element('software_File', id)), ...packages(['other', 'image']),
      relation('1', 'app-r', 'app', 'generates'), relation('2', 'app-r', 'lib-r', 'dependsOn'), relation('3', 'app', 'app.bin', 'contains'), relation('4', 'lib', 'lib.a', 'contains'), relation('5', 'app.bin', 'lib.a', 'hasStaticLink'), relation('6', 'image', 'app', 'contains')]));
    assert.deepEqual(graphNodes(side, at('image')).filter((node) => node < ids.length).sort(), ['app', 'lib', 'app-r', 'lib-r', 'app.bin', 'lib.a', 'image'].map(at).sort());
  });
});

it('the same query gets the graph of the style it asks for', () => {
  const text = MADE['a random document, seed 1']!, side = openText(text);
  for (const style of ['simplified', 'full', 'simplified'] as const) assert.deepEqual(runThrough(askGraph(side, { style, query: 'n1' })), runThrough(askGraph(openText(text), { style, query: 'n1' })));
});

it('a question between two steps of another one does not change its answer', () => {
  const side = openText(MADE['a random document, seed 1']!), ask: GraphAsk = { scope: 3, query: 'n1', depth: 2 }, wanted = runThrough(askGraph(openText(MADE['a random document, seed 1']!), ask));
  const steps = askGraph(side, ask);
  for (let at = 0; at < 3; at += 1) {
    assert.equal(steps.next().done, false);
    runThrough(ancestorsIn(side, 5, 'n6'));
  }
  assert.deepEqual(runThrough(steps), wanted);
});

it('a scope holds dependencies in a cycle, in a chain of 50,000, and in one relationship that joins 1,000 elements to all of them', () => {
  const ring = list(5, (at) => `c${at}`), chain = list(50_000, (at) => `d${at}`), all = list(1000, (at) => `a${at}`);
  const side = openText(document([
    ...packages([...ring, ...chain, ...all]),
    ...ring.map((id, at) => relation(`rc${at}`, id, ring[(at + 1) % ring.length]!, 'dependsOn')),
    ...chain.slice(1).map((id, at) => relation(`rd${at}`, chain[at]!, id, 'dependsOn')),
    relation('ra', all, all, 'dependsOn'),
    // An element that is named many times is read once.
    relation('rr', list(20_000, () => 'c0'), list(20_000, () => 'c1'), 'dependsOn'),
  ]));
  runThrough(askGraph(side, { most: 1 }));
  const start = cpuTime();
  const totals = [0, ring.length, ring.length + chain.length].map((scope) => runThrough(askGraph(side, { scope, most: 1 })).total);
  assert.ok(cpuTime() - start < 1500);
  assert.deepEqual(totals, [ring.length, chain.length, all.length]);
});
