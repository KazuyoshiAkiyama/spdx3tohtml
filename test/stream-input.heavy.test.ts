import assert from 'node:assert/strict';
import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { PassThrough } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { loadAssets } from '../src/assets.ts';
import { run } from '../src/cli/run.ts';
import { SAMPLES } from './corpus.ts';
import { embeddedJson, indentedByJsonParse, repoPath } from './fixture.ts';
import { tempDir } from './support/temp.ts';

const assets = { ...loadAssets(repoPath('dist')), css: 'body{color:#111}', js: 'globalThis.EMBEDDED = true;', graph: '', validator: '' };

let cwd = '';
before(() => { cwd = tempDir('spdx3-stream-'); });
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
const VEX = ['vendor', 'distributor'].flatMap((name) => ['--vex', repoPath('fixtures', 'vex', `${name}.openvex.json`)]);
describe('a conversion of each document of fixtures/ with --vex', () => {
  it('writes a page that holds the JSON.parse form of the document and warns only of unmatched products, or refuses a document that the corpus expects to fail', async () => {
    assert.ok(DOCUMENTS.length >= 50, `${DOCUMENTS.length} documents`);
    for (const path of DOCUMENTS) {
      const result = await convert([path, ...VEX, '-o', '-']);
      const label = relative(repoPath('fixtures'), path);
      if (REFUSED.has(path)) {
        assert.deepEqual([result.code, result.out, /^[^\n]+\n$/.test(result.err)], [2, '', true], label);
        continue;
      }
      assert.equal(result.code, 0, label);
      const lone = '\\ud800', input = readFileSync(path, 'utf8'), replaced = input.includes(lone);
      assert.equal(result.err.includes('lone surrogate'), replaced, label);
      assert.match(result.err, /^(Warning: the input contained 1 character of which only one half was written [^\n]+\n)?(Warning: (vendor|distributor)\.openvex\.json: [^\n]+ matches no package\n)*$/, label);
      assert.equal(await embeddedJson(result.out) === indentedByJsonParse(bytesOf(input.replaceAll(lone, '\\ufffd'))), true, `${label}: the document differs from JSON.parse`);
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

describe('a string longer than one JavaScript string can be', () => {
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
    assert.match(err, /^The input is refused: more than 4194304 bytes in a string, at byte 16\. [^\n]+\n$/);
  });
});
