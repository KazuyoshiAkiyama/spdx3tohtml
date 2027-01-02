import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import { kernelRows, type Question } from '../src/app/kernel-rows.ts';
import { fromBase64, lengthInside } from '../src/app/open.ts';
import { change, copiedOf, detailsOf, editing, encoding, exportPieces, filesOf, giveCells, impactOf, legalClassesOf, legalTypesOf, opening, perVersion, readFindings, removalOf, searchCards, showProperties, tableView, type Kernel } from '../src/kernel/index.ts';
import { objectMatches } from '../src/model/query.ts';
import { encode, newInstance, openImage, openText, runThrough } from '../src/kernel/node.ts';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { assignRelationships, createElement, createRelationship, renameElement, setProperty } from '../src/model/edit.ts';
import { copyFragment, pasteFragment } from '../src/model/fragment.ts';
import { isKindOf } from '../src/model/classify.ts';
import { documentIndex } from '../src/model/index.ts';
import type { Json } from '../src/model/json.ts';
import { legalRelationshipClasses, legalRelationshipTypes } from '../src/model/relationship-rules.ts';
import { CLASS_PARENTS, CLASS_PROPERTIES } from '../src/model/schema-facts.generated.ts';
import { cellText, NO_FILTERS, propertyColumnId, type Row } from '../src/model/tables.ts';
import { EDITED_COMMENT_PREFIX } from '../src/model/edited-export.ts';
import { parseOpenVex } from '../src/model/openvex.ts';
import { NO_VEX, vexFindings } from '../src/model/vex.ts';
import { fixture, indented, repoPath } from './fixture.ts';
import { documents, withKnownIds } from './support/expected.ts';
import { answersOf, shownNodes } from './support/kernel-answers.ts';
import { DOCUMENTS, HEAVY, REFUSED } from './support/kernel-documents.ts';
import { bothEdited, compareEdits, compareRemovals, tangled, tangledVex } from './support/kernel-edits.ts';
import { compareDocument, compareViews } from './support/kernel-views.ts';
import { deleteImpact, removeElementCascade } from './today/edit.ts';
import { relatedOf } from './today/popup.ts';

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);
const exported = (side: Kernel): string => Buffer.concat([...exportPieces(side)]).toString();
const editingOf = (side: Kernel) => editing(side, runThrough(readFindings(side)));
const setName = (side: Kernel, name: string): void => void change(side, [{ do: 'set', node: 0, key: 'name', text: JSON.stringify(name) }]);
const PAIR = DOCUMENTS['order of X and Y']!;

