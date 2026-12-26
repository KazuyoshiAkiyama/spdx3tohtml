import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ancestorsIn, askGraph, change, scopeMembers, type GraphAsk } from '../src/kernel/index.ts';
import { openText, runThrough } from '../src/kernel/node.ts';
import { graphOf, parseDocument, type SpdxDocument } from '../src/model/document.ts';
import { setProperty } from '../src/model/edit.ts';
import type { GraphElements } from '../src/model/presentation.ts';
import { scopeMembers as membersToday } from '../src/model/scope.ts';
import { makeRandom } from './random-edits.ts';
import { documents } from './support/expected.ts';
import { DOCUMENTS, HALVES, HEAVY, ONE_ELEMENT } from './support/kernel-documents.ts';
import { compareGraphs } from './support/kernel-graphs.ts';
import { openToday } from './support/today.ts';

const ascending = (nodes: Iterable<number>): number[] => [...nodes].sort((a, b) => a - b);
const element = (type: string, spdxId: string, more: object = {}): object => ({ type, spdxId, name: spdxId, ...more });
const relation = (spdxId: string, from: string | string[], to: string | string[], relationshipType: string): object => ({ type: 'Relationship', spdxId, from, to, relationshipType });
const document = (graph: readonly object[]): string => JSON.stringify({ '@context': 'c', '@graph': graph });
const list = <T>(length: number, item: (at: number) => T): T[] => Array.from({ length }, (_, at) => item(at));

function compareScopes(name: string, today: SpdxDocument, side: ReturnType<typeof openText>, scopes: readonly number[] = graphOf(today).map((_, at) => at)): void {
  for (const scope of scopes) assert.deepEqual([...scopeMembers(side, scope)], ascending(membersToday(today, scope)), `${name}: members of ${scope}`);
}

const compared = documents().filter(({ name }) => !ONE_ELEMENT.includes(name) && name !== HALVES && !HEAVY.includes(name));

// Parents, cycles, repeated ids, ids without an element, documents and their properties, all by chance. More links than elements give many nodes several parents.
function tangle(seed: number, size: number): string {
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
  ...Object.fromEntries(list(12, (seed) => [`a tangle, seed ${seed}`, tangle(seed + 1, 40)])),
};

describe('the graph in the kernel is that of today', () => {
  for (const [name, text] of Object.entries(MADE)) {
    it(`for random questions about ${name}`, () => {
      const doc = parseDocument(text);
      compareGraphs(name, doc, openText(text), graphOf(doc).map((_, at) => at), { asks: name.startsWith('a tangle') ? 60 : 6, seed: 1 });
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
});

it('a question between two steps of another one does not change its answer', () => {
  const side = openText(MADE['a tangle, seed 1']!), ask: GraphAsk = { scope: 3, query: 'n1', depth: 2 }, wanted = runThrough(askGraph(openText(MADE['a tangle, seed 1']!), ask));
  const steps = askGraph(side, ask);
  for (let at = 0; at < 3; at += 1) {
    assert.equal(steps.next().done, false);
    runThrough(ancestorsIn(side, 5, 'n6'));
  }
  assert.deepEqual(runThrough(steps), wanted);
});

describe('the members of a scope in the kernel are those of today', () => {
  for (const { name, text } of compared) {
    it(`for each element of ${name}`, async () => {
      if (await openToday(text)) compareScopes(name, parseDocument(text), openText(text));
    });
  }

  it('for dependencies in a cycle, in a chain of 50,000, and in one relationship that joins 3,000 elements to all of them', () => {
    const ring = list(5, (at) => `c${at}`), chain = list(50_000, (at) => `d${at}`), all = list(3000, (at) => `a${at}`);
    const text = document([
      ...[...ring, ...chain, ...all].map((id) => element('software_Package', id)),
      ...ring.map((id, at) => relation(`rc${at}`, id, ring[(at + 1) % ring.length]!, 'dependsOn')),
      ...chain.slice(1).map((id, at) => relation(`rd${at}`, chain[at]!, id, 'dependsOn')),
      relation('ra', all, all, 'dependsOn'),
    ]);
    const side = openText(text), start = performance.now();
    const counts = [0, ring.length, ring.length + chain.length].map((scope) => scopeMembers(side, scope).length);
    assert.ok(performance.now() - start < 1000);
    assert.deepEqual(counts, [ring.length, chain.length, all.length]);
  });

  it('after an edit and its undo', () => {
    const text = DOCUMENTS['cells of Files']!, side = openText(text), before = parseDocument(text);
    const at = graphOf(before).findIndex(({ spdxId }) => spdxId === 'd1');
    change(side, [{ do: 'set', node: at, key: 'to', text: '["f3"]' }]);
    compareScopes('edited', setProperty(before, at, 'to', ['f3']), side);
    side.step(false);
    compareScopes('undone', before, side);
  });
});
