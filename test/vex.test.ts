import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseOpenVex } from '../src/model/openvex.ts';
import { parseDocument, type SpdxDocument } from '../src/model/document.ts';
import { documentIndex } from '../src/model/index.ts';
import { detailsOfClaim, NO_VEX, purlKey, vexFindings, type Finding, type VexStatement } from '../src/model/vex.ts';
import { fixture } from './fixture.ts';

const doc = parseDocument(fixture('vex/sbom.spdx.json'));
const vendor = parseOpenVex(fixture('vex/vendor.openvex.json'), 'vendor.openvex.json');
const distributor = parseOpenVex(fixture('vex/distributor.openvex.json'), 'distributor.openvex.json');

function nameOf(index: number, of: SpdxDocument = doc): string {
  const name = documentIndex(of).graph[index]?.['name'];
  return typeof name === 'string' ? name : String(name);
}

function describeFinding(finding: Finding, of: SpdxDocument = doc): string {
  const { product } = finding;
  const where = product === null ? 'no product' : product.kind === 'element' ? nameOf(product.index, of) : product.kind === 'external' ? `outside ${product.id}` : `unmatched ${product.label}`;
  const claims = finding.claims.map((claim) => `${claim.status} ${claim.source ?? 'SPDX'}`).join(', ');
  return `${finding.vulnerability} | ${where} | ${claims}${finding.assessments.length === 0 ? '' : ` | ${finding.assessments.join('; ')}`}`;
}

function table(statements = [...vendor, ...distributor]): string[] {
  return vexFindings(doc, statements).findings.map((finding) => describeFinding(finding));
}

describe('purlKey', () => {
  const same: [string, string][] = [
    ['pkg:PyPI/Delta@4.0.0', 'pkg:pypi/delta@4.0.0'],
    ['PKG:npm/alpha@1.0.0', 'pkg:npm/alpha@1.0.0'],
    ['pkg://npm/alpha@1.0.0', 'pkg:npm/alpha@1.0.0'],
    ['pkg:maven/org.example/beta@2.0.0?type=jar&classifier=sources#META-INF/MANIFEST.MF', 'pkg:maven/org.example/beta@2.0.0'],
    ['pkg:npm/%40Scope/Gamma@3.0.0', 'pkg:npm/@scope/gamma@3.0.0'],
    ['pkg:npm/x@1.0.0%2Bbuild', 'pkg:npm/x@1.0.0+build'],
  ];
  for (const [one, other] of same) {
    it(`matches ${one} and ${other}`, () => {
      assert.notEqual(purlKey(one), null);
      assert.equal(purlKey(one), purlKey(other));
    });
  }

  const different: [string, string][] = [
    ['pkg:generic/x@1.0.0-RC1', 'pkg:generic/x@1.0.0-rc1'],
    ['pkg:generic/a%2Fb@1', 'pkg:generic/a/b@1'],
    ['pkg:npm/alpha@1.0.0', 'pkg:npm/alpha@1.0.1'],
    ['pkg:npm/alpha@1.0.0', 'pkg:pypi/alpha@1.0.0'],
    ['pkg:npm/@scope/gamma@3.0.0', 'pkg:npm/gamma@3.0.0'],
  ];
  for (const [one, other] of different) {
    it(`tells ${one} from ${other}`, () => {
      for (const purl of [one, other]) assert.notEqual(purlKey(purl), null, purl);
      assert.notEqual(purlKey(one), purlKey(other));
    });
  }

  const none = ['', 'https://example.org/alpha@1.0.0', 'cpe:2.3:a:example:theta:8.0.0:*:*:*:*:*:*:*', 'pkg:npm/zeta', 'pkg:npm/@scope/gamma', 'pkg:npm/alpha@', 'pkg:npm@1.0.0', 'pkg:@1.0.0', 'pkg:npm/%zz@1.0.0', 'pkg:npm/alpha@%E0%A4%A'];
  for (const purl of none) {
    it(`reads ${JSON.stringify(purl)} as no package URL with a version`, () => assert.equal(purlKey(purl), null));
  }
});

