import { writeFileSync } from 'node:fs';

// The number of objects in @graph, relationships included.
const target = Number(process.argv[3] ?? 10000);
const out = process.argv[2];
if (!out || !(target >= 100)) {
  console.error('usage: node scripts/gen-large-fixture.mjs <output.json> [target-elements]');
  process.exit(2);
}

const B = 'https://example.org/spdx/large';
const CI = '_:CreationInfo0';
const filesPerPackage = 20;

const graph = [];
graph.push({
  type: 'CreationInfo', '@id': CI, specVersion: '3.0.1', created: '2026-12-09T00:00:00Z',
  createdBy: [`${B}/agent/generator`], createdUsing: [`${B}/tool/gen-large-fixture`],
});
graph.push({ type: 'Organization', spdxId: `${B}/agent/generator`, creationInfo: CI, name: 'Example Generator Org' });
graph.push({ type: 'Tool', spdxId: `${B}/tool/gen-large-fixture`, creationInfo: CI, name: 'gen-large-fixture 1.0' });
graph.push({
  type: 'simplelicensing_LicenseExpression', spdxId: `${B}/license/Apache-2.0`, creationInfo: CI,
  name: 'Apache-2.0', simplelicensing_licenseExpression: 'Apache-2.0',
});
const sbomId = `${B}/sbom`;
const firstPackage = `${B}/package/pkg-0`;
graph.push({ type: 'software_Sbom', spdxId: sbomId, creationInfo: CI, name: 'Large synthetic SBOM', profileConformance: ['core', 'software'], rootElement: [firstPackage] });
graph.push({ type: 'SpdxDocument', spdxId: `${B}/document`, creationInfo: CI, name: 'Large synthetic document', profileConformance: ['core', 'software'], rootElement: [sbomId] });

let rel = 0;
const full = () => graph.length >= target;
const relationship = (from, relationshipType, to) => {
  if (full()) return;
  rel += 1;
  graph.push({ type: 'Relationship', spdxId: `${B}/relationship/${rel}`, creationInfo: CI, from, relationshipType, to: [to] });
};

for (let p = 0; !full(); p += 1) {
  const pkgId = `${B}/package/pkg-${p}`;
  graph.push({
    type: 'software_Package', spdxId: pkgId, creationInfo: CI, name: `pkg-${p}`,
    software_packageVersion: `1.0.${p % 50}`, software_primaryPurpose: 'library',
    suppliedBy: `${B}/agent/generator`,
    software_packageUrl: `pkg:generic/pkg-${p}@1.0.${p % 50}`,
    software_copyrightText: 'Copyright (c) 2026 Example Generator Org',
    verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: String(p).padStart(64, '0') }],
  });
  for (let f = 0; f < filesPerPackage && !full(); f += 1) {
    const fileId = `${B}/file/pkg-${p}-file-${f}`;
    graph.push({
      type: 'software_File', spdxId: fileId, creationInfo: CI, name: `src/pkg-${p}/file-${f}.c`,
      verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: String(p * 100 + f).padStart(64, '0') }],
    });
    relationship(pkgId, 'contains', fileId);
  }
  relationship(pkgId, 'hasConcludedLicense', `${B}/license/Apache-2.0`);
  if (p > 0) relationship(pkgId, 'dependsOn', `${B}/package/pkg-${p - 1}`);
}

writeFileSync(out, JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': graph }));
console.log(`wrote ${graph.length} elements to ${out}`);