describe('the kernel gives what the code of today gives', () => {
  for (const [name, text] of Object.entries(DOCUMENTS).filter(([name]) => !HEAVY.includes(name))) it(`for ${name}`, () => compareDocument(name, text));

  for (const name of ['yocto-like-sample.spdx.json', 'vex/sbom.spdx.json']) it(`for ${name}`, () => compareDocument(name, fixture(name)));

  it('for license relationships that name no license', () => {
    const relation = (spdxId: string, to: string[], relationshipType: string): object => ({ type: 'Relationship', spdxId, from: 'a', to, relationshipType });
    compareDocument('licenses', JSON.stringify({ '@graph': [{ type: 'software_Package', spdxId: 'a' }, relation('r', [], 'hasConcludedLicense'), relation('r2', ['gone'], 'hasDeclaredLicense')] }));
  });

  it('for licenses that properties inside of an element name', () => {
    const license = (more: object): object => ({ type: 'simplelicensing_LicenseExpression', ...more });
    compareDocument('licenses inside', JSON.stringify({ '@graph': [
      license({ spdxId: 'l', x_own: { createdBy: 'l' }, suppliedBy: { createdBy: 'l' } }), license({ '@id': 'l' }), license({ spdxId: 'm' }),
      { type: 'software_Package', spdxId: 'no reference', comment: { suppliedBy: ['l'] }, x_own: [[{ createdBy: 'm' }]] },
      { type: 'software_Package', spdxId: 'one', x_own: { createdBy: 'l' }, suppliedBy: { type: 'Person', spdxId: 'inside', createdBy: ['l', 'm'] }, originatedBy: [['m']] },
      { type: 'Relationship', spdxId: 'r', from: { suppliedBy: 'l' }, to: [{ element: 'm' }], relationshipType: 'contains' },
    ] }));
  });

  it('for the details of rare values', () => {
    const element = (type: string, spdxId: string, more: object = {}): object => ({ type, spdxId, ...more });
    const pack = (spdxId: string, more?: object): object => element('software_Package', spdxId, more), relation = (spdxId: string, from: Json, to: string[], relationshipType: string): object => element('Relationship', spdxId, { from, to, relationshipType });
    compareDocument('rare values', JSON.stringify({ '@graph': [
      ...['x'.repeat(200), 'x'.repeat(201), '\u{1f600}'.repeat(100), '\u{1f600}'.repeat(101)].map((comment, i) => pack(`c${i}`, { comment })),
      pack('X'), pack('X'), pack('Y', { rootElement: ['X'] }), relation('r1', 'Z', ['Y', 'X'], 'contains'), relation('r2', [{ '@id': 'Y' }, 'Z'], ['Z', 'c0'], 'contains'), relation('loop', 'loop', ['loop'], 'contains'),
      pack(''), relation('l0', '', ['L1'], 'hasDeclaredLicense'),
      relation('l2', 'Y', ['L2'], 'hasDeclaredLicense'), relation('l1', 'Y', ['L1'], 'hasConcludedLicense'),
      ...['L1', 'L2'].map((id) => element('simplelicensing_LicenseExpression', id, { simplelicensing_licenseExpression: 'MIT' })),
    ] }));
  });

  it('for a Bom that lists a package and its relationship, and for licenses that are relationships', () => {
    const relation = (spdxId: string, from: string, to: string, relationshipType: string, more: object = {}): object => ({ type: 'Relationship', spdxId, from, to: [to], relationshipType, ...more });
    compareDocument('lists', JSON.stringify({ '@graph': [
      { type: 'software_Package', spdxId: 'p' }, { type: 'software_Package', spdxId: 'q' }, relation('r', 'p', 'q', 'contains', { element: ['p'] }),
      { type: 'Bom', spdxId: 'b', element: ['p', 'r', 'q'], from: 'p' }, relation('l1', 'q', 'r', 'hasDeclaredLicense'), relation('l2', 'q', 'l1', 'hasDeclaredLicense'),
    ] }));
  });

  it('for a removal that takes relationships with it', () => {
    const relation = (spdxId: string, from: Json, to: Json | undefined, more: object = {}): object => ({ type: 'Relationship', spdxId, from, to, relationshipType: 'contains', ...more });
    const pack = (spdxId: string, more: object = {}): object => ({ type: 'software_Package', spdxId, ...more });
    compareDocument('a removal', JSON.stringify({ '@graph': [
      pack('p'), pack('q', { suppliedBy: 'p', createdBy: 'q', x_own: { createdBy: 'p' } }),
      relation('r', 'p', ['q'], { createdBy: ['p', 'p'] }), relation('no to', ['p', 'q'], undefined),
      relation('goes later', ['p', 'r'], ['q']), relation('stays 1', ['p', 'r', 'q'], ['q']), relation('stays 2', ['p', 'r', 'q'], ['q']),
    ] }));
  });

  it('for a Bom that lists its own 10,000 relationships, in less than half a second', () => {
    const own = Array.from({ length: 10_000 }, (_, i) => `r${i}`), graph = [{ type: 'Bom', spdxId: 'b', element: own }, { type: 'software_File', spdxId: 'f' }, ...own.map((spdxId) => ({ type: 'Relationship', spdxId, from: 'b', to: ['f'], relationshipType: 'contains' }))];
    const text = JSON.stringify({ '@graph': graph }), side = openText(text), start = performance.now(), impact = impactOf(side, 0);
    assert.ok(performance.now() - start < 500);
    assert.deepEqual(impact, deleteImpact(parseDocument(text), 0));
  });

  it('for a removal with the elements that refer to the removed one', () => {
    const pack = (spdxId: string, more: object = {}): object => ({ type: 'software_Package', spdxId, ...more }), bom = (spdxId: string, rootElement: Json, element: Json): object => ({ type: 'Bom', spdxId, rootElement, element });
    compareRemovals('referrers', JSON.stringify({ '@graph': [
      // r goes with x, which comes before y, so it is not one of those that refer.
      pack('p'), pack('x', { suppliedBy: 'p' }), pack('y', { suppliedBy: ['p'], originatedBy: 'p' }), { type: 'Relationship', spdxId: 'r', from: 'x', to: ['p2'], createdBy: 'y', relationshipType: 'contains' }, pack('p2'),
      bom('root and elements', ['p'], ['p', 'p2']), bom('no element left', ['p'], ['p']), bom('another root', ['p', 'p2'], ['p']), bom('an object as root', ['p', { '@id': 'gone' }], ['p2']), bom('no list', 'p', { '@id': 'p' }),
      { type: 'security_Vulnerability', spdxId: 'v', suppliedBy: 'p' }, pack('inside', { x_own: { createdBy: 'p' }, suppliedBy: 'p', createdBy: 'p' }), pack('p3'), pack('p3', { suppliedBy: 'p3' }),
    ] }));
  });

  // The tables count an end of a relationship in a list inside of the list, and today's code does not, so compareDocument has no such document.
  it('for a removal of what a relationship names in a list inside of its list', () => {
    const text = JSON.stringify({ '@graph': [{ type: 'software_Package', spdxId: 'p' }, { type: 'Relationship', spdxId: 'r', from: [], to: [['p']], relationshipType: 'contains' }] }), doc = parseDocument(text);
    assert.deepEqual(removalOf(openText(text), 0), { impact: deleteImpact(doc, 0), referrers: [], total: 2 - graphOf(removeElementCascade(doc, 0, true).document).length });
  });

  it('for lists that name an element 8,000 times, in less than half a second', () => {
    const names = Array<string>(8000).fill('p');
    const text = JSON.stringify({ '@graph': [{ type: 'software_Package', spdxId: 'p' }, { type: 'Bom', spdxId: 'b', rootElement: names }, { type: 'Relationship', spdxId: 'r', from: 'b', to: [...names, 'b'], relationshipType: 'contains' }] });
    const side = openText(text), start = performance.now(), { related } = detailsOf(side, 0, null), impact = impactOf(side, 0);
    assert.ok(performance.now() - start < 500);
    const doc = parseDocument(text);
    assert.deepEqual([related.referencedBy, impact], [relatedOf(documentIndex(doc), 0, 'referencedBy'), deleteImpact(doc, 0)]);
  });

  for (const { name, text } of documents().filter(({ name }) => /^(rare-order|hub)-/.test(name))) it(`for ${name}`, () => compareDocument(name, text));

  for (const name of ['minimum-elements.spdx.json', 'incomplete-sample.spdx.json']) it(`after random edits of ${name}`, () => compareEdits(name, fixture(name), { steps: 60, every: 20, seed: 1 }));

  it('after random edits of small documents whose elements refer to each other in every way', () => {
    for (let seed = 1; seed <= 30; seed++) compareEdits(`tangled ${seed}`, tangled(seed), { steps: 15, every: 100, seed });
  });

  it('for a vulnerability of an element whose id is empty and that the document does not have', () => {
    compareDocument('empty id', JSON.stringify({ '@graph': [{ type: 'security_Vulnerability', spdxId: 'v' }, { type: 'Relationship', spdxId: 'r', from: '', to: ['v'], relationshipType: 'hasAssociatedVulnerability' }] }));
  });

  const vex = ['vendor', 'distributor'].map((name) => ({ name, text: fixture(`vex/${name}.openvex.json`) })), sbom = fixture('vex/sbom.spdx.json');
  it('for the statements of OpenVEX files', () => compareDocument('statements', sbom, { vex }));

  it('for identifiers that a package and a vulnerability name as objects with an @id', () => {
    const identifier = (id: string, externalIdentifierType: string, identifier: string): object => ({ type: 'ExternalIdentifier', '@id': id, externalIdentifierType, identifier });
    const text = JSON.stringify({ '@graph': [
      { type: 'software_Package', spdxId: 'p', name: 'p', externalIdentifier: [{ '@id': '_:purl' }] }, identifier('_:purl', 'packageUrl', 'pkg:npm/alpha@1.0.0'),
      { type: 'security_Vulnerability', spdxId: 'v', externalIdentifier: { '@id': '_:cve' } }, identifier('_:cve', 'cve', 'CVE-2026-1001'),
    ] });
    compareDocument('no statements', text);
    compareDocument('statements', text, { vex });
  });

  it('for the statements of OpenVEX files after random edits', () => {
    compareEdits('statements', sbom, { steps: 40, every: 10, seed: 1, vex });
    for (let seed = 1; seed <= 30; seed++) compareEdits(`tangled ${seed} with statements`, tangled(seed), { steps: 15, every: 5, seed, vex: tangledVex(seed) });
  });
});

