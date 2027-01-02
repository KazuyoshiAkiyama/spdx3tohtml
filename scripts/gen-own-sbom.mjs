import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OWN_SBOM } from './gen-examples.mjs';
import { filesPart } from './own-sbom-files.mjs';
import { addScan } from './own-sbom-scan.mjs';

// Writes the SBOM of spdx3tohtml itself, and its pages, to examples/. It needs npm ci, npm run build, and trivy, cargo-sbom, reuse and bomsmith on the PATH.
const context = process.argv[2];
if (context === undefined) {
  console.error('usage: node scripts/gen-own-sbom.mjs SPDX-CONTEXT.jsonld');
  process.exit(1);
}

const run = (command, args, cwd) => execFileSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] });
const commit = run('git', ['rev-parse', 'HEAD']).trim();
const tracked = run('git', ['ls-files', '-z']).split('\0').filter(Boolean);
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const { version, license } = readJson('package.json');
const lock = readJson('package-lock.json').packages;
const npmPurl = (name, npmVersion) => `pkg:npm/${name.replace('@', '%40')}@${npmVersion}`;
const crates = [...readFileSync('kernel/Cargo.lock', 'utf8').matchAll(/name = "(.+)"\nversion = "(.+)"\nsource/g)];
const locked = new Set([
  ...Object.entries(lock).filter(([path]) => path !== '').map(([path, entry]) => npmPurl(path.replace(/.*node_modules\//, ''), entry.version)),
  ...crates.map(([, name, crate]) => `pkg:cargo/${name}@${crate}`),
]);

const shipped = [...readJson('dist/notices.json').packages, ...readJson('dist/command-notices.json')].map((entry) => ({
  ...entry,
  // The Rust standard library and its data have a name with spaces, and no address in a registry.
  purl: `node_modules/${entry.name}` in lock ? npmPurl(entry.name, entry.version) : entry.name.includes(' ') ? undefined : `pkg:cargo/${entry.name}@${entry.version}`,
}));

const headOf = (part) => ({
  spdxVersion: 'SPDX-2.3', dataLicense: 'CC0-1.0', SPDXID: 'SPDXRef-DOCUMENT', name: `spdx3tohtml ${part}`, documentNamespace: `${namespace}${part}`,
  creationInfo: { created: new Date().toISOString().replace(/\.\d+/, ''), creators: ['Tool: gen-own-sbom.mjs'] },
});
const idOf = (file, name) => readJson(file).packages.find((entry) => entry.name === name).SPDXID;
const refTo = (part, file) => ({
  externalDocumentId: `DocumentRef-${part}`, spdxDocument: readJson(file).documentNamespace, checksum: { algorithm: 'SHA1', checksumValue: createHash('sha1').update(readFileSync(file)).digest('hex') },
});

// SPDX 2.3, as the two tools write it: the product, and what the npm package holds. The tools know neither.
function productPart(npm, rust) {
  const documents = { npm, rust };
  const packageOf = (id, name, versionInfo, licenseDeclared, purl) => ({
    SPDXID: `SPDXRef-${id}`, name, versionInfo, licenseDeclared, downloadLocation: 'NOASSERTION', filesAnalyzed: false,
    ...(purl && { externalRefs: [{ referenceCategory: 'PACKAGE-MANAGER', referenceType: 'purl', referenceLocator: purl }] }),
  });
  const inPart = (part, name) => `DocumentRef-${part}:${idOf(documents[part], name)}`;
  const relate = (relationshipType, relatedSpdxElement) => ({ spdxElementId: 'SPDXRef-product', relationshipType, relatedSpdxElement });
  return {
    ...headOf('product'),
    externalDocumentRefs: Object.entries(documents).map(([part, file]) => refTo(part, file)),
    documentDescribes: ['SPDXRef-product'],
    packages: [
      { ...packageOf('product', 'spdx3tohtml', version, license, npmPurl('spdx3tohtml', version)), primaryPackagePurpose: 'APPLICATION' },
      ...shipped.map((entry, at) => packageOf(`shipped-${at}`, entry.name, entry.version, entry.license.replaceAll('/', ' OR '), entry.purl)),
    ],
    relationships: [
      relate('GENERATED_FROM', inPart('npm', 'spdx3tohtml')),
      relate('CONTAINS', inPart('rust', 'spdx3tohtml-kernel')),
      ...shipped.map((_, at) => relate('CONTAINS', `SPDXRef-shipped-${at}`)),
    ],
  };
}

const namespace = `https://kazuyoshiakiyama.github.io/spdx3tohtml/sbom/${commit}/${Date.now()}/`;
const output = join('examples', OWN_SBOM.file);
const dir = mkdtempSync(join(tmpdir(), 'spdx3-own-'));
let scan;
try {
  // Trivy names the product after the folder.
  for (const name of ['package.json', 'package-lock.json']) cpSync(name, join(dir, 'spdx3tohtml', name));
  const parts = [join(dir, 'npm.spdx.json'), join(dir, 'rust.spdx.json')];
  run('trivy', ['fs', 'spdx3tohtml', '--quiet', '--include-dev-deps', '--format', 'spdx-json', '--output', parts[0]], dir);
  writeFileSync(parts[1], run('cargo-sbom', [], 'kernel'));
  const product = join(dir, 'product.spdx.json');
  writeFileSync(product, JSON.stringify(productPart(...parts)));
  const list = join(dir, 'files.spdx.json');
  const files = tracked.map((path) => ({ path, bytes: readFileSync(path) }));
  const source = { ref: refTo('npm', parts[0]), id: idOf(parts[0], 'spdx3tohtml') };
  writeFileSync(list, JSON.stringify(filesPart(files, JSON.parse(run('reuse', ['lint', '--json'])), source, headOf('files'))));
  const report = join(dir, 'report.json');
  run('bomsmith', ['merge', context, output, report, '--name', `spdx3tohtml ${version}, commit ${commit}`, '--namespace', namespace, product, list, ...parts]);
  for (const file of ['package.json', 'package-lock.json', 'kernel/Cargo.toml', 'kernel/Cargo.lock']) cpSync(file, join(dir, 'locks', file));
  // The crates inside the Rust standard library are in no lock file of the project.
  const inStd = shipped.filter(({ purl }) => purl && !locked.has(purl)).map(({ name, version: crate }) => `[[package]]\nname = "${name}"\nversion = "${crate}"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\n`);
  mkdirSync(join(dir, 'locks/std'));
  writeFileSync(join(dir, 'locks/std/Cargo.lock'), `version = 4\n\n${inStd.join('\n')}`);
  const found = JSON.parse(run('trivy', ['fs', 'locks', '--quiet', '--scanners', 'vuln', '--include-dev-deps', '--format', 'json'], dir));
  const document = readJson(output);
  scan = addScan(document, found, JSON.parse(run('trivy', ['version', '--format', 'json'])).VulnerabilityDB.UpdatedAt, namespace);
  writeFileSync(output, `${JSON.stringify(document, null, 2)}\n`);
  run('bomsmith', ['validate', 'spdx3', context, output, report]);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

const graph = readJson(output)['@graph'];
const listed = new Set(graph.flatMap((element) => element.software_packageUrl ?? []));
const expected = locked.union(new Set([npmPurl('spdx3tohtml', version), ...shipped.flatMap(({ purl }) => purl ?? [])]));
const different = [...expected.symmetricDifference(listed)];
if (different.length > 0) throw new Error(`The SBOM does not list the packages of the lock files and of the notices: ${different.join(', ')}`);
if (!graph.some((element) => element.software_packageUrl === npmPurl('spdx3tohtml', version) && element.software_primaryPurpose === 'application')) throw new Error('The product is not an application');
const fileNames = new Set(graph.filter((element) => element.type === 'software_File').map((element) => element.name));
const otherFiles = [...fileNames.symmetricDifference(new Set(tracked.map((path) => `./${path}`)))];
if (otherFiles.length > 0) throw new Error(`The SBOM does not list the files that git tracks: ${otherFiles.join(', ')}`);
const titles = {
  en: `SBOM of spdx3tohtml, known vulnerabilities on ${scan.day}: ${scan.found}`,
  ja: `spdx3tohtml の SBOM、${scan.day} 時点の既知の脆弱性: ${scan.found} 件`,
};
for (const page of OWN_SBOM.pages) run(process.execPath, ['dist/cli.js', output, '--lang', page.lang, '--title', titles[page.lang], '--icon', 'examples/logo.svg', '-o', join('examples', page.file)]);
console.log(`wrote ${output} with ${listed.size} packages, ${fileNames.size} files and ${scan.found} vulnerabilities, and its pages`);
