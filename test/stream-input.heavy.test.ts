import assert from 'node:assert/strict';
import { constants } from 'node:buffer';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { PassThrough } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { run } from '../src/cli/run.ts';
import { purlKey } from '../src/model/vex.ts';
import { SAMPLES } from './corpus.ts';
import { defaultConfigText, embeddedJson, indentedByJsonParse, licenseTexts, noticesJson, repoPath } from './fixture.ts';
import { bySpelling, warningsFromTable, warningsOf } from './support/old-vex-warnings.ts';

const assets = { css: 'body{color:#111}', js: 'globalThis.EMBEDDED = true;', notices: noticesJson(), defaultConfig: defaultConfigText(), licenseTexts };

let cwd = '';
before(() => { cwd = mkdtempSync(join(tmpdir(), 'spdx3-stream-')); });
after(() => rmSync(cwd, { recursive: true, force: true }));

interface Result { code: number; out: string; err: string }

async function convert(argv: string[], stdin: Iterable<Uint8Array> = []): Promise<Result> {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let out = '';
  let err = '';
  stdout.on('data', (chunk: Buffer) => { out += chunk.toString(); });
  stderr.on('data', (chunk: Buffer) => { err += chunk.toString(); });
  const code = await run(argv, { stdin, stdout, stderr, cwd, stdinIsTTY: false }, assets);
  return { code, out, err };
}

const bytesOf = (text: string | Buffer): Buffer => typeof text === 'string' ? Buffer.from(text) : text;

const jsonFiles = (directory: string): string[] => readdirSync(directory, { withFileTypes: true })
  .flatMap((entry) => entry.isDirectory() ? jsonFiles(join(directory, entry.name)) : /\.json(ld)?$/.test(entry.name) ? [join(directory, entry.name)] : []);
const DOCUMENTS = jsonFiles(repoPath('fixtures')).filter((path) => statSync(path).size < 8_000_000 && readFileSync(path, 'utf8').includes('"@graph"')).sort();
const REFUSED = new Set(SAMPLES.filter((sample) => sample.expect.exit === 2).map((sample) => repoPath(sample.file)));
const VEX = [repoPath('fixtures', 'vex', 'vendor.openvex.json'), repoPath('fixtures', 'vex', 'distributor.openvex.json')];
describe('a conversion of each document of fixtures/', () => {
  it('writes a page that holds the JSON.parse form of the document, or refuses a document that the corpus expects to fail', async () => {
    assert.ok(DOCUMENTS.length >= 50, `${DOCUMENTS.length} documents`);
    for (const path of DOCUMENTS) {
      const result = await convert([path, '-o', '-']);
      const label = relative(repoPath('fixtures'), path);
      if (REFUSED.has(path)) {
        assert.deepEqual([result.code, result.out, /^[^\n]+\n$/.test(result.err)], [2, '', true], label);
        continue;
      }
      assert.deepEqual([result.code, result.err], [0, ''], label);
      assert.equal(embeddedJson(result.out) === indentedByJsonParse(readFileSync(path)), true, `${label}: the document differs from JSON.parse`);
    }
  });

  it('gives with --vex the products that the Vulnerabilities table of 0.10.0 left without a package', async () => {
    for (const path of DOCUMENTS.filter((document) => statSync(document).size <= 1_000_000 && !REFUSED.has(document))) {
      const result = await convert([path, ...VEX.flatMap((vex) => ['--vex', vex]), '-o', '-']);
      const label = relative(repoPath('fixtures'), path);
      assert.equal(result.code, 0, label);
      assert.deepEqual(warningsOf(result.err).sort(), warningsFromTable(path, VEX).lines.sort(), label);
    }
  });
});