// Each call of exported() compares with the code of today, so the cases only say what they are about.
describe('an export of an edited document on the kernel', () => {
  const INFO = { type: 'CreationInfo', '@id': '_:info', created: '2026-01-01T00:00:00Z', createdBy: ['p'], specVersion: '3.0.0' };
  const pack = (spdxId: string, more: object = {}): object => ({ type: 'software_Package', spdxId, creationInfo: '_:info', ...more });
  const doc = (more: object = {}): object => ({ type: 'SpdxDocument', spdxId: 'd', creationInfo: '_:info', rootElement: ['p'], ...more });
  const open = (...elements: object[]) => bothEdited(JSON.stringify({ '@graph': [INFO, ...elements] }));
  const commentOf = (text = ''): unknown => (JSON.parse(text) as { '@graph': { '@id'?: string; comment?: string }[] })['@graph'].find((element) => element['@id'] === '_:spdx3tohtmlCreationInfo')?.comment;

  it('is none when the content is that of the document that was read', () => {
    const page = open(doc(), pack('p', { name: 'a' }), pack('q'));
    assert.equal(page.exported(), null);
    page.set(2, 'name', 'b');
    assert.notEqual(page.exported(), null);
    page.set(2, 'name', 'a');
    assert.equal(page.exported(), null);
    page.set(2, 'spdxId', 'new');
    assert.notEqual(page.exported(), null);
    page.set(2, 'spdxId', 'p');
    assert.equal(page.exported(), null);
    page.remove(3);
    assert.notEqual(page.exported(), null);
    page.undo();
    assert.equal(page.exported(), null);
  });

  it('is none when the last element is removed and made again, and one when another is', () => {
    const file = { type: 'software_File', spdxId: 'f', name: 'x', creationInfo: '_:info' };
    const last = open(pack('p'), file), first = open(file, pack('p'));
    last.remove(2);
    last.add('software_File', 'x', 'made');
    last.set(2, 'spdxId', 'f');
    assert.equal(last.exported(), null);
    first.remove(1);
    first.add('software_File', 'x', 'made');
    first.set(2, 'spdxId', 'f');
    assert.equal(first.exported()?.newInfo, 'created');
  });

  it('names the first id of the SpdxDocument, also of one that was made in the page', () => {
    const read = open(doc(), pack('p')), made = open(pack('p'));
    read.set(1, 'spdxId', 'e');
    read.set(1, 'spdxId', 'f');
    assert.match(String(commentOf(read.exported()?.text)), /Original document: d$/);
    read.undo();
    read.undo();
    read.set(1, 'spdxId', 'g');
    assert.match(String(commentOf(read.exported()?.text)), /Original document: d$/);
    made.add('SpdxDocument', 'x', 'made');
    made.set(2, 'spdxId', 'changed');
    assert.match(String(commentOf(made.exported()?.text)), /Original document: made$/);
  });

  it('takes an element for a new one by what it is, and not by its id', () => {
    const page = open(doc(), pack('p'), pack('q'));
    page.remove(3);
    page.add('software_File', 'x', 'made');
    page.set(3, 'spdxId', 'q');
    page.set(2, 'spdxId', 'made');
    const infos = (JSON.parse(page.exported()!.text) as { '@graph': { spdxId?: string; creationInfo?: string }[] })['@graph'].filter(({ spdxId }) => spdxId === 'q' || spdxId === 'made').map(({ spdxId, creationInfo }) => [spdxId, creationInfo]);
    assert.deepEqual(infos, [['made', '_:info'], ['q', '_:spdx3tohtmlCreationInfo']]);
  });

  it('counts the references to each changed id once, also to that of an element that was removed', () => {
    const relation = { type: 'Relationship', spdxId: 'r', creationInfo: '_:info', from: 'p', to: ['p', 'q'], relationshipType: 'contains' };
    const page = open(doc(), pack('p'), pack('q', { suppliedBy: 'p', originatedBy: ['p', 'p'] }), relation);
    page.set(2, 'spdxId', 'new');
    assert.equal(page.exported()?.references, 5);
    page.remove(2);
    assert.equal(page.exported()?.references, 3);
    page.undo();
    page.undo();
    page.remove(2);
    assert.equal(page.exported()?.references, 0);
  });

  it('counts no reference to an element that had no id before, and none to one that got an spdxId beside its @id', () => {
    const page = open(doc(), { type: 'software_Package', name: 'no id' }, { type: 'software_Package', '@id': '_:at' }, pack('u', { suppliedBy: '_:at' }));
    page.set(2, 'spdxId', 'given');
    page.set(3, 'spdxId', 'too');
    page.set(4, 'originatedBy', ['given', 'too']);
    assert.equal(page.exported()?.references, 0);
    page.set(2, 'spdxId', 'again');
    assert.equal(page.exported()?.references, 1);
  });

  it('gives an id to one of two elements whose spdxId is the same number', () => {
    const numbered = { type: 'software_Package', spdxId: 5 }, page = open(doc(), { ...numbered, '@id': '_:at' }, numbered, pack('u', { suppliedBy: '_:at' }));
    page.set(2, '@id', '_:new');
    assert.equal(page.exported()?.references, 1);
    page.set(3, 'spdxId', 'given');
    page.set(2, 'spdxId', 'too');
    page.exported();
  });

  it('counts the references to an @id beside an spdxId after several changes, and leaves those that name the spdxId too', () => {
    const page = open(doc(), pack('p', { '@id': '_:at' }), pack('u', { suppliedBy: '_:at', originatedBy: ['p'] }));
    for (const id of ['_:b', '_:c']) page.set(2, '@id', id);
    assert.equal(page.exported()?.references, 1);
    page.set(2, '@id', '_:at');
    assert.equal(page.exported(), null);
    const side = openText(JSON.stringify({ '@graph': [pack('p', { '@id': 'p' }), pack('u', { suppliedBy: 'p' })] }));
    editingOf(side).set({ index: 0, key: '@id' }, 'new');
    const [renamed, user] = graphOf(parseDocument(exported(side)));
    assert.deepEqual([renamed?.['spdxId'], renamed?.['@id'], user?.['suppliedBy']], ['p', 'new', 'p']);
  });

  it('leaves the same @id of other elements, and the own one beside a new spdxId', () => {
    const page = open(doc(), pack('p', { '@id': '_:at' }), pack('q', { '@id': '_:at' }), { type: 'security_Vulnerability', spdxId: 'v', '@id': 's' }, pack('s', { '@id': 's' }), pack('u', { suppliedBy: '_:at', originatedBy: ['s'] }));
    page.set(2, '@id', '_:new');
    page.exported();
    page.set(5, 'spdxId', 'other');
    page.exported();
    const same = open(doc({ '@id': 'd' }), pack('p', { '@id': 'd' }));
    same.set(2, 'name', 'x');
    same.exported();
  });

  it('knows nothing of an id that was taken back', () => {
    const named = open({ type: 'SpdxDocument', '@id': '_:d', creationInfo: '_:info' }, pack('p')), noId = { type: 'software_Package', name: 'no id' }, page = open(pack('p'), noId);
    named.set(1, 'spdxId', 'urn:typo');
    named.undo();
    named.set(1, 'spdxId', 'urn:right');
    assert.match(String(commentOf(named.exported()?.text)), /Original document: urn:right$/);
    page.remove(1);
    page.set(1, 'spdxId', 'p');
    page.undo();
    page.set(1, 'spdxId', 'new');
    page.add('software_File', 'x', 'made');
    page.set(2, 'suppliedBy', 'new');
    const exported = page.exported();
    assert.deepEqual([exported?.newInfo, exported?.references], ['created', 0]);
  });

  it('counts no reference to an id that went from a removed element to another one twice', () => {
    const page = open(pack('p'), pack('q'), pack('u'));
    page.set(1, 'spdxId', 'x');
    page.remove(1);
    page.set(1, 'spdxId', 'x');
    page.set(1, 'spdxId', 'z');
    page.set(2, 'suppliedBy', 'x');
    page.set(2, 'originatedBy', ['z']);
    // The other one is createdBy of INFO.
    assert.equal(page.exported()?.references, 2);
  });

  it('gives elements with one id one new id, and takes no id that is there', () => {
    const bom = (spdxId: string): object => ({ type: 'software_Sbom', spdxId, creationInfo: '_:info', rootElement: ['p'] });
    const page = open(bom('b.edited'), doc({ element: ['p'] }), bom('b'), bom('d'), pack('b'), pack('p'), pack('d.edited-2'));
    page.set(6, 'name', 'x');
    assert.equal(page.exported()?.documentId, 'd.edited');
  });
});