describe('the findings of the VEX fixtures', () => {
  it('group the claims by vulnerability and package, in the order that the files and the document give', () => {
    assert.deepEqual(table(), [
      'CVE-2026-1001 | beta | not_affected SPDX',
      'CVE-2026-1001 | alpha | affected vendor.openvex.json, not_affected distributor.openvex.json',
      'CVE-2026-1001 | unmatched pkg:npm/epsilon@5.0.1 | affected vendor.openvex.json',
      'CVE-2026-1001 | eta | not_affected distributor.openvex.json',
      'CVE-2026-1002 | alpha | affected SPDX, fixed vendor.openvex.json',
      'CVE-2026-1002 | beta | under_investigation vendor.openvex.json',
      'CVE-2026-1002 | unmatched pkg:npm/zeta | under_investigation vendor.openvex.json',
      'VULN-1003 | gamma | not_affected vendor.openvex.json',
      'VULN-1003 | unmatched  | not_affected vendor.openvex.json',
      'VULN-1003 | delta | affected distributor.openvex.json',
      'CVE-2026-1004 | no product | ',
      'CVE-2026-1005 | epsilon |  | CVSS v3 7.5 high; EPSS 0.04 percentile 0.87; SSVC attend; Exploit catalog kev exploited',
      'CVE-2026-2001 | alpha | under_investigation distributor.openvex.json',
    ]);
  });

  it('leave out an EPSS percentile that is no number, also an object that JavaScript cannot convert to text', () => {
    for (const wrong of ['{"toString":1}', 'null', '[]']) {
      const changed = parseDocument(fixture('vex/sbom.spdx.json').replace('"security_percentile": 0.87', `"security_percentile": ${wrong}`));
      assert.ok(vexFindings(changed, []).findings.some(({ assessments }) => assessments.includes('EPSS 0.04')), wrong);
    }
  });

  it('let the later file win, so that the other order of the files gives the other status', () => {
    const swapped = table([...distributor, ...vendor]);
    assert.ok(swapped.includes('CVE-2026-1001 | alpha | not_affected distributor.openvex.json, affected vendor.openvex.json'));
  });

  it('put every OpenVEX claim after the claims of the document', () => {
    const [pair] = vexFindings(doc, [...vendor, ...distributor]).findings.filter((finding) => finding.vulnerability === 'CVE-2026-1002' && finding.product?.kind === 'element' && nameOf(finding.product.index) === 'alpha');
    assert.deepEqual(pair?.claims.map((claim) => [claim.source, claim.status, claim.justification, detailsOfClaim(claim)]), [
      [null, 'affected', '', ['Reported by the SBOM author.', 'Upgrade alpha to 1.1.0.']],
      ['vendor.openvex.json', 'fixed', '', ['The vendor build carries the patch.']],
    ]);
  });

  it('take the justification and the details from a statement of the document', () => {
    const found = vexFindings(doc, NO_VEX).findings.find((finding) => finding.vulnerability === 'CVE-2026-1001');
    assert.deepEqual(found?.claims.map((claim) => [claim.justification, detailsOfClaim(claim)]), [['vulnerableCodeNotPresent', ['The parser is not linked.']]]);
  });

  it('keep what the document says when there is no OpenVEX file', () => {
    assert.deepEqual(vexFindings(doc, NO_VEX).findings.map((finding) => describeFinding(finding)), [
      'CVE-2026-1001 | beta | not_affected SPDX',
      'CVE-2026-1002 | alpha | affected SPDX',
      'VULN-1003 | no product | ',
      'CVE-2026-1004 | no product | ',
      'CVE-2026-1005 | epsilon |  | CVSS v3 7.5 high; EPSS 0.04 percentile 0.87; SSVC attend; Exploit catalog kev exploited',
    ]);
  });

  it('join a statement to a vulnerability by its name or by its cve identifier, and name an unknown one by the statement', () => {
    const found = vexFindings(doc, [...vendor, ...distributor]).findings;
    const element = (name: string): number | null | undefined => found.find((finding) => finding.vulnerability === name)?.element;
    assert.equal(nameOf(element('VULN-1003') ?? -1), 'VULN-1003');
    assert.equal(found.filter((finding) => finding.vulnerability === 'VULN-1003').length, 3);
    assert.equal(element('CVE-2026-2001'), null);
  });

  it('give each finding its own key', () => {
    const keys = vexFindings(doc, [...vendor, ...distributor]).findings.map((finding) => finding.key);
    assert.equal(new Set(keys).size, keys.length);
  });

  it('count the status of the last claim for each package, most severe first', () => {
    const { badges } = vexFindings(doc, [...vendor, ...distributor]);
    const byName = Object.fromEntries([...badges].map(([index, list]) => [nameOf(index), list]));
    assert.deepEqual(byName, {
      alpha: [{ status: 'under_investigation', count: 1 }, { status: 'fixed', count: 1 }, { status: 'not_affected', count: 1 }],
      beta: [{ status: 'under_investigation', count: 1 }, { status: 'not_affected', count: 1 }],
      gamma: [{ status: 'not_affected', count: 1 }],
      delta: [{ status: 'affected', count: 1 }],
      eta: [{ status: 'not_affected', count: 1 }],
    });
  });

  it('count a package once for each finding, and give no badge to a package without a claim', () => {
    const { badges } = vexFindings(doc, NO_VEX);
    assert.deepEqual([...badges].map(([index, list]) => [nameOf(index), list]), [
      ['beta', [{ status: 'not_affected', count: 1 }]],
      ['alpha', [{ status: 'affected', count: 1 }]],
    ]);
  });
});

