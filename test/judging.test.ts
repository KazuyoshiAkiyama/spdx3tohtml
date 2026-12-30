import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { editing, elementAt, exportPieces, firstNodeOfId, newCreationInfo, readFindings } from '../src/kernel/index.ts';
import { openText, runThrough } from '../src/kernel/node.ts';
import { graphOf, parseDocument, type SpdxDocument } from '../src/model/document.ts';
import type { Judgment } from '../src/model/judgment.ts';
import { parseOpenVex } from '../src/model/openvex.ts';
import { groupLabel } from '../src/model/vex.ts';
import { fixture } from './fixture.ts';
import { checkModelConformance, validateDocument } from './support/validation.ts';

const SBOM = fixture('vex/sbom.spdx.json'), NS = 'https://example.org/spdx/vex/';
const FIXED: Judgment = { status: 'fixed', notes: '' }, AFFECTED: Judgment = { status: 'affected', notes: '', action: 'Update' };
const package_ = (name: string, more: object = {}): object => ({ type: 'software_Package', spdxId: `urn:${name}`, name, software_packageUrl: `pkg:npm/${name}@1`, ...more });
const VULNERABILITY = { type: 'security_Vulnerability', spdxId: 'urn:v', name: 'CVE-2026-0001' };
const fixedIn = (...to: string[]): object => ({ type: 'security_VexFixedVulnAssessmentRelationship', spdxId: 'urn:r', from: 'urn:v', to: to.map((name) => `urn:${name}`), relationshipType: 'fixedIn' });
const textOf = (...graph: object[]): string => JSON.stringify({ '@context': 'c', '@graph': graph });
const statement = (vulnerability: string, status: string, ...packages: string[]): object => ({ vulnerability: { name: vulnerability }, status, action_statement: 'Wait', products: packages.map((name) => ({ '@id': `pkg:npm/${name}@1` })) });
const openVex = (...statements: object[]) => parseOpenVex(JSON.stringify({ '@context': 'https://openvex.dev/ns/v0.2.0', '@id': 'https://example.org/vex', author: 'a', timestamp: '2026-01-01T00:00:00Z', version: 1, statements }), 'a.json');

function open(text: string, vex = openVex(statement('CVE-1', 'fixed', 'none'))) {
  const side = openText(text), edits = editing(side, runThrough(readFindings(side, vex)));
  const node = (id: string): number => firstNodeOfId(side, id)!, group = (label: string): string => [...edits.given().groups.keys()].find((one) => groupLabel(one) === label)!;
  return {
    side, edits, node, group,
    judge: (label: string, id: string, judgment: Judgment): void => edits.judge(group(label), node(id), judgment),
    canJudge: (label: string, id: string): boolean => edits.canJudge(group(label), node(id)),
    // What the page shows of each package that has a vulnerability.
    shown: (): string[] => [...edits.given().flaws].flatMap(([at, flaws]) => flaws.map(({ label, said }) => `${String(elementAt(side, at)['name'])} ${label} ${said?.status ?? '-'}`)).sort(),
    saved: (): SpdxDocument => parseDocument(Buffer.concat([...exportPieces(side, newCreationInfo(side, { now: new Date('2026-12-30T00:00:00Z'), version: '1' }, edits.judgedIds())?.operations)]).toString()),
    versions: (): number => side.facts().versions.length,
  };
}
const fixtures = () => open(SBOM, ['vendor', 'distributor'].flatMap((name) => parseOpenVex(fixture(`vex/${name}.openvex.json`), name)));