describe('the edits of the graph on the kernel', () => {
  const pack = (spdxId: string, more: object = {}): object => ({ type: 'software_Package', spdxId, ...more }), relation = (spdxId: string, from: Json, to: Json, relationshipType = 'contains', type = 'Relationship'): object => ({ type, spdxId, from, to, relationshipType });
  const graph = [
    pack('a', { creationInfo: '_:c' }), pack('b'), pack('c', { suppliedBy: { type: 'Person', spdxId: 'inside' } }), { type: 'security_Vulnerability', spdxId: 'v' }, { type: 'software_File', spdxId: 'f' },
    { type: 'CreationInfo', '@id': '_:c', createdUsing: ['_:t'] }, { type: 'Tool', '@id': '_:t', comment: '_:u' }, { type: 'Tool', '@id': '_:u' }, { type: 'Tool', spdxId: '', '@id': '_:u' },
    relation('one', 'a', ['b', 'gone']), relation('two', ['b', 'a'], ['f'], 'dependsOn', 'LifecycleScopedRelationship'), relation('three', 'a', [['c']]), relation('four', [['c']], { '@id': 'b' }), relation('five', 'c', 'c', 'dependsOn'),
    { type: 'SpdxDocument', spdxId: 'https://example.org/d', element: ['a'], profileConformance: ['core'] },
  ];
  const text = JSON.stringify({ '@context': 'x', '@graph': graph }), doc = parseDocument(text), places = graph.map((_, at) => at);
  const pairs = places.flatMap((one) => places.map((other) => [one, other] as const));

  it('copy the elements with the relationships between them and the blank nodes that they need', () => {
    const side = openText(text);
    for (const chosen of [...pairs, places, []]) assert.deepEqual(copiedOf(side, chosen), copyFragment(doc, chosen));
  });

  it('offer the types that no relationship between the two has', () => {
    const side = openText(text);
    for (const [source, target] of pairs) assert.deepEqual([legalTypesOf(side, source, target), legalClassesOf(side, source, target)], [legalRelationshipTypes(doc, source, target), legalRelationshipClasses(doc, source, target)], `${source} to ${target}`);
  });

  it('skip in an assignment what is joined already, and make no version if nothing is left', () => {
    const side = openText(text), edits = editingOf(side);
    for (const target of places) for (const direction of ['in', 'out'] as const) for (const relationshipType of ['contains', 'dependsOn']) {
      const request = { selected: [...places, 0], target, relationshipType, direction }, { document, ...counts } = withKnownIds(1, () => assignRelationships(doc, request)), { version } = side.facts();
      assert.deepEqual(withKnownIds(1, () => edits.assign(request)), counts);
      assert.deepEqual([exported(side), side.facts().version !== version], [indented(document), counts.created > 0], `${target} ${direction} ${relationshipType}`);
      if (counts.created > 0) side.step(false);
    }
  });

  it('import what a new relationship names and no element has, and refuse one without an end', () => {
    const side = openText(text), edits = editingOf(side), input = { from: 'a', to: ['inside', 'gone', 'f', 'f'], relationshipType: 'contains' }, { version } = side.facts();
    for (const refused of [{ ...input, from: ' ' }, { ...input, to: [] }, { ...input, relationshipType: '' }]) assert.throws(() => edits.relate(refused), { name: 'EditError' });
    assert.equal(side.facts().version, version);
    assert.equal(withKnownIds(1, () => edits.relate(input)), graph.length);
    assert.equal(exported(side), indented(withKnownIds(1, () => createRelationship(doc, input))));
  });

  it('paste in one version, and refuse what today is refused with the same reason', () => {
    const side = openText(text), edits = editingOf(side), { text: copied } = copyFragment(doc, places), { versions } = side.facts();
    const marked = (elements: readonly object[]): string => JSON.stringify({ '@graph': elements, spdx3tohtmlClipboard: { version: 1 } });
    for (const [reason, refused] of [['format', 'no JSON'], ['format', text], ['format', copied.replace('"version": 1', '"version": 2')], ['empty', marked([])], ['empty', marked([pack('x', { from: 'gone' }), relation('r', 'gone 2', ['x'])].slice(1))], ['readonly', marked([{ ...graph[3], type: 'security_VexFixedVulnAssessmentRelationship' }])], ['number', marked([pack('x', { size: 0 })]).replace('"size":0', '"size":12345678901234567890')]]) {
      const today = pasteFragment(doc, refused!);
      assert.equal('refused' in today && today.refused, reason);
      assert.deepEqual(edits.paste(refused!), today);
    }
    assert.deepEqual(side.facts().versions, versions);
    const today = withKnownIds(1, () => pasteFragment(doc, copied));
    assert.ok(!('refused' in today));
    const { document, ...counts } = today;
    assert.deepEqual(withKnownIds(1, () => edits.paste(copied)), counts);
    assert.equal(exported(side), indented(document));
    side.step(false);
    assert.equal(exported(side), indented(doc));
  });

  it('list new elements in an SpdxDocument that lists its elements, and sort them with the equal ones', () => {
    const packages = ['z', 'a'].map((id) => pack(id, { software_packageUrl: 'pkg:x' })), more = pack('own', { software_packageUrl: 'pkg:x', x_own: { suppliedBy: 'a' } });
    const text = JSON.stringify({ '@graph': [...packages, { type: 'SpdxDocument', spdxId: 'd', element: ['z', { '@id': 'a' }], rootElement: ['z'] }] }), side = openText(text), edits = editingOf(side);
    const { text: copied } = copyFragment(parseDocument(JSON.stringify({ '@graph': [more] })), [0]), today = withKnownIds(1, () => pasteFragment(parseDocument(text), copied));
    withKnownIds(1, () => edits.paste(copied));
    assert.ok('document' in today);
    assert.equal(exported(side), indented(today.document));
    compareViews('pasted', today.document, answersOf(side));
  });

  it('refuse another id for an element if a read-only element inside names the former one', () => {
    const side = openText(JSON.stringify({ '@graph': [pack('p', { x_own: { type: 'security_VexFixedVulnAssessmentRelationship', createdBy: 'p' } })] }));
    assert.equal(editingOf(side).set({ index: 0, key: 'spdxId' }, 'q'), false);
  });
});

