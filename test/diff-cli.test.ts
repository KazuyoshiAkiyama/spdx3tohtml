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
    assert.deepEqual([code, err.split('\n').at(-2)], [2, 'The output path is the file that --diff names']);
    assert.match(readFileSync(join(cwd, 'number.json'), 'utf8'), /^\{/);
  });

  it('is refused, like the input, if elements without a name or relationships refer to each other in a ring', async () => {
    const sbom = (id: string, element: string, more: object = {}): object => ({ type: 'software_Sbom', spdxId: id, element: [element], ...more });
    const related = (id: string, to: string): object => ({ type: 'Relationship', spdxId: id, relationshipType: 'other', from: 'urn:p', to: [to] });
    const written = async (name: string, ...elements: object[]): Promise<Outcome> => {
      writeFileSync(join(cwd, name), JSON.stringify({ '@graph': [{ type: 'software_Package', spdxId: 'urn:p', name: 'p' }, ...elements] }));
      return convert([name, '-o', '-']);
    };
    const refusal = (way: string, advice = ', or give an element of the ring a name'): string => `The input is refused: relationships, or elements without a name, refer to each other in a ring: ${way}. Remove one of these references${advice}\n`;
    const two = refusal('"urn:a" to "urn:b" to "urn:a"');
    assert.deepEqual(await written('ring.json', sbom('urn:a', 'urn:b'), sbom('urn:b', 'urn:a')), { code: 2, out: '', err: two });
    assert.deepEqual(await convert(['new.json', '--diff', 'ring.json', '-o', '-']), { code: 2, out: '', err: `ring.json: ${two}` });
    assert.equal((await written('relationships.json', related('urn:a', 'urn:b'), related('urn:b', 'urn:a'))).err, refusal('"urn:a" to "urn:b" to "urn:a"', ''));
    assert.equal((await written('blank.json', sbom('_:a', '_:b', { name: 'a' }), sbom('_:b', '_:a', { name: 'b' }))).err, refusal('"_:a" to "_:b" to "_:a"', ''));
    assert.equal((await written('empty.json', sbom('urn:a', 'urn:b', { name: '' }), sbom('urn:b', 'urn:a'))).err, two);
    const long = `urn:\u0007${'x'.repeat(300)}`, shown = `"urn:\\u0007${'x'.repeat(195)}..."`;
    assert.equal((await written('ids.json', sbom(long, 'urn:b'), sbom('urn:b', long))).err, refusal(`${shown} to "urn:b" to ${shown}`));
    assert.equal((await written('long.json', ...[0, 1, 2, 3, 4, 5].map((at) => sbom(`urn:${at}`, `urn:${(at + 1) % 6}`)))).err, refusal('"urn:0" to "urn:1" to "urn:2" to "urn:3" to 2 more to "urn:0"'));
    const spdxDocument = (...roots: string[]): object => ({ type: 'SpdxDocument', spdxId: 'urn:doc', rootElement: roots, element: roots });
    const note = (id: string, subject: string): object => ({ type: 'Annotation', spdxId: id, subject, annotationType: 'review', statement: 'checked' });
    assert.equal((await written('roots.json', spdxDocument('urn:a', 'urn:c'), sbom('urn:a', 'urn:b'), note('urn:b', 'urn:a'), sbom('urn:c', 'urn:p'))).err, two);
    assert.equal((await written('package.json', spdxDocument('urn:a'), { ...sbom('urn:a', 'urn:b'), type: ['software_Sbom', 'software_Package'] }, note('urn:b', 'urn:a'))).err, two);
    assert.equal((await written('below.json', spdxDocument('urn:r'), sbom('urn:r', 'urn:a'), sbom('urn:a', 'urn:b'), sbom('urn:b', 'urn:a'))).err, two);
    assert.equal((await written('root.json', spdxDocument('urn:a'), related('urn:a', 'urn:b'), related('urn:b', 'urn:a'))).err, refusal('"urn:a" to "urn:b" to "urn:a"', ''));
    const open: [string, ...object[]][] = [
      ['a name', sbom('urn:a', 'urn:b', { name: 'a' }), sbom('urn:b', 'urn:a')],
      ['an identifier', sbom('urn:a', 'urn:b', { externalIdentifier: [{ type: 'ExternalIdentifier', identifier: 'a' }] }), sbom('urn:b', 'urn:a')],
      ['itself', sbom('urn:a', 'urn:a')],
      ['no way back', sbom('urn:a', 'urn:b'), sbom('urn:c', 'urn:b'), sbom('urn:b', 'urn:p')],
      ['the document', { type: 'SpdxDocument', spdxId: 'urn:doc', rootElement: ['urn:a'], element: ['urn:r'] }, { ...related('urn:r', 'urn:a'), from: 'urn:doc' }, sbom('urn:a', 'urn:p')],
      ['an annotation of the one root', spdxDocument('urn:a'), sbom('urn:a', 'urn:b'), note('urn:b', 'urn:a')],
      ['a relationship of the one root', spdxDocument('urn:a'), sbom('urn:a', 'urn:b'), { ...related('urn:b', 'urn:p'), from: 'urn:a' }],
      ['a document with a blank id', { type: 'SpdxDocument', spdxId: '_:doc', element: ['urn:r'] }, { ...related('urn:r', 'urn:p'), from: '_:doc' }],
    ];
    for (const [name, ...elements] of open) assert.equal((await written('open.json', ...elements)).code, 0, name);
  });

  it('adds nothing to a page that is written without it', async () => {
    const { out } = await convert(['new.json', '-o', '-']);
    assert.equal(parseHTML(out).document.querySelector('#diff-base'), null);
  });
});