describe('a judgment on the page', () => {
  it('is one step of undo, also with a new vulnerability', () => {
    const page = fixtures(), before = page.shown(), saved = JSON.stringify(page.saved().root);
    assert.ok(before.includes('alpha CVE-2026-2001 under_investigation'));
    page.judge('CVE-2026-2001', `${NS}package/alpha`, AFFECTED);
    const after = page.shown();
    assert.deepEqual(after, before.map((line) => (line === 'alpha CVE-2026-2001 under_investigation' ? 'alpha CVE-2026-2001 affected' : line)));
    assert.equal(page.versions(), 2);
    page.side.step(false);
    assert.deepEqual([page.shown(), JSON.stringify(page.saved().root)], [before, saved]);
    page.side.step(true);
    assert.deepEqual(page.shown(), after);
  });

  it('shows at once in place of an OpenVEX statement, also if the document said the same before', () => {
    const page = open(textOf(package_('p'), VULNERABILITY, fixedIn('p')), openVex(statement('CVE-2026-0001', 'affected', 'p')));
    assert.deepEqual(page.shown(), ['p CVE-2026-0001 affected']);
    page.judge('CVE-2026-0001', 'urn:p', FIXED);
    assert.deepEqual(page.shown(), ['p CVE-2026-0001 fixed']);
    page.side.step(false);
    assert.deepEqual(page.shown(), ['p CVE-2026-0001 affected']);
  });

  it('leaves the statement in force for its other packages, and stays after a new id of its package', () => {
    const page = open(textOf(package_('p'), package_('q')), openVex(statement('CVE-2026-0001', 'affected', 'p', 'q')));
    page.judge('CVE-2026-0001', 'urn:p', FIXED);
    assert.deepEqual(page.shown(), ['p CVE-2026-0001 fixed', 'q CVE-2026-0001 affected']);
    page.edits.set({ index: page.node('urn:p'), key: 'spdxId' }, 'urn:other');
    assert.deepEqual(page.shown(), ['p CVE-2026-0001 fixed', 'q CVE-2026-0001 affected']);
  });

  it('is written to the document, and no statement that was not judged is', () => {
    const page = fixtures(), before = page.saved();
    page.judge('CVE-2026-2001', `${NS}package/alpha`, AFFECTED);
    const after = page.saved(), named = new Set(graphOf(before).map((one) => one['spdxId'])), added = graphOf(after).filter((one) => String(one['type']).startsWith('security_') && !named.has(one['spdxId']!));
    assert.deepEqual(added.map((one) => one['type']).sort(), ['security_VexAffectedVulnAssessmentRelationship', 'security_Vulnerability']);
    assert.deepEqual([validateDocument(after), checkModelConformance(after)], [validateDocument(before), checkModelConformance(before)]);
    const holder = graphOf(after).find((one) => one['type'] === 'SpdxDocument')!;
    assert.equal(holder['import'], undefined);
  });

  it('changes no score', () => {
    const scores = (doc: SpdxDocument): string => JSON.stringify(graphOf(doc).filter((one) => /Cvss|Epss|Ssvc|Exploit/.test(String(one['type']))));
    const page = fixtures(), before = scores(page.saved());
    page.judge('CVE-2026-1005', `${NS}package/epsilon`, FIXED);
    assert.equal(before.length > 100, true);
    assert.equal(scores(page.saved()), before);
    assert.ok(page.shown().includes('epsilon CVE-2026-1005 fixed'));
  });

  it('can be about a package that the vulnerability did not have', () => {
    const page = fixtures();
    page.judge('CVE-2026-1004', `${NS}package/alpha`, AFFECTED);
    assert.ok(page.shown().includes('alpha CVE-2026-1004 affected'));
  });

  it('keeps the supplier, and does not say that it is outside of the document', () => {
    const maker = { type: 'Organization', spdxId: 'urn:maker', name: 'maker' }, holder = { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'doc', rootElement: ['urn:p'], element: ['urn:p', 'urn:q', 'urn:v', 'urn:maker'] };
    const page = open(textOf(holder, package_('p'), package_('q'), VULNERABILITY, maker, { ...fixedIn('p', 'q'), suppliedBy: 'urn:maker' }));
    page.judge('CVE-2026-0001', 'urn:p', AFFECTED);
    const saved = graphOf(page.saved()), made = saved.find((one) => one['type'] === 'security_VexAffectedVulnAssessmentRelationship');
    assert.deepEqual([made?.['suppliedBy'], saved.find((one) => one['type'] === 'SpdxDocument')?.['import']], ['urn:maker', undefined]);
  });

  it('uses the id of a vulnerability outside of the document', () => {
    const page = open(textOf(package_('p'), package_('q'), fixedIn('p')));
    page.judge('urn:v', 'urn:q', FIXED);
    const made = graphOf(page.saved()).filter((one) => String(one['type']).startsWith('security_'));
    assert.deepEqual(made.map(({ type, from }) => [type, from]), [['security_VexFixedVulnAssessmentRelationship', 'urn:v'], ['security_VexFixedVulnAssessmentRelationship', 'urn:v']]);
  });
});

describe('a judgment about a vulnerability that changes', () => {
  const NAMED = { ...VULNERABILITY, name: 'internal-7' }, CVE = [{ type: 'ExternalIdentifier', externalIdentifierType: 'cve', identifier: 'CVE-2026-0001' }];

  it('counts when a new CVE identifier joins the vulnerability with an OpenVEX statement', () => {
    const page = open(textOf(package_('p'), NAMED, fixedIn('p')), openVex(statement('CVE-2026-0001', 'affected', 'p')));
    page.judge('internal-7', 'urn:p', FIXED);
    page.edits.set({ index: page.node('urn:v'), key: 'externalIdentifier' }, CVE);
    assert.deepEqual(page.shown(), ['p internal-7 fixed']);
  });

  it('stays with it after a new name, and the statement about the old name is a finding of its own', () => {
    const page = open(textOf(package_('p'), VULNERABILITY, fixedIn('p')), openVex(statement('CVE-2026-0001', 'affected', 'p')));
    page.judge('CVE-2026-0001', 'urn:p', FIXED);
    page.edits.set({ index: page.node('urn:v'), key: 'name' }, 'internal-7');
    assert.deepEqual(page.shown(), ['p CVE-2026-0001 affected', 'p internal-7 fixed']);
  });
});