describe('the kernel refuses, by the rules of the library, what the code of today reads', () => {
  for (const [name, [text, reason]] of Object.entries(REFUSED)) {
    it(name, () => {
      parseDocument(text);
      assert.throws(() => openText(text), (error: Error) => error.message.includes(reason));
    });
  }
});

describe('the kernel', () => {
  it('sorts texts that share many bytes, for which a sort that calls itself has no stack', () => {
    const count = 2800;
    const side = openText(JSON.stringify({ '@graph': Array.from({ length: count }, (_, i) => ({ type: 'software_File', spdxId: `${'a'.repeat(8 * (count - 1 - i))}1` })) }));
    assert.deepEqual(shownNodes(tableView(side, { tab: 'files', sort: { column: 'id', direction: 'asc' } })), Array.from({ length: count }, (_, i) => count - 1 - i));
  });

  // Table sort in test/today/table-view.ts compares a number with a text as two texts. The kernel puts numbers first.
  it('sorts the numbers of a column by their value before its texts, and rows without a value last', () => {
    const key = 'security_score', column = propertyColumnId(key), values = ['b', 10, '1', undefined, 9, 'a'];
    const side = openText(JSON.stringify({ '@graph': values.map((value, i) => ({ type: 'security_CvssV3VulnAssessmentRelationship', spdxId: `r${i}`, from: 'v', to: ['p'], [key]: value })) }));
    showProperties(side, { packages: [], vulnerabilities: [], files: [], licenses: [], relationships: [key], other: [] });
    const sorted = (direction: 'asc' | 'desc'): unknown[] => shownNodes(tableView(side, { tab: 'relationships', sort: { column, direction } })).map((node) => values[node]);
    assert.deepEqual([sorted('asc'), sorted('desc')], [[9, 10, '1', 'a', 'b', undefined], ['b', 'a', '1', 10, 9, undefined]]);
  });

  it('puts cells that JS gives again in the place of the ones before, also in a column that was read', () => {
    const side = openText(PAIR), column = 'vulnerabilities', tab = 'packages';
    for (const value of ['zzz', 'aaa']) {
      giveCells(side, [], [{ tab, column, element: 0, items: [{ shown: value, value }] }]);
      const found = ['aaa', 'zzz'].filter((contains) => tableView(side, { tab, sort: { column, direction: 'asc' }, filters: { [column]: { contains, values: null } } }).count() === 1);
      assert.deepEqual([found, tableView(side, { tab }).facets(column).map((facet) => facet.value)], [[value], [value, '']]);
    }
  });

  it('takes texts of any characters from JS, also halves of a character side by side', () => {
    const side = openText(PAIR), column = 'vulnerabilities', tab = 'packages', values = ['é\n', 'a\ud83d', '\ude00b', '日本😀', '', 'z'];
    giveCells(side, [], [{ tab, column, element: 0, items: values.map((value) => ({ shown: value, value })) }]);
    assert.deepEqual(new Set(tableView(side, { tab }).facets(column).map((facet) => facet.value)), new Set(['é\n', 'a\ufffd', '\ufffdb', '日本😀', '', 'z']));
  });

  it('gives the values of a filter after an undo, and after a question about another tab', () => {
    const answers = answersOf(openText(DOCUMENTS['cells of Files']!)), side = openText(DOCUMENTS['cells of Files']!), packages = tableView(side, { tab: 'packages' });
    packages.count();
    editingOf(side).set({ index: 0, key: 'name' }, 'another');
    packages.count();
    tableView(side, { tab: 'files' }).count();
    side.step(false);
    for (const column of ['concluded', 'supplier', 'files'] as const) assert.deepEqual(packages.facets(column), answers.facets('packages', {}, column));
  });

  it('has a row for each pair of ends that a relationship has now, after an edit and after its undo', () => {
    const side = openText(DOCUMENTS['relationship of several ends']!), edits = editingOf(side);
    const ends = (): unknown => answersOf(side).rows('relationships').map(({ index, cells }) => { const { from, to } = cells(); return [index, cellText(from), cellText(to)]; });
    const before = ends();
    edits.remove(1);
    const after = ends();
    side.step(false);
    assert.deepEqual([ends(), side.facts().counts.relationships], [before, (before as unknown[]).length]);
    side.step(true);
    assert.deepEqual([ends(), after], [after, answersOf(openText(exported(side))).rows('relationships').map(({ cells }, at) => [(after as number[][])[at]![0], cellText(cells().from), cellText(cells().to)])]);
  });

  it('keeps the shown version and 100 before it, and what is kept for versions goes with them', () => {
    const side = openText(PAIR), kept = new Map<number, number>(), numbers = perVersion(side, kept);
    const rename = (i: number): void => { setName(side, `${i}`); numbers.set(i); };
    for (let i = 0; i < 130; i++) rename(i);
    assert.deepEqual([side.facts().versions.length, kept.size], [101, 101]);
    for (let i = 0; i < 60; i++) side.step(false);
    assert.equal(numbers.get(), 69);
    rename(-1);
    assert.deepEqual([side.facts().versions.length, kept.size, side.facts().version === side.facts().versions.at(-1)], [42, 42, true]);
  });

  it('opens a second document after a damaged one and after an edited one, with nothing of them', () => {
    const instance = newInstance(), opened = (text: string): Kernel => openImage(encode([bytesOf(text)]).image, instance);
    assert.throws(() => openImage(new Uint8Array(9), instance), /cannot be read/);
    setName(opened(DOCUMENTS['vulnerabilities']!), 'x');
    const side = opened(PAIR);
    side.step(false);
    assert.deepEqual([side.facts().versions.length, exported(side)], [1, indented(parseDocument(PAIR))]);
  });

  it('opens a second document after an opening that was dropped, wherever it stopped', () => {
    const { image } = encode([bytesOf(fixture('small-package.spdx.json'))]), second = encode([bytesOf(PAIR)]).image;
    let step = 0;
    for (let isOpen = false; !isOpen; step++) {
      const instance = newInstance(), first = opening(instance, image.length);
      first.add(image);
      const steps = first.steps();
      for (let i = 0; i <= step; i++) isOpen = steps.next().done === true;
      assert.equal(exported(openImage(second, instance)), indented(parseDocument(PAIR)), `after step ${step}`);
    }
    assert.ok(step > 3);
  });

  it('reads a document after one that was dropped, one that was refused, and one that was dropped at its end', () => {
    const instance = newInstance();
    encoding(instance).add(bytesOf('{"@graph":[{"type":'));
    const refused = encoding(instance);
    assert.throws(() => refused.add(bytesOf('{]')));
    const ending = encoding(instance);
    ending.add(bytesOf(JSON.stringify({ '@graph': Array(200_000).fill({ type: 'Person' }) })));
    assert.deepEqual(ending.end().next(), { done: false, value: undefined }, 'more than one step');
    const reading = encoding(instance);
    reading.add(bytesOf(PAIR));
    [...reading.end()];
    assert.equal(exported(openImage(Buffer.concat([...reading.image()]))), indented(parseDocument(PAIR)));
  });

  it('finds a CreationInfo and an id that only an object inside an element has, as the code of today does', () => {
    const inside = { type: 'CreationInfo', created: '2026-01-01T00:00:00Z', createdBy: [{ type: 'Person', spdxId: 'inside' }] };
    const text = JSON.stringify({ '@graph': [{ type: 'SpdxDocument', spdxId: 'd' }, { type: 'software_Package', spdxId: 'p', creationInfo: inside }, { type: 'software_Package', spdxId: 'q' }] });
    const side = openText(text), edits = editingOf(side), id = (): string => 'new';
    edits.set({ index: 2, key: 'suppliedBy' }, 'inside');
    edits.add('software_File', 'x', id);
    assert.equal(exported(side), indented(createElement(setProperty(parseDocument(text), 2, 'suppliedBy', 'inside'), { type: 'software_File', name: 'x' }, id)));
  });

  it('takes no CreationInfo with a list of types for a new element, as the code of today does', () => {
    const info = (id: string, type: string | string[]): object => ({ type, '@id': id, created: '2026-01-01T00:00:00Z' });
    const text = JSON.stringify({ '@graph': [info('_:list', ['CreationInfo', 'x_Own']), info('_:text', 'CreationInfo')] });
    const side = openText(text), id = (): string => 'new';
    editingOf(side).add('software_File', 'x', id);
    assert.equal(exported(side), indented(createElement(parseDocument(text), { type: 'software_File', name: 'x' }, id)));
  });

  it('counts the halves of characters that an edit gives, which the library replaces', () => {
    const side = openText(PAIR), counts: number[] = [], edits = editing(side, runThrough(readFindings(side)), (count) => counts.push(count));
    const half = '\ud800', set = (key: string, value: Json): void => { edits.set({ index: 0, key }, value); };
    set('comment', `a${half}b\udfff`);
    set(`x_${half}`, [{ [half]: half }]);
    set('spdxId', `urn:${half}`);
    for (const whole of ['\u{1f600}', '\\ud800', 'x']) set('comment', whole);
    const [{ comment, ...rest } = {}] = graphOf(parseDocument(exported(side)));
    assert.equal(JSON.stringify([counts, comment, rest['x_\ufffd'], rest['spdxId']]), JSON.stringify([[2, 3, 1], 'x', [{ '\ufffd': '\ufffd' }], 'urn:\ufffd']));
  });

  it('moves the references to the @id of an element that has a spdxId too, as the code of today does', () => {
    const text = JSON.stringify({ '@graph': [{ type: 'software_Package', spdxId: 'a', '@id': 'b' }, { type: 'Relationship', spdxId: 'r', from: 'a', to: ['b'], relationshipType: 'contains' }] });
    const side = openText(text);
    editingOf(side).set({ index: 0, key: '@id' }, 'c');
    assert.equal(exported(side), indented(renameElement(parseDocument(text), 0, '@id', 'c', new Map()).document));
  });

  it('renames also in references that are objects, which is a decided difference from the code of today', () => {
    const graph = (id: string): string => JSON.stringify({ '@graph': [{ type: 'software_Package', spdxId: id }, { type: 'Relationship', spdxId: 'r', from: { '@id': id, name: 'x' }, to: [{ '@id': 'b' }, { '@id': id }, { spdxId: id }, { spdxId: id, name: 'x' }, id], relationshipType: 'contains' }] });
    const side = openText(graph('a')), edits = editingOf(side);
    edits.set({ index: 0, key: 'spdxId' }, 'new');
    assert.equal(exported(side), indented(parseDocument(graph('new'))));
    side.step(false);
    assert.equal(exported(side), indented(parseDocument(graph('a'))));
  });

  it('writes one image, whatever the seed of its hashes and the chunks of the input are', () => {
    const bytes = bytesOf(DOCUMENTS['cells of Files']!);
    // Each call takes a new instance with a seed of its own.
    assert.deepEqual(encode([bytes]).image, encode(Array.from(bytes, (byte) => Uint8Array.of(byte))).image);
  });

  it('gives pieces of the export that stay as they are while its memory grows', () => {
    const side = openText(fixture('minimum-elements.spdx.json')), pieces = [];
    for (const piece of exportPieces(side, [], 1 << 10)) {
      pieces.push(piece);
      if (pieces.length === 2) side.calls.put(new Uint8Array(8 << 20));
    }
    assert.ok(pieces.length > 2);
    assert.equal(Buffer.concat(pieces).toString(), exported(side));
  });

  const statements = parseOpenVex(fixture('vex/vendor.openvex.json'), 'vendor');
  for (const [what, vex] of [['no statement', NO_VEX], ['statements', statements]] as const) it(`gives with ${what} the properties that vexFindings reads of the elements, and no other`, () => {
    const keys = ['@id', ...CLASS_PROPERTIES.flatMap(([, facts]) => facts.map(({ key }) => key))].filter((key) => key !== 'security_withdrawnTime');
    const all = Object.fromEntries(keys.map((key) => [key, 'x']));
    const classes = CLASS_PARENTS.map(([name]) => name).filter((name) => isKindOf(name, 'security_VulnAssessmentRelationship'));
    const graph = [
      { ...all, type: 'security_Vulnerability', spdxId: 'v', externalIdentifier: ['i'] },
      { ...all, type: 'ExternalIdentifier', spdxId: 'i' },
      { ...all, type: 'software_Package', spdxId: 'p', externalIdentifier: ['i'] },
      ...classes.map((type) => ({ ...all, type, spdxId: type, from: 'v', to: ['v', 'p'], creationInfo: 'c', security_withdrawnTime: '' })),
      { ...all, type: 'CreationInfo', spdxId: 'c', comment: EDITED_COMMENT_PREFIX },
    ];
    const given = JSON.parse(runThrough(readFindings(openText(JSON.stringify({ '@graph': graph })), vex)).graph) as object[];
    assert.equal(given.length, graph.length);
    const read = new Set<string>();
    const recorded = graph.map((element) => new Proxy(element, { get: (target, key) => (read.add(String(key)), Reflect.get(target, key)) }));
    const today = { root: { '@graph': recorded } };
    assert.equal(documentIndex(today).relationships.length, classes.length);
    read.clear();
    vexFindings(today, vex);
    // The index, which reads all to count the objects inside, finds an element by its id.
    for (const key of ['spdxId', '@id']) read.add(key);
    assert.deepEqual([...new Set(given.flatMap((element) => Object.keys(element)))].sort(), [...read].sort());
  });

  it('names no folder of the machine that built it', () => {
    const module = readFileSync(repoPath('kernel', 'kernel.wasm'));
    assert.deepEqual([homedir(), repoPath('.')].filter((path) => module.includes(path)), []);
  });
});

