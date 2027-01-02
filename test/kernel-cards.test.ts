import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cardFacts, cardOf, cardsAbove, cardsNamed, cardsOf, change, childrenOf, filesOf, matchesOf, neededBy, needsOf, outsideCards, pathTo, removeNode, searchCards, nearestBelow, sectionsOf, tableView, topCards, wayDown, type Kernel } from '../src/kernel/index.ts';
import { openText, runThrough } from '../src/kernel/node.ts';

type Item = Record<string, unknown> & { spdxId: string };
const ALL = 1000;
const element = (type: string, spdxId: string, more: object = {}): Item => ({ type, spdxId, name: spdxId, ...more });
const packaged = (spdxId: string, purpose?: string, more: object = {}): Item => element('software_Package', spdxId, { ...(purpose && { software_primaryPurpose: purpose }), ...more });
const packages = (...ids: string[]): Item[] => ids.map((id) => packaged(id));
const installs = (...ids: string[]): Item[] => ids.map((id) => packaged(id, 'install'));
const recipe = (id: string, more: object = {}): Item => packaged(id, 'specification', more);
const build = (id: string): Item => element('build_Build', id);
const file = (id: string): Item => element('software_File', id);
const root = (...ids: string[]): Item => element('SpdxDocument', 'doc', { rootElement: ids });
let count = 0;
const joins = (from: string, relationshipType: string, ...to: string[]): Item => ({ type: 'Relationship', spdxId: `r${count += 1}`, from, to, relationshipType });

// A document with questions that take and give ids, because these small documents name each card once.
function opened(...graph: (Item | Item[])[]) {
  const nodes = graph.flat(), kernel: Kernel = openText(JSON.stringify({ '@context': 'c', '@graph': nodes }));
  const node = (id: string): number => nodes.findIndex(({ spdxId }) => spdxId === id), id = (at: number): string => nodes[at]!.spdxId;
  const all = () => searchCards(kernel, '', 0, ALL).items, card = (name: string) => all().find((one) => one.name === name)!;
  const names = (list: { items: { name: string }[] }): string[] => list.items.map(({ name }) => name);
  return {
    kernel, node, card, names,
    cards: () => names({ items: all() }),
    roots: () => names(topCards(kernel, 0, ALL)),
    outside: () => names(outsideCards(kernel, 0, ALL)),
    below: (name: string) => names(childrenOf(kernel, card(name).card, 0, ALL)),
    found: (query: string) => names(searchCards(kernel, query, 0, ALL)),
    way: (name: string) => pathTo(kernel, card(name).card).map((at) => all().find((one) => one.card === at)!.name),
    // The ids of the members of each section, with a ? after an inferred one.
    parts: (name: string) => Object.fromEntries(Object.entries(sectionsOf(kernel, card(name).card)).map(([section, members]) => [section, members.map((member) => id(member.node) + (member.isInferred ? '?' : ''))])),
    // The card of an element, by the id of the element that stands for it.
    with: (of: string) => { const found = cardOf(kernel, node(of)); return found === null ? null : id(all().find((one) => one.card === found)!.node!); },
  };
}

describe('a way with a step outside the product', () => {
  const scoped = (from: string, scope: string, ...to: string[]): Item => ({ ...joins(from, 'dependsOn', ...to), type: 'LifecycleScopedRelationship', scope });

  it('is the shortest one, and starts at any card of the product', () => {
    const { kernel, card } = opened(packages('S', 'P1', 'P2', 'P3', 'T', 'U', 'V'), joins('S', 'dependsOn', 'P1'), joins('P1', 'dependsOn', 'P2'), joins('P2', 'dependsOn', 'P3'), scoped('P3', 'build', 'V'), scoped('S', 'build', 'T'), joins('T', 'dependsOn', 'U'));
    const at = (name: string): number => card(name).card;
    assert.deepEqual(nearestBelow(kernel, at('S'), [at('V'), at('U')]), [[], [at('U'), at('V')]]);
    const { kernel: other, card: of } = opened(packages('a', 'b', 'c', 'd'), scoped('a', 'build', 'c'), joins('a', 'dependsOn', 'b'), joins('b', 'dependsOn', 'c'), joins('c', 'usesTool', 'd'), scoped('b', 'test', 'd'));
    assert.deepEqual(wayDown(other, of('a').card, of('c').card), ['a', 'b', 'c']);
    assert.deepEqual(wayDown(other, of('a').card, of('d').card), ['a', 'b', 'd']);
  });

  it('is the same for the note and for the impact, also through a file of a recipe and for a package that is contained too', () => {
    for (const ofRecipe of ['generates', 'contains']) {
      const { kernel, card } = opened(packages('app', 'lib'), recipe('rec'), file('fr'), joins('rec', 'generates', 'app'), joins('rec', ofRecipe, 'fr'), joins('fr', 'dependsOn', 'lib'));
      assert.deepEqual(childrenOf(kernel, card('app').card, 0, ALL).items.map(({ name, outsideFor }) => [name, outsideFor]), [['lib', 'build']]);
      assert.deepEqual(nearestBelow(kernel, card('app').card, [card('lib').card]), [[], [card('lib').card]], ofRecipe);
    }
    const shared = opened(packages('app', 'lib', 'other'), recipe('rec'), file('fr'), joins('rec', 'generates', 'app'), joins('rec', 'contains', 'fr'), joins('other', 'contains', 'fr'), joins('fr', 'dependsOn', 'lib')), lib = shared.card('lib').card;
    assert.deepEqual(['app', 'other'].map((name) => nearestBelow(shared.kernel, shared.card(name).card, [lib])), [[[], [lib]], [[lib], []]]);
    const { kernel, card } = opened(packages('app', 'lib'), joins('app', 'contains', 'lib'), scoped('app', 'build', 'lib'));
    assert.equal(childrenOf(kernel, card('app').card, 0, ALL).items[0]!.outsideFor, null);
    assert.deepEqual(nearestBelow(kernel, card('app').card, [card('lib').card]), [[card('lib').card], []]);
  });
});

describe('the packages of a file', () => {
  it('are in the tables what they are in the tree: those that generate it, and then those that contain it', () => {
    const { kernel } = opened(packages('image', 'zlib', 'maker'), file('a'), file('b'), { type: 'software_Snippet', spdxId: 's', name: 's', software_snippetFromFile: 'b' }, joins('image', 'contains', 'a', 'b'), joins('maker', 'generates', 'b'), joins('zlib', 'dependsOn', 'maker'));
    const shown = (tab: 'files' | 'packages', column: string): string[] => tableView(kernel, { tab }).texts(column);
    assert.deepEqual(shown('files', 'package'), ['image', 'maker, image', 'maker, image']);
    assert.deepEqual(shown('packages', 'files'), ['3', '0', '2']);
    assert.deepEqual(filesOf(kernel, 2, '', 0, ALL).items.map(({ name }) => name), ['b', 's']);
  });

  it('do not include the maker of the folder that the file is in', () => {
    const { kernel, below } = opened(packages('image', 'zlib', 'maker'), file('folder'), file('leaf'), joins('maker', 'generates', 'folder'), joins('folder', 'contains', 'leaf'), joins('image', 'contains', 'folder'), joins('leaf', 'dependsOn', 'zlib'));
    assert.deepEqual(tableView(kernel, { tab: 'files' }).texts('package'), ['maker, image', 'image']);
    assert.deepEqual([below('maker'), below('image').includes('zlib')], [[], true]);
  });
});

describe('a dependency on what is not in the document', () => {
  const NONE = 'https://spdx.org/rdf/3.0.1/terms/Core/NoneElement';

  it('is a card of its own, after those of the document, once for each id', () => {
    const { kernel, below, cards, card, found, way, outside } = opened(root('app'), packaged('app'), packaged('lib'), packaged('zlib'), joins('app', 'dependsOn', 'urn:gone', 'zlib', 'lib', 'urn:away', 'urn:gone'), joins('lib', 'hasPrerequisite', 'urn:gone'));
    assert.deepEqual(below('app'), ['lib', 'zlib', 'urn:away', 'urn:gone']);
    assert.deepEqual(below('lib'), ['urn:gone']);
    assert.deepEqual([cards(), found('AWAY'), way('urn:away'), outside()], [['app', 'lib', 'zlib', 'urn:away', 'urn:gone'], ['urn:away'], ['app', 'urn:away'], []]);
    const gone = card('urn:gone');
    assert.deepEqual([gone.node, gone.version, gone.children], [null, '', 0]);
    assert.deepEqual(neededBy(kernel, gone.card).map(({ name, kinds }) => [name, kinds]), [['app', [{ type: 'dependsOn', scope: '' }]], ['lib', [{ type: 'hasPrerequisite', scope: '' }]]]);
    assert.deepEqual(needsOf(kernel, card('lib').card).map(({ card, node }) => [card, node]), [[gone.card, null]]);
  });

  it('is no card for what says that there is none, for another relationship, or for a type that needs a class', () => {
    const { below } = opened(root('app'), packaged('app'), joins('app', 'dependsOn', NONE), joins('app', 'contains', 'urn:inside'), joins('app', 'usesTool', 'urn:tool'), joins('app', 'hasDataFile', 'urn:data'));
    assert.deepEqual(below('app'), []);
  });

  it('counts for the packages of a file and for what a recipe needs, with its scope', () => {
    const { kernel, below, card } = opened(root('app'), packaged('app'), file('app.bin'), joins('app', 'contains', 'app.bin'), joins('app.bin', 'hasStaticLink', 'urn:lib.a'), recipe('app-r'), joins('app-r', 'generates', 'app'), joins('app-r', 'dependsOn', 'urn:tool'));
    assert.deepEqual(below('app'), ['urn:lib.a', 'urn:tool']);
    assert.deepEqual(childrenOf(kernel, card('app').card, 0, ALL).items.map(({ outsideFor }) => outsideFor), [null, 'build']);
  });

  it('has no card if what needs it has none', () => {
    assert.deepEqual(opened(root('app'), packaged('app'), file('loose'), joins('loose', 'dependsOn', 'urn:gone'), joins('app', 'dependsOn', '')).cards(), ['app']);
  });

  it('is in the count of the table, and is the same card when the element comes', () => {
    const app = packaged('app'), needs = joins('app', 'dependsOn', 'urn:gone', 'urn:away'), { kernel, node } = opened(root('app'), app, needs);
    const count = (): string => tableView(kernel, { tab: 'packages' }).texts('dependencyCount')[0]!;
    assert.equal(count(), '2');
    change(kernel, [{ do: 'append', text: JSON.stringify(packaged('urn:gone')) }]);
    assert.equal(count(), '2');
    const { items } = childrenOf(kernel, cardOf(kernel, node('app'))!, 0, ALL);
    assert.deepEqual(items.map(({ name, node }) => [name, node]), [['urn:gone', 3], ['urn:away', null]]);
  });
});

