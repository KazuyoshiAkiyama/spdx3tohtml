// Fetches the samples of fixtures/external that fixtures/corpus/manifest.json lists, each checked against its sha256.
// Usage: node scripts/fetch-samples.mjs [manifest]
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = process.argv[2] ?? join(root, 'fixtures', 'corpus', 'manifest.json');
const ATTEMPTS = 3;
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function download(url) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      if (res.status < 500) throw new Error(`HTTP ${res.status}`);
      throw Object.assign(new Error(`HTTP ${res.status}`), { retry: true });
    } catch (error) {
      if (attempt >= ATTEMPTS || (error.retry !== true && error.message.startsWith('HTTP'))) throw error;
      await sleep(1000 * attempt);
    }
  }
}

const samples = JSON.parse(readFileSync(manifest, 'utf8')).sources
  .flatMap((source) => source.samples)
  .filter((sample) => sample.url && sample.file.startsWith('fixtures/external/'));
const failures = [];
let present = 0;
let fetched = 0;
for (const sample of samples) {
  const path = join(root, sample.file);
  try {
    if (existsSync(path)) {
      const found = sha(readFileSync(path));
      if (found !== sample.sha256) throw new Error(`The local file ${sample.file} has other bytes: sha256 ${found}, the manifest says ${sample.sha256}. Delete it to fetch it again`);
      present += 1;
      continue;
    }
    const body = await download(sample.url).catch((error) => { throw new Error(`could not fetch ${sample.url}: ${error.cause?.code ?? error.cause?.errors?.[0]?.code ?? error.cause?.message ?? error.message}`); });
    const found = sha(body);
    if (found !== sample.sha256) throw new Error(`${sample.url} has other bytes: sha256 ${found}, the manifest says ${sample.sha256}. ${sample.file} is not written`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body);
    fetched += 1;
    console.log(`fetched ${sample.file} (${body.length} bytes)`);
  } catch (error) {
    failures.push(error.message);
    console.error(error.message);
  }
}
console.log(`${samples.length} samples: ${present} already present, ${fetched} fetched, ${failures.length} failed`);
process.exitCode = failures.length > 0 ? 1 : 0;
