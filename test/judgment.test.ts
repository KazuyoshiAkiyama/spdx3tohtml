import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { graphOf, parseDocument, type SpdxDocument } from '../src/model/document.ts';
import type { JsonObject } from '../src/model/json.ts';
import { judge, judgmentOf, JUSTIFICATIONS, knownJustification, type JudgedPair, type Judgment } from '../src/model/judgment.ts';
import { vexFindings, type Statement, type VexStatement } from '../src/model/vex.ts';
import { checkModelConformance, validateDocument } from './support/validation.ts';

const NOW = '2026-12-30T00:00:00Z', NS = 'https://example.org/';
const SAID: Statement = { status: 'fixed', notes: '', justification: '', impact: '', action: '' };
const FIXED: Judgment = { status: 'fixed', notes: '' };
const EACH: readonly (readonly [judgment: Judgment, type: string, relationshipType: string, texts: object])[] = [
  [{ status: 'affected', notes: 'n', action: 'Update' }, 'security_VexAffectedVulnAssessmentRelationship', 'affects', { security_statusNotes: 'n', security_actionStatement: 'Update' }],
  [{ status: 'not_affected', notes: '', justification: 'componentNotPresent', impact: 'Not built' }, 'security_VexNotAffectedVulnAssessmentRelationship', 'doesNotAffect', { security_justificationType: 'componentNotPresent', security_impactStatement: 'Not built' }],
  [FIXED, 'security_VexFixedVulnAssessmentRelationship', 'fixedIn', {}],
  [{ status: 'under_investigation', notes: 'Asked the maker' }, 'security_VexUnderInvestigationVulnAssessmentRelationship', 'underInvestigationFor', { security_statusNotes: 'Asked the maker' }],
];

const element = (type: string, id: string, more: object = {}): object => ({ type, spdxId: NS + id, creationInfo: '_:info', ...more });
const assessment = (more: object = {}): object => element('security_VexAffectedVulnAssessmentRelationship', 'r', { from: `${NS}v`, relationshipType: 'affects', to: [`${NS}p`], security_actionStatement: 'Wait', ...more });
function documentOf(assessments: object[] = [], holder: object = {}): SpdxDocument {
  return parseDocument(JSON.stringify({
    '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
    '@graph': [
      { type: 'CreationInfo', '@id': '_:info', specVersion: '3.0.1', created: NOW, createdBy: [`${NS}me`] },
      element('SpdxDocument', 'doc', { rootElement: [`${NS}p`], element: [`${NS}p`, `${NS}q`, `${NS}v`], profileConformance: ['core', 'software'], ...holder }),
      element('Person', 'me', { name: 'me' }),
      ...['p', 'q'].map((name) => element('software_Package', name, { name, software_packageUrl: `pkg:npm/${name}@1` })),
      element('security_Vulnerability', 'v', { name: 'CVE-2026-0001' }),
      ...assessments,
    ],
  }));
}

const of = (doc: SpdxDocument, id: string): JsonObject => {
  const found = graphOf(doc).find((one) => one['spdxId'] === id || one['spdxId'] === NS + id);
  assert.ok(found, id);
  return found;
};
let made = 0;
// Changes the assessments r and r2, if they are there.
function judged(doc: SpdxDocument, judgment: Judgment, more: Partial<JudgedPair> = {}) {
  const assessments = [...graphOf(doc).keys()].filter((at) => /\/r2?$/.test(String(graphOf(doc)[at]!['spdxId'])));
  const { document, ids } = judge(doc, { vulnerability: { id: `${NS}v` }, product: `${NS}p`, assessments, ...more }, judgment, () => `${NS}new-${made += 1}`, NOW);
  return { document, ids, id: ids[0]! };
}
const isValid = (doc: SpdxDocument): void => assert.deepEqual([validateDocument(doc), checkModelConformance(doc)], [[], []]);
const statuses = (doc: SpdxDocument, statements: readonly VexStatement[] = []): string[] => vexFindings(doc, statements).findings.map(({ vulnerability, product, claims }) => {
  const name = product?.kind === 'element' ? String(graphOf(doc)[product.index]!['name']) : product?.kind ?? 'no product';
  return `${vulnerability} ${name}: ${claims.map(({ status, source }) => `${status} ${source ?? 'SPDX'}`).join(', ')}`;
});