describe('--vex warnings', () => {
  it('give one warning per unmatched product, in statement order, for random documents', async (t) => {
    let seed = 0;
    const random = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
    const names = ['CVE-2026-1000', 'CVE-2026-1001', 'CVE-2026-1002', 'CVE-2026-1003', 'CVE-2026-1004', 'GHSA-a', 'GHSA-b', 'OSV-c', ''];
    const purls = ['pkg:npm/a@1', 'pkg:npm/b@2', 'pkg:npm/C@3', 'pkg:npm/c@3', 'pkg:pypi/d@4', 'pkg:npm/e', 'pkg:NPM/A@1', 'pkg:npm/zz@9', 'urn:no-purl'];
    const tally = { same: 0, ordered: 0 };
    for (let run = 1; run <= 400; run += 1) {
      seed = run * 7919;
      const graph = Array.from({ length: 2 + Math.floor(random() * 12) }, (_, at) => random() < 0.4
        ? { type: 'software_Package', spdxId: `urn:p${at}`, software_packageUrl: pick(purls) }
        : { type: 'security_Vulnerability', spdxId: `urn:v${at}`, name: pick(names), externalIdentifier: Array.from({ length: Math.floor(random() * 3) }, () => ({ type: 'ExternalIdentifier', externalIdentifierType: 'cve', identifier: pick(names) || 'X-1' })) });
      const statements = Array.from({ length: 1 + Math.floor(random() * 5) }, (_, at) => ({
        vulnerability: { name: `${pick(names) || 'GHSA-a'}`, ...(random() < 0.4 ? { aliases: [pick(names) || 'OSV-c'] } : {}) },
        products: [...new Set([pick(purls), pick(purls)])].map((id) => ({ '@id': id })),
        status: 'under_investigation',
        status_notes: String(at),
      }));
      const document = join(cwd, `random-${run}.json`);
      const vex = join(cwd, `random-${run}.openvex.json`);
      writeFileSync(document, JSON.stringify({ '@graph': graph }));
      writeFileSync(vex, JSON.stringify({ '@context': 'https://openvex.dev/ns/v0.2.0', '@id': 'https://example.org/vex', author: 'a', timestamp: '2026-01-01T00:00:00Z', version: 1, statements }));
      const result = await convert([document, '--vex', vex, '-o', '-']);
      assert.equal(result.code, 0, `run ${run}: ${result.err}`);
      const lines = warningsOf(result.err);
      const packageKeys = new Set(graph.flatMap((obj) => ('software_packageUrl' in obj ? purlKey(obj.software_packageUrl ?? '') ?? [] : [])));
      const expected = [...new Set(statements.flatMap(({ products }) => products
        .filter(({ '@id': id }) => !packageKeys.has(purlKey(id) ?? ''))
        .map(({ '@id': id }) => `Warning: random-${run}.openvex.json: ${id} matches no package`)))];
      assert.deepEqual(lines, expected, `run ${run}: the lines or their order differ from the statements`);
      const old = warningsFromTable(document, [vex]);
      if (old.mayHaveMergedSpellings) assert.deepEqual(bySpelling(lines), bySpelling(old.lines), `run ${run}: the products differ`);
      else {
        assert.deepEqual([...lines].sort(), [...old.lines].sort(), `run ${run}: the lines differ`);
        tally.same += 1;
      }
      if (lines.length >= 2) tally.ordered += 1;
    }
    t.diagnostic(JSON.stringify(tally));
    assert.ok(tally.same >= 200, `too few runs compare the lines exactly: ${JSON.stringify(tally)}`);
    assert.ok(tally.ordered >= 250, `too few runs compare two or more warnings: ${JSON.stringify(tally)}`);
  });

  it('are all written, however many vulnerability names the document holds', async () => {
    const document = join(cwd, 'many-named.json');
    const vex = join(cwd, 'many-named.openvex.json');
    writeFileSync(document, JSON.stringify({ '@graph': Array.from({ length: 100_001 }, () => ({ type: 'security_Vulnerability', name: 'CVE-2026-0001' })) }));
    writeFileSync(vex, JSON.stringify({ '@context': 'https://openvex.dev/ns/v0.2.0', '@id': 'https://example.org/vex', author: 'a', timestamp: '2026-01-01T00:00:00Z', version: 1, statements: [{ vulnerability: { name: 'CVE-2026-0001' }, products: [{ '@id': 'pkg:npm/missing@1' }], status: 'under_investigation' }] }));
    const result = await convert([document, '--vex', vex, '-o', '-']);
    assert.deepEqual([result.code, result.err], [0, 'Warning: many-named.openvex.json: pkg:npm/missing@1 matches no package\n']);
  });
});

describe('an element of @graph that one string cannot hold', () => {
  it('is an error with exit code 2, and no crash', async () => {
    const piece = Buffer.alloc(1 << 20, 'x');
    function* input(): Generator<Uint8Array> {
      yield bytesOf('{"@graph":[{"s":"');
      for (let at = 0; at < 520; at += 1) yield piece;
      yield bytesOf('"}]}');
    }
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    let err = '';
    stderr.on('data', (chunk: Buffer) => { err += chunk.toString(); });
    stdout.resume();
    const code = await run(['-o', '-'], { stdin: input(), stdout, stderr, cwd, stdinIsTTY: false }, assets);
    assert.equal(code, 2);
    assert.match(err, /^An element of @graph is too large to read as one string\. A string holds at most \d+ characters\n$/);
  });
});

describe('the whole read of rehash and of the older document of --diff', () => {
  const refusal = (prefix: string, reader: string): RegExp => new RegExp(`^${prefix}The input is too large for ${reader}\\. It has at least \\d+ bytes, and ${reader} reads at most ${constants.MAX_STRING_LENGTH} bytes, because it holds the whole document as one string\\n$`);

  it('refuses an input that one string cannot hold, from standard input and from a device, and writes nothing', { skip: process.platform === 'win32' && 'no /dev/zero' }, async () => {
    const piece = Buffer.alloc(1 << 20, ' ');
    function* input(): Generator<Uint8Array> {
      for (let at = 0; at <= 512; at += 1) yield piece;
    }
    const rehash = await convert(['rehash'], input());
    assert.deepEqual([rehash.code, rehash.out], [2, '']);
    assert.match(rehash.err, refusal('', 'the rehash command'));
    const output = join(cwd, 'never-diff.html');
    const diff = await convert([repoPath('fixtures', 'diff', 'after.spdx.json'), '--diff', '/dev/zero', '-o', output]);
    assert.equal(diff.code, 2);
    assert.match(diff.err, refusal('zero: ', '--diff'));
    assert.equal(readdirSync(cwd).includes('never-diff.html'), false);
  });
});
