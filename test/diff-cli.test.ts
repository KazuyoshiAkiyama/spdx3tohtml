import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { embeddedJson, fixture, repoPath } from './fixture.ts';
import { tempDir } from './support/temp.ts';
import { runCli, type Outcome } from './support/cli.ts';
import { loadAssets } from '../src/assets.ts';

const assets = loadAssets(repoPath('dist'));
const BEFORE = fixture('diff/before.spdx.json');
const AFTER = fixture('diff/after.spdx.json');

let cwd = '';
before(() => {
  cwd = tempDir('spdx3-diff-');
  writeFileSync(join(cwd, 'new.json'), AFTER);
  writeFileSync(join(cwd, 'old "1" <x>.json'), BEFORE);
  writeFileSync(join(cwd, 'bad.json'), 'not json');
  writeFileSync(join(cwd, 'number.json'), BEFORE.replace('"@graph"', '"x": 12345678901234567890, "@graph"'));
});
after(() => rmSync(cwd, { recursive: true, force: true }));

const convert = (argv: string[], stdin: string[] = []): Promise<Outcome> => runCli(argv, assets, { stdin, cwd });

describe('--diff', () => {
  it('embeds the old document with its base name, and shows the input as the document', async () => {
    const { code, out, err } = await convert(['new.json', '--diff', 'old "1" <x>.json', '-o', '-']);
    assert.deepEqual([code, err], [0, '']);
    assert.equal(parseHTML(out).document.querySelector('#diff-base')?.getAttribute('data-name'), 'old "1" <x>.json');
    assert.deepEqual(JSON.parse(await embeddedJson(out, 'base')), JSON.parse(BEFORE));
    assert.deepEqual(JSON.parse(await embeddedJson(out)), JSON.parse(AFTER));
  });

  it('reads the new document from standard input', async () => {
    const { code, out } = await convert(['--diff', 'old "1" <x>.json', '-o', '-'], [AFTER]);
    assert.equal(code, 0);
    assert.deepEqual(JSON.parse(await embeddedJson(out)), JSON.parse(AFTER));
  });

  it('names the old file in its errors and warnings', async () => {
    assert.equal((await convert(['new.json', '--diff', 'missing.json', '-o', '-'])).err, 'missing.json: Cannot read the input\n');
    assert.equal((await convert(['new.json', '--diff', 'bad.json', '-o', '-'])).err, 'bad.json: The input is not JSON, at byte 0. Correct it there, or write the file again if it is not complete\n');
    assert.match((await convert(['new.json', '--diff', 'number.json', '-o', '-'])).err, /^Warning: number\.json: 1 number in the input cannot be stored exactly/);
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