describe('a judgment', () => {
  it('needs an action if it is affected, and a justification or an impact statement if it is not_affected', () => {
    assert.equal(judgmentOf({ ...SAID, status: 'affected', action: '  ' }), 'judgmentNeedsAction');
    assert.equal(judgmentOf({ ...SAID, status: 'not_affected', impact: ' \n' }), 'judgmentNeedsReason');
    assert.deepEqual(judgmentOf({ ...SAID, status: 'not_affected', impact: ' why ' }), { status: 'not_affected', notes: '', justification: '', impact: 'why' });
  });

  it('keeps nothing that belongs to another status', () => {
    assert.deepEqual(judgmentOf({ status: 'fixed', notes: ' n ', justification: 'componentNotPresent', impact: 'i', action: 'a' }), { status: 'fixed', notes: 'n' });
  });

  it('knows the justifications of the schema, also by their names in OpenVEX', () => {
    const inOpenVex = ['component_not_present', 'inline_mitigations_already_exist', 'vulnerable_code_cannot_be_controlled_by_adversary', 'vulnerable_code_not_in_execute_path', 'vulnerable_code_not_present'];
    assert.deepEqual(inOpenVex.map(knownJustification), ['componentNotPresent', 'inlineMitigationsAlreadyExist', 'vulnerableCodeCannotBeControlledByAdversary', 'vulnerableCodeNotInExecutePath', 'vulnerableCodeNotPresent']);
    assert.deepEqual([...JUSTIFICATIONS].sort(), inOpenVex.map(knownJustification));
    assert.equal(knownJustification('because'), '');
  });
});

describe('an edited judgment', () => {
  for (const [first] of EACH) for (const [next, type, relationshipType, texts] of EACH) {
    it(`changes from ${first.status} to ${next.status} in place, as a valid document`, () => {
      const one = judged(documentOf([assessment()]), first).document, { document, id } = judged(one, next);
      assert.equal(id, `${NS}r`);
      assert.deepEqual({ ...of(document, 'r') }, { type, spdxId: id, creationInfo: '_:info', from: `${NS}v`, to: [`${NS}p`], relationshipType, security_modifiedTime: NOW, ...texts });
      assert.equal(graphOf(document).length, graphOf(one).length);
      isValid(document);
    });
  }

  it('drops the time of a text that changes or goes, and keeps the time of one that stays, and all other properties', () => {
    const doc = documentOf([assessment({ security_actionStatementTime: '2025-01-02T00:00:00Z', security_publishedTime: '2025-01-01T00:00:00Z', comment: 'c' })]);
    const times = (judgment: Judgment): unknown[] => { const now = of(judged(doc, judgment).document, 'r'); return [now['security_actionStatementTime'], now['security_publishedTime'], now['comment']]; };
    assert.deepEqual(times({ status: 'affected', notes: 'new', action: 'Wait' }), ['2025-01-02T00:00:00Z', '2025-01-01T00:00:00Z', 'c']);
    assert.deepEqual(times({ status: 'affected', notes: '', action: 'Update' }), [undefined, '2025-01-01T00:00:00Z', 'c']);
    assert.deepEqual(times(FIXED), [undefined, '2025-01-01T00:00:00Z', 'c']);
  });

  it('leaves an assessment of several packages, which keeps the others', () => {
    const doc = documentOf([assessment({ to: [`${NS}p`, `${NS}q`], comment: 'c', suppliedBy: `${NS}a`, security_assessedElement: `${NS}q` }), { type: 'Organization', spdxId: `${NS}a`, creationInfo: '_:info', name: 'A' }], { rootElement: [`${NS}r`] }), { document, id } = judged(doc, FIXED);
    assert.deepEqual({ ...of(document, 'r') }, { ...of(doc, 'r'), to: [`${NS}q`] });
    assert.deepEqual({ ...of(document, id) }, { type: 'security_VexFixedVulnAssessmentRelationship', spdxId: id, creationInfo: '_:info', from: `${NS}v`, to: [`${NS}p`], relationshipType: 'fixedIn', security_modifiedTime: NOW, comment: 'c', suppliedBy: `${NS}a`, security_assessedElement: `${NS}q` });
    assert.deepEqual(statuses(document), ['CVE-2026-0001 q: affected SPDX', 'CVE-2026-0001 p: fixed SPDX']);
    assert.deepEqual(of(document, 'doc')['rootElement'], [`${NS}r`, id]);
    isValid(document);
  });

  it('changes each of several assessments, in its own way', () => {
    const doc = documentOf([assessment({ to: [`${NS}p`, `${NS}q`] }), { ...assessment({ security_assessedElement: `${NS}q` }), spdxId: `${NS}r2` }]), { document, ids } = judged(doc, FIXED);
    assert.deepEqual(statuses(document), ['CVE-2026-0001 q: affected SPDX', 'CVE-2026-0001 p: fixed SPDX, fixed SPDX']);
    assert.deepEqual([ids.length, ids[1], of(document, 'r2')['security_assessedElement']], [2, `${NS}r2`, `${NS}q`]);
    isValid(document);
  });
});