describe('what one maker produced is one card', () => {
  it('the outputs of a Build', () => {
    const doc = opened(installs('acl', 'acl-dev', 'other'), build('acl:do'), joins('acl:do', 'hasOutput', 'acl', 'acl-dev'));
    assert.deepEqual(doc.cards(), ['acl', 'other']);
    assert.deepEqual(doc.parts('acl'), { installed: ['acl', 'acl-dev'], build: ['acl:do'], sources: [], distribution: [] });
    assert.deepEqual(doc.card('acl').sections, { installed: 2, build: 1, sources: 0, distribution: 0 });
    assert.equal(doc.card('acl').purpose, 'install');
  });

  it('the packages that a recipe generates, but not those that a file generates', () => {
    const doc = opened(recipe('r'), file('f'), packages('a', 'b', 'c', 'd'), joins('r', 'generates', 'a', 'b'), joins('f', 'generates', 'c', 'd'));
    assert.deepEqual(doc.cards(), ['c', 'd', 'r']);
    assert.deepEqual(doc.parts('r'), { installed: ['a', 'b'], build: ['r'], sources: [], distribution: [] });
  });

  it('a package with the purpose source is a source of what it generates, once and with its files', () => {
    const product = [packaged('app'), packaged('src', 'source'), file('main.rs'), joins('src', 'generates', 'app'), joins('src', 'contains', 'main.rs')];
    for (const more of [[], [root('app')], [root('app', 'src')], [joins('src', 'packagedBy', 'app')], [build('b'), joins('b', 'hasOutput', 'app'), joins('b', 'hasInput', 'src')]]) {
      const doc = opened(product, more), [card] = searchCards(doc.kernel, '', 0, ALL).items;
      assert.deepEqual([doc.cards(), doc.parts('app')['sources'], doc.parts('app')['build']!.includes('src'), card!.sections.sources], [['app'], ['src'], false, 1]);
      assert.deepEqual(sectionsOf(doc.kernel, card!.card).sources.map(({ files }) => files), [1]);
    }
    const many = opened(packaged('suite', 'source'), installs('b', 'a'), joins('suite', 'generates', 'a', 'b'));
    assert.deepEqual([many.cards(), many.parts('suite')], [['suite'], { installed: ['a', 'b'], build: [], sources: ['suite'], distribution: [] }]);
  });

  it('the Build of a distribution artifact', () => {
    const doc = opened(packages('app', 'lib'), file('app.bin'), file('lib.a'), build('app:link'), joins('app', 'hasDistributionArtifact', 'app.bin'), joins('lib', 'hasDistributionArtifact', 'lib.a'), joins('app:link', 'hasOutput', 'app.bin', 'lib.a'));
    assert.deepEqual(doc.cards(), ['app']);
    assert.deepEqual(doc.parts('app'), { installed: ['app', 'lib'], build: ['app:link'], sources: [], distribution: ['app.bin', 'lib.a'] });
  });

  it('a package without a maker has a card of its own', () => {
    assert.deepEqual(opened(packages('b', 'a')).cards(), ['a', 'b']);
  });
});

describe('the sources of a card', () => {
  it('are the inputs of its Build, one step far', () => {
    const doc = opened(installs('app'), packages('tar', 'patch', 'far'), file('fix'), build('b'), build('before'), joins('b', 'hasOutput', 'app'), joins('b', 'hasInput', 'tar', 'fix'), joins('patch', 'packagedBy', 'app'), joins('before', 'hasInput', 'far'));
    assert.deepEqual(doc.cards(), ['app']);
    assert.deepEqual(doc.parts('app')['sources'], ['fix', 'patch', 'tar']);
    assert.equal(doc.with('far'), null);
    assert.equal(cardFacts(doc.kernel).unusedSources, 1);
  });

  it('are not what a person or a tool packaged', () => {
    assert.deepEqual(opened(packages('a'), element('Person', 'p'), joins('a', 'packagedBy', 'p')).cards(), ['a']);
  });

  it('do not contain a product, which has a card', () => {
    const doc = opened(installs('app', 'installed'), packages('made'), build('b'), build('c'), joins('b', 'hasOutput', 'app'), joins('c', 'hasOutput', 'made'), joins('b', 'hasInput', 'installed', 'made'));
    assert.deepEqual(doc.cards(), ['app', 'installed', 'made']);
    assert.deepEqual(doc.parts('app')['sources'], []);
  });

  it('an input keeps its card if a package depends on it or contains it', () => {
    const doc = opened(packages('app', 'lib', 'part', 'tar', 'box'), build('b'), joins('b', 'hasOutput', 'app'), joins('b', 'hasInput', 'lib', 'part', 'tar'), joins('app', 'hasStaticLink', 'lib'), joins('box', 'contains', 'part'));
    assert.deepEqual(doc.cards(), ['app', 'box', 'lib', 'part']);
    assert.deepEqual(doc.below('app'), ['lib']);
    assert.deepEqual(doc.parts('app')['sources'], ['lib', 'part', 'tar']);
    assert.equal(doc.with('lib'), 'lib');
    assert.deepEqual(doc.found('lib'), ['lib']);
  });
});