describe('the match of a product to a package', () => {
  const read = (graph: object[], statements = NO_VEX): string[] => {
    const held = parseDocument(JSON.stringify({ '@context': 'c', '@graph': graph }));
    return vexFindings(held, statements).findings.map((finding) => describeFinding(finding, held));
  };

  it('names an element outside the document, and does not call it unmatched', () => {
    assert.deepEqual(read([
      { type: 'security_Vulnerability', spdxId: 'urn:v', name: 'V-1' },
      { type: 'security_VexFixedVulnAssessmentRelationship', spdxId: 'urn:r', from: 'urn:v', relationshipType: 'fixedIn', to: ['urn:elsewhere'] },
    ]), ['V-1 | outside urn:elsewhere | fixed SPDX']);
  });

  it('names a vulnerability by its spdxId when it has no name and no cve identifier', () => {
    assert.deepEqual(read([{ type: 'security_Vulnerability', spdxId: 'urn:v' }]), ['urn:v | no product | ']);
  });

  it('joins the vulnerabilities of the document that have the same CVE identifier, so that the last claim wins over each of them', () => {
    const graph = [
      { type: 'software_Package', spdxId: 'urn:p', name: 'p', externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'packageUrl', identifier: 'pkg:npm/p@1' }] },
      { type: 'security_Vulnerability', spdxId: 'urn:v1', name: 'CVE-2026-0001' },
      { type: 'security_Vulnerability', spdxId: 'urn:v2', name: 'VULN-2', externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'cve', identifier: 'CVE-2026-0001' }] },
      { type: 'security_VexAffectedVulnAssessmentRelationship', spdxId: 'urn:r', from: 'urn:v2', relationshipType: 'affects', to: ['urn:p'] },
    ];
    const product = { label: 'pkg:npm/p@1', purls: ['pkg:npm/p@1'] };
    assert.deepEqual(read(graph, [{ source: 's', vulnerability: 'CVE-2026-0001', aliases: [], status: 'not_affected', products: [product], justification: '', notes: '', impact: '', action: '', time: '' }]), ['VULN-2 | p | affected SPDX, not_affected s', 'CVE-2026-0001 | no product | ']);
  });

  it('gives each vulnerability of the document a finding of its own, joined or not', () => {
    const held = parseDocument(JSON.stringify({ '@context': 'c', '@graph': [
      { type: 'software_Package', spdxId: 'urn:p', name: 'p' },
      ...['urn:v1', 'urn:v2', 'urn:v3'].map((spdxId) => ({ type: 'security_Vulnerability', spdxId, name: 'CVE-2026-0001' })),
      { type: 'security_VexFixedVulnAssessmentRelationship', spdxId: 'urn:r', from: 'urn:v2', relationshipType: 'fixedIn', to: ['urn:p'] },
    ] }));
    assert.deepEqual(vexFindings(held).findings.map((finding) => [finding.element, finding.claims.length]), [[2, 1], [1, 0], [3, 0]]);
  });

  it('keeps vulnerabilities with the same name and different CVE identifiers apart, so that neither claim hides the other', () => {
    const vulnerability = (spdxId: string, cve: string) => ({ type: 'security_Vulnerability', spdxId, name: 'Buffer overflow', externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'cve', identifier: cve }] });
    assert.deepEqual(read([
      { type: 'software_Package', spdxId: 'urn:p', name: 'p' },
      vulnerability('urn:v1', 'CVE-2026-0001'),
      vulnerability('urn:v2', 'CVE-2026-0002'),
      { type: 'security_VexAffectedVulnAssessmentRelationship', spdxId: 'urn:r1', from: 'urn:v1', relationshipType: 'affects', to: ['urn:p'] },
      { type: 'security_VexNotAffectedVulnAssessmentRelationship', spdxId: 'urn:r2', from: 'urn:v2', relationshipType: 'doesNotAffect', to: ['urn:p'] },
    ]), ['Buffer overflow | p | affected SPDX', 'Buffer overflow | p | not_affected SPDX']);
  });

  it('joins two spellings of a package URL that matches no package', () => {
    const statement = { vulnerability: 'V-1', aliases: [], justification: '', notes: '', impact: '', action: '', time: '' };
    const product = (purl: string) => [{ label: purl, purls: [purl] }];
    assert.deepEqual(read([], [{ ...statement, source: 'a', status: 'affected', products: product('pkg:npm/nu@9') }, { ...statement, source: 'b', status: 'fixed', products: product('pkg:NPM/nu@9?arch=x') }]), ['V-1 | unmatched pkg:npm/nu@9 | affected a, fixed b']);
  });

  it('keeps a statement of the document about a vulnerability that the document does not hold', () => {
    assert.deepEqual(read([
      { type: 'software_Package', spdxId: 'urn:p', name: 'p' },
      { type: 'security_VexAffectedVulnAssessmentRelationship', spdxId: 'urn:r', from: 'urn:elsewhere', relationshipType: 'affects', to: ['urn:p'] },
    ]), ['urn:elsewhere | p | affected SPDX']);
  });

  it('gives each product without a label a finding of its own, so that two of them never conflict', () => {
    const unnamed = { label: '', purls: [] };
    const statement = { source: 's', vulnerability: 'V-1', aliases: [], justification: '', notes: '', impact: '', action: '', time: '' };
    assert.deepEqual(read([], [{ ...statement, status: 'fixed', products: [unnamed] }, { ...statement, status: 'affected', products: [unnamed] }]), ['V-1 | unmatched  | fixed s', 'V-1 | unmatched  | affected s']);
  });

  it('matches a package of a dataset, which is a kind of package, and no other kind of element', () => {
    const purl = [{ type: 'ExternalIdentifier', externalIdentifierType: 'packageUrl', identifier: 'pkg:npm/d@1' }];
    const statements: readonly VexStatement[] = [{ source: 's', vulnerability: 'V-1', aliases: [], status: 'fixed', products: [{ label: 'pkg:npm/d@1', purls: ['pkg:npm/d@1'] }], justification: '', notes: '', impact: '', action: '', time: '' }];
    const of = (type: string): string[] => read([{ type, spdxId: 'urn:d', name: 'd', externalIdentifier: purl }], statements);
    assert.deepEqual(of('dataset_DatasetPackage'), ['V-1 | d | fixed s']);
    assert.deepEqual(of('software_File'), ['V-1 | unmatched pkg:npm/d@1 | fixed s']);
  });

  it('matches a statement with no product to nothing, and labels it with the empty string', () => {
    const statements: readonly VexStatement[] = [{ source: 's', vulnerability: 'V-1', aliases: [], status: 'fixed', products: [{ label: '', purls: [] }], justification: '', notes: '', impact: '', action: '', time: '' }];
    assert.deepEqual(vexFindings(doc, statements).findings.filter((finding) => finding.product?.kind === 'unmatched').map((finding) => describeFinding(finding)), ['V-1 | unmatched  | fixed s']);
  });
});