describe('the image in the page', () => {
  it('comes back from base64 with each number of bytes at the end of a block, and in several pieces', async () => {
    const bytes = Uint8Array.from({ length: 250_000 }, (_, i) => i * 167);
    for (const length of [...Array(65).keys(), bytes.length]) {
      const part = bytes.subarray(0, length);
      assert.deepEqual(new Uint8Array(await new Response(fromBase64(Buffer.from(part).toString('base64'))).arrayBuffer()), new Uint8Array(part));
    }
  });
});

it('takes the length from the end of gzip, and refuses one that a damaged text cannot have', () => {
  const zeros = gzipSync(Buffer.alloc(1 << 20)).toString('base64');
  assert.equal(lengthInside(zeros), 1 << 20);
  assert.throws(() => lengthInside(gzipSync(Buffer.from('ab'.repeat(5000))).toString('base64').slice(0, 24)), /damaged/);
});

it('gives cells that are read late to the right rows, and none to the rows of a document that has changed', () => {
  const side = openText(JSON.stringify({ '@graph': Array.from({ length: 200 }, (_, i) => ({ type: 'software_Package', spdxId: `urn:p${i}`, name: `p${i}` })) }));
  const edits = editingOf(side), shown = kernelRows(side, edits.given);
  const question: Question = { tab: 'packages', scope: null, type: '', sort: null, query: '', within: '', filters: NO_FILTERS };
  const rowsOf = (asked: Question): readonly Row[] => shown(asked).rows.slice(0, 200);
  // The pages of two tables that take turns.
  const [all, found] = [question, { ...question, query: 'p7' }].map((asked) => shown(asked).rows), names = (from: number): string[] => [all!, found!].map((rows) => cellText(rows.slice(from, 1000)[0]!.cells().name));
  assert.deepEqual([names(0), names(1)], [['p0', 'p7'], ['p1', 'p70']]);
  const rows = rowsOf(question), name = (at: number): string => cellText(rows[at]!.cells().name);
  rowsOf({ ...question, query: 'p7' });
  assert.equal(shown({ ...question, query: ' P7 ' }).rows, shown({ ...question, query: 'p7' }).rows, 'a space keeps the rows, so the table stays at its place');
  assert.equal(name(150), 'p150');
  edits.remove(10);
  assert.throws(() => name(60), /not read before the document changed/);
  side.step(false);
  assert.equal(name(60), 'p60');
});

