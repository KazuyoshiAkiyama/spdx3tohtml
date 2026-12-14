// Writes src/cli/license-texts.json.br, the texts of every license of one release of the SPDX License List.
// Usage: node scripts/gen-license-texts.mjs   (needs git and the network)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';
import { LICENSE_LIST } from '../src/notice/declared.ts';

const dir = mkdtempSync(join(tmpdir(), 'spdx-licenses-'));
try {
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  git('sparse-checkout', 'set', '--no-cone', '/json/details/');
  git('fetch', '-q', '--depth', '1', '--filter=blob:none', `${LICENSE_LIST.repository}.git`, LICENSE_LIST.commit);
  git('checkout', '-q', 'FETCH_HEAD');
  const details = readdirSync(join(dir, 'json', 'details')).sort().map((name) => JSON.parse(readFileSync(join(dir, 'json', 'details', name), 'utf8')));
  const texts = Object.fromEntries(details.map(({ licenseId, licenseText }) => [licenseId, licenseText]));
  const bytes = Buffer.from(JSON.stringify({ version: LICENSE_LIST.version, texts }));
  const packed = brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length } });
  writeFileSync(new URL('../src/cli/license-texts.json.br', import.meta.url), packed);
  console.log(`wrote ${details.length} texts of version ${LICENSE_LIST.version}: ${bytes.length} bytes, compressed to ${packed.length}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
