import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { PassThrough } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { run } from '../src/cli/run.ts';
import { STREAM_FROM, WHOLE_UP_TO } from '../src/cli/stream.ts';
import { SAMPLES, presentOrSkip } from './corpus.ts';
import { defaultConfigText, embeddedJson, indentedByJsonParse, licenseTexts, noticesJson, repoPath } from './fixture.ts';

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
const NOT_CHECKED = 'Warning: the products of --vex are not checked against the packages, because the input is read as a stream and the check needs vulnerabilities that the stream path did not keep\n';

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
        if (current.code === 0 && argv.length === 0) assert.equal(embeddedJson(stream.out) === indentedByJsonParse(readFileSync(path)), true, `${label}: the document differs from JSON.parse`);
        assert.equal(stream.err, current.err, label);
      }
    });
  }

  it('gives the --vex warnings of the usual path for random documents, or one line that says they were not checked', async (t) => {
    let seed = 0;
    const random = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
    const names = ['CVE-2026-1000', 'CVE-2026-1001', 'CVE-2026-1002', 'CVE-2026-1003', 'CVE-2026-1004', 'GHSA-a', 'GHSA-b', 'OSV-c', ''];
    const purls = ['pkg:npm/a@1', 'pkg:npm/b@2', 'pkg:npm/C@3', 'pkg:npm/c@3', 'pkg:pypi/d@4', 'pkg:npm/e', 'pkg:NPM/A@1', 'pkg:npm/zz@9', 'urn:no-purl'];
    const tally = { same: 0, ordered: 0, notChecked: 0 };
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
      const current = await convert([document, '--vex', vex, '-o', '-']);
      const stream = await convert([document, '--vex', vex, '-o', '-'], { streamFrom: EVERYTHING });
      assert.deepEqual([current.code, stream.code], [0, 0], `run ${run}: ${current.err}`);
      assert.equal(stream.out === current.out, true, `run ${run}: the page differs`);
      if (stream.err === NOT_CHECKED) tally.notChecked += 1;
      else {
        assert.equal(stream.err, current.err, `run ${run}: the warnings or their order differ`);
        tally.same += 1;
        if (current.err.split('\n').length > 2) tally.ordered += 1;
      }
    }
    t.diagnostic(JSON.stringify(tally));
    // 70 of these runs hold a kept vulnerability with a CVE identifier of an earlier one that was not kept, the case where the line is right.
    assert.ok(tally.notChecked <= 80, `the line that the products were not checked, in more runs than expected: ${JSON.stringify(tally)}`);
    assert.ok(tally.ordered >= 250, `too few runs compare two or more warnings: ${JSON.stringify(tally)}`);
  });

  const manyCopies = async (vulnerability: Record<string, unknown>, copies: number): Promise<{ current: Result; stream: Result }> => {
    const document = join(cwd, 'many-named.json');
    const vex = join(cwd, 'many-named.openvex.json');
    writeFileSync(document, JSON.stringify({ '@graph': Array.from({ length: copies }, () => vulnerability) }));
    writeFileSync(vex, JSON.stringify({ '@context': 'https://openvex.dev/ns/v0.2.0', '@id': 'https://example.org/vex', author: 'a', timestamp: '2026-01-01T00:00:00Z', version: 1, statements: [{ vulnerability: { name: 'CVE-2026-0001' }, products: [{ '@id': 'pkg:npm/missing@1' }], status: 'under_investigation' }] }));
    const current = await convert([document, '--vex', vex, '-o', '-']);
    assert.deepEqual([current.code, current.err], [0, 'Warning: many-named.openvex.json: pkg:npm/missing@1 matches no package\n']);
    return { current, stream: await convert([document, '--vex', vex, '-o', '-'], { streamFrom: EVERYTHING }) };
  };

  it('says that it did not check the --vex products when the kept vulnerabilities pass 100,000 names and CVE identifiers', async () => {
    const { current, stream } = await manyCopies({ type: 'security_Vulnerability', name: 'CVE-2026-0001' }, 100_001);
    assert.deepEqual([stream.code, stream.err, stream.out === current.out], [0, NOT_CHECKED, true]);
  });

  it('does not count an empty name toward the 100,000 names and CVE identifiers', async () => {
    const { current, stream } = await manyCopies({ type: 'security_Vulnerability', name: '', externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'cve', identifier: 'CVE-2026-0001' }] }, 100_000);
    assert.deepEqual([stream.code, stream.err, stream.out === current.out], [0, current.err, true]);
  });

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