describe('what has no card', () => {
  it('counts the recipes that generate nothing', () => {
    const doc = opened(recipe('used'), recipe('idle-native'), installs('a'), joins('used', 'generates', 'a'));
    assert.deepEqual(cardFacts(doc.kernel), { cards: 1, outside: 0, idleRecipes: 1, unusedSources: 0 });
    assert.equal(doc.with('idle-native'), null);
    assert.equal(doc.with('used'), 'a');
  });

  it('counts no recipe that is on a card as a source or a distribution file', () => {
    const doc = opened(installs('a', 'x'), recipe('r'), recipe('s'), build('b'), joins('b', 'hasOutput', 'a'), joins('b', 'hasInput', 'r'), joins('r', 'dependsOn', 'x'), joins('a', 'hasDistributionArtifact', 's'));
    assert.deepEqual([doc.parts('a').sources, doc.parts('a').distribution, cardFacts(doc.kernel).idleRecipes], [['r'], ['s'], 0]);
  });

  it('but a rootElement always has one', () => {
    const doc = opened(root('r', 's'), recipe('r'), packages('s', 'a'), build('b'), joins('b', 'hasOutput', 'a'), joins('b', 'hasInput', 's'));
    assert.deepEqual(doc.cards(), ['a', 'r', 's']);
    assert.deepEqual(doc.roots(), ['r', 's']);
  });

  it('but a rootElement that generates a package is on the card of that one', () => {
    const doc = opened(root('src', 'app'), packages('src', 'app', 'lock', 'vue', 'dev', 'log'), joins('src', 'generates', 'app'), joins('src', 'contains', 'lock'), joins('lock', 'contains', 'vue', 'dev'),
      joins('app', 'contains', 'vue'), joins('dev', 'dependsOn', 'vue'), joins('src', 'dependsOn', 'log'));
    assert.deepEqual([doc.roots(), doc.outside(), doc.with('src')], [['app'], [], 'app']);
    assert.deepEqual(doc.parts('app'), { installed: ['app'], build: ['src'], sources: [], distribution: [] });
    assert.deepEqual(doc.below('app'), ['dev', 'lock', 'log', 'vue']);
    assert.deepEqual(needsOf(doc.kernel, doc.card('app').card).map(({ name }) => name), ['log']);
    assert.deepEqual(wayDown(doc.kernel, doc.card('app').card, doc.card('dev').card).at(-1), 'dev');
    const only = opened(root('src'), packages('src', 'app', 'lib'), joins('src', 'generates', 'app'), joins('app', 'dependsOn', 'lib'));
    assert.deepEqual([only.roots(), only.below('app'), only.outside()], [['app'], ['lib'], []]);
    const packed = opened(root('src'), packages('src', 'app'), recipe('r'), joins('src', 'generates', 'r'), joins('src', 'packagedBy', 'app'));
    assert.deepEqual([packed.with('src'), packed.roots()], ['src', ['src']]);
    const needed = opened(root('src', 'app'), packages('src', 'app'), joins('src', 'generates', 'app'), joins('app', 'dependsOn', 'src'));
    assert.deepEqual([needed.cards(), needed.roots()], [['app'], ['app']]);
    const chain = opened(root('a', 'b', 'c'), packages('a', 'b', 'c', 'repo', 'low'), joins('repo', 'generates', 'a'), joins('a', 'generates', 'b'), joins('b', 'generates', 'c'), joins('a', 'contains', 'low'));
    assert.deepEqual([chain.cards(), chain.parts('c').build, chain.outside(), chain.below('c')], [['c', 'low'], ['a', 'b', 'repo'], [], ['low']]);
    assert.deepEqual(opened(root('p'), packages('p', 'q'), joins('p', 'generates', 'q'), joins('q', 'generates', 'p')).cards().length, 1);
  });

  it('and all that a source on the card of its product depends on', () => {
    const of = (...more: Item[]) => opened(root('src', 'app'), packages('src', 'app', 'x', 'y'), joins('src', 'generates', 'app'), joins('src', 'dependsOn', 'x'), ...more);
    for (const doc of [of(joins('x', 'generates', 'y')), of(joins('x', 'packagedBy', 'y')), opened(root('src', 'app'), packages('src', 'app'), recipe('x'), joins('src', 'generates', 'app'), joins('src', 'dependsOn', 'x'))]) {
      assert.deepEqual([doc.below('app'), needsOf(doc.kernel, doc.card('app').card).map(({ name }) => name)], [['x'], ['x']]);
    }
  });

  it('wherever a root that is a source stands in the document', () => {
    for (const ids of [['src', 'p1', 'p2', 'other'], ['p1', 'src', 'other', 'p2'], ['other', 'p2', 'p1', 'src']]) {
      const doc = opened(root(...ids), build('b'), packages(...ids, 'A', 'B', 'inner'), joins('src', 'generates', 'p1', 'p2'), joins('src', 'packagedBy', 'other'), joins('b', 'hasOutput', 'other'), joins('b', 'hasInput', 'src'),
        joins('p1', 'contains', 'A'), joins('p2', 'contains', 'B'), joins('A', 'dependsOn', 'B'), joins('src', 'contains', 'inner'));
      assert.deepEqual([doc.cards(), doc.parts('src').installed, doc.below('src')], [['A', 'B', 'inner', 'other', 'src'], ['p1', 'p2'], ['A', 'inner']]);
      assert.equal(doc.with('src'), doc.with('p1'));
    }
  });

  it('but the inputs of a Build that gives only a file have one', () => {
    const doc = opened(packages('liba', 'libb'), file('bin'), build('b'), joins('b', 'hasInput', 'liba', 'libb'), joins('b', 'hasOutput', 'bin'));
    assert.deepEqual([doc.cards(), cardFacts(doc.kernel).unusedSources], [['liba', 'libb'], 0]);
  });

  it('but a maker or a source of what has no card itself has one', () => {
    assert.deepEqual(opened(installs('a', 'b'), joins('a', 'generates', 'b'), joins('b', 'generates', 'a')).with('b') !== null, true);
    for (const type of ['generates', 'packagedBy']) {
      const doc = opened(installs('a', 'b', 'c'), joins('a', type, 'b'), joins('b', type, 'c'));
      assert.deepEqual([doc.cards(), doc.with('b')], [['a', 'c'], 'c'], type);
    }
  });

  it('but a product that is an input, and a maker or a source of what has no card itself, has one', () => {
    for (const type of ['generates', 'packagedBy']) {
      const doc = opened(root('app'), installs('app', 'lib', 'mid', 'end'), build('b'), joins('b', 'hasOutput', 'app'), joins('b', 'hasInput', 'lib'), joins('lib', type, 'mid'), joins('mid', type, 'end'));
      assert.deepEqual([doc.cards(), doc.below('app'), cardFacts(doc.kernel).unusedSources], [['app', 'end', 'lib'], ['lib'], 0], type);
    }
  });

  it('a relationship of a package with itself changes nothing', () => {
    const doc = opened(packages('a', 'b'), ['dependsOn', 'contains', 'generates', 'packagedBy'].map((type) => joins('a', type, 'a')));
    assert.deepEqual([doc.cards(), doc.below('a')], [['a', 'b'], []]);
    assert.deepEqual(doc.parts('a'), { installed: ['a'], build: [], sources: [], distribution: [] });
  });

  it('two packages with one id are one, which is the first', () => {
    const doc = opened(root('app'), packages('app'), packaged('twin', undefined, { name: 'first' }), packaged('twin', undefined, { name: 'second' }), joins('app', 'dependsOn', 'twin'));
    assert.deepEqual([doc.cards(), doc.below('app')], [['app', 'first'], ['first']]);
    assert.equal(cardOf(doc.kernel, 3), doc.card('first').card);
  });

  it('an element that is not there has none', () => {
    const doc = opened(packages('a'));
    assert.equal(cardOf(doc.kernel, 99), null);
    assert.deepEqual(childrenOf(doc.kernel, 99, 0, ALL), { items: [], total: 0 });
    assert.deepEqual(sectionsOf(doc.kernel, 99), { installed: [], build: [], sources: [], distribution: [] });
    assert.deepEqual(pathTo(doc.kernel, 99), [99]);
  });
});

describe('a package that a package with a card depends on', () => {
  // In the order of the document and in reverse.
  const both = (graph: Item[], check: (doc: ReturnType<typeof opened>) => void): void => { for (const items of [graph, [...graph].reverse()]) check(opened(items)); };

  it('has a card of its own, also if it was packaged into another one or generates one', () => {
    for (const type of ['packagedBy', 'generates']) {
      both([root('app'), ...packages('app', 'lib', 'pkg'), joins('app', 'dependsOn', 'lib'), joins('lib', type, 'pkg')], (doc) => {
        assert.deepEqual([doc.cards(), doc.below('app'), doc.outside()], [['app', 'lib', 'pkg'], ['lib'], ['pkg']], type);
        assert.deepEqual(doc.parts('lib')['installed'], ['lib']);
        assert.deepEqual(doc.parts('pkg')[type === 'generates' ? 'build' : 'sources'], ['lib']);
        assert.deepEqual([doc.with('lib'), doc.found('lib')], ['lib', ['lib']]);
      });
    }
  });

  it('has one at each step of a chain', () => {
    for (const type of ['packagedBy', 'generates']) {
      const ids = ['a', 'b', 'c', 'd'];
      both([root('a'), ...packages(...ids, 'x', 'y', 'z'), ...ids.slice(1).map((id, at) => joins(ids[at]!, 'dependsOn', id)), joins('b', type, 'x'), joins('c', type, 'y'), joins('d', type, 'z')], (doc) => {
        assert.deepEqual([doc.cards(), doc.way('d')], [[...ids, 'x', 'y', 'z'], ids], type);
      });
    }
  });

  it('has none if only a recipe depends on it and it generates a package', () => {
    both([recipe('r1'), recipe('r2'), ...installs('a', 'b'), joins('r1', 'generates', 'a'), joins('r2', 'generates', 'b'), joins('r1', 'dependsOn', 'r2')], (doc) => {
      assert.deepEqual([doc.cards(), doc.with('r2')], [['a', 'b'], 'b']);
    });
  });
});

describe('the name of a card', () => {
  it('is that of the package with the name of the maker', () => {
    const doc = opened(recipe('zlib'), installs('a-zlib', 'libz'), packaged('p', 'install', { name: 'zlib', software_packageVersion: '1.3' }), joins('zlib', 'generates', 'a-zlib', 'libz', 'p'));
    const { name, version, node } = doc.card('zlib');
    assert.deepEqual([name, version, node], ['zlib', '1.3', doc.node('p')]);
  });

  it('is else that of the recipe, or that of the Build before its first colon', () => {
    assert.deepEqual(opened(recipe('r'), installs('b', 'a'), joins('r', 'generates', 'a', 'b')).cards(), ['r']);
    const doc = opened(build('zstd:do_x:y'), installs('b', 'a'), joins('zstd:do_x:y', 'hasOutput', 'a', 'b'));
    assert.deepEqual(doc.cards(), ['zstd']);
    assert.equal(doc.card('zstd').node, doc.node('a'));
  });

  it('is that of the first package if the Build has no name before a colon', () => {
    for (const name of [undefined, ':do_x']) {
      const doc = opened({ ...build('https://a.example/build'), name }, installs('b', 'a'), joins('https://a.example/build', 'hasOutput', 'a', 'b'));
      assert.deepEqual(doc.cards(), ['a']);
    }
  });

  it('is that of the package if there is only one', () => {
    assert.deepEqual(opened(recipe('r'), installs('a'), joins('r', 'generates', 'a')).cards(), ['a']);
  });

  it('gives the order of the tables, also for names that only JavaScript can rank', () => {
    const doc = opened(packages('p10', 'P2', 'い', 'あ', 'é', 'f'));
    assert.deepEqual(doc.cards(), ['é', 'f', 'P2', 'p10', 'あ', 'い']);
  });
});

