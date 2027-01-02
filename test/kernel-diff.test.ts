import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { olderEdition } from '../scripts/gen-yocto-like-sample-old.mjs';
import { change, removeNode } from '../src/kernel/index.ts';
import { openImage } from '../src/kernel/node.ts';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { parseOpenVex } from '../src/model/openvex.ts';
import { fixture } from './fixture.ts';
import { editedPair, nastyPair, type Pair } from './support/diff-cases.ts';
import { documents } from './support/expected.ts';
import { compareDiffs, compareEdited, imageOf, kernelDiff } from './support/kernel-diff.ts';
import { openOlder } from './support/kernel-older.ts';
import { compareDocument } from './support/kernel-views.ts';
import { cpuTime } from './support/cpu-time.ts';

// For a long run: DIFF_SEEDS=5000-90000 node --test test/kernel-diff.test.ts. The message of a failure has the seed.
const [FIRST = 0, END = 1000] = (process.env['DIFF_SEEDS'] ?? '').split('-').filter(Boolean).map(Number);
const EXAMPLES = 'corpus/spdx-examples/software';

function compare(name: string, { before, after, vex }: Pair, kinds?: Set<string>): void {
  for (const line of compareDiffs(name, before, after, vex)) kinds?.add(line.replace(/^(before|after) (\w+) .* (\S+ \S+)$/s, '$1 $2 $3').replace(/^ {2}\["(\w+)".*/s, '$1'));
}

describe('the tables of the kernel show a comparison as those of today do', () => {
  const pairs = documents().filter(({ before }) => before !== undefined);
  it('for four pairs, two of them with statements of --vex or many changes', () => {
    assert.equal(pairs.length, 4);
    for (const { name, text, ...extra } of pairs) compareDocument(name, text, extra);
  });

  it('for random edits of a fixture', () => {
    for (const seed of [1, 2, 3]) {
      const { before, after } = editedPair(fixture('vex/sbom.spdx.json'), seed);
      compareDocument(`vex/sbom.spdx.json, seed ${seed}`, after, { before });
    }
  });

  it('for removed packages with a structured property and with statuses of vulnerabilities', () => {
    const pack = (name: string, more: object = {}): object => ({ type: 'software_Package', spdxId: `urn:${name}`, name, ...more });
    const shown = [pack('b', { verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: 'bb' }] })], removed = ['c', 'a'].map((name) => pack(name, { verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: name + name }] }));
    const vex = [
      { type: 'security_Vulnerability', spdxId: 'urn:v', name: 'CVE-2024-0001' },
      { type: 'security_VexFixedVulnAssessmentRelationship', spdxId: 'urn:r', from: 'urn:v', to: ['urn:a'], relationshipType: 'fixedIn' },
    ];
    compareDocument('removed packages', JSON.stringify({ '@graph': shown }), { before: JSON.stringify({ '@graph': [...shown, ...removed, ...vex] }) });
  });

  it('for a type that is an empty text, which a sort puts last', () => {
    const { before, after } = nastyPair(2105);
    compareDocument('nasty pair, seed 2105', after, { before });
  });
});

