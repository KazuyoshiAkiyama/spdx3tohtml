import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addScan } from '../scripts/own-sbom-scan.mjs';

const VEX = 'security_VexUnderInvestigationVulnAssessmentRelationship';
const merged = () => ({
  '@graph': [
    { type: 'SpdxDocument', spdxId: 'urn:doc', element: ['urn:tool'], profileConformance: ['core'] },
    { type: 'Tool', spdxId: 'urn:tool', name: 'trivy-0.77.0' },
    { type: 'SoftwareAgent', spdxId: 'urn:own-script', name: 'gen-own-sbom.mjs' },
    { type: 'software_Package', spdxId: 'urn:product', name: 'spdx3tohtml', software_packageUrl: 'pkg:npm/spdx3tohtml@1.0.0' },
    { type: 'software_Package', spdxId: 'urn:left', name: 'left', software_packageUrl: 'pkg:npm/left@1.0.0' },
    { type: 'software_Package', spdxId: 'urn:right', name: 'right', software_packageUrl: 'pkg:npm/right@1.0.0' },
  ] as (Record<string, unknown> & { type: string })[],
});
const row = (name: string) => ({ VulnerabilityID: 'CVE-1', VendorIDs: ['GHSA-1'], PkgIdentifier: { PURL: `pkg:npm/${name}@1.0.0` }, FixedVersion: '1.0.1', Title: 'Bad' });
const report = (rows: ReturnType<typeof row>[], packages = ['left', 'right']) => ({
  CreatedAt: '2026-12-31T17:12:59.935624246+09:00', Trivy: { Version: '0.77.0' },
  Results: [{ Target: 'package-lock.json', Packages: packages.map((name) => ({ Identifier: { PURL: `pkg:npm/${name}@1.0.0` } })), Vulnerabilities: rows }],
});
const scan = (...rows: ReturnType<typeof row>[]) => {
  const document = merged();
  const result = addScan(document, report(rows), '2026-12-30T19:15:57.495455196Z', 'urn:own/');
  const of = (type: string) => document['@graph'].filter((element) => element.type === type);
  return { result, of, document };
};

describe('the vulnerability scan in the SBOM of spdx3tohtml', () => {
  it('says on the product that a scan ran and found nothing', () => {
    const { result, of } = scan();
    assert.deepEqual(result, { found: 0, day: '2026-12-31' });
    assert.deepEqual([of('security_Vulnerability'), of(VEX)], [[], []]);
    const [annotation] = of('Annotation');
    assert.equal(annotation?.subject, 'urn:product');
    assert.deepEqual(of('CreationInfo').map(({ createdBy, createdUsing }) => [createdBy, createdUsing]), [[['urn:own-script'], ['urn:tool']]]);
    assert.match(String(annotation?.statement), /scan of 2026-12-31T08:12:59Z: Trivy 0\.77\.0, with its database of 2026-12-30T19:15:57Z, compared the 2 other packages .* found 0\./);
  });

  it('gives each affected package the status under investigation, and never another one', () => {
    const { result, of, document } = scan(row('left'), row('right'), row('left'));
    assert.equal(result.found, 1);
    assert.deepEqual(of('security_Vulnerability').map(({ name, externalIdentifier }) => [name, (externalIdentifier as { externalIdentifierType: string }[]).map((entry) => entry.externalIdentifierType)]), [['CVE-1', ['cve', 'securityOther']]]);
    assert.deepEqual(of(VEX).map(({ to }) => to), [['urn:left'], ['urn:right']]);
    assert.deepEqual(document['@graph'].filter(({ type }) => type.includes('Vex') && type !== VEX), []);
    const [root] = of('SpdxDocument');
    assert.equal((root?.element as string[]).length, 1 + 4);
    assert.deepEqual(root?.profileConformance, ['core', 'security']);
  });

  it('fails when the scan did not read a package of the SBOM, and when the SBOM lacks an affected package', () => {
    assert.throws(() => addScan(merged(), report([], ['left']), '2026-12-30T19:15:57Z', 'urn:own/'), /did not scan pkg:npm\/right@1\.0\.0/);
    assert.throws(() => scan(row('absent')), /does not list pkg:npm\/absent@1\.0\.0, which CVE-1 affects/);
  });
});