describe('a recipe without a relationship to a package', () => {
  const versioned = { name: 'acl', software_packageVersion: '2' }, purl = (software_packageUrl: string) => ({ software_packageUrl });
  const inferred = (doc: ReturnType<typeof opened>): boolean => doc.card('acl').isInferred;

  it('is joined by an equal name and version', () => {
    const doc = opened(packaged('p', 'install', versioned), recipe('r', versioned), recipe('old', { ...versioned, software_packageVersion: '1' }));
    assert.deepEqual(doc.parts('acl'), { installed: ['p'], build: ['r?'], sources: [], distribution: [] });
    assert.equal(inferred(doc), true);
    assert.equal(cardFacts(doc.kernel).idleRecipes, 1);
  });

  it('is not joined without a version or against its purl', () => {
    assert.equal(inferred(opened(packaged('p', 'install', { name: 'acl' }), recipe('r', { name: 'acl' }))), false);
    assert.equal(inferred(opened(packaged('p', 'install', { ...versioned, ...purl('pkg:deb/acl@2') }), recipe('r', { ...versioned, ...purl('pkg:rpm/acl@2') }))), false);
  });

  it('is joined by the purl before its ?, with all packages that have it', () => {
    const doc = opened(packaged('acl', 'install', purl('pkg:yocto/acl@2?arch=x')), packaged('acl-dev', 'install', purl('pkg:yocto/acl@2')), recipe('r', { externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'packageUrl', identifier: 'pkg:yocto/acl@2?arch=y' }] }));
    assert.deepEqual(doc.cards(), ['r']);
    assert.deepEqual(doc.parts('r'), { installed: ['acl', 'acl-dev?'], build: ['r?'], sources: [], distribution: [] });
  });

  it('is not joined if there are several', () => {
    const same = purl('pkg:yocto/acl@2');
    for (const second of [versioned, { name: 'acl-native', ...same }]) {
      const first = second === versioned ? versioned : { name: 'x', ...same };
      const doc = opened(packaged('p', 'install', { ...versioned, ...same }), recipe('r', first), recipe('r2', second));
      assert.equal(inferred(doc), false);
      assert.equal(cardFacts(doc.kernel).idleRecipes, 2);
    }
  });

  it('is not joined if a relationship tells the maker of either', () => {
    const made = opened(packaged('p', 'install', versioned), build('b'), recipe('r', versioned), joins('b', 'hasOutput', 'p'));
    assert.equal(inferred(made), false);
    const busy = opened(packaged('p', 'install', versioned), installs('q'), recipe('r', versioned), joins('r', 'generates', 'q'));
    assert.deepEqual(busy.cards(), ['acl', 'q']);
  });
});

describe('the tree', () => {
  it('starts from the rootElement, also through an Sbom', () => {
    const doc = opened(root('sbom'), element('software_Sbom', 'sbom', { rootElement: ['a'] }), packages('a', 'b', 'c'), joins('a', 'dependsOn', 'b'));
    assert.deepEqual([doc.roots(), doc.below('a'), doc.outside()], [['a'], ['b'], ['c']]);
  });

  it('starts without a rootElement from what nothing depends on, and from the first card of a cycle', () => {
    const doc = opened(packages('a', 'b', 'x', 'y', 'z'), joins('a', 'dependsOn', 'b'), joins('z', 'dependsOn', 'y'), joins('y', 'dependsOn', 'x'), joins('x', 'dependsOn', 'z'));
    assert.deepEqual([doc.roots(), doc.outside()], [['a', 'x'], []]);
    assert.deepEqual(doc.below('y'), ['x']);
  });

  it('shows no root that another root leads to, also through others', () => {
    const doc = opened(root('a', 'b', 'c'), packages('a', 'b', 'c', 'x'), joins('c', 'dependsOn', 'x'), joins('x', 'dependsOn', 'a'));
    assert.deepEqual(doc.roots(), ['b', 'c']);
  });

  it('has the contents of a root that no dependency leads to, at any depth', () => {
    const doc = opened(root('image'), packages('image', 'dep', 'box', 'inner', 'low'), file('f'), joins('image', 'dependsOn', 'dep'), joins('image', 'contains', 'dep', 'box', 'f'), joins('f', 'contains', 'inner', 'low'), joins('inner', 'dependsOn', 'low'));
    assert.deepEqual(doc.below('image'), ['box', 'dep', 'inner']);
    assert.deepEqual(doc.below('inner'), ['low']);
    assert.equal(doc.card('image').children, 3);
  });

  it('has one card of contents that depend on each other in a cycle', () => {
    const doc = opened(root('image'), packages('image', 'a', 'b'), joins('image', 'contains', 'b', 'a'), joins('a', 'dependsOn', 'b'), joins('b', 'dependsOn', 'a'));
    assert.deepEqual([doc.below('image'), doc.below('a'), doc.below('b')], [['a'], ['b'], ['a']]);
  });

  it('has the products that went into the Build of a root', () => {
    const doc = opened(root('image'), packages('image', 'tar'), installs('a', 'b'), build('b1'), joins('b1', 'hasOutput', 'image'), joins('b1', 'hasInput', 'a', 'b', 'tar'), joins('a', 'dependsOn', 'b'));
    assert.deepEqual([doc.below('image'), doc.outside()], [['a'], []]);
    assert.deepEqual(doc.parts('image')['sources'], ['tar']);
  });

  it('keeps what only a dependency contains outside, with the name of its holder', () => {
    const doc = opened(root('a'), packages('a', 'b', 'openssl', 'lone'), joins('a', 'dependsOn', 'b'), joins('b', 'contains', 'openssl'));
    assert.deepEqual(outsideCards(doc.kernel, 0, ALL).items.map(({ name, inside }) => [name, inside]), [['lone', null], ['openssl', 'b']]);
    assert.equal(cardFacts(doc.kernel).outside, 2);
  });

  it('names no holder that is on the same card', () => {
    const doc = opened(root('a'), packages('a', 'b', 'part'), build('do'), joins('do', 'hasOutput', 'b', 'part'), joins('b', 'contains', 'part'));
    assert.deepEqual(outsideCards(doc.kernel, 0, ALL).items.map(({ name, inside }) => [name, inside]), [['do', null]]);
  });

  it('follows each type of dependency', () => {
    const types = ['dependsOn', 'DEPENDS_ON', 'hasPrerequisite', 'hasStaticLink', 'hasDynamicLink', 'hasOptionalDependency', 'hasProvidedDependency', 'hasOptionalComponent', 'usesTool'];
    const doc = opened(root('a'), packages('a', 'z', ...types), types.map((type) => joins('a', type, type)), joins('a', 'hasTest', 'z'));
    assert.deepEqual(doc.below('a').sort(), [...types].sort());
  });

  it('names the split package that alone causes a dependency', () => {
    const doc = opened(root('acl'), build('acl:do'), installs('acl', 'acl-ptest', 'acl-doc', 'perl', 'libc', 'man'), joins('acl:do', 'hasOutput', 'acl', 'acl-ptest', 'acl-doc'),
      joins('acl-ptest', 'dependsOn', 'perl', 'libc', 'man', 'acl'), joins('acl', 'dependsOn', 'libc'), joins('acl-doc', 'dependsOn', 'man'));
    assert.deepEqual(childrenOf(doc.kernel, doc.card('acl').card, 0, ALL).items.map(({ name, via }) => [name, via]), [['libc', null], ['man', null], ['perl', 'acl-ptest']]);
  });

  it('names no package that stands for its card, also if the card has the name of a recipe', () => {
    const doc = opened(root('tool-bin'), recipe('tool'), installs('tool-bin', 'tool-dev', 'libc', 'perl'), joins('tool', 'generates', 'tool-bin', 'tool-dev'), joins('tool-bin', 'dependsOn', 'libc'), joins('tool-dev', 'dependsOn', 'perl'));
    assert.deepEqual(childrenOf(doc.kernel, doc.card('tool').card, 0, ALL).items.map(({ name, via }) => [name, via]), [['libc', null], ['perl', 'tool-dev']]);
  });

  it('gives a shared card below each one that needs it, and the shortest way to it', () => {
    const doc = opened(root('a'), packages('a', 'b', 'c', 'd', 'lone'), joins('a', 'dependsOn', 'b', 'd'), joins('b', 'dependsOn', 'c'), joins('c', 'dependsOn', 'd', 'a'), joins('d', 'dependsOn', 'c'));
    assert.deepEqual([doc.below('b'), doc.below('d'), doc.below('c')], [['c'], ['c'], ['a', 'd']]);
    assert.deepEqual([doc.way('d'), doc.way('c'), doc.way('a'), doc.way('lone')], [['a', 'd'], ['a', 'b', 'c'], ['a'], ['lone']]);
  });

  it('gives a part of a list with the number of all', () => {
    const doc = opened(root('a'), packages('a', 'b', 'c', 'd'), joins('a', 'dependsOn', 'b', 'c', 'd'));
    const { items, total } = childrenOf(doc.kernel, doc.card('a').card, 1, 1);
    assert.deepEqual([items.map(({ name }) => name), total], [['c'], 3]);
  });

  it('has the contents of a root that another root contains below both', () => {
    const doc = opened(root('image', 'box'), packages('image', 'box', 'inner', 'low'), joins('image', 'contains', 'box'), joins('box', 'contains', 'inner'), joins('inner', 'contains', 'low'));
    assert.deepEqual([doc.roots(), doc.below('image'), doc.below('box'), doc.outside()], [['image'], ['box', 'inner', 'low'], ['inner', 'low'], []]);
  });

  it('stays fast with 10,000 roots that depend on each other or come from one Build', () => {
    const ids = Array.from({ length: 10_000 }, (_, at) => `d${at}`), parts = ids.map((id) => `in-${id}`);
    const chain = (type: string) => ids.slice(1).map((id, at) => joins(ids[at]!, type, id)), own = ids.map((id, at) => joins(id, 'contains', parts[at]!));
    const graphs = [[chain('dependsOn')], [chain('dependsOn'), own], [build('b'), joins('b', 'hasOutput', ...ids), joins('b', 'hasInput', ...parts)]];
    for (const [at, graph] of graphs.entries()) {
      const { kernel, node } = opened(root(...ids), installs(...ids, ...parts), ...graph), start = performance.now();
      cardFacts(kernel);
      assert.equal(runThrough(matchesOf(kernel, { scope: node('d0') })).length, [10_000, 20_000, 20_001][at]);
      // 0.1 s, and 5 to 25 s with a walk from each root.
      assert.ok(performance.now() - start < 2000, `graph ${at}`);
    }
  });

  it('has below each card only what it contains itself if thousands of roots share their contents', () => {
    const ids = (count: number, name: string) => Array.from({ length: count }, (_, at) => `${name}${at}`);
    const chain = (count: number) => { const all = ids(count, 'd'); return opened(root(...all), installs(...all), all.slice(1).map((id, at) => joins(all[at]!, 'contains', id))); };
    const full = chain(1000);
    assert.equal(childrenOf(full.kernel, cardOf(full.kernel, full.node('d0'))!, 0, 1).total, 999);
    // Roots over one box, which can be a root too. Each part depends on the next ones.
    const box = (roots: number, count: number, isRoot: boolean, dependencies = 0) => {
      const tops = ids(roots, 't'), parts = ids(count, 'p');
      return opened(root(...tops, ...(isRoot ? ['box'] : [])), installs('box', ...tops, ...parts), joins('box', 'contains', ...parts), tops.map((id) => joins(id, 'contains', 'box')),
        dependencies === 0 ? [] : parts.map((id, at) => joins(id, 'dependsOn', ...ids(dependencies, '').map((_, by) => parts[(at + by + 1) % count]!))));
    };
    for (const [make, first, inner] of [[() => chain(17_000), 'd0', 'd1'], [() => box(1000, 10_000, true), 't0', 'box'], [() => box(8200, 17_000, false), 't0', 'box'], [() => box(95, 10_000, true, 20), 't0', 'box']] as const) {
      const doc = make(), start = performance.now();
      assert.equal(cardFacts(doc.kernel).outside, 0);
      // 0.1 to 0.7 s. Without a limit, 4 s to a trap.
      assert.ok(performance.now() - start < 2500, `${first} ${performance.now() - start}`);
      const card = (id: string) => cardOf(doc.kernel, doc.node(id))!;
      assert.deepEqual(doc.names(childrenOf(doc.kernel, card(first), 0, 5)), [inner]);
      if (inner === 'box') assert.ok(childrenOf(doc.kernel, card('box'), 0, 5).total >= 10_000);
    }
  });

  it('can be 50,000 cards deep', () => {
    const ids = Array.from({ length: 50_000 }, (_, at) => `d${at}`), chain = (type: string) => ids.slice(1).map((id, at) => joins(ids[at]!, type, id));
    for (const type of ['dependsOn', 'contains']) {
      const { kernel, node } = opened(root('d0'), packages(...ids), chain(type));
      assert.equal(cardFacts(kernel).outside, 0);
      assert.equal(pathTo(kernel, cardOf(kernel, node('d49999'))!).length, type === 'dependsOn' ? 50_000 : 2);
    }
  });
});

