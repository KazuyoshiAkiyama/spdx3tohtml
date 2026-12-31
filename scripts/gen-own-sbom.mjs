import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { OWN_SBOM } from './gen-examples.mjs';

// Writes the SBOM of spdx3tohtml itself, and its pages, to examples/. It needs npm ci, npm run build, and trivy, cargo-sbom and bomsmith on the PATH.
const context = process.argv[2];
if (context === undefined) {
  console.error('usage: node scripts/gen-own-sbom.mjs SPDX-CONTEXT.jsonld');
  process.exit(1);
}

const run = (command, args, cwd) => execFileSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] });
const commit = run('git', ['rev-parse', 'HEAD']).trim();
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages;
const crates = [...readFileSync('kernel/Cargo.lock', 'utf8').matchAll(/name = "(.+)"\nversion = "(.+)"\nsource/g)];
const locked = new Set([
  ...Object.entries(lock).filter(([path]) => path !== '').map(([path, entry]) => `pkg:npm/${path.replace(/.*node_modules\//, '').replace('@', '%40')}@${entry.version}`),
  ...crates.map(([, name, crate]) => `pkg:cargo/${name}@${crate}`),
]);

const output = join('examples', OWN_SBOM.file);
const dir = mkdtempSync(join(tmpdir(), 'spdx3-own-'));
try {
  // Trivy takes the name of the product from the folder, and the licenses from node_modules. It follows no symbolic links.
  for (const name of ['package.json', 'package-lock.json', 'node_modules']) {
    cpSync(name, join(dir, 'spdx3tohtml', name), { recursive: true, filter: (from) => statSync(from).isDirectory() || basename(from) === 'package.json' || from === name });
  }
  const parts = [join(dir, 'npm.spdx.json'), join(dir, 'rust.spdx.json')];
  run('trivy', ['fs', 'spdx3tohtml', '--quiet', '--include-dev-deps', '--format', 'spdx-json', '--output', parts[0]], dir);
  writeFileSync(parts[1], run('cargo-sbom', [], 'kernel'));
  const report = join(dir, 'report.json');
  run('bomsmith', ['merge', context, output, report, '--name', `spdx3tohtml ${version}, commit ${commit}`, '--namespace', `https://kazuyoshiakiyama.github.io/spdx3tohtml/sbom/${commit}/`, ...parts]);
  run('bomsmith', ['validate', 'spdx3', context, output, report]);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

const listed = new Set(JSON.parse(readFileSync(output, 'utf8'))['@graph'].flatMap((element) => element.software_packageUrl ?? []));
const different = [...locked].filter((purl) => !listed.has(purl)).concat([...listed].filter((purl) => !locked.has(purl)));
if (different.length > 0) throw new Error(`The SBOM and the lock files do not list the same packages: ${different.join(', ')}`);
for (const page of OWN_SBOM.pages) run(process.execPath, ['dist/cli.js', output, '--lang', page.lang, '--title', 'SBOM of spdx3tohtml', '-o', join('examples', page.file)]);
console.log(`wrote ${output} with ${listed.size} packages, and its pages`);
