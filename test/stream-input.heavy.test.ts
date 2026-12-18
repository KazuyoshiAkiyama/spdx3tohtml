import assert from 'node:assert/strict';
import { constants } from 'node:buffer';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { PassThrough } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { run } from '../src/cli/run.ts';
import { SAMPLES } from './corpus.ts';
import { defaultConfigText, embeddedJson, indentedByJsonParse, licenseTexts, noticesJson, repoPath } from './fixture.ts';
import { warningsFromTable, warningsOf } from './support/old-vex-warnings.ts';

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