describe('a new judgment', () => {
  it('is an assessment that the SpdxDocument lists', () => {
    for (const [next, type, relationshipType, texts] of EACH) {
      const { document, id } = judged(documentOf(), next), holder = of(document, 'doc');
      assert.deepEqual({ ...of(document, id) }, { type, spdxId: id, creationInfo: '_:info', from: `${NS}v`, to: [`${NS}p`], relationshipType, security_modifiedTime: NOW, ...texts });
      assert.deepEqual([(holder['element'] as string[]).includes(id), holder['profileConformance'], holder['import']], [true, ['core', 'software', 'security'], undefined]);
      isValid(document);
    }
  });

  it('makes the vulnerability that only an OpenVEX file names, with its CVE identifier', () => {
    const vulnerabilityOf = (name: string): JsonObject => {
      const { document, id } = judged(documentOf(), FIXED, { vulnerability: { name } });
      isValid(document);
      return of(document, String(of(document, id)['from']));
    };
    const cve = vulnerabilityOf('CVE-2026-0009'), other = vulnerabilityOf('GHSA-1');
    assert.deepEqual([cve['type'], cve['name'], JSON.parse(JSON.stringify(cve['externalIdentifier']))], ['security_Vulnerability', 'CVE-2026-0009', [{ type: 'ExternalIdentifier', externalIdentifierType: 'cve', identifier: 'CVE-2026-0009' }]]);
    assert.deepEqual([other['name'], other['externalIdentifier']], ['GHSA-1', undefined]);
  });

  it('names a vulnerability outside of the document by its id, and makes no element for it', () => {
    const { document, id } = judged(documentOf(), FIXED, { vulnerability: { id: 'urn:elsewhere' } });
    assert.equal(of(document, id)['from'], 'urn:elsewhere');
    assert.equal(graphOf(document).length, graphOf(documentOf()).length + 1);
    assert.deepEqual([vexFindings(document).findings.map(({ outsideId }) => outsideId)], [[null, 'urn:elsewhere']]);
  });
});

describe('the claim that counts', () => {
  const EDITED = '_:edited', early = '2026-12-01T00:00:00Z', late = '2027-01-01T00:00:00Z';
  const info = { type: 'CreationInfo', '@id': EDITED, specVersion: '3.0.1', created: NOW, createdBy: [`${NS}me`], comment: 'Edited with spdx3tohtml 0.17.0.' };
  const stated = (time: string, status: Statement['status'] = 'fixed'): VexStatement => ({ ...SAID, status, source: 's', vulnerability: 'CVE-2026-0001', aliases: [], products: [{ label: 'p', purls: ['pkg:npm/p@1'] }], time });
  const claims = (more: object, statements: readonly VexStatement[], judged?: ReadonlySet<string>): string => vexFindings(documentOf([info, assessment(more)]), statements, judged).findings[0]!.claims.map(({ status, source }) => `${status} ${source ?? 'SPDX'}`).join(', ');
  const edited = { creationInfo: EDITED, security_modifiedTime: NOW };

  it('is that of OpenVEX if this tool did not edit the assessment, also with a later modifiedTime', () => {
    assert.equal(claims({ security_modifiedTime: NOW }, [stated(early)]), 'affected SPDX, fixed s');
  });

  it('is the newer one if this tool edited the assessment, and the edited one of two at one time', () => {
    assert.equal(claims(edited, [stated(early)]), 'fixed s, affected SPDX');
    assert.equal(claims({ ...edited, creationInfo: { ...info, '@id': undefined } }, [stated(early)]), 'fixed s, affected SPDX');
    assert.equal(claims(edited, [stated(late)]), 'affected SPDX, fixed s');
    assert.equal(claims(edited, [stated(NOW)]), 'fixed s, affected SPDX');
    assert.equal(claims(edited, [stated('2026-12-30T08:00:00+09:00')]), 'fixed s, affected SPDX');
    assert.equal(claims(edited, [stated('2026-12-29T20:00:00-05:00')]), 'affected SPDX, fixed s');
  });

  it('is the newer one of the edit and the last statement', () => {
    assert.equal(claims(edited, [stated(early), stated(late, 'under_investigation')]), 'affected SPDX, fixed s, under_investigation s');
    assert.equal(claims(edited, [stated(late), stated(early, 'under_investigation')]), 'fixed s, under_investigation s, affected SPDX');
  });

  it('is that of OpenVEX if one of the two has no time', () => {
    for (const time of ['', '2026-12-01', 'yesterday']) assert.equal(claims(edited, [stated(time)]), 'affected SPDX, fixed s');
    assert.equal(claims({ creationInfo: EDITED }, [stated(early)]), 'affected SPDX, fixed s');
  });

  it('is always that of a judgment of this page', () => {
    for (const time of [early, late, '']) assert.equal(claims({}, [stated(time)], new Set([`${NS}r`])), 'fixed s, affected SPDX');
  });
});