describe('the files of packages', () => {
  // The packages a, b and c generate the files a1, b1, b2 and c1. The image contains a1.
  const makes = (...names: string[]): Item[] => names.flatMap((name) => [file(name), joins(name[0]!, 'generates', name)]);
  const doc = opened(root('image'), packages('image', 'a', 'b', 'c'), makes('a1', 'b1', 'b2', 'c1'), joins('image', 'contains', 'a1'), joins('a1', 'hasStaticLink', 'b1'), joins('b2', 'hasDynamicLink', 'c1'));
  const above = (of: ReturnType<typeof opened>, name: string): string[] => cardsNamed(of.kernel, cardsAbove(of.kernel, [of.card(name).card])[0]).map((card) => card.name);
  const way = (of: ReturnType<typeof opened>, from: string, to: string): string[] => wayDown(of.kernel, of.card(from).card, of.card(to).card);

  it('make the package that generates a file depend on those of the files that it links', () => {
    assert.deepEqual([doc.roots(), doc.below('image'), doc.below('a'), doc.below('b'), doc.outside()], [['image'], ['a'], ['b'], ['c'], []]);
    assert.deepEqual(needsOf(doc.kernel, doc.card('image').card).map(({ name, kinds }) => [name, kinds]), [['a', [{ type: 'generates', scope: '' }]]]);
    assert.deepEqual(neededBy(doc.kernel, doc.card('c').card).map(({ name, kinds }) => [name, kinds]), [['b', [{ type: 'hasDynamicLink', scope: '' }]]]);
  });

  it('carry the impact of a vulnerability no further than they need each other', () => {
    assert.deepEqual([above(doc, 'b'), above(doc, 'c')], [['a', 'b', 'image'], ['b', 'c']]);
    assert.deepEqual([way(doc, 'image', 'b'), way(doc, 'a', 'c')], [['image', 'a1', 'b1', 'b'], []]);
    const cards = ['a', 'b', 'c'].map((name) => doc.card(name).card);
    assert.deepEqual(nearestBelow(doc.kernel, doc.card('image').card, cards)[0], cards.slice(0, 2));
  });

  it('carry it on from a package that another one depends on as a whole', () => {
    const more = opened(packages('app', 'a', 'b', 'c'), makes('a1', 'b1', 'b2', 'c1'), joins('a1', 'hasStaticLink', 'b1'), joins('b2', 'hasStaticLink', 'c1'), joins('app', 'dependsOn', 'b'));
    assert.deepEqual([above(more, 'c'), way(more, 'app', 'c')], [['app', 'b', 'c'], ['app', 'b', 'b2', 'c1', 'c']]);
  });

  it('belong to the packages that contain them if no package generates them', () => {
    const held = opened(packages('a', 'b', 'c'), file('a1'), file('b1'), file('main.c'), joins('a', 'contains', 'a1'), joins('b', 'contains', 'b1'), joins('c', 'contains', 'main.c'), joins('a1', 'dependsOn', 'b1'), joins('main.c', 'generates', 'b1'));
    assert.deepEqual([held.roots(), held.below('a'), held.below('b'), above(held, 'c')], [['a'], ['b'], ['c'], ['a', 'b', 'c']]);
  });

  it('can stand at one end, with a package at the other', () => {
    const mixed = opened(packages('a', 'b', 'c'), file('b1'), joins('b', 'contains', 'b1'), joins('a', 'hasDynamicLink', 'b1'), joins('b1', 'dependsOn', 'c'));
    assert.deepEqual([mixed.roots(), mixed.below('a'), mixed.below('b'), way(mixed, 'a', 'c')], [['a'], ['b'], ['c'], ['a', 'b1', 'c']]);
  });

  it('belong to a package also through the files that contain them, and as its distribution artifact', () => {
    const nested = opened(packages('app', 'lib'), file('dir'), file('exe'), file('lib.a'), joins('app', 'contains', 'dir'), joins('dir', 'contains', 'exe'), joins('lib', 'hasDistributionArtifact', 'lib.a'), joins('exe', 'hasStaticLink', 'lib.a'));
    assert.deepEqual([nested.below('app'), above(nested, 'lib')], [['lib'], ['app', 'lib']]);
  });

  it('leave a product and its source on one card, which needs what the files link', () => {
    for (const purpose of ['source', 'specification']) {
      const made = opened(packaged('bin'), packaged('src', purpose), makes('so').slice(0, 1), file('l1'), packages('lib'), joins('src', 'generates', 'bin', 'so'), joins('bin', 'contains', 'so'), joins('lib', 'generates', 'l1'), joins('so', 'hasStaticLink', 'l1'));
      assert.deepEqual([made.cards(), made.below('bin'), above(made, 'lib')], [['bin', 'lib'], ['lib'], ['bin', 'lib']]);
    }
  });

  it('leave a source on the card of its product if it has several makers, or other files of the source lead there', () => {
    const product = [packaged('bin'), packaged('src', 'source'), file('so'), joins('bin', 'contains', 'so'), joins('src', 'generates', 'bin')];
    for (const more of [[joins('src', 'generates', 'so', 'so')], [packaged('src2', 'source'), joins('src', 'generates', 'so'), joins('src2', 'generates', 'bin', 'so')],
      [file('main.c'), joins('src', 'contains', 'main.c'), joins('main.c', 'generates', 'so')], [file('pre.a'), joins('src', 'contains', 'pre.a'), joins('so', 'hasStaticLink', 'pre.a')]])
      assert.deepEqual(opened(...product, ...more).cards(), ['bin']);
    const built = opened(packaged('bin'), packaged('src', 'source'), file('so'), build('b'), joins('b', 'hasInput', 'src'), joins('b', 'hasOutput', 'bin'), joins('bin', 'contains', 'so'), joins('src', 'generates', 'so'));
    assert.deepEqual([built.cards(), built.parts('bin')['sources']], [['bin'], ['src']]);
  });

  it('do not belong to a package through another package, such as its distribution artifact', () => {
    const wrapped = opened(packages('app', 'archive', 'lib'), file('f'), joins('app', 'hasDistributionArtifact', 'archive'), joins('archive', 'contains', 'f'), joins('f', 'hasStaticLink', 'lib'));
    assert.deepEqual([wrapped.below('archive'), above(wrapped, 'lib')], [['lib'], ['archive', 'lib']]);
  });

  it('lead on from a package without a card to what it contains', () => {
    const hidden = opened(packages('a', 'bad'), recipe('r'), makes('a1'), file('x'), file('r1'), joins('a1', 'hasStaticLink', 'x'), joins('x', 'hasStaticLink', 'r1'), joins('r', 'contains', 'r1', 'bad'));
    assert.deepEqual(above(hidden, 'bad'), ['a', 'bad']);
  });

  it('can depend on the whole of the package that generates them', () => {
    const whole = opened(packages('image', 'm', 'z'), makes('m1', 'm2', 'z1'), joins('image', 'contains', 'm1'), joins('m2', 'hasStaticLink', 'z1'), joins('m1', 'dependsOn', 'm'));
    assert.deepEqual(above(whole, 'z'), ['image', 'm', 'z']);
    const two = opened(packages('m', 'n'), file('f'), joins('m', 'generates', 'f'), joins('n', 'generates', 'f'), joins('f', 'dependsOn', 'n'));
    assert.deepEqual(two.below('m'), ['n']);
  });

  it('stay fast if thousands of packages share them', () => {
    const many = (name: string): string[] => Array.from({ length: 6000 }, (_, at) => `${name}${at}`);
    const shared = [packages('b'), file('f'), file('g'), packages(...many('p'), ...many('q'))], links = many('l');
    for (const more of [[...many('p').map((id) => joins(id, 'contains', 'f')), ...many('q').map((id) => joins(id, 'contains', 'g')), joins('f', 'hasStaticLink', 'g')],
      [links.map(file), joins('p0', 'contains', 'l0'), ...links.slice(1).map((id, at) => joins(links[at]!, 'contains', id)), ...links.map((id) => joins(id, 'hasStaticLink', 'f'))],
      [joins('b', 'generates', 'f'), ...many('p').map((id) => joins(id, 'contains', 'f')), links.map(file), joins('b', 'generates', ...links), ...links.map((id) => joins(id, 'hasStaticLink', 'f'))]]) {
      const kernel = openText(JSON.stringify({ '@context': 'c', '@graph': [shared, more].flat(3) })), start = performance.now();
      assert.ok(topCards(kernel, 0, 1).total > 0);
      assert.ok(performance.now() - start < 3000, `${performance.now() - start} ms`);
    }
  });

  it('can join packages in a cycle, and a package with itself changes nothing', () => {
    const cycle = opened(packages('a', 'b'), makes('a1', 'a2', 'b1'), joins('a1', 'hasStaticLink', 'b1', 'a2'), joins('b1', 'hasStaticLink', 'a2'));
    assert.deepEqual([cycle.roots(), cycle.below('a'), cycle.below('b'), above(cycle, 'a')], [['a'], ['b'], ['a'], ['a', 'b']]);
  });
});

