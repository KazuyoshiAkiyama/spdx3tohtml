import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const SAMPLES = [
  {
    name: 'agl-base-files.spdx.json',
    url: 'https://download.automotivelinux.org/AGL/snapshots/master/2026-12-08-b3947/qemux86-64/deploy/spdx/3.0.1/qemux86_64/packages/package-base-files.spdx.json',
    source: 'Automotive Grade Linux (AGL), master snapshot 2026-12-08-b3947, qemux86-64 build',
  },
];

for (const sample of SAMPLES) {
  const res = await fetch(sample.url);
  if (!res.ok) throw new Error(`fetch failed ${res.status} for ${sample.url}`);
  const body = Buffer.from(await res.arrayBuffer());
  const dest = join(root, 'fixtures', 'external', sample.name);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, body);
  const hash = createHash('sha256').update(body).digest('hex');
  console.log(`${sample.name}: ${body.length} bytes, sha256 ${hash}`);
  console.log(`  source: ${sample.source}`);
}
