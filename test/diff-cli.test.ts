import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { run } from '../src/cli/run.ts';
import { fixture, licenseTexts, repoPath } from './fixture.ts';

const dist = (name: string): string => readFileSync(repoPath('dist', name), 'utf8');
const assets = { css: dist('app.css'), js: dist('app.js'), notices: dist('notices.json'), defaultConfig: dist('default-columns.yaml'), licenseTexts };
const BEFORE = fixture('diff/before.spdx.json');
const AFTER = fixture('diff/after.spdx.json');

let cwd = '';
before(() => {
  cwd = mkdtempSync(join(tmpdir(), 'spdx3-diff-'));
  writeFileSync(join(cwd, 'new.json'), AFTER);
  writeFileSync(join(cwd, 'old "1" <x>.json'), BEFORE);
  writeFileSync(join(cwd, 'bad.json'), 'not json');
  writeFileSync(join(cwd, 'number.json'), BEFORE.replace('"@graph"', '"x": 12345678901234567890, "@graph"'));
});
after(() => rmSync(cwd, { recursive: true, force: true }));

async function convert(argv: string[], stdin: string[] = []): Promise<{ code: number; out: string; err: string }> {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let out = '';
  let err = '';
  stdout.on('data', (chunk: Buffer) => { out += chunk.toString(); });
  stderr.on('data', (chunk: Buffer) => { err += chunk.toString(); });
  const code = await run(argv, { stdin, stdout, stderr, cwd, stdinIsTTY: false }, assets);
  return { code, out, err };
}

describe('--diff', () => {
  it('embeds the old document with its base name, and shows the input as the document', async () => {
    const { code, out, err } = await convert(['new.json', '--diff', 'old "1" <x>.json', '-o', '-']);
    assert.deepEqual([code, err], [0, '']);
    const { document } = parseHTML(out);
    const old = document.querySelector('#diff-base');
    assert.equal(old?.getAttribute('data-name'), 'old "1" <x>.json');
    assert.deepEqual(JSON.parse(old?.textContent ?? ''), JSON.parse(BEFORE));
    assert.deepEqual(JSON.parse(document.querySelector('#spdx-data')?.textContent ?? ''), JSON.parse(AFTER));
  });

  it('reads the new document from standard input', async () => {
    const { code, out } = await convert(['--diff', 'old "1" <x>.json', '-o', '-'], [AFTER]);
    assert.equal(code, 0);
    assert.deepEqual(JSON.parse(parseHTML(out).document.querySelector('#spdx-data')?.textContent ?? ''), JSON.parse(AFTER));
  });

  it('names the old file in its errors and warnings', async () => {
    assert.equal((await convert(['new.json', '--diff', 'missing.json', '-o', '-'])).err, 'missing.json: Cannot read the input\n');
    assert.equal((await convert(['new.json', '--diff', 'bad.json', '-o', '-'])).err, 'bad.json: The input is not JSON\n');
    assert.match((await convert(['new.json', '--diff', 'number.json', '-o', '-'])).err, /^Warning: number\.json: 1 number in the input cannot be carried exactly/);
  });

  it('does not write over the old file', async () => {
    const { code, err } = await convert(['new.json', '--diff', 'number.json', '-o', 'number.json']);
    assert.deepEqual([code, err.split('\n').at(-2)], [1, 'The output path is the file that --diff names']);
    assert.match(readFileSync(join(cwd, 'number.json'), 'utf8'), /^\{/);
  });

  it('adds nothing to a page that is written without it', async () => {
    const { out } = await convert(['new.json', '-o', '-']);
    assert.equal(parseHTML(out).document.querySelector('#diff-base'), null);
  });
});