describe('the packages of an AI system', () => {
  const dataset = (id: string): Item => ({ type: 'dataset_DatasetPackage', spdxId: id, name: id }), model: Item = { type: 'ai_AIPackage', spdxId: 'model', name: 'model' };

  it('depend on the datasets that a model was trained on, those that a dataset was made from, and the model that an application loads', () => {
    const doc = opened(root('app'), packages('app'), model, dataset('train'), dataset('raw'), dataset('test'), file('main.py'), joins('app', 'contains', 'main.py'), joins('main.py', 'hasDataFile', 'model'), joins('model', 'trainedOn', 'train'), joins('model', 'testedOn', 'test'), joins('train', 'hasInput', 'raw'));
    assert.deepEqual([doc.roots(), doc.below('app'), doc.below('model'), doc.below('train'), doc.outside()], [['app'], ['model'], ['train'], ['raw'], ['test']]);
    assert.deepEqual(cardsNamed(doc.kernel, cardsAbove(doc.kernel, [doc.card('raw').card])[0]).map(({ name }) => name), ['app', 'model', 'raw', 'train']);
  });

  it('are needed by what has them as data files, unlike a log or another package', () => {
    const doc = opened(packages('app', 'logs'), model, dataset('train'), file('run.log'), joins('logs', 'contains', 'run.log'), joins('app', 'hasDataFile', 'model', 'train', 'run.log', 'logs'));
    assert.deepEqual(doc.below('app').sort(), ['model', 'train']);
  });

  it('do not depend on the input of a package that is no dataset', () => {
    assert.deepEqual(opened(packages('a'), dataset('d'), joins('a', 'hasInput', 'd')).below('a'), []);
  });
});

describe('the column with the number of dependencies', () => {
  const counted = ({ kernel }: Pick<ReturnType<typeof opened>, 'kernel'>): Record<string, number> => {
    const table = tableView(kernel, { tab: 'packages' }), names = table.texts('name');
    return Object.fromEntries(table.texts('dependencyCount').map((count, row) => [names[row]!, Number(count)]));
  };

  it('counts the cards below each package, through its files and the relationships of its maker too', () => {
    const doc = opened(packages('a', 'b', 'c', 'd'), installs('ssl', 'crypto'), recipe('openssl'), recipe('ra'), recipe('tool'), file('a1'), file('b1'), build('ra:do'), build('tool:do'), joins('openssl', 'generates', 'ssl', 'crypto'), joins('ra', 'generates', 'a'), joins('ra:do', 'hasOutput', 'a'),
      joins('a', 'generates', 'a1'), joins('b', 'generates', 'b1'), joins('a1', 'hasStaticLink', 'b1'), joins('a', 'dependsOn', 'ssl', 'crypto', 'c'), joins('ra', 'dependsOn', 'tool'), joins('ra:do', 'dependsOn', 'tool:do'), joins('ssl', 'dependsOn', 'crypto'), joins('d', 'dependsOn', 'urn:elsewhere'));
    const counts = counted(doc);
    assert.deepEqual(doc.below('a'), ['b', 'c', 'openssl', 'tool']);
    for (const name of ['a', 'b', 'c', 'd']) assert.equal(counts[name], doc.below(name).length, name);
    assert.deepEqual([counts['ssl'], counts['ra'], counts['tool']], [0, 1, 0]);
  });

  it('follows an edit', () => {
    const doc = opened(packages('a', 'b'), joins('a', 'dependsOn', 'b'));
    assert.deepEqual(counted(doc), { a: 1, b: 0 });
    removeNode(doc.kernel, 2);
    assert.deepEqual(counted(doc), { a: 0, b: 0 });
  });
});