it('reads a relationship once for a search of its table, however many rows it has', () => {
  const to = Array.from({ length: 6000 }, (_, at) => `urn:f${at}`);
  const kernel = openText(JSON.stringify({ '@context': 'c', '@graph': [{ type: 'Relationship', spdxId: 'urn:r', from: 'urn:p', relationshipType: 'contains', comment: 'x'.repeat(1_000_000), description: 'openssl', to }] }));
  const ask = (within: string) => tableView(kernel, { tab: 'relationships', scope: null, type: '', sort: null, query: '', within, filters: NO_FILTERS });
  ask('nothing');
  const start = process.cpuUsage();
  ask('openssl');
  const { user, system } = process.cpuUsage(start);
  assert.ok(user + system < 500_000, `${user + system} µs`);
});

it('shares the cells of properties between the rows of a relationship that names 20,000 elements', () => {
  const to = Array.from({ length: 20_000 }, (_, i) => `f/${i}`);
  const side = openText(JSON.stringify({ '@graph': [{ type: 'software_Package', spdxId: 'p' }, { type: 'Relationship', spdxId: 'r', from: 'p', to, relationshipType: 'contains' }] }));
  const edits = editingOf(side), shown = kernelRows(side, edits.given), start = performance.now();
  showProperties(side, { packages: [], vulnerabilities: [], files: [], licenses: [], relationships: ['to'], other: [] });
  const rows = shown({ tab: 'relationships', scope: null, type: '', sort: { column: propertyColumnId('to'), direction: 'asc' }, query: 'f/7', within: '', filters: NO_FILTERS }).rows.slice(0, 1000);
  assert.deepEqual([...new Set(rows.slice(0, 100).map((row) => cellText(row.cells()[propertyColumnId('to')]).split(', ').length))], [20_000]);
  assert.ok(performance.now() - start < 2000);
});

