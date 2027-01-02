import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseOpenVex } from '../src/model/openvex.ts';
import { DEFAULT_LAYOUT } from '../src/config/columns.ts';
import { detailLines } from '../src/model/diff-rows.ts';
import { diffLineText, type DocumentDiff } from '../src/model/diff.ts';
import { graphOf, parseDocument, type SpdxDocument } from '../src/model/document.ts';
import type { Json, JsonObject } from '../src/model/json.ts';
import { cellText, layoutPropertyKeys } from '../src/model/tables.ts';
import { GRID_TABS, type GridTab } from '../src/model/tabs.ts';
import { NO_VEX, vexFindings, type VexStatement } from '../src/model/vex.ts';
import { openImage } from '../src/kernel/node.ts';
import { fixture } from './fixture.ts';
import { marked, withNewIdsReversed } from './support/diff.ts';
import type { Answers } from './support/expected.ts';
import { openKernel } from './support/kernel-answers.ts';
import { imageOf, kernelDiff } from './support/kernel-diff.ts';
import { openOlder } from './support/kernel-older.ts';
import { cpuTime } from './support/cpu-time.ts';

const before = parseDocument(fixture('diff/before.spdx.json'));
const after = parseDocument(fixture('diff/after.spdx.json'));
const KEYS = layoutPropertyKeys(DEFAULT_LAYOUT);

const INFO = { type: 'CreationInfo', '@id': '_:info', created: '2026-01-01T00:00:00Z', createdBy: ['urn:ann'], specVersion: '3.0.1' };
const docOf = (...graph: JsonObject[]): SpdxDocument => parseDocument(JSON.stringify({ '@context': 'c', '@graph': [INFO, ...graph] }));
const pkg = (spdxId: string, name: string, more: JsonObject = {}): JsonObject => ({ type: 'software_Package', spdxId, creationInfo: '_:info', name, ...more });
const link = (spdxId: string, from: string, relationshipType: string, ...to: string[]): JsonObject => ({ type: 'Relationship', spdxId, creationInfo: '_:info', from, relationshipType, to });

function diffDocuments(old: SpdxDocument, doc: SpdxDocument, statements: readonly VexStatement[]): DocumentDiff {
  const kernel = openImage(imageOf(JSON.stringify(doc.root)));
  openOlder(kernel, imageOf(JSON.stringify(old.root)));
  return kernelDiff(kernel, statements);
}

function labelOf(obj: JsonObject | undefined): string {
  return String(obj?.['name'] ?? obj?.['simplelicensing_licenseExpression'] ?? obj?.['spdxId']);
}

function outcome(old: SpdxDocument, doc: SpdxDocument) {
  const diff = diffDocuments(old, doc, NO_VEX);
  const of = (kind: string): string[] => [...diff.after.elements].filter(([, change]) => change.kind === kind).map(([at, change]) => `${labelOf(graphOf(doc)[at])}${'matchedBy' in change ? ` (${change.matchedBy})` : ''}`).sort();
  return { added: of('added'), removed: [...diff.before.elements.keys()].map((at) => labelOf(graphOf(old)[at])).sort(), changed: of('changed'), same: of('same') };
}

function details(diff: DocumentDiff, doc: SpdxDocument, name: string): string[] {
  const at = graphOf(doc).findIndex((obj) => obj['name'] === name);
  const change = diff.after.elements.get(at);
  return change?.kind === 'changed' ? change.details.flatMap(detailLines).map(diffLineText) : [];
}

describe('a property whose two values read the same', () => {
  it('shows the identifiers of the two elements when a reference moves to another element of the same name', () => {
    const people = [{ type: 'Person', spdxId: 'urn:ann', creationInfo: '_:info', name: 'Ann' }, { type: 'Person', spdxId: 'urn:ann-2', creationInfo: '_:info', name: 'Ann' }];
    const old = docOf(...people, pkg('urn:p', 'p', { suppliedBy: 'urn:ann' }));
    const doc = docOf(...people, pkg('urn:p', 'p', { suppliedBy: 'urn:ann-2' }));
    assert.deepEqual(details(diffDocuments(old, doc, NO_VEX), doc, 'p'), ['- suppliedBy: urn:ann', '+ suppliedBy: urn:ann-2']);
  });
});