describe('what recipes and Builds depend on', () => {
  const scoped = (from: string, scope: string, ...to: string[]): Item => ({ ...joins(from, 'dependsOn', ...to), type: 'LifecycleScopedRelationship', scope });
  const notes = (doc: ReturnType<typeof opened>, name: string) => childrenOf(doc.kernel, doc.card(name).card, 0, ALL).items.map(({ name, via, outsideFor }) => [name, via, outsideFor]);
  const image = [root('image'), ...packages('image', 'lib'), ...installs('app'), joins('image', 'contains', 'app', 'lib')];

  it('is below the cards of what they make, and says that it is for the build', () => {
    const byRecipe = opened(image, recipe('app-r'), recipe('lib-r'), joins('app-r', 'generates', 'app'), joins('lib-r', 'generates', 'lib'), joins('app-r', 'dependsOn', 'lib-r'));
    const byBuild = opened(image, build('app:do'), build('lib:do'), joins('app:do', 'hasOutput', 'app'), joins('lib:do', 'hasOutput', 'lib'), joins('app:do', 'dependsOn', 'lib:do'));
    assert.deepEqual([byRecipe.cards(), notes(byRecipe, 'app'), notes(byBuild, 'app')], [['app', 'image', 'lib'], [['lib', 'app-r', 'build']], [['lib', null, 'build']]]);
  });

  it('leaves each package that the image contains directly below the image', () => {
    const doc = opened(image, build('app:do'), build('lib:do'), joins('app:do', 'hasOutput', 'app'), joins('lib:do', 'hasOutput', 'lib'), scoped('app:do', 'build', 'lib:do'));
    assert.deepEqual([notes(doc, 'image'), notes(doc, 'app')], [[['app', null, null], ['lib', null, null]], [['lib', null, 'build']]]);
    const both = opened(image, build('app:do'), build('lib:do'), joins('app:do', 'hasOutput', 'app'), joins('lib:do', 'hasOutput', 'lib'), scoped('app:do', 'build', 'lib:do'), scoped('app', 'runtime', 'lib'));
    assert.deepEqual([notes(both, 'image'), notes(both, 'app')], [[['app', null, null]], [['lib', null, null]]]);
  });

  it('has a card also without a package: its recipe, with the Build of that name, or else the Build', () => {
    const tools = [...image, build('app:do'), build('m4-native:do'), build('gcc-cross:do'), build('unused:do'), file('m4.tar'), joins('app:do', 'hasOutput', 'app'), scoped('app:do', 'build', 'm4-native:do'), scoped('m4-native:do', 'build', 'gcc-cross:do'), joins('m4-native:do', 'hasInput', 'm4.tar')];
    const bare = opened(...tools);
    assert.deepEqual([bare.cards(), bare.below('app'), bare.below('m4-native'), bare.outside()], [['app', 'gcc-cross', 'image', 'lib', 'm4-native'], ['m4-native'], ['gcc-cross'], []]);
    assert.deepEqual([bare.parts('gcc-cross'), bare.with('m4-native:do')], [{ installed: [], build: ['gcc-cross:do'], sources: [], distribution: [] }, 'm4-native:do']);
    const named = opened(...tools, recipe('m4-native', { software_packageVersion: '1.4' }), recipe('app-recipe'), joins('app-recipe', 'generates', 'app'), scoped('app-recipe', 'build', 'm4-native'));
    assert.deepEqual([named.cards(), named.card('m4-native').version, named.below('m4-native')], [bare.cards(), '1.4', ['gcc-cross']]);
    assert.deepEqual([named.parts('m4-native')['build'], named.parts('m4-native')['sources'], cardFacts(named.kernel).idleRecipes], [['m4-native', 'm4-native:do?'], ['m4.tar'], 0]);
  });

  it('is on the way to a card only if no other way leads there', () => {
    const doc = opened(root('app'), installs('app'), packages('mid', 'lib'), build('app:do'), build('lib:do'), build('tool:do'), joins('app:do', 'hasOutput', 'app'), joins('lib:do', 'hasOutput', 'lib'), joins('app', 'dependsOn', 'mid'), joins('mid', 'dependsOn', 'lib'), joins('app:do', 'dependsOn', 'lib:do'), joins('lib:do', 'dependsOn', 'tool:do'));
    assert.deepEqual([doc.way('lib'), doc.way('tool')], [['app', 'mid', 'lib'], ['app', 'mid', 'lib', 'tool']]);
  });

  it('says what a dependency is for if that is not in the product, but never of linked code or of a source', () => {
    const doc = opened(packages('app', 'bison', 'lint', 'junit', 'uml', 'jvm', 'zlib'), scoped('app', 'design', 'uml'), scoped('app', 'test', 'junit'), scoped('app', 'development', 'lint', 'junit'), scoped('app', 'build', 'bison', 'jvm'), scoped('app', 'runtime', 'jvm'),
      { ...scoped('app', 'build', 'zlib'), relationshipType: 'hasStaticLink' });
    assert.deepEqual(notes(doc, 'app').map(([name, , scope]) => [name, scope]), [['jvm', null], ['zlib', null], ['bison', 'build'], ['junit', 'development'], ['lint', 'development'], ['uml', 'design']]);
  });

  it('is a tool that a package or a Build uses, if the tool is a package, but not what it has as a requirement', () => {
    const doc = opened(installs('app'), packages('gcc', 'ld', 'rules'), build('app:do'), { type: 'Tool', spdxId: 'make', name: 'make' }, joins('app:do', 'hasOutput', 'app'), joins('app', 'usesTool', 'gcc', 'make'), joins('app:do', 'usesTool', 'ld'), joins('app', 'hasRequirement', 'rules'));
    assert.deepEqual(notes(doc, 'app').map(([name, , scope]) => [name, scope]), [['gcc', 'build'], ['ld', 'build']]);
  });

  it('can be between a Build and a package, a file or a recipe', () => {
    const doc = opened(root('app'), installs('app'), packages('tool', 'lib'), file('lib/a.h'), build('app:do'), build('gen:do'), recipe('gen'), joins('app:do', 'hasOutput', 'app'), joins('lib', 'contains', 'lib/a.h'),
      joins('app:do', 'hasPrerequisite', 'tool'), joins('app:do', 'dependsOn', 'lib/a.h'), joins('tool', 'dependsOn', 'gen:do'));
    assert.deepEqual(doc.below('app').sort(), ['lib', 'tool']);
    assert.deepEqual(doc.below('tool'), ['gen']);
  });

  it('keeps the ways in the product apart from those outside it, also a shorter one', () => {
    const doc = opened(packages('app', 'mid', 'zlib', 'junit', 'hamcrest'), file('app.bin'), file('tool.bin'), packages('tool'), scoped('app', 'test', 'junit', 'zlib'), joins('app', 'dependsOn', 'mid'), joins('mid', 'dependsOn', 'zlib'), joins('junit', 'dependsOn', 'hamcrest', 'zlib'),
      joins('app', 'contains', 'app.bin'), joins('tool', 'contains', 'tool.bin'), scoped('app.bin', 'build', 'tool.bin'));
    const at = (name: string): number => doc.card(name).card, names = (cards: readonly number[]): string[] => cardsNamed(doc.kernel, cards).map(({ name }) => name);
    assert.deepEqual(nearestBelow(doc.kernel, at('app'), ['mid', 'zlib', 'junit', 'hamcrest', 'tool'].map(at)).map(names).map((found) => found.sort()), [['mid', 'zlib'], ['hamcrest', 'junit', 'tool']]);
    assert.deepEqual([wayDown(doc.kernel, at('app'), at('zlib')), wayDown(doc.kernel, at('app'), at('hamcrest'))], [['app', 'mid', 'zlib'], ['app', 'junit', 'hamcrest']]);
    assert.deepEqual([cardsAbove(doc.kernel, [at('zlib')]).map(names), cardsAbove(doc.kernel, [at('hamcrest')]).map(names)], [[['app', 'junit', 'mid', 'zlib'], []], [['hamcrest', 'junit'], ['app']]]);
  });

  it('can lead a package to Builds that need each other', () => {
    const doc = opened(packages('app'), build('a:do'), build('b:do'), joins('app', 'dependsOn', 'a:do'), joins('a:do', 'dependsOn', 'b:do'), joins('b:do', 'dependsOn', 'a:do'));
    assert.deepEqual([doc.below('app'), doc.below('a'), doc.below('b')], [['a'], ['b'], ['a']]);
  });

  it('gives a card to a source of another Build that a Build needs', () => {
    const doc = opened(packages('app', 'tool'), build('app:do'), build('other:do'), joins('app:do', 'hasOutput', 'app'), joins('other:do', 'hasInput', 'tool'), joins('app:do', 'hasPrerequisite', 'tool'));
    assert.deepEqual(doc.below('app'), ['tool']);
  });

  it('does not count what made the package itself', () => {
    const doc = opened(packages('app', 'source'), build('app:do'), joins('source', 'generates', 'app'), joins('app:do', 'hasOutput', 'app'), joins('app:do', 'hasPrerequisite', 'source'));
    assert.deepEqual([doc.below('app'), tableView(doc.kernel, { tab: 'packages' }).texts('dependencyCount')], [[], ['0', '0']]);
  });

  it('joins a Build to the recipe with its name, also if that has a package', () => {
    const doc = opened(installs('app', 'tool-bin'), build('app:do'), build('tool:do'), recipe('tool'), joins('app:do', 'hasOutput', 'app'), joins('tool', 'generates', 'tool-bin'), joins('app:do', 'dependsOn', 'tool:do'));
    assert.deepEqual([doc.cards(), doc.below('app'), doc.parts('tool-bin')['build']], [['app', 'tool-bin'], ['tool-bin'], ['tool', 'tool:do?']]);
    const needed = opened(packages('app', 'lib'), recipe('tool'), build('tool:do'), joins('app', 'dependsOn', 'tool'), joins('tool:do', 'dependsOn', 'lib'));
    assert.deepEqual([needed.below('app'), needed.below('tool')], [['tool'], ['lib']]);
  });

  it('has a card with its id for a Build without a name, and says what contains a recipe outside the tree', () => {
    const doc = opened(root('app'), packages('app', 'box', 'user'), { type: 'build_Build', spdxId: 'http://x/b' }, recipe('tool'), joins('app', 'dependsOn', 'http://x/b'), joins('user', 'dependsOn', 'tool'), joins('box', 'contains', 'tool'));
    assert.deepEqual(doc.below('app'), ['http://x/b']);
    assert.equal(outsideCards(doc.kernel, 0, ALL).items.find(({ name }) => name === 'tool')!.inside, 'box');
  });

  it('joins no Build to one of two recipes with its name', () => {
    const doc = opened(image, build('app:do'), build('m4:do'), joins('app:do', 'hasOutput', 'app'), joins('app:do', 'dependsOn', 'm4:do'), recipe('r1', { name: 'm4' }), recipe('r2', { name: 'm4' }));
    assert.deepEqual([doc.with('m4:do'), cardFacts(doc.kernel).idleRecipes], ['m4:do', 2]);
  });

  it('comes after the other dependencies, and carries the impact of a vulnerability', () => {
    const doc = opened(root('app'), installs('app'), packages('zlib'), build('app:do'), build('bison:do'), joins('app:do', 'hasOutput', 'app'), joins('app', 'dependsOn', 'zlib'), scoped('app:do', 'build', 'bison:do'));
    assert.deepEqual([doc.below('app'), needsOf(doc.kernel, doc.card('app').card).map(({ name, kinds }) => [name, kinds[0]!.scope])], [['zlib', 'bison'], [['zlib', ''], ['bison', 'build']]]);
    assert.deepEqual(cardsAbove(doc.kernel, [doc.card('bison').card]).map((cards) => cardsNamed(doc.kernel, cards).map(({ name }) => name)), [['bison'], ['app']]);
  });
});