it('finds a word that ends in a sigma, also where the word goes on, in each lower case', () => {
  const id = (name: string): string => `https://example.org/${name}`, names = ['ΟΔΟΣ', 'ΟΔΟΣΑ 1', 'x οδος', 'ΟΔΟ'];
  const side = openText(JSON.stringify({ '@graph': [
    ...names.map((name, i) => ({ type: 'software_Package', spdxId: id(`p${i}`), name })),
    ...names.map((name, i) => ({ type: 'software_File', spdxId: id(`f${i}`), name })),
    { type: 'Relationship', spdxId: id('r'), from: id('p0'), to: names.map((_, i) => id(`f${i}`)), relationshipType: 'contains' },
  ] }));
  for (const text of ['ΟΔΟΣ', 'οδος', 'οδοσ', 'Σ']) {
    for (const asked of [{ query: text }, { within: text }, { filters: { name: { contains: text, values: null } } }]) assert.deepEqual(shownNodes(tableView(side, { tab: 'packages', ...asked })), [0, 1, 2], text);
    assert.deepEqual(searchCards(side, text, 0, 9).items.map(({ name }) => name).sort(), names.slice(0, 3).sort(), text);
    assert.equal(filesOf(side, 0, text, 0, 9).total, 3, text);
    assert.equal(names.filter((name) => objectMatches({ name }, { query: text, type: '' })).length, 3, text);
  }
  assert.deepEqual(shownNodes(tableView(side, { tab: 'packages', query: 'ΟΔΟΣΑ' })), [1]);
  const small = openText(JSON.stringify({ '@graph': [{ type: 'software_Package', spdxId: id('k'), name: 'limit kσ = 3' }] }));
  assert.deepEqual(shownNodes(tableView(small, { tab: 'packages', query: 'kσ = 3' })), [0]);
});

// spdx3-rs reads only the rows of a table that has at most a 32nd of all values, and else the whole document. The files move that limit over the same tables.
it('finds the same rows on both sides of the limit between the two searches', () => {
  const id = (name: string): string => `https://example.org/${name}`, five = (make: (i: number) => object) => Array.from({ length: 5 }, (_, i) => make(i));
  const tables = [
    ...five((i) => ({ type: 'software_Package', spdxId: id(`Paket/${i}`), name: ['zlib', 'ZLIB-dev', 'İstanbul', 'ΟΔΟΣ', 'straße'][i], software_packageVersion: `1.${i}`, suppliedBy: id(`agent#${i}`), verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: `abc${i}` }] })),
    ...five((i) => ({ type: 'Person', spdxId: id(`agent#${i}`), name: `Ann ${i}`, comment: 'first\nlast', isReal: i === 0, size: i + 0.5 })),
    ...five((i) => ({ type: 'Relationship', spdxId: id(`r${i}`), from: id('Paket/0'), to: [id(`Paket/${i}`), 'gone'], relationshipType: 'dependsOn' })),
  ];
  const needles = ['zlib', 'ann 1', 'org/paket/2', 'paket/', 'agent#3', 'i\u0307', 'οδος', 'strasse', 'straße', 'sha256: abc4', 'last', 'true', '2.5', 'gone', 'e', 'suppliedby', 'file'];
  const found = (count: number): unknown => {
    const side = openText(JSON.stringify({ '@graph': [...tables, ...Array.from({ length: count - tables.length }, (_, i) => ({ type: 'software_File', spdxId: id(`file/${i}`), name: `zlib gone ${i}` }))] }));
    return (['packages', 'other', 'relationships'] as const).flatMap((tab) => needles.flatMap((text) => [{ query: text }, { within: text }, { filters: { id: { contains: text, values: null } } }].map((asked) => [tab, asked, shownNodes(tableView(side, { tab, ...asked }))])));
  };
  const whole = found(tables.length);
  for (const count of [100, 200, 400, 600, 800, 1000, 4000]) assert.deepEqual(found(count), whole, `${count} elements`);
});
