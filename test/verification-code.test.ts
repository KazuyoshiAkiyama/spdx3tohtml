import assert from 'node:assert/strict';
import { link, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { loadAssets } from '../src/assets.ts';
import { repoPath } from './fixture.ts';
import { tempDir } from './support/temp.ts';
import { runCli } from './support/cli.ts';

// SHA-1 values of three files, and the codes over them as `sha1sum` gives
// them for the sorted values joined without a separator.
const A = 'd6a770ba38583ed4bb4525bd96e50461655d2758';
const B = 'c2b4e1c67a2d28fced849ee1bb76e7391b93f125';
const C = '3ab4e1c67a2d28fced849ee1bb76e7391b93f125';
const CODE_A = 'c79ef6c95079dc0db51179cf846e8ced0c3526bc';
const CODE_AB = 'fb219141f2fc34a48d143ae3f1c189cef8e2066e';
const CODE_ABC = '8af68fa93e2bf9d730db7ca39f7d3e3223f9eafb';
const STALE = '0'.repeat(40);

type Obj = Record<string, unknown>;

function file(id: string, name: string, sha1: string | null, extra: Obj = {}): Obj {
  const hashes: Obj[] = [{ type: 'Hash', algorithm: 'sha256', hashValue: 'ee'.repeat(32) }];
  if (sha1 !== null) hashes.push({ type: 'Hash', algorithm: 'sha1', hashValue: sha1 });
  return { type: 'software_File', spdxId: id, name, verifiedUsing: hashes, ...extra };
}

function pkg(id: string, name: string, code: Obj | null): Obj {
  return { type: 'software_Package', spdxId: id, name, ...(code ? { verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: 'aa'.repeat(32) }, code] } : {}) };
}

function code(value: string, extra: Obj = {}): Obj {
  return { type: 'PackageVerificationCode', algorithm: 'sha1', hashValue: value, ...extra };
}

function contains(id: string, from: string, to: string[]): Obj {
  return { type: 'Relationship', spdxId: id, from, relationshipType: 'contains', to };
}

const GRAPH: Obj[] = [
  { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'doc' },
  pkg('urn:two', 'two', code(STALE)),
  pkg('urn:three', 'three', code(STALE, { packageVerificationCodeExcludedFile: ['./three.spdx'] })),
  pkg('urn:right', 'right', code(CODE_A)),
  pkg('urn:nohash', 'nohash', code(STALE)),
  pkg('urn:empty', 'empty', code(STALE)),
  pkg('urn:other', 'other', { type: 'PackageVerificationCode', algorithm: 'sha256', hashValue: STALE }),
  pkg('urn:plain', 'plain', null),
  file('urn:a', 'a.c', A),
  file('urn:b', './b.c', B.toUpperCase()),
  file('urn:c', 'c.c', C),
  file('urn:spdx', 'three.spdx', 'f'.repeat(40)),
  file('urn:dir', 'src', null, { software_fileKind: 'directory' }),
  file('urn:bare', 'bare.bin', null),
  contains('urn:r1', 'urn:two', ['urn:a', 'urn:b', 'urn:dir']),
  contains('urn:r2', 'urn:three', ['urn:a', 'urn:b']),
  contains('urn:r3', 'urn:three', ['urn:c', 'urn:spdx', 'urn:a']),
  contains('urn:r4', 'urn:right', ['urn:a']),
  contains('urn:r5', 'urn:nohash', ['urn:a', 'urn:bare']),
  contains('urn:r6', 'urn:other', ['urn:a']),
  { type: 'Relationship', spdxId: 'urn:r7', from: 'urn:empty', relationshipType: 'dependsOn', to: ['urn:a'] },
];