describe('two variants of one package', () => {
  it('are one card, with what each of them needs and is needed by', () => {
    const doc = opened(root('app'), packages('app', 'x', 'y'), [packaged('upstream', undefined, { name: 'ring', software_packageVersion: '0.17.2' }), packaged('source', undefined, { name: 'ring' })], joins('upstream', 'hasVariant', 'source'), joins('app', 'dependsOn', 'source'), joins('upstream', 'dependsOn', 'x'), joins('source', 'dependsOn', 'y'));
    assert.deepEqual([doc.cards(), doc.below('ring'), doc.outside()], [['app', 'ring', 'x', 'y'], ['x', 'y'], []]);
    assert.deepEqual(doc.parts('ring')['installed'], ['upstream', 'source']);
  });

  it('have the name and the version of the one that the other is a variant of, in each order of the document', () => {
    const both = [packaged('source', undefined, { name: 'a-ring', software_packageVersion: 'build' }), packaged('upstream', undefined, { name: 'ring', software_packageVersion: '0.17.2' })];
    const more = [packaged('copy', undefined, { name: 'a-copy' }), joins('upstream', 'hasVariant', 'source'), joins('source', 'hasVariant', 'copy')];
    for (const items of [both, [...both].reverse()]) {
      const doc = opened(...items, ...more);
      assert.deepEqual([doc.cards(), doc.card('ring').version], [['ring'], '0.17.2']);
    }
    const cycle = opened(packages('a', 'b'), joins('a', 'hasVariant', 'b'), joins('b', 'hasVariant', 'a'));
    assert.deepEqual(cycle.cards(), ['a']);
  });

  it('have the name of the package that they are variants of, and not of their maker', () => {
    const doc = opened(recipe('tool'), packages('tool-bin', 'upstream'), joins('tool', 'generates', 'tool-bin'), joins('upstream', 'hasVariant', 'tool-bin'));
    assert.deepEqual([doc.cards(), doc.with('tool-bin')], [['upstream'], 'upstream']);
  });

  it('are joined by the relationship, also if only a name joins the recipe of one of them', () => {
    const named = { name: 'ring', software_packageVersion: '1' };
    const doc = opened(packaged('source', undefined, named), packaged('r', 'specification', named), packages('upstream'), joins('upstream', 'hasVariant', 'source'));
    assert.deepEqual([doc.parts('upstream')['installed'], doc.parts('upstream')['build'], doc.with('r')], [['source', 'upstream'], ['r?'], 'upstream']);
  });

  it('also if one of them would have no card', () => {
    const doc = opened(packages('a', 'b', 'bad'), recipe('r'), joins('a', 'hasVariant', 'r'), joins('r', 'hasVariant', 'b'), joins('r', 'dependsOn', 'bad'));
    assert.deepEqual([doc.cards(), doc.below('a')], [['a', 'bad'], ['bad']]);
  });
});

describe('the search', () => {
  it('finds a card by its name and by each joined element', () => {
    const doc = opened(recipe('openssl'), installs('libcrypto3', 'libssl3', 'other'), build('b'), packages('tarball'), joins('openssl', 'generates', 'libcrypto3', 'libssl3'), joins('b', 'hasOutput', 'libssl3'), joins('b', 'hasInput', 'tarball'));
    for (const query of ['openssl', ' LibCrypto3 ', 'tarball']) assert.deepEqual(doc.found(query), ['openssl'], query);
    assert.deepEqual(doc.found('nothing'), []);
  });
});

describe('after an edit', () => {
  it('the answers are new, and undo brings the former ones back', () => {
    const relationship = joins('a', 'dependsOn', 'b'), doc = opened(root('a'), packages('a', 'b'), relationship), { kernel } = doc;
    assert.deepEqual([doc.below('a'), doc.outside()], [['b'], []]);
    removeNode(kernel, doc.node(relationship.spdxId));
    assert.deepEqual([doc.below('a'), doc.outside()], [[], ['b']]);
    kernel.step(false);
    assert.deepEqual([doc.below('a'), doc.outside()], [['b'], []]);
    change(kernel, [{ do: 'set', node: doc.node('b'), key: 'name', text: '"new"' }]);
    assert.deepEqual(doc.below('a'), ['new']);
  });
});

describe('what a card depends on, and what needs it', () => {
  // The names, each with the types and the scopes, and the split package.
  const ties = (list: ReturnType<typeof needsOf>): string[] => list.map(({ name, kinds, via }) => [name, ...kinds.map(({ type, scope }) => `${type}/${scope}`), ...(via === null ? [] : [`via ${via}`])].join(' '));

  it('are given in both directions, with each type and scope', () => {
    const doc = opened(packages('app', 'lib', 'tool'), joins('app', 'hasStaticLink', 'lib'), { ...joins('app', 'dependsOn', 'lib', 'tool'), type: 'LifecycleScopedRelationship', scope: 'runtime' });
    assert.deepEqual(ties(needsOf(doc.kernel, doc.card('app').card)), ['lib dependsOn/runtime hasStaticLink/', 'tool dependsOn/runtime']);
    assert.deepEqual(ties(neededBy(doc.kernel, doc.card('lib').card)), ['app dependsOn/runtime hasStaticLink/']);
    assert.deepEqual([needsOf(doc.kernel, doc.card('lib').card), neededBy(doc.kernel, doc.card('app').card)], [[], []]);
  });

  it('join the packages of a card, and end with what only a split package causes', () => {
    const doc = opened(installs('acl', 'acl-ptest', 'bash', 'zlib'), build('acl:do'), joins('acl:do', 'hasOutput', 'acl', 'acl-ptest'), joins('acl', 'dependsOn', 'zlib', 'acl-ptest'), joins('acl-ptest', 'dependsOn', 'bash', 'zlib'));
    assert.deepEqual(ties(needsOf(doc.kernel, doc.card('acl').card)), ['zlib dependsOn/', 'bash dependsOn/ via acl-ptest']);
    assert.deepEqual(ties(neededBy(doc.kernel, doc.card('bash').card)), ['acl dependsOn/ via acl-ptest']);
  });

  it('come soon for a card of 20,000 packages that one relationship names', () => {
    const ids = Array.from({ length: 20_000 }, (_, at) => `p${at}`), doc = opened(packages(...ids, 'app'), build('b'), joins('b', 'hasOutput', ...ids), joins('app', 'dependsOn', ...ids));
    const card = cardOf(doc.kernel, 0)!, start = performance.now();
    assert.deepEqual(ties(neededBy(doc.kernel, card)), ['app dependsOn/']);
    assert.ok(performance.now() - start < 3000);
  });

  it('leave out what is no dependency', () => {
    const doc = opened(packages('a', 'inner'), joins('a', 'contains', 'inner'));
    assert.deepEqual(needsOf(doc.kernel, doc.card('a').card), []);
    assert.deepEqual(neededBy(doc.kernel, doc.card('inner').card), []);
  });
});

describe('questions about many cards', () => {
  const doc = opened(root('top'), packages('top', 'mid', 'low', 'side', 'in'), installs('a', 'a-dev'), recipe('idle'), build('a:do'),
    joins('a:do', 'hasOutput', 'a', 'a-dev'), joins('top', 'dependsOn', 'mid', 'side'), joins('mid', 'dependsOn', 'low'), joins('low', 'dependsOn', 'mid', 'a-dev'), joins('top', 'contains', 'in'));
  const { kernel, node, card, cards } = doc, nameOf = (at: number): string => cards().find((name) => card(name).card === at)!;

  it('all cards of an element, also of a shared source and of a recipe with its own card', () => {
    const shared = opened(root('top'), packages('top', 'x', 'y'), recipe('r'), file('src'), build('x:do'), build('y:do'), joins('x:do', 'hasOutput', 'x'), joins('y:do', 'hasOutput', 'y'),
      joins('x:do', 'hasInput', 'src'), joins('y:do', 'hasInput', 'src'), joins('r', 'generates', 'x'), joins('top', 'dependsOn', 'x', 'y', 'r'));
    const on = (id: string): string[] => cardsOf(shared.kernel, [shared.node(id)])[0]!.map((at) => shared.cards().find((name) => shared.card(name).card === at)!);
    assert.deepEqual(on('src'), ['x', 'y']);
    assert.deepEqual(on('r'), ['r', 'x']);
  });

  it('the card of each element', () => {
    assert.deepEqual(cardsOf(kernel, ['a-dev', 'a:do', 'idle', 'low'].map(node)).map((found) => found.map(nameOf)), [['a'], ['a'], [], ['low']]);
    assert.deepEqual(cardsOf(kernel, []), []);
  });

  it('all cards that lead to some, through a cycle and from a root to its contents', () => {
    const above = (...names: string[]): string[] => cardsAbove(kernel, names.map((name) => card(name).card))[0].map(nameOf).sort();
    assert.deepEqual(above('a'), ['a', 'low', 'mid', 'top']);
    assert.deepEqual(above('in', 'side'), ['in', 'side', 'top']);
    assert.deepEqual(above(), []);
  });

  it('which of some cards each one leads to, the nearest first, and the way there', () => {
    const at = (name: string): number => card(name).card, below = (...names: string[]) => names.map((name) => nearestBelow(kernel, at(name), ['a', 'in', 'mid'].map(at))[0].map(nameOf));
    assert.deepEqual(below('top', 'low', 'mid', 'side'), [['in', 'mid', 'a'], ['a', 'mid'], ['a'], []]);
    assert.deepEqual(wayDown(kernel, at('top'), at('a')), ['top', 'mid', 'low', 'a']);
    assert.deepEqual([wayDown(kernel, at('top'), at('top')), wayDown(kernel, at('side'), at('a'))], [['top'], []]);
    assert.deepEqual(cardsNamed(kernel, [at('low')]), [{ node: node('low'), name: 'low' }]);
  });

  it('also through a container that has no card', () => {
    const nested = opened(root('image'), packages('image', 'top', 'bundle', 'inner', 'made'), joins('image', 'dependsOn', 'top', 'made'), joins('top', 'contains', 'bundle'), joins('bundle', 'contains', 'inner'), joins('bundle', 'generates', 'made'));
    assert.equal(nested.cards().includes('bundle'), false);
    assert.deepEqual(wayDown(nested.kernel, nested.card('image').card, nested.card('inner').card), ['image', 'top', 'bundle', 'inner']);
    assert.deepEqual(cardsAbove(nested.kernel, [nested.card('inner').card])[0], ['image', 'top', 'inner'].map((name) => nested.card(name).card).sort((a, b) => a - b));
  });

  it('also the cards that contain one and are no root', () => {
    for (const type of ['dependsOn', 'contains']) {
      const nested = opened(root('image'), packages('image', 'bundle', 'inner'), joins('image', type, 'bundle'), joins('bundle', 'contains', 'inner'));
      assert.equal(cardsAbove(nested.kernel, [nested.card('inner').card])[0].length, 3, type);
    }
  });
});