describe('several assessments of one pair', () => {
  const also = (type: string, relationshipType: string): object => ({ ...fixedIn('p'), type, spdxId: 'urn:r2', relationshipType });
  const types = (page: ReturnType<typeof open>): string[] => graphOf(page.saved()).filter((one) => String(one['type']).includes('Vex')).map((one) => String(one['type']));

  it('all change if they agree, in one step of undo', () => {
    const page = open(textOf(package_('p'), VULNERABILITY, fixedIn('p'), also('security_VexFixedVulnAssessmentRelationship', 'fixedIn')));
    page.judge('CVE-2026-0001', 'urn:p', AFFECTED);
    assert.deepEqual(types(page), Array(2).fill('security_VexAffectedVulnAssessmentRelationship'));
    assert.equal(page.versions(), 2);
  });

  it('keep the others if they do not agree', () => {
    const page = open(textOf(package_('p'), VULNERABILITY, fixedIn('p'), also('security_VexUnderInvestigationVulnAssessmentRelationship', 'underInvestigationFor')));
    page.judge('CVE-2026-0001', 'urn:p', AFFECTED);
    assert.deepEqual(types(page), ['security_VexFixedVulnAssessmentRelationship', 'security_VexAffectedVulnAssessmentRelationship']);
  });

  it('cannot change if one of them has several vulnerabilities', () => {
    const second = { ...VULNERABILITY, spdxId: 'urn:w', name: 'W' };
    assert.equal(open(textOf(package_('p'), VULNERABILITY, second, fixedIn('p'), { ...fixedIn('p'), spdxId: 'urn:r2', from: ['urn:v', 'urn:w'] })).canJudge('CVE-2026-0001', 'urn:p'), false);
  });
});

describe('the CreationInfo of a judged assessment', () => {
  const infoOf = (doc: SpdxDocument, id: string): string => {
    const element = graphOf(doc).find((one) => one['spdxId'] === id)!;
    return String(graphOf(doc).find((one) => one['@id'] === element['creationInfo'])?.['comment']);
  };
  const vendor = { type: 'CreationInfo', '@id': '_:v', specVersion: '3.0.1', created: '2026-01-01T00:00:00Z', createdBy: ['urn:me'], comment: 'vendor' };
  const page = () => open(textOf(vendor, package_('p'), package_('q'), VULNERABILITY, { ...fixedIn('p'), creationInfo: '_:v' }, { ...fixedIn('q'), spdxId: 'urn:r2', creationInfo: '_:v' }));

  it('says in the file that this tool edited it, and that of the others stays', () => {
    const edited = page();
    edited.judge('CVE-2026-0001', 'urn:p', AFFECTED);
    const saved = edited.saved();
    assert.deepEqual([infoOf(saved, 'urn:r').startsWith('Edited with spdx3tohtml 1.'), infoOf(saved, 'urn:r2')], [true, 'vendor']);
  });

  it('stays if the judgment was undone', () => {
    const edited = page();
    edited.judge('CVE-2026-0001', 'urn:p', AFFECTED);
    edited.side.step(false);
    edited.edits.set({ index: edited.node('urn:q'), key: 'name' }, 'other');
    assert.equal(infoOf(edited.saved(), 'urn:r'), 'vendor');
  });
});

describe('a pair that cannot be judged', () => {
  it('is one whose package, vulnerability or assessment no id names alone', () => {
    const can = (...graph: object[]): boolean => open(textOf(...graph)).canJudge('CVE-2026-0001', 'urn:p');
    assert.equal(can(package_('p'), VULNERABILITY, fixedIn('p')), true);
    assert.equal(can(package_('p'), VULNERABILITY, VULNERABILITY, fixedIn('p')), true);
    assert.equal(can(package_('p'), VULNERABILITY, package_('x', { spdxId: 'urn:r' }), fixedIn('p')), false);
    assert.equal(can(package_('p'), { ...VULNERABILITY, spdxId: undefined }), false);
    const twice = open(textOf(package_('p'), package_('p', { name: 'second' }), VULNERABILITY));
    assert.equal(twice.edits.canJudge(twice.group('CVE-2026-0001'), 1), false);
  });

  it('is one whose assessment has several vulnerabilities', () => {
    const page = open(textOf(package_('p'), VULNERABILITY, { ...VULNERABILITY, spdxId: 'urn:w', name: 'W' }, { ...fixedIn('p'), from: ['urn:v', 'urn:w'] }));
    assert.equal(page.canJudge('CVE-2026-0001', 'urn:p'), false);
  });
});
