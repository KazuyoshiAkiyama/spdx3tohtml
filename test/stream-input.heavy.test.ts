import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { PassThrough } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { run } from '../src/cli/run.ts';
import { STREAM_FROM, WHOLE_UP_TO } from '../src/cli/stream.ts';
import { SAMPLES, presentOrSkip } from './corpus.ts';
import { defaultConfigText, embeddedJson, licenseTexts, noticesJson, repoPath } from './fixture.ts';

const assets = { css: 'body{color:#111}', js: 'globalThis.EMBEDDED = true;', notices: noticesJson(), defaultConfig: defaultConfigText(), licenseTexts };
const EVERYTHING = 0;

let cwd = '';
before(() => { cwd = mkdtempSync(join(tmpdir(), 'spdx3-stream-')); });
after(() => rmSync(cwd, { recursive: true, force: true }));

interface Result { code: number; out: string; err: string }

async function convert(argv: string[], options: { stdin?: Uint8Array[]; streamFrom?: number; wholeUpTo?: number } = {}): Promise<Result> {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let out = '';
  let err = '';
  stdout.on('data', (chunk: Buffer) => { out += chunk.toString(); });
  stderr.on('data', (chunk: Buffer) => { err += chunk.toString(); });
  // An aborted signal makes --serve close its server once it is up, so run() returns.
  const signal = AbortSignal.abort();
  const code = await run(argv, { stdin: options.stdin ?? [], stdout, stderr, cwd, stdinIsTTY: false, signal }, assets, { streamFrom: options.streamFrom ?? STREAM_FROM, wholeUpTo: options.wholeUpTo ?? WHOLE_UP_TO });
  return { code, out, err };
}

const bytesOf = (text: string | Buffer): Buffer => typeof text === 'string' ? Buffer.from(text) : text;
const oracle = (bytes: Buffer): string => `${JSON.stringify(JSON.parse(new TextDecoder().decode(bytes).replace(/^\uFEFF/, '')), null, 2)}\n`;

const jsonFiles = (directory: string): string[] => readdirSync(directory, { withFileTypes: true })
  .flatMap((entry) => entry.isDirectory() ? jsonFiles(join(directory, entry.name)) : /\.json(ld)?$/.test(entry.name) ? [join(directory, entry.name)] : []);
const DOCUMENTS = jsonFiles(repoPath('fixtures')).filter((path) => statSync(path).size < 8_000_000 && !path.includes('openvex')).sort();
const OPTION_SETS: Record<string, string[]> = {
  'the default options': [],
  '--lang ja --license-texts off': ['--lang', 'ja', '--license-texts', 'off'],
  '--edit off --view table --theme nord': ['--edit', 'off', '--view', 'table', '--theme', 'nord'],
  '--config': ['--config', repoPath('docs', 'config-reference.yaml')],
  '--icon': ['--icon', repoPath('docs', 'images', 'themes', 'nord.png'), '--title', 'T <1>'],
  '--vex': ['--vex', repoPath('fixtures', 'vex', 'vendor.openvex.json'), '--vex', repoPath('fixtures', 'vex', 'distributor.openvex.json')],
};

describe('the stream path writes the page of the one-string path', () => {
  it('covers the documents of fixtures/', () => {
    assert.ok(DOCUMENTS.length >= 50, `${DOCUMENTS.length} documents`);
  });

  for (const [name, argv] of Object.entries(OPTION_SETS)) {
    it(`for each document of fixtures/, with ${name}`, async () => {
      for (const path of DOCUMENTS) {
        if (statSync(path).size > 1_000_000 && argv.length > 0) continue;
        const current = await convert([path, ...argv, '-o', '-']);
        const stream = await convert([path, ...argv, '-o', '-'], { streamFrom: EVERYTHING });
        const label = relative(repoPath('fixtures'), path);
        assert.equal(stream.code, current.code, label);
        if (current.code === 0) assert.equal(stream.out === current.out, true, `${label}: the page differs`);
        if (current.code === 0 && argv.length === 0) assert.equal(embeddedJson(stream.out) === oracle(readFileSync(path)), true, `${label}: the document differs from JSON.parse`);
        if (name === '--vex' && current.code === 0) {
          assert.match(stream.err, /the products of --vex are not checked/, label);
          assert.equal(stream.err.replace(/^Warning: the products of --vex.*\n/m, ''), current.err.replace(/^Warning: .*matches no package\n/gm, ''), label);
        } else {
          assert.equal(stream.err, current.err, label);
        }
      }
    });
  }

  it('packs the document into the same gzip bytes as gzipSync does', async (t) => {
    const sample = SAMPLES.find((item) => item.file === 'fixtures/external/syft/ubuntu-24.04-linux-amd64.spdx3.jsonld');
    assert.ok(sample);
    if (!presentOrSkip(sample, t)) return;
    const input = repoPath(sample.file);
    const current = await convert([input, '-o', '-']);
    const stream = await convert([input, '-o', '-'], { streamFrom: EVERYTHING });
    const packed = (html: string): string => /id="spdx-data"[^>]*>([^<]*)</.exec(html)?.[1] ?? '';
    assert.ok(packed(current.out).length > 100_000);
    assert.equal(packed(stream.out), packed(current.out));
    assert.equal(createHash('sha256').update(stream.out).digest('hex'), createHash('sha256').update(current.out).digest('hex'));
  });
});

describe('the stream path refuses what the one-string path refuses', () => {
  it('does not crash on an element that one string cannot hold', async () => {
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
    const code = await run(['-o', '-'], { stdin: input(), stdout, stderr, cwd, stdinIsTTY: false }, assets, { streamFrom: EVERYTHING, wholeUpTo: WHOLE_UP_TO });
    assert.equal(code, 2);
    assert.match(err, /^An element of @graph is too large to read as one string\. A string holds at most \d+ characters\n$/);
  });
});
