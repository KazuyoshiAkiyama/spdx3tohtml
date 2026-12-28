import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const B = 'https://example.org/spdx/yocto-like-sample';
const RELEASE = '_:creationinfo-release';
const ADDED = `${B}/package/aurora-telemetry`;
const REMOVED = `${B}/package/libaurora-xml`;
const FIRMWARE = `${B}/package/aurora-edge-gateway-firmware`;
const MQTT = `${B}/package/libaurora-mqtt`;
const TLS = `${B}/package/libaurora-tls`;

export function olderEdition(document) {
  const graph = structuredClone(document['@graph']);
  const kept = graph
    .filter((item) => item.spdxId !== ADDED && item.from !== ADDED)
    .map((item) => (Array.isArray(item.to) ? { ...item, to: item.to.filter((id) => id !== ADDED) } : item))
    .filter((item) => !Array.isArray(item.to) || item.to.length > 0)
    .map((item) => {
      if (item.spdxId === TLS) return JSON.parse(JSON.stringify(item).replaceAll('1.6.0', '1.5.2'));
      if (item.from === MQTT && item.relationshipType.endsWith('License')) return { ...item, to: [`${B}/license/Apache-2.0`] };
      if (item['@id'] === RELEASE) return { ...item, created: '2026-10-21T09:00:00Z' };
      if (item.from === FIRMWARE && item.relationshipType === 'contains') return { ...item, to: [...item.to, REMOVED] };
      return item;
    });
  kept.push(
    {
      type: 'software_Package', spdxId: REMOVED, creationInfo: RELEASE, name: 'libaurora-xml',
      summary: 'XML parser. Dropped from the firmware in release 3.2.0.',
      software_packageVersion: '0.3.1', software_primaryPurpose: 'library',
      software_packageUrl: 'pkg:generic/lattice-example/libaurora-xml@0.3.1',
    },
    { type: 'Relationship', spdxId: `${B}/relationship/old-xml-license`, creationInfo: RELEASE, from: REMOVED, relationshipType: 'hasDeclaredLicense', to: [`${B}/license/MIT`] },
  );
  return { ...document, '@graph': kept };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = process.argv[2];
  if (!out) {
    console.error('usage: node scripts/gen-yocto-like-sample-old.mjs <output.json>');
    process.exit(2);
  }
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const document = JSON.parse(readFileSync(join(root, 'fixtures', 'yocto-like-sample.spdx.json'), 'utf8'));
  writeFileSync(out, JSON.stringify(olderEdition(document)));
}