const PACKAGE = { type: 'software_Package', spdxId: 'urn:p', name: 'p', software_packageUrl: 'pkg:npm/p@1' };

function findingsOf(graph: object[], statements: readonly VexStatement[] = NO_VEX): string[] {
  const held = parseDocument(JSON.stringify({ '@context': 'c', '@graph': graph }));
  return vexFindings(held, statements).findings.map((finding) => describeFinding(finding, held));
}

function claim(source: string, vulnerability: string, aliases: string[], status: VexStatement['status'], purl = 'pkg:npm/p@1'): VexStatement {
  return { source, vulnerability, aliases, status, products: [{ label: purl, purls: [purl] }], justification: '', notes: '', impact: '', action: '', time: '' };
}

describe('the package URL of a package', () => {
  const identifier = (value: string) => ({ externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'packageUrl', identifier: value }] });
  const statements = [claim('s', 'V-1', [], 'fixed')];

  it('comes from software_packageUrl, normalized like any other', () => {
    assert.deepEqual(findingsOf([{ ...PACKAGE, software_packageUrl: 'pkg:NPM/P@1?arch=x' }], statements), ['V-1 | p | fixed s']);
  });

  it('comes from both places, and a package that gives it twice is matched once', () => {
    const both = { ...PACKAGE, ...identifier('pkg:npm/q@2') };
    assert.deepEqual(findingsOf([both], statements), ['V-1 | p | fixed s']);
    assert.deepEqual(findingsOf([both], [claim('s', 'V-1', [], 'fixed', 'pkg:npm/q@2')]), ['V-1 | p | fixed s']);
    assert.deepEqual(findingsOf([{ ...PACKAGE, ...identifier('pkg:npm/p@1') }], statements), ['V-1 | p | fixed s']);
  });

  it('does not match when software_packageUrl names another version or no version', () => {
    for (const url of ['pkg:npm/p@2', 'pkg:npm/p']) {
      assert.deepEqual(findingsOf([{ ...PACKAGE, software_packageUrl: url }], statements), ['V-1 | unmatched pkg:npm/p@1 | fixed s']);
    }
  });
});