describe('spdx3tohtml rehash', () => {
  const assets = { ...loadAssets(repoPath('dist')), css: '', js: '', graph: '', validator: '' };
  const source = `${JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': GRAPH }, null, 2)}\n`;

  async function call(argv: string[], stdin: string[] = [], stdinIsTTY = true): Promise<{ code: number; out: string; err: string; cwd: string }> {
    const cwd = tempDir('spdx3-code-');
    await writeFile(join(cwd, 'in.spdx.json'), source);
    return { ...await runCli(argv, assets, { stdin, cwd, stdinIsTTY }), cwd };
  }

  it('writes the document with the codes computed again to stdout, warns of each skipped package, and exits 0', async () => {
    const result = await call(['rehash', 'in.spdx.json']);
    assert.equal(result.code, 0);
    assert.equal(result.out, source.replace(STALE, CODE_AB).replace(STALE, CODE_ABC));
    assert.deepEqual(result.err.split('\n'), [
      'Warning: skipped nohash: 1 of 2 files have no SHA-1 hash, the first is bare.bin',
      'Warning: skipped empty: the package contains no file to compute the code from',
      'Warning: skipped other: the code uses sha256, and only a sha1 code is computed',
      'Recomputed 3 package verification codes, 2 changed, 3 skipped',
      '',
    ]);
    assert.equal(await readFile(join(result.cwd, 'in.spdx.json'), 'utf8'), source);
  });

  it('writes to the path of -o, reads standard input, and refuses to write over the input', async () => {
    const written = await call(['rehash', 'in.spdx.json', '-o', 'out.json']);
    assert.equal(written.code, 0);
    assert.equal(written.out, '');
    assert.equal(await readFile(join(written.cwd, 'out.json'), 'utf8'), source.replace(STALE, CODE_AB).replace(STALE, CODE_ABC));
    const piped = await call(['rehash', '-o', '-'], [source], false);
    assert.equal(piped.code, 0);
    assert.equal(piped.out, source.replace(STALE, CODE_AB).replace(STALE, CODE_ABC));
    const over = await call(['rehash', 'in.spdx.json', '-o', 'in.spdx.json']);
    assert.equal(over.code, 2);
    assert.match(over.err, /The output path is the input file/);
    assert.equal(await readFile(join(over.cwd, 'in.spdx.json'), 'utf8'), source);
  });

  it('refuses an output path that is a hard link to the input and leaves the input as it was', async () => {
    const cwd = tempDir('spdx3-code-');
    await writeFile(join(cwd, 'in.spdx.json'), source);
    await link(join(cwd, 'in.spdx.json'), join(cwd, 'out.json'));
    const result = await call(['rehash', join(cwd, 'in.spdx.json'), '-o', join(cwd, 'out.json')]);
    assert.deepEqual([result.code, result.err], [2, 'The output path is the input file\n']);
    assert.equal(await readFile(join(cwd, 'in.spdx.json'), 'utf8'), source);
  });

  it('counts the files inside a directory of the package', async () => {
    const graph = [
      pkg('urn:lib', 'lib', code(STALE)),
      file('urn:a', 'a.c', A),
      file('urn:dir', 'src', null, { software_fileKind: 'directory' }),
      file('urn:b', 'src/b.c', B),
      contains('urn:r1', 'urn:lib', ['urn:a', 'urn:dir']),
      contains('urn:r2', 'urn:dir', ['urn:b']),
    ];
    const result = await call(['rehash', '-o', '-'], [JSON.stringify({ '@graph': graph })], false);
    assert.equal(result.err, 'Recomputed 1 package verification code, 1 changed, 0 skipped\n');
    assert.match(result.out, new RegExp(`"hashValue": "${CODE_AB}"`));
  });

  it('counts a file that contains files as one file, and follows no Sbom', async () => {
    const graph = [
      pkg('urn:lib', 'lib', code(STALE)),
      file('urn:jar', 'lib.jar', A),
      file('urn:class', 'Main.class', B),
      { type: 'software_Sbom', spdxId: 'urn:bom', name: 'bom' },
      file('urn:c', 'c.c', C),
      contains('urn:r1', 'urn:lib', ['urn:jar', 'urn:bom']),
      contains('urn:r2', 'urn:jar', ['urn:class']),
      contains('urn:r3', 'urn:bom', ['urn:c']),
    ];
    const result = await call(['rehash', '-o', '-'], [JSON.stringify({ '@graph': graph })], false);
    assert.match(result.out, new RegExp(`"hashValue": "${CODE_A}"`));
  });

  it('leaves out the files of a dataset package inside the package', async () => {
    const graph = [
      pkg('urn:lib', 'lib', code(STALE)),
      { type: 'dataset_DatasetPackage', spdxId: 'urn:data', name: 'data' },
      file('urn:a', 'a.c', A),
      file('urn:b', 'b.csv', B),
      contains('urn:r1', 'urn:lib', ['urn:a', 'urn:data']),
      contains('urn:r2', 'urn:data', ['urn:b']),
    ];
    const result = await call(['rehash', '-o', '-'], [JSON.stringify({ '@graph': graph })], false);
    assert.match(result.out, new RegExp(`"hashValue": "${CODE_A}"`));
  });

  it('computes the code of each package that shares one spdxId', async () => {
    const graph = [pkg('urn:lib', 'lib', code(STALE)), pkg('urn:lib', 'lib', code(STALE)), file('urn:a', 'a.c', A), contains('urn:r1', 'urn:lib', ['urn:a'])];
    const result = await call(['rehash', '-o', '-'], [JSON.stringify({ '@graph': graph })], false);
    assert.equal(result.err, 'Recomputed 2 package verification codes, 2 changed, 0 skipped\n');
  });

  it('skips with a warning a code written as a reference, and reads a file hash written as one', async () => {
    const graph = [
      pkg('urn:lib', 'lib', code(STALE)),
      { type: 'software_Package', spdxId: 'urn:ref', name: 'ref', verifiedUsing: ['_:code'] },
      { ...code(STALE), '@id': '_:code' },
      { type: 'software_File', spdxId: 'urn:a', name: 'a.c', verifiedUsing: [{ '@id': '_:sha1' }] },
      { type: 'Hash', '@id': '_:sha1', algorithm: 'sha1', hashValue: A },
      contains('urn:r1', 'urn:lib', ['urn:a']),
      contains('urn:r2', 'urn:ref', ['urn:a']),
    ];
    const result = await call(['rehash', '-o', '-'], [JSON.stringify({ '@graph': graph })], false);
    assert.equal(result.err, 'Warning: skipped ref: the code is a reference to _:code, and only a code written in the package is computed\nRecomputed 1 package verification code, 1 changed, 1 skipped\n');
    assert.match(result.out, new RegExp(`"hashValue": "${CODE_A}"`));
  });

  it('reads a verifiedUsing that holds one code or one reference without an array', async () => {
    const graph = [
      { type: 'software_Package', spdxId: 'urn:lib', name: 'lib', verifiedUsing: code(STALE) },
      { type: 'software_Package', spdxId: 'urn:ref', name: 'ref', verifiedUsing: { '@id': '_:code' } },
      { ...code(STALE), '@id': '_:code' },
      file('urn:a', 'a.c', A),
      contains('urn:r1', 'urn:lib', ['urn:a']),
      contains('urn:r2', 'urn:ref', ['urn:a']),
    ];
    const result = await call(['rehash', '-o', '-'], [JSON.stringify({ '@graph': graph })], false);
    assert.equal(result.err, 'Warning: skipped ref: the code is a reference to _:code, and only a code written in the package is computed\nRecomputed 1 package verification code, 1 changed, 1 skipped\n');
    assert.deepEqual(JSON.parse(result.out)['@graph'][0].verifiedUsing, code(CODE_A));
  });

  // The hash value of each code in the output, and the messages before the last line.
  async function codes(graph: Obj[]): Promise<{ values: unknown[]; skipped: string[] }> {
    const result = await call(['rehash', '-o', '-'], [JSON.stringify({ '@graph': graph })], false);
    assert.equal(result.code, 0, result.err);
    const methods = (JSON.parse(result.out)['@graph'] as Obj[]).flatMap(({ verifiedUsing }) => verifiedUsing as Obj[] ?? []);
    return { values: methods.filter((method) => method?.['type'] === 'PackageVerificationCode').map(({ hashValue }) => hashValue), skipped: result.err.split('\n').slice(0, -2) };
  }
  const directory = (id: string): Obj => file(id, id, null, { software_fileKind: 'directory' });

  it('counts each file once: in directories that contain each other, named twice, and in several packages', async () => {
    const graph = [
      pkg('urn:p', 'p', code(STALE)), pkg('urn:q', 'q', code(STALE)), directory('urn:d'), directory('urn:e'),
      file('urn:a', 'a.c', A), file('urn:b', 'b.c', B), file('urn:c', 'c.c', C),
      contains('urn:r1', 'urn:p', ['urn:d', 'urn:a', 'urn:a', 'urn:gone']),
      contains('urn:r2', 'urn:d', ['urn:e', 'urn:a']),
      { ...contains('urn:r3', '', ['urn:d', 'urn:b']), type: 'LifecycleScopedRelationship', from: ['urn:gone', { spdxId: 'urn:e' }] },
      contains('urn:r4', 'urn:q', ['urn:a']),
      pkg('urn:s', 's', code(STALE)), contains('urn:r7', 'urn:s', ['urn:e', 'urn:c']),
      { ...contains('urn:r5', 'urn:q', ['urn:c']), relationshipType: 'dependsOn' },
      { ...contains('urn:r6', 'urn:q', ['urn:c']), type: 'Annotation' },
    ];
    assert.deepEqual(await codes(graph), { values: [CODE_AB, CODE_A, CODE_ABC], skipped: [] });
  });

  it('takes the first SHA-1 of 40 hexadecimal digits from a Hash, also through a reference', async () => {
    const hash = (hashValue: unknown, extra: Obj = {}): Obj => ({ type: 'Hash', algorithm: 'sha1', hashValue, ...extra });
    const holding = (...verifiedUsing: unknown[]): Obj[] => [pkg('urn:p', 'p', code(STALE)), { type: 'software_File', spdxId: 'urn:a', name: 'a.c', verifiedUsing }, contains('urn:r', 'urn:p', ['urn:a'])];
    const others = [null, 3, 'urn:gone', [hash(B)], hash(A.slice(1)), hash(`${A}0`), hash(`${'g'.repeat(40)}`), hash(5), hash(B, { type: 'x_Hash' }), hash(B, { algorithm: 'sha256' })];
    assert.deepEqual(await codes(holding(...others, hash(A), hash(B))), { values: [CODE_A], skipped: [] });
    assert.deepEqual(await codes([...holding('_:h', hash(B)), hash(A, { '@id': '_:h' })]), { values: [CODE_A], skipped: [] });
    assert.deepEqual(await codes([...holding('urn:h', hash(B)), hash(A, { spdxId: 'urn:h' })]), { values: [CODE_A], skipped: [] });
    assert.deepEqual(await codes([pkg('urn:p', 'p', code(STALE)), { type: 'software_File', spdxId: 'urn:a', verifiedUsing: [hash(A)] }, contains('urn:r', 'urn:p', ['urn:a'])]), { values: [CODE_A], skipped: [] }, 'a file without a name');
    assert.deepEqual(await codes(holding(...others)), { values: [STALE], skipped: ['Warning: skipped p: 1 of 1 files have no SHA-1 hash, the first is a.c'] });
    assert.deepEqual((await codes([pkg('urn:p', 'p', code(STALE)), file('urn:a', '', null), contains('urn:r', 'urn:p', ['urn:a'])])).skipped, ['Warning: skipped p: 1 of 1 files have no SHA-1 hash, the first is urn:a']);
  });

  it('computes each code of a package from the files that it does not exclude, and names the first file without a hash in document order', async () => {
    const excluding = (...names: unknown[]): Obj => code(STALE, { packageVerificationCodeExcludedFile: names });
    const graph = [
      { type: 'software_Package', spdxId: 'urn:p', name: '', verifiedUsing: [excluding('b.c', 'x', './y', 3), code(STALE, { algorithm: 'md5' }), excluding('./y', 'x'), code(STALE), excluding('./a.c', 'b.c', 'x', 'y')] },
      file('urn:y', 'y', null), file('urn:x', './x', null), file('urn:a', 'a.c', A), file('urn:b', './b.c', B),
      contains('urn:r1', 'urn:p', ['urn:x', 'urn:a']),
      contains('urn:r2', 'urn:p', ['urn:y', 'urn:b']),
    ];
    assert.deepEqual(await codes(graph), {
      values: [CODE_A, STALE, CODE_AB, STALE, STALE],
      skipped: [
        'Warning: skipped urn:p: the code uses md5, and only a sha1 code is computed',
        'Warning: skipped urn:p: 2 of 4 files have no SHA-1 hash, the first is ./x',
        'Warning: skipped urn:p: the package contains no file to compute the code from',
      ],
    });
  });

  it('means the first element where several have one id, and names a code that two packages refer to for each of them', async () => {
    const shared = { ...code(STALE), '@id': '_:code' };
    const graph = [
      file('urn:a', 'a.c', A), file('urn:a', 'other.c', B), pkg('urn:p', 'p', code(STALE)), contains('urn:r', 'urn:p', ['urn:a']), pkg('urn:p', 'again', code(STALE)),
      { type: 'software_Package', name: 'no id', verifiedUsing: [code(STALE), '_:gone', '_:code', [code(STALE)]] },
      { type: 'software_Package', spdxId: 'urn:q', verifiedUsing: [{ '@id': '_:code' }] },
      shared,
    ];
    const reference = 'the code is a reference to _:code, and only a code written in the package is computed';
    assert.deepEqual(await codes(graph), {
      values: [CODE_A, CODE_A, STALE],
      skipped: ['Warning: skipped no id: the package contains no file to compute the code from', `Warning: skipped no id: ${reference}`, `Warning: skipped urn:q: ${reference}`],
    });
  });

  it('writes numbers and keys as JSON.stringify does, also beside a code that changes', async () => {
    const text = (value: string): string => `{"z":1.0,"@graph":[{"b":1e2,"type":"software_Package","verifiedUsing":[{"n":-0,"7":0.10,"type":"PackageVerificationCode","hashValue":"${value}","algorithm":"sha1","m":[1e400,12345678901234567890,"\\u00e9"]}],"spdxId":"urn:p","1":[]},${JSON.stringify(file('urn:a', 'a.c', A))},${JSON.stringify(contains('urn:r', 'urn:p', ['urn:a']))}],"y":{}}`;
    const result = await call(['rehash', '-o', '-'], [text(STALE)], false);
    assert.equal(result.out, `${JSON.stringify(JSON.parse(text(CODE_A)), null, 2)}\n`);
  });

  it('reports a missing input, a wrong option, and its own help as the command without a subcommand does', async () => {
    assert.equal((await call(['rehash', 'missing.json'])).code, 2);
    const option = await call(['rehash', '--lang', 'ja', 'in.spdx.json']);
    assert.equal(option.code, 2);
    assert.match(option.err, /Unknown option/);
    const help = await call(['rehash', '--help']);
    assert.equal(help.code, 0);
    assert.match(help.out, /^Usage: spdx3tohtml rehash /);
    const tty = await call(['rehash']);
    assert.equal(tty.code, 2);
    assert.match(tty.err, /^Usage: spdx3tohtml rehash /);
    assert.match((await call(['--help'])).out, /rehash/);
  });

  it('exits 2 on a root that is not an object, an @graph that is not an array, and an @graph item that is not an object', async () => {
    const results = await Promise.all(['[]', '{"@graph":{}}', '{"@graph":[1]}'].map((text) => call(['rehash', '-o', '-'], [text], false)));
    assert.deepEqual(results.map(({ code, out, err }) => [code, out, err]), [
      [2, '', 'The root must be an object\n'],
      [2, '', '@graph must be an array\n'],
      [2, '', 'Each item of @graph must be an object, and item 1 is not\n'],
    ]);
  });

  it('leaves the conversion as it was: an input file still gives the page', async () => {
    const result = await call(['in.spdx.json', '-o', '-']);
    assert.equal(result.code, 0);
    assert.match(result.out, /^<!doctype html>/i);
  });
});