describe('the diff of the fixture pair', () => {
  it('holds exactly the known elements in each set, with what matched them', () => {
    assert.deepEqual(outcome(before, after), {
      added: ['Apache-2.0', 'new-lib', 'new.c'],
      removed: ['gone.c', 'old-lib'],
      changed: ['alpha (spdxId)', 'beta (packageUrl)', 'delta (spdxId)', 'eta (name)', 'zeta (spdxId)'],
      same: ['CVE-2026-3001 (spdxId)', 'Example Maintainer (spdxId)', 'MIT (spdxId)', 'firmware after (root)', 'gamma (name)', 'kept.c (spdxId)'],
    });
  });

  it('names what changed in each element', () => {
    const diff = diffDocuments(before, after, NO_VEX);
    assert.deepEqual(details(diff, after, 'alpha'), ['- software_packageVersion: 1.0.0', '+ software_packageVersion: 1.1.0']);
    assert.deepEqual(details(diff, after, 'beta'), ['- software_packageVersion: 1.0.0', '+ software_packageVersion: 2.0.0', '- externalIdentifier: packageUrl pkg:npm/beta@1.0.0', '+ externalIdentifier: packageUrl pkg:npm/beta@2.0.0']);
    assert.deepEqual(details(diff, after, 'delta'), ['- contains gone.c', '+ contains new.c', '+ CVE-2026-3001: affected']);
    assert.deepEqual(details(diff, after, 'eta'), ['- software_homePage: https://example.org/eta']);
    assert.deepEqual(details(diff, after, 'zeta'), ['- CVE-2026-3001: affected', '+ CVE-2026-3001: fixed']);
  });

  it('puts the version first and the name second', () => {
    const old = docOf(pkg('urn:p', 'a', { software_packageVersion: '1', comment: 'x' }));
    const doc = docOf(pkg('urn:p', 'b', { software_packageVersion: '2', comment: 'y' }));
    assert.deepEqual(details(diffDocuments(old, doc, NO_VEX), doc, 'b'), ['- software_packageVersion: 1', '+ software_packageVersion: 2', '- name: a', '+ name: b', '- comment: x', '+ comment: y']);
  });

  it('reads a value that stands beside its element as a part of the element', () => {
    const build = (id: string, identifier: string): SpdxDocument => docOf(
      pkg('urn:p', 'a', { externalIdentifier: [id] }),
      { type: 'ExternalIdentifier', spdxId: id, externalIdentifierType: 'packageUrl', identifier },
    );
    const old = build('urn:old', 'pkg:npm/a@1');
    assert.equal(marked(diffDocuments(old, build('urn:new', 'pkg:npm/a@1'), NO_VEX)), 0);
    const doc = build('urn:new', 'pkg:npm/a@2');
    assert.deepEqual(details(diffDocuments(old, doc, NO_VEX), doc, 'a'), ['- externalIdentifier: packageUrl pkg:npm/a@1', '+ externalIdentifier: packageUrl pkg:npm/a@2']);
  });

  it('reads a reference that is written as an object like one that is a string', () => {
    const build = (ref: Json, id: string, identifier: string): SpdxDocument => docOf(
      pkg('urn:p', 'a', { externalIdentifier: [ref] }),
      { type: 'ExternalIdentifier', '@id': id, externalIdentifierType: 'other', identifier },
    );
    for (const id of ['_:b', 'urn:e']) {
      const old = build({ '@id': id }, id, '1');
      assert.equal(marked(diffDocuments(old, build(id, id, '1'), NO_VEX)), 0);
      const doc = build({ '@id': id }, id, '2');
      assert.deepEqual(details(diffDocuments(old, doc, NO_VEX), doc, 'a'), ['- externalIdentifier: other 1', '+ externalIdentifier: other 2']);
    }
  });

  it('tells packages with one package URL apart by their files', () => {
    const build = (run: string, copies: readonly string[]): SpdxDocument => docOf(...copies.flatMap((copy) => [
      pkg(`urn:${run}:${copy}`, 'lodash', { software_packageUrl: 'pkg:npm/lodash@4' }),
      { type: 'software_File', spdxId: `urn:${run}:file:${copy}`, name: 'LICENSE', verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: copy }] },
      link(`urn:${run}:link:${copy}`, `urn:${run}:${copy}`, 'contains', `urn:${run}:file:${copy}`),
    ]));
    const diff = diffDocuments(build('old', ['aa', 'bb']), build('new', ['bb', 'aa']), NO_VEX);
    assert.equal(marked(diff), 0);
    assert.ok([...diff.after.elements.values()].some((change) => 'matchedBy' in change && change.matchedBy === 'packageUrl'));
  });

  it('tells packages with one name apart by their version, also when another property changed', () => {
    const build = (run: string, comment: string): SpdxDocument => docOf(...['1.1', '3.0'].map((version) => pkg(`urn:${run}:${version}`, 'openssl', { software_packageVersion: version, comment })));
    const doc = build('new', 'b');
    const diff = diffDocuments(build('old', 'a'), doc, NO_VEX);
    assert.equal(marked(diff), 2);
    assert.deepEqual(details(diff, doc, 'openssl'), ['- comment: a', '+ comment: b']);
  });

  it('matches by a package URL that stands beside its package', () => {
    const build = (run: string, name: string): SpdxDocument => docOf(
      pkg(`urn:${run}`, name, { externalIdentifier: [`urn:${run}:id`] }),
      { type: 'ExternalIdentifier', spdxId: `urn:${run}:id`, externalIdentifierType: 'packageUrl', identifier: 'pkg:npm/a@1' },
    );
    const doc = build('new', 'b');
    assert.deepEqual(details(diffDocuments(build('old', 'a'), doc, NO_VEX), doc, 'b'), ['- name: a', '+ name: b']);
  });

  it('matches by an external identifier of the non-SPDX type purl', () => {
    const build = (run: string, name: string): SpdxDocument => docOf(pkg(`urn:${run}`, name, { externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'purl', identifier: 'pkg:npm/a@1' }] }));
    assert.deepEqual(outcome(build('old', 'a'), build('new', 'b')).changed, ['b (packageUrl)']);
  });

  it('marks a vulnerability when a new assessment is overridden by the one that was there', () => {
    const assess = (spdxId: string, type: string, relationshipType: string): JsonObject => ({ ...link(spdxId, 'urn:v', relationshipType, 'urn:p'), type });
    const build = (...more: JsonObject[]): SpdxDocument => docOf(pkg('urn:p', 'p'), { type: 'security_Vulnerability', spdxId: 'urn:v', name: 'CVE-1' }, ...more, assess('urn:fixed', 'security_VexFixedVulnAssessmentRelationship', 'fixedIn'));
    const diff = diffDocuments(build(), build(assess('urn:affected', 'security_VexAffectedVulnAssessmentRelationship', 'affects')), NO_VEX);
    assert.deepEqual([...diff.after.findings.values()], [{ kind: 'changed', matchedBy: null, details: [{ kind: 'property', key: 'conflict', before: [], after: ['affected · SPDX'] }] }]);
  });

  it('matches an element without a name by its content only when nothing in it changed', () => {
    const build = (run: string, statement: string): SpdxDocument => docOf(pkg('urn:p', 'p'), { type: 'Annotation', spdxId: `urn:${run}`, annotationType: 'other', subject: 'urn:p', statement });
    const same = diffDocuments(build('old', 'a'), build('new', 'a'), NO_VEX);
    assert.deepEqual([same.before.elements.size, [...same.after.elements.values()].at(-1)], [0, { kind: 'same', matchedBy: 'content' }]);
    assert.equal(marked(diffDocuments(build('old', 'a'), build('new', 'b'), NO_VEX)), 2);
  });

  it('marks a package when a license set inside its license set changed, also when no set has a name', () => {
    const build = (run: string, license: string): SpdxDocument => docOf(
      pkg('urn:p', 'p'), ...['MIT', 'ISC', 'Zlib'].map((name) => ({ type: 'expandedlicensing_ListedLicense', spdxId: `urn:${name}`, name })),
      { type: 'expandedlicensing_ConjunctiveLicenseSet', spdxId: `urn:${run}:inner`, expandedlicensing_member: ['urn:MIT', `urn:${license}`] },
      { type: 'expandedlicensing_DisjunctiveLicenseSet', spdxId: `urn:${run}:outer`, expandedlicensing_member: ['urn:MIT', `urn:${run}:inner`] },
      link(`urn:${run}:link`, 'urn:p', 'hasDeclaredLicense', `urn:${run}:outer`),
    );
    const packageAt = (doc: SpdxDocument): number => graphOf(doc).findIndex(({ name }) => name === 'p');
    for (const [license, kind] of [['ISC', 'same'], ['Zlib', 'changed']] as const) {
      const doc = build('new', license);
      assert.equal(diffDocuments(build('old', 'ISC'), doc, NO_VEX).after.elements.get(packageAt(doc))?.kind, kind);
    }
  });

  it('marks an element when one of two relationships with different scopes goes', () => {
    const build = (...scopes: string[]): SpdxDocument => docOf(pkg('urn:p', 'p'), pkg('urn:q', 'q'), ...scopes.map((scope) => ({ ...link(`urn:${scope}`, 'urn:p', 'dependsOn', 'urn:q'), type: 'LifecycleScopedRelationship', scope })));
    const doc = build('build');
    assert.deepEqual(details(diffDocuments(build('build', 'runtime'), doc, NO_VEX), doc, 'p'), ['- dependsOn q']);
  });

  it('does not mark an element when one of two equal relationships goes', () => {
    const build = (...links: string[]): SpdxDocument => docOf(pkg('urn:p', 'p'), pkg('urn:q', 'q'), ...links.map((id) => link(id, 'urn:p', 'dependsOn', 'urn:q')));
    const diff = diffDocuments(build('urn:1', 'urn:2'), build('urn:1'), NO_VEX);
    assert.deepEqual([[...diff.after.elements.values()].map(({ kind }) => kind), [...diff.before.edges.values()].map(({ kind }) => kind)], [['same', 'same'], ['removed']]);
  });

  it('keeps the target of a reference that is written as an object', () => {
    const doc = (id: string): SpdxDocument => docOf(pkg('urn:p', 'a', { suppliedBy: { '@id': id } }));
    assert.equal(marked(diffDocuments(doc('urn:x'), doc('urn:x'), NO_VEX)), 0);
    assert.equal(marked(diffDocuments(doc('urn:x'), doc('urn:y'), NO_VEX)), 1);
  });

  it('swaps added and removed when the two documents change places', () => {
    const { added, removed } = outcome(after, before);
    assert.deepEqual({ added, removed }, { added: ['gone.c', 'old-lib'], removed: ['Apache-2.0', 'new-lib', 'new.c'] });
  });
});