describe('the kernel compares two documents as the code of today does', () => {
  const related = [
    ['diff/before.spdx.json', 'diff/after.spdx.json'], ['diff/before.spdx.json', 'vex/sbom.spdx.json'],
    [`${EXAMPLES}/example8/spdx3.0/examplemaven-0.0.1.spdx3.json`, `${EXAMPLES}/example14/spdx3.0/examplemaven-0.0.1-enriched.spdx3.json`],
    [`${EXAMPLES}/example3/spdx3.0/example3-src.spdx3.json`, `${EXAMPLES}/example4/spdx3.0/example4-src.spdx3.json`],
    [`${EXAMPLES}/example3/spdx3.0/example3-bin.spdx3.json`, `${EXAMPLES}/example4/spdx3.0/example4-bin.spdx3.json`],
    [`${EXAMPLES}/example5/spdx3.0/example5-bin.spdx3.json`, `${EXAMPLES}/example6/spdx3.0/example6-bin.spdx3.json`],
    [`${EXAMPLES}/example7/spdx3.0/example7-go-module.spdx3.json`, `${EXAMPLES}/example7/spdx3.0/example7-third-party-modules.spdx3.json`],
    [`${EXAMPLES}/example12/spdx3.0/hello-src.spdx3.json`, `${EXAMPLES}/example12/spdx3.0/hello-dist.spdx3.json`],
    ['corpus/zephyr/app.jsonld', 'corpus/zephyr/modules-deps.jsonld'],
  ] as const;
  for (const [one, other] of related) it(`for ${one} and ${other}, in both orders`, () => {
    const vex = ['vendor', 'distributor'].flatMap((name) => parseOpenVex(fixture(`vex/${name}.openvex.json`), name));
    for (const [before, after] of [[one, other], [other, one]] as const) for (const statements of [[], vex]) compare(`${before} > ${after}`, { before: fixture(before), after: fixture(after), vex: statements });
  });

  it('for the Yocto-like sample and its older edition, in both orders', () => {
    const sample = fixture('yocto-like-sample.spdx.json'), old = JSON.stringify(olderEdition(JSON.parse(sample)));
    compare('old > sample', { before: old, after: sample, vex: [] });
    compare('sample > old', { before: sample, after: old, vex: [] });
  });

  it('for random edits of each fixture', () => {
    const small = documents().filter(({ before, text }) => !before && text.length < 100_000 && graphIn(text) > 0);
    assert.ok(small.length > 40);
    for (const { name, text } of small) for (let seed = FIRST; seed < FIRST + Math.ceil((END - FIRST) / 500); seed++) compare(`${name}, seed ${seed}`, editedPair(text, seed));
  });

  it('for small random graphs in which everything is odd', () => {
    const kinds = new Set<string>();
    for (let seed = FIRST; seed < END; seed++) compare(`nasty pair, seed ${seed}`, nastyPair(seed), kinds);
    // Each of these seeds alone finds one broken rule that the others miss. 14398: an element gets a partner after its text was compared once, and the text named one that got a partner in between.
    for (const seed of [1023, 1039, 2038, 3042, 7774, 9102, 14398]) compare(`nasty pair, seed ${seed}`, nastyPair(seed));
    // The graphs lead to each kind of change, each way to match, and each kind of detail.
    for (const by of ['spdxId', 'packageUrl', 'name', 'content']) for (const kind of ['same', 'changed']) assert.ok(kinds.has(`after elements ${kind} ${by}`), `${kind} ${by}`);
    for (const kind of ['before elements removed -', 'after elements added -', 'before edges removed -', 'after edges added -', 'after edges changed null', 'before findings removed -', 'after findings added -', 'after findings changed null', 'property', 'relationship', 'vex']) assert.ok(kinds.has(kind), kind);
  });

  it('for relationships that lead to many others, level after level', () => {
    const levels = 7, width = 20;
    const related = (side: string): string => JSON.stringify({ '@graph': [{ type: 'software_Package', spdxId: `urn:${side}`, name: 'p' }, ...Array.from({ length: levels * width }, (_, at) => {
      const next = (Math.floor(at / width) + 1) * width;
      return { type: 'Relationship', spdxId: `urn:${side}:${at}`, relationshipType: 'other', from: `urn:${side}`, to: next < levels * width ? Array.from({ length: width }, (_, i) => `urn:${side}:${next + i}`) : [`urn:${side}`] };
    })] });
    const lines = compareDiffs('levels', related('a'), related('b'));
    assert.ok(lines.every((line) => / same | partner |^partner/.test(line)), lines.join('\n'));
  });

  it('in under 5 seconds for many unnamed elements that lead to the same relationships', () => {
    const levels = 7, width = 20, last = (levels - 1) * width;
    const related = (side: string): string => JSON.stringify({ '@graph': [
      { type: 'software_Package', spdxId: 'urn:p', name: 'p' },
      ...Array.from({ length: 400 }, (_, i) => ({ type: 'software_Package', spdxId: `urn:${side}:u${i}`, verifiedUsing: [`urn:${side}:0`] })),
      ...Array.from({ length: levels * width }, (_, at) => ({ type: 'Relationship', spdxId: `urn:${side}:${at}`, relationshipType: 'other', from: 'urn:p', to: at < last ? Array.from({ length: width }, (_, i) => `urn:${side}:${(Math.floor(at / width) + 1) * width + i}`) : ['urn:p'] })),
    ] });
    const kernel = openImage(imageOf(related('b')));
    openOlder(kernel, imageOf(related('a')));
    const start = cpuTime(), { elements } = kernelDiff(kernel).after;
    assert.ok(cpuTime() - start < 5000);
    assert.ok([...elements.values()].every(({ kind }) => kind === 'same'));
  });

  it('for package URLs that differ in the case of a letter outside ASCII', () => {
    const packaged = (name: string, purl: string): string => JSON.stringify({ '@graph': [{ type: 'software_Package', spdxId: `urn:${name}`, name, software_packageUrl: purl }] });
    const lines = compareDiffs('É and é', packaged('old', 'pkg:npm/É@1'), packaged('new', 'pkg:npm/%C3%A9@1'));
    assert.ok(lines.some((line) => line.endsWith('packageUrl')), lines.join('\n'));
  });

  it('for an element with two types against one with a single type', () => {
    const CLASSES = ['ai_AIPackage', 'Agent', 'Bom', 'dataset_DatasetPackage', 'security_Vulnerability', 'simplelicensing_LicenseExpression', 'software_File', 'software_Package', 'software_Sbom', 'Tool'];
    const named = (id: string, type: string | readonly string[]) => ({ type, spdxId: `urn:${id}`, name: `n${id.slice(1)}` });
    const pairs = CLASSES.flatMap((one) => CLASSES.map((other) => [one, other] as const)).filter(([one, other]) => one !== other);
    for (const single of CLASSES) {
      const before = pairs.map((pair, i) => named(`a${i}`, pair)), after = pairs.map((_, i) => named(`b${i}`, single));
      compareDiffs(`two types and ${single}`, JSON.stringify({ '@graph': before }), JSON.stringify({ '@graph': after }));
    }
  });

  it('for an object inside of an element with a type that is an Element and one that is none', () => {
    const inside = ['Tool', 'ai_AIPackage', 'security_Vulnerability', 'software_File'].flatMap((element) => ['Hash', 'ExternalRef', 'ai_EnergyConsumption', 'extension_CdxPropertyEntry'].flatMap((value) => [[element, value], [value, element]]));
    const holding = (side: string): string => JSON.stringify({ '@graph': inside.map((type, i) => ({ type: 'software_Package', spdxId: `urn:p${i}`, name: `p${i}`, verifiedUsing: [{ type, spdxId: `urn:${side}${i}` }] })) });
    compareDiffs('types inside', holding('a'), holding('b'));
  });

  it('for the roots of two documents that nothing else matches', () => {
    const rooted = (side: string): string => JSON.stringify({ '@graph': [{ type: 'SpdxDocument', spdxId: `urn:d-${side}`, name: side, rootElement: [`urn:r-${side}`] }, { type: 'software_Sbom', spdxId: `urn:r-${side}`, name: `root ${side}` }] });
    const lines = compareDiffs('roots', rooted('a'), rooted('b'));
    assert.ok(lines.some((line) => line.endsWith('same root')), lines.join('\n'));
  });

  it('for a root without a name that lists an annotation and a relationship about itself', () => {
    const rooted = (side: string, ...added: string[]): string => JSON.stringify({ '@graph': [
      { type: 'SpdxDocument', spdxId: `urn:${side}:d`, name: 'd', rootElement: [`urn:${side}:s`] },
      { type: 'software_Sbom', spdxId: `urn:${side}:s`, element: ['a', 'r', 'p', ...added].map((id) => `urn:${side}:${id}`) },
      { type: 'Annotation', spdxId: `urn:${side}:a`, subject: `urn:${side}:s`, annotationType: 'review', statement: 'checked' },
      { type: 'Relationship', spdxId: `urn:${side}:r`, from: `urn:${side}:s`, relationshipType: 'describes', to: [`urn:${side}:p`] },
      ...['p', ...added].map((id) => ({ type: 'software_Package', spdxId: `urn:${side}:${id}`, name: id })),
    ] });
    const before = rooted('old'), after = rooted('new', 'q');
    compare('a ring through the root', { before, after, vex: [] });
    const alsoPackage = (text: string): string => text.replace('"software_Sbom"', '["software_Sbom","software_Package"]');
    compare('a root that is a package first', { before: alsoPackage(before), after: alsoPackage(after), vex: [] });
    const kernel = openImage(imageOf(after));
    openOlder(kernel, imageOf(before));
    const { before: removed, after: shown } = kernelDiff(kernel);
    const kinds = (side: typeof shown): string[] => [...side.elements.values()].map(({ kind }) => kind);
    assert.deepEqual([kinds(removed), kinds(shown).filter((kind) => kind !== 'same')], [[], ['added']]);
  });

  it('for a version that edits lead to, and after they are taken back', () => {
    compareEdited('vex/sbom.spdx.json', fixture('vex/sbom.spdx.json'), [
      (kernel) => change(kernel, [{ do: 'set', node: 5, key: 'name', text: '"another name"' }]),
      (kernel) => removeNode(kernel, 3),
      (kernel) => change(kernel, [{ do: 'append', text: '{"type":"software_Package","spdxId":"urn:new","name":"new"}' }, { do: 'append', text: '{"type":"Relationship","spdxId":"urn:new-r","from":"urn:new","to":["urn:new"],"relationshipType":"dependsOn"}' }]),
    ]);
  });
});

// 0 for a file that is refused.
function graphIn(text: string): number {
  try {
    return graphOf(parseDocument(text)).length;
  } catch {
    return 0;
  }
}
