import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';
import { run } from '../src/cli/run.ts';
import { recomputeVerificationCodes, verificationCode } from '../src/cli/verification-code.ts';
import { graphOf, parseDocument, serializeDocument, type SpdxDocument } from '../src/model/document.ts';
import { defaultConfigText, licenseTexts, noticesJson } from './fixture.ts';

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

function documentOf(graph: Obj[]): SpdxDocument {
  return parseDocument(JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': graph }));
}

function codeOf(doc: SpdxDocument, id: string): unknown {
  const methods = graphOf(doc).find((obj) => obj['spdxId'] === id)?.['verifiedUsing'];
  const found = (Array.isArray(methods) ? methods : []).find((method) => typeof method === 'object' && method !== null && !Array.isArray(method) && method['type'] === 'PackageVerificationCode');
  return typeof found === 'object' && found !== null && !Array.isArray(found) ? found['hashValue'] : undefined;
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

describe('package verification code', () => {
  it('is the SHA-1 of the sorted SHA-1 values of the files, joined without a separator', () => {
    assert.equal(verificationCode([A]), CODE_A);
    assert.equal(verificationCode([A, B]), CODE_AB);
    assert.equal(verificationCode([B, A]), CODE_AB);
    assert.equal(verificationCode([A.toUpperCase(), B]), CODE_AB);
    assert.equal(verificationCode([A, B, C]), CODE_ABC);
    assert.equal(verificationCode([]), 'da39a3ee5e6b4b0d3255bfef95601890afd80709');
  });

  it('computes the code of each package from the files that it contains, without the excluded files and the directories', () => {
    const doc = documentOf(GRAPH);
    const before = serializeDocument(doc);
    const result = recomputeVerificationCodes(doc);
    assert.equal(codeOf(result.document, 'urn:two'), CODE_AB);
    assert.equal(codeOf(result.document, 'urn:three'), CODE_ABC);
    assert.equal(codeOf(result.document, 'urn:right'), CODE_A);
    assert.equal(result.recomputed, 3);
    assert.equal(result.changed, 2);
    assert.equal(serializeDocument(doc), before);
    assert.equal(serializeDocument(result.document), before.replace(STALE, CODE_AB).replace(STALE, CODE_ABC));
  });

  it('skips a package with a file that has no SHA-1, with no file, or with a code of another algorithm, and keeps its code', () => {
    const result = recomputeVerificationCodes(documentOf(GRAPH));
    for (const id of ['urn:nohash', 'urn:empty', 'urn:other']) assert.equal(codeOf(result.document, id), STALE, id);
    assert.equal(codeOf(result.document, 'urn:plain'), undefined);
    assert.deepEqual(result.skipped, [
      'nohash: 1 of 2 files have no SHA-1 hash, the first is bare.bin',
      'empty: the package contains no file to compute the code from',
      'other: the code uses sha256, and only a sha1 code is computed',
    ]);
  });

  it('returns the same document when every code is already right', () => {
    const doc = documentOf([pkg('urn:right', 'right', code(CODE_A)), file('urn:a', 'a.c', A), contains('urn:r', 'urn:right', ['urn:a'])]);
    const result = recomputeVerificationCodes(doc);
    assert.equal(result.document, doc);
    assert.deepEqual([result.recomputed, result.changed, result.skipped.length], [1, 0, 0]);
  });
});

describe('spdx3tohtml rehash', () => {
  const assets = { css: '', js: '', notices: noticesJson(), defaultConfig: defaultConfigText(), licenseTexts };
  const source = `${JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': GRAPH }, null, 2)}\n`;

  async function call(argv: string[], stdin: string[] = [], stdinIsTTY = true): Promise<{ code: number; out: string; err: string; cwd: string }> {
    const cwd = await mkdtemp(join(tmpdir(), 'spdx3-code-'));
    await writeFile(join(cwd, 'in.spdx.json'), source);
    let out = '';
    let err = '';
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    stdout.on('data', (chunk: Buffer) => { out += chunk.toString(); });
    stderr.on('data', (chunk: Buffer) => { err += chunk.toString(); });
    const exit = await run(argv, { stdin, stdout, stderr, cwd, stdinIsTTY }, assets);
    return { code: exit, out, err, cwd };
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
    assert.equal(over.code, 1);
    assert.match(over.err, /The output path is the input file/);
    assert.equal(await readFile(join(over.cwd, 'in.spdx.json'), 'utf8'), source);
  });

  it('reports a missing input, a wrong option, and its own help as the command without a subcommand does', async () => {
    assert.equal((await call(['rehash', 'missing.json'])).code, 2);
    const option = await call(['rehash', '--lang', 'ja', 'in.spdx.json']);
    assert.equal(option.code, 1);
    assert.match(option.err, /Unknown option/);
    const help = await call(['rehash', '--help']);
    assert.equal(help.code, 0);
    assert.match(help.out, /^Usage: spdx3tohtml rehash /);
    const tty = await call(['rehash']);
    assert.equal(tty.code, 1);
    assert.match(tty.err, /^Usage: spdx3tohtml rehash /);
    assert.match((await call(['--help'])).out, /rehash/);
  });

  it('exits 2 on a root that is not an object, an @graph that is not an array, and an @graph item that is not an object', async () => {
    const results = await Promise.all(['[]', '{"@graph":{}}', '{"@graph":[1]}'].map((text) => call(['rehash', '-o', '-'], [text], false)));
    assert.deepEqual(results.map(({ code, out, err }) => [code, out, err]), [
      [2, '', 'The root must be an object\n'],
      [2, '', '@graph must be an array\n'],
      [2, '', 'Each element of @graph must be an object\n'],
    ]);
  });

  it('leaves the conversion as it was: an input file still gives the page', async () => {
    const result = await call(['in.spdx.json', '-o', '-']);
    assert.equal(result.code, 0);
    assert.match(result.out, /^<!doctype html>/i);
  });
});