describe('the diff of a document with itself', () => {
  it('is empty after every spdxId and the order changed, without a fetched sample', () => {
    for (const name of ['yocto-like-sample.spdx.json', 'vex/sbom.spdx.json', 'small-package.spdx.json', 'diff/after.spdx.json']) {
      const text = fixture(name);
      assert.equal(marked(diffDocuments(parseDocument(text), parseDocument(withNewIdsReversed(text)), NO_VEX)), 0, name);
    }
  });

  it('is empty after the order of the elements, of the keys, and of the items changes', () => {
    const turned = (value: Json): Json => {
      if (Array.isArray(value)) return value.map(turned).reverse();
      return typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value).reverse().map(([key, held]) => [key, held === undefined ? null : turned(held)])) : value;
    };
    const text = fixture('yocto-like-sample.spdx.json');
    assert.equal(marked(diffDocuments(parseDocument(text), parseDocument(JSON.stringify(turned(JSON.parse(text) as Json))), NO_VEX)), 0);
  });
});

describe('matching', () => {
  it('prefers the spdxId with the same name, then the package URL, then the name, and takes the spdxId alone last', () => {
    const purl = (path: string): JsonObject => ({ software_packageUrl: `pkg:npm/${path}` });
    const old = docOf(pkg('urn:a', 'one', purl('x@1')), pkg('urn:b', 'two', purl('y@1')), pkg('urn:c', 'three'), pkg('urn:d', 'four'));
    const doc = docOf(pkg('urn:a', 'one', purl('y@1')), pkg('urn:c', 'two', purl('y@2')), pkg('urn:e', 'three', { comment: 'x' }), pkg('urn:d', 'five'));
    assert.deepEqual(outcome(old, doc).changed, ['five (spdxId)', 'one (spdxId)', 'three (name)', 'two (packageUrl)']);
  });

  it('does not follow numbers that shift when an element is added', () => {
    const numbered = (...names: string[]): SpdxDocument => docOf(...names.map((name, at) => pkg(`urn:doc#Package-${at + 1}`, name)));
    const { added, removed, changed } = outcome(numbered('alpha', 'beta', 'gamma'), numbered('new', 'alpha', 'beta', 'gamma'));
    assert.deepEqual({ added, removed, changed }, { added: ['new'], removed: [], changed: [] });
  });

  it('does not follow numbers of elements without a name either, and takes the spdxId when their content changed', () => {
    const notes = (...statements: string[]): SpdxDocument => docOf(pkg('urn:p', 'p'), ...statements.map((statement, at): JsonObject => ({ type: 'Annotation', spdxId: `urn:doc#Annotation-${at + 1}`, annotationType: 'other', subject: 'urn:p', statement })));
    const shifted = diffDocuments(notes('a', 'b', 'c'), notes('b', 'c'), NO_VEX);
    assert.deepEqual([marked(shifted), shifted.before.elements.size], [1, 1]);
    const edited = [...diffDocuments(notes('a', 'b'), notes('a', 'x'), NO_VEX).after.elements.values()].at(-1);
    assert.deepEqual(edited, { kind: 'changed', matchedBy: 'spdxId', details: [{ kind: 'property', key: 'statement', before: ['b'], after: ['x'] }] });
  });

  it('marks the package when its license changed under the same spdxId', () => {
    const licensed = (expression: string): SpdxDocument => docOf(pkg('urn:p', 'p'), { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:license', simplelicensing_licenseExpression: expression }, link('urn:link', 'urn:p', 'hasDeclaredLicense', 'urn:license'));
    const doc = licensed('GPL-3.0-only');
    const diff = diffDocuments(licensed('MIT'), doc, NO_VEX);
    assert.deepEqual(details(diff, doc, 'p'), ['- hasDeclaredLicense MIT', '+ hasDeclaredLicense GPL-3.0-only']);
    const { added, removed } = outcome(licensed('MIT'), doc);
    assert.deepEqual({ added, removed }, { added: ['GPL-3.0-only'], removed: ['MIT'] });
  });

  it('marks the package of a license that has a name by the expression and not by that name', () => {
    const licensed = (name: string, expression: string): SpdxDocument => docOf(pkg('urn:p', 'p'), { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:license', name, simplelicensing_licenseExpression: expression }, link('urn:link', 'urn:p', 'hasDeclaredLicense', 'urn:license'));
    const changed = licensed('Combined', 'GPL-3.0-only');
    assert.deepEqual(details(diffDocuments(licensed('Combined', 'MIT'), changed, NO_VEX), changed, 'p'), ['- hasDeclaredLicense MIT', '+ hasDeclaredLicense GPL-3.0-only']);
    assert.equal(marked(diffDocuments(licensed('MIT', 'MIT'), licensed('MIT License', 'MIT'), NO_VEX)), 1);
  });

  it('gives the spdxId of a removed package to no annotation and to no license expression', () => {
    const note = (spdxId: string): JsonObject => ({ type: 'Annotation', spdxId, annotationType: 'other', subject: 'urn:p', statement: 'a' });
    const shifted = diffDocuments(docOf(pkg('urn:p', 'p'), pkg('urn:1', 'gone'), note('urn:2')), docOf(pkg('urn:p', 'p'), note('urn:1')), NO_VEX);
    assert.deepEqual([marked(shifted), [...shifted.before.elements.values()].map(({ kind }) => kind)], [1, ['removed']]);
    const { added, removed } = outcome(docOf(pkg('urn:1', 'gone')), docOf({ type: 'simplelicensing_LicenseExpression', spdxId: 'urn:1', simplelicensing_licenseExpression: 'MIT' }));
    assert.deepEqual({ added, removed }, { added: ['MIT'], removed: ['gone'] });
  });

  it('matches the root SBOMs also when another SBOM has the spdxId and the name of the old root', () => {
    const rooted = (root: string, ...boms: JsonObject[]): SpdxDocument => docOf({ type: 'SpdxDocument', spdxId: 'urn:doc', rootElement: [root] }, ...boms);
    const bom = (spdxId: string, name: string): JsonObject => ({ type: 'software_Sbom', spdxId, name });
    const { added, removed } = outcome(rooted('urn:a', bom('urn:a', 'a')), rooted('urn:b', bom('urn:a', 'a'), bom('urn:b', 'b')));
    assert.deepEqual({ added, removed }, { added: ['a'], removed: [] });
  });

  it('marks a new name of the root SBOM when its spdxId is the same', () => {
    const named = (name: string): SpdxDocument => docOf({ type: 'SpdxDocument', spdxId: 'urn:doc', rootElement: ['urn:bom'] }, { type: 'software_Sbom', spdxId: 'urn:bom', name });
    const doc = named('b');
    assert.deepEqual(details(diffDocuments(named('a'), doc, NO_VEX), doc, 'b'), ['- name: a', '+ name: b']);
  });

  it('keeps apart the packages whose package URLs differ in more than the version', () => {
    const old = docOf(pkg('urn:1', 'a', { software_packageUrl: 'pkg:deb/debian/x@1?arch=amd64' }), pkg('urn:2', 'b', { software_packageUrl: 'pkg:deb/debian/x@1?arch=arm64' }));
    const doc = docOf(pkg('urn:3', 'c', { software_packageUrl: 'pkg:deb/debian/x@2?arch=arm64' }), pkg('urn:4', 'd', { software_packageUrl: 'pkg:deb/debian/x@2?arch=amd64' }));
    const { newPositionOf } = diffDocuments(old, doc, NO_VEX);
    assert.deepEqual([...newPositionOf].sort(), [[1, 2], [2, 1]]);
  });

  it('does not guess between elements that share a name, and pairs those that are equal', () => {
    const version = (value: string): JsonObject => ({ software_packageVersion: value });
    const old = docOf(pkg('urn:1', 'x', version('1')), pkg('urn:2', 'x', version('2')), pkg('urn:3', 'x', version('3')));
    const doc = docOf(pkg('urn:4', 'x', version('2')), pkg('urn:5', 'x', version('8')), pkg('urn:6', 'x', version('9')));
    const found = outcome(old, doc);
    assert.deepEqual({ ...found }, { added: ['x', 'x'], removed: ['x', 'x'], changed: [], same: ['x (name)'] });
  });

  it('does not match two elements of different types by their name', () => {
    assert.deepEqual(outcome(docOf(pkg('urn:1', 'x')), docOf({ ...pkg('urn:2', 'x'), type: 'software_File' })), { added: ['x'], removed: ['x'], changed: [], same: [] });
  });
});

describe('elements that share a name', () => {
  const file = (spdxId: string, more: JsonObject = {}): JsonObject => ({ type: 'software_File', spdxId, creationInfo: '_:info', name: 'LICENSE', ...more });
  const tree = (build: string, names: readonly string[], text: (name: string) => JsonObject = () => ({})): SpdxDocument => docOf(...names.flatMap((name) => [
    pkg(`urn:${build}:${name}`, name), file(`urn:${build}:${name}:file`, text(name)), link(`urn:${build}:${name}:link`, `urn:${build}:${name}`, 'contains', `urn:${build}:${name}:file`),
  ]));

  it('match through the package that contains them', () => {
    const diff = diffDocuments(tree('old', ['a', 'b', 'c']), tree('new', ['c', 'b']), NO_VEX);
    assert.deepEqual(outcome(tree('old', ['a', 'b', 'c']), tree('new', ['c', 'b'])), { added: [], removed: ['LICENSE', 'a'], changed: [], same: ['LICENSE (name)', 'LICENSE (name)', 'b (name)', 'c (name)'] });
    assert.equal(diff.before.edges.size, 1);
  });

  it('match through that package when their content changed too', () => {
    const doc = tree('new', ['b', 'a'], (name) => ({ comment: `new ${name}` }));
    assert.deepEqual(outcome(tree('old', ['a', 'b'], (name) => ({ comment: `old ${name}` })), doc), { added: [], removed: [], changed: ['LICENSE (name)', 'LICENSE (name)'], same: ['a (name)', 'b (name)'] });
  });

  it('match together with the elements around them, when whole groups look alike', () => {
    const groups = (build: string, files: readonly string[][]): SpdxDocument => docOf(...files.flat().map((id) => file(`urn:${build}:${id}`, { name: id.replace(/\d/, '') })), ...[1, 2, 3].flatMap((at) => [
      pkg(`urn:${build}:${at}`, 'lib'), link(`urn:${build}:link${at}`, `urn:${build}:${at}`, 'contains', `urn:${build}:LICENSE${at}`, `urn:${build}:README${at}`),
    ]));
    const old = groups('old', [['LICENSE1', 'LICENSE2', 'LICENSE3'], ['README3', 'README1', 'README2']]);
    const next = groups('new', [['README2', 'README3', 'README1'], ['LICENSE3', 'LICENSE2', 'LICENSE1']]);
    assert.equal(marked(diffDocuments(old, next, NO_VEX)), 0);
  });
});

describe('a small document with many nested references', () => {
  const inTime = (doc: () => SpdxDocument): void => {
    const start = cpuTime();
    assert.equal(marked(diffDocuments(doc(), doc(), NO_VEX)), 0);
    assert.ok(cpuTime() - start < 5000, 'the diff took more than 5 seconds');
  };

  it('is compared without a doubling for each level', () => {
    const ends = (at: number): string => (at === 0 ? 'urn:p' : `urn:r${at - 1}`);
    inTime(() => docOf(pkg('urn:p', 'p'), ...Array.from({ length: 24 }, (_, at) => link(`urn:r${at}`, ends(at), 'other', ends(at)))));
  });

  it('is compared when thousands of blank nodes form a chain', () => {
    inTime(() => docOf(pkg('urn:p', 'p', { verifiedUsing: ['_:n0'] }), ...Array.from({ length: 5000 }, (_, at): JsonObject => ({ type: 'Hash', '@id': `_:n${at}`, comment: `_:n${at + 1}` }))));
  });
});

describe('what does not count as a change', () => {
  it('is a reference to an element that only one of the documents describes', () => {
    const p = pkg('urn:p', 'p', { suppliedBy: 'urn:org' });
    const bare = docOf(p, link('urn:r', 'urn:p', 'dependsOn', 'urn:x'));
    const full = docOf(p, link('urn:r', 'urn:p', 'dependsOn', 'urn:x'), pkg('urn:x', 'x'), { type: 'Organization', spdxId: 'urn:org', creationInfo: '_:info', name: 'ACME' });
    assert.deepEqual(outcome(full, bare), { added: [], removed: ['ACME', 'x'], changed: [], same: ['p (spdxId)'] });
    assert.deepEqual(outcome(bare, full), { added: ['ACME', 'x'], removed: [], changed: [], same: ['p (spdxId)'] });
  });

  it('is a target that a relationship names twice', () => {
    const held = [pkg('urn:p', 'p'), pkg('urn:q', 'q')];
    assert.equal(marked(diffDocuments(docOf(...held, link('urn:r', 'urn:p', 'dependsOn', 'urn:q', 'urn:q')), docOf(...held, link('urn:r', 'urn:p', 'dependsOn', 'urn:q')), NO_VEX)), 0);
  });

  it('is a new creation information, a new document, and a new spdxId of a matched element', () => {
    const build = (id: string, created: string): SpdxDocument => parseDocument(JSON.stringify({ '@context': 'c', '@graph': [
      { ...INFO, created }, { type: 'SpdxDocument', spdxId: `urn:doc:${id}`, creationInfo: '_:info', name: id, rootElement: [`urn:${id}:p`] },
      pkg(`urn:${id}:p`, 'p'), pkg(`urn:${id}:q`, 'q'), link(`urn:${id}:r`, `urn:${id}:p`, 'dependsOn', `urn:${id}:q`), link(`urn:${id}:s`, `urn:doc:${id}`, 'describes', `urn:${id}:p`),
    ] }));
    assert.equal(marked(diffDocuments(build('one', '2026-01-01T00:00:00Z'), build('two', '2026-02-01T00:00:00Z'), NO_VEX)), 0);
  });

  it('is one relationship split into two', () => {
    const held = [pkg('urn:p', 'p'), pkg('urn:q', 'q'), pkg('urn:r', 'r')];
    const old = docOf(...held, link('urn:1', 'urn:p', 'dependsOn', 'urn:q', 'urn:r'));
    const doc = docOf(...held, link('urn:2', 'urn:p', 'dependsOn', 'urn:r'), link('urn:3', 'urn:p', 'dependsOn', 'urn:q'));
    assert.equal(marked(diffDocuments(old, doc, NO_VEX)), 0);
  });
});

describe('a change that is easy to miss', () => {
  it('is a text that starts like the name of a blank node', () => {
    const doc = docOf(pkg('urn:p', 'p', { comment: '_: second' }));
    assert.deepEqual(details(diffDocuments(docOf(pkg('urn:p', 'p', { comment: '_: first' })), doc, NO_VEX), doc, 'p'), ['- comment: _: first', '+ comment: _: second']);
  });

  it('is the score of an assessment', () => {
    const build = (score: string): SpdxDocument => docOf(pkg('urn:p', 'p'), { type: 'security_Vulnerability', spdxId: 'urn:v', creationInfo: '_:info', name: 'CVE-2026-1' },
      { type: 'security_CvssV3VulnAssessmentRelationship', spdxId: 'urn:a', creationInfo: '_:info', from: 'urn:v', relationshipType: 'hasAssessmentFor', to: ['urn:p'], security_score: score, security_severity: 'high', security_vectorString: 'x' });
    const { findings } = diffDocuments(build('7.0'), build('9.8'), NO_VEX).after;
    assert.deepEqual([...findings.values()].map(({ kind }) => kind), ['changed']);
  });
});

describe('the statements of --vex', () => {
  it('give the same status to a package when only one document describes the vulnerability', () => {
    const vex = parseOpenVex(fixture('vex/vendor.openvex.json'), 'v.json');
    const p = pkg('urn:p', 'alpha', { software_packageUrl: 'pkg:npm/alpha@1.0.0' });
    const full = docOf(p, { type: 'security_Vulnerability', spdxId: 'urn:v', creationInfo: '_:info', name: 'CVE-2026-1001' });
    assert.notEqual(vexFindings(full, vex).findings.length, 0);
    assert.deepEqual(details(diffDocuments(full, docOf(p), vex), docOf(p), 'alpha'), []);
    assert.deepEqual([...diffDocuments(full, docOf(p), vex).after.findings.values()].filter(({ kind }) => kind !== 'same'), []);
  });

  it('count for both documents, so they alone are no change', () => {
    const vex = parseOpenVex(fixture('vex/vendor.openvex.json').replaceAll('pkg:npm/alpha@1.0.0', 'pkg:npm/beta@2.0.0'), 'v.json');
    assert.equal(vexFindings(after, vex).findings.some(({ claims }) => claims.some(({ source }) => source === 'v.json')), true);
    const text = fixture('diff/after.spdx.json');
    assert.equal(marked(diffDocuments(parseDocument(text), parseDocument(text), vex)), 0);
  });
});

describe('the rows of a diff', () => {
  const compared = async (old: SpdxDocument, doc: SpdxDocument): Promise<Answers> => (await openKernel(JSON.stringify(doc.root), { before: JSON.stringify(old.root) }))!;
  const opened = compared(before, after);
  const rows = async (tab: GridTab, scope: number | null = null) => (await opened).rows(tab, scope, KEYS[tab]);

  it('add the removed elements to the rows of the new document', async () => {
    const names = (await rows('packages')).map((row) => `${cellText(row.cells().name)} ${row.change}`);
    assert.deepEqual(names, ['alpha changed', 'new-lib added', 'beta changed', 'gamma same', 'delta changed', 'zeta changed', 'eta changed', 'old-lib removed']);
    const old = (await rows('packages')).at(-1);
    assert.equal(old?.index, null);
    assert.equal(cellText(old?.cells().version), '0.9.0');
  });

  it('count the changes of each tab', async () => {
    const counts: Record<string, Record<string, number>> = {};
    for (const tab of GRID_TABS) {
      const shown = await rows(tab), count = (kind: string): number => shown.filter(({ change }) => change === kind).length;
      counts[tab] = { added: count('added'), removed: count('removed'), changed: count('changed') };
    }
    assert.deepEqual(counts, {
      packages: { added: 1, removed: 1, changed: 5 },
      vulnerabilities: { added: 1, removed: 0, changed: 1 },
      files: { added: 1, removed: 1, changed: 0 },
      licenses: { added: 1, removed: 0, changed: 0 },
      relationships: { added: 3, removed: 2, changed: 0 },
      other: { added: 0, removed: 0, changed: 0 },
    });
  });

  it('agree with the count of each tab, in the whole document and in the scope of one package', async () => {
    const delta = graphOf(after).findIndex(({ spdxId }) => spdxId === 'https://example.org/spdx/diff/shared/package/delta');
    assert.notEqual(delta, -1);
    for (const scope of [null, delta]) {
      const counts = (await opened).counts(scope);
      for (const tab of GRID_TABS) assert.equal(counts[tab], (await rows(tab, scope)).length, `${tab} in the scope ${String(scope)}`);
    }
    assert.deepEqual((await rows('files', delta)).map((row) => `${cellText(row.cells().name)} ${row.change}`), ['new.c added', 'gone.c removed']);
  });

  it('give the Change cell its text: the change, what matched the element, and a line for each side of a difference', async () => {
    const old = docOf(pkg('urn:a', 'alpha', { software_packageVersion: '1.0.0' }), pkg('urn:same', 'same'), pkg('urn:gone', 'gone'));
    const doc = docOf(pkg('urn:a', 'alpha', { software_packageVersion: '1.1.0' }), pkg('urn:same', 'same'), pkg('urn:new', 'new'));
    const answers = await compared(old, doc), shown = answers.rows('packages', null, KEYS.packages);
    const found = (query: string): string[] => { const { shown: keys } = answers.view('packages', { query }); return shown.filter(({ key }) => keys.includes(key)).map((row) => cellText(row.cells().name)); };
    assert.deepEqual(shown.map((row) => [cellText(row.cells().name), cellText(row.cells().change)]), [
      ['alpha', 'changed: spdxId\n- software_packageVersion: 1.0.0\n+ software_packageVersion: 1.1.0'],
      ['same', 'same: spdxId'],
      ['new', 'added'],
      ['gone', 'removed'],
    ]);
    assert.deepEqual(found('+ software_packageVersion: 1.1'), ['alpha']);
    assert.deepEqual(found('removed'), ['gone']);
  });
});