describe('a withdrawn assessment of the document', () => {
  const vulnerability = { type: 'security_Vulnerability', spdxId: 'urn:v', name: 'V-1' };
  const assessment = (type: string, relationshipType: string, more: object = {}) => ({ type: `security_${type}VulnAssessmentRelationship`, spdxId: `urn:${type}`, from: 'urn:v', relationshipType, to: ['urn:p'], ...more });
  const withdrawn = { security_withdrawnTime: '2026-12-01T00:00:00Z' };

  it('gives no claim, no assessment, and no badge, and the vulnerability stays', () => {
    const graph = [PACKAGE, vulnerability, assessment('VexAffected', 'affects', withdrawn), assessment('CvssV3', 'hasAssessmentFor', { security_score: 9, ...withdrawn })];
    assert.deepEqual(findingsOf(graph), ['V-1 | no product | ']);
    assert.equal(vexFindings(parseDocument(JSON.stringify({ '@context': 'c', '@graph': graph }))).badges.size, 0);
  });

  it('does not override a current one, although it comes later', () => {
    assert.deepEqual(findingsOf([PACKAGE, vulnerability, assessment('VexFixed', 'fixedIn'), assessment('VexAffected', 'affects', withdrawn)]), ['V-1 | p | fixed SPDX']);
  });
});

describe('the aliases of an OpenVEX vulnerability', () => {
  const cve = { type: 'security_Vulnerability', spdxId: 'urn:v', name: 'CVE-2026-0001' };
  const affects = { type: 'security_VexAffectedVulnAssessmentRelationship', spdxId: 'urn:r', from: 'urn:v', relationshipType: 'affects', to: ['urn:p'] };

  it('join a statement to the vulnerability of the document that an alias names', () => {
    const fixed = claim('s', 'GHSA-aaaa', ['CVE-2026-0001'], 'fixed');
    assert.deepEqual(findingsOf([PACKAGE, cve, affects], [fixed]), ['CVE-2026-0001 | p | affected SPDX, fixed s']);
    assert.deepEqual(findingsOf([PACKAGE, { ...cve, name: 'GHSA-aaaa' }, affects], [claim('s', 'CVE-2026-0001', ['GHSA-aaaa'], 'fixed')]), ['GHSA-aaaa | p | affected SPDX, fixed s']);
  });

  it('hold for every statement, whichever file or order names them', () => {
    const named = claim('a', 'GHSA-aaaa', [], 'affected');
    const linked = claim('b', 'GHSA-aaaa', ['OSV-1'], 'fixed');
    const other = claim('c', 'OSV-1', ['CVE-2026-0001'], 'not_affected');
    assert.deepEqual(findingsOf([PACKAGE, cve], [named, linked, other]), ['CVE-2026-0001 | p | affected a, fixed b, not_affected c']);
    assert.deepEqual(findingsOf([PACKAGE, cve], [other, linked, named]), ['CVE-2026-0001 | p | not_affected c, fixed b, affected a']);
    assert.deepEqual(findingsOf([PACKAGE], [named, linked]), ['GHSA-aaaa | p | affected a, fixed b']);
  });

  it('never join two CVE identifiers: an advisory that covers both claims something about each', () => {
    const both = claim('a', 'RHSA-1', ['CVE-2026-0001', 'CVE-2026-0002'], 'affected');
    assert.deepEqual(findingsOf([PACKAGE], [both, claim('b', 'CVE-2026-0002', [], 'fixed')]), ['CVE-2026-0001 | p | affected a', 'CVE-2026-0002 | p | affected a, fixed b']);
    assert.deepEqual(findingsOf([PACKAGE], [claim('a', 'CVE-2026-0001', ['CVE-2026-0002'], 'affected'), claim('b', 'CVE-2026-0002', [], 'fixed')]), ['CVE-2026-0001 | p | affected a', 'CVE-2026-0002 | p | fixed b']);
  });

  it('never copy a claim from one CVE identifier to another through an advisory that names the aliases of both', () => {
    const statements = [
      claim('a', 'GHSA-aaaa', ['CVE-2026-0001'], 'not_affected'),
      claim('b', 'GHSA-bbbb', ['CVE-2026-0002'], 'affected'),
      claim('c', 'USN-1', ['GHSA-aaaa', 'GHSA-bbbb'], 'fixed', 'pkg:npm/other@1'),
    ];
    const expected = [
      'CVE-2026-0001 | p | not_affected a',
      'CVE-2026-0001 | unmatched pkg:npm/other@1 | fixed c',
      'CVE-2026-0002 | p | affected b',
      'CVE-2026-0002 | unmatched pkg:npm/other@1 | fixed c',
    ];
    assert.deepEqual(findingsOf([PACKAGE], statements).sort(), expected);
    assert.deepEqual(findingsOf([PACKAGE], [...statements].reverse()).sort(), expected);
  });

  it('join two vulnerabilities of the document, so that a package counts the claim once', () => {
    const vulnerability = (name: string, more: object = {}) => ({ type: 'security_Vulnerability', spdxId: `urn:${name}`, name, ...more });
    const carriesCve = { externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'cve', identifier: 'CVE-2026-0001' }] };
    const statement = [claim('s', 'OSV-1', ['GHSA-aaaa'], 'fixed')];
    for (const graph of [[vulnerability('GHSA-aaaa'), vulnerability('OSV-1')], [vulnerability('GHSA-aaaa', carriesCve), vulnerability('OSV-1')]]) {
      assert.deepEqual(findingsOf([PACKAGE, ...graph], statement), ['GHSA-aaaa | p | fixed s', 'OSV-1 | no product | ']);
      assert.deepEqual(findingsOf([PACKAGE, ...[...graph].reverse()], statement), ['OSV-1 | p | fixed s', 'GHSA-aaaa | no product | ']);
    }
  });
});
