import assert from 'node:assert/strict';
import { constants } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createReadStream, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';
import { runInNewContext } from 'node:vm';
import { loadAssets } from '../src/assets.ts';
import { run } from '../src/cli/run.ts';
import type { ChunkSource } from '../src/convert/input.ts';
import type { Chunks } from '../src/index.ts';
import { repoPath } from './fixture.ts';
import { tempDir } from './support/temp.ts';

const listeners = (): number[] => ['SIGINT', 'SIGTERM', 'exit', 'uncaughtException', 'unhandledRejection'].map((event) => process.listenerCount(event));
const before = listeners();
const api: typeof import('../src/index.ts') = await import(repoPath('dist/index.js'));
const imported = listeners();
const { convert, InputError } = api;

const assets = loadAssets(repoPath('dist'));
const folder = tempDir('api');
const file = (name: string, bytes: string | Buffer): string => {
  writeFileSync(join(folder, name), bytes);
  return name;
};
const SBOM = readFileSync(repoPath('fixtures/vex/sbom.spdx.json'));
const AFTER = readFileSync(repoPath('fixtures/diff/after.spdx.json'));
const BEFORE = readFileSync(repoPath('fixtures/diff/before.spdx.json'));
const VENDOR = readFileSync(repoPath('fixtures/vex/vendor.openvex.json'), 'utf8');
const DISTRIBUTOR = readFileSync(repoPath('fixtures/vex/distributor.openvex.json'), 'utf8');
const CONFIG = readFileSync(repoPath('docs/config-reference.yaml'), 'utf8');
const ICON = readFileSync(repoPath('examples/s-bomb-icon.png'));
const INEXACT = Buffer.from(SBOM.toString('utf8').replace('{', '{"n":12345678901234567890,'));
file('vendor.openvex.json', VENDOR);
file('distributor.openvex.json', DISTRIBUTOR);
file('columns.yaml', CONFIG);
file('icon.png', ICON);
file('icon.gif', ICON);
file('before.spdx.json', BEFORE);
file('broken.json', '{"@graph":[');
const BAD_YAML = 'columns: [\n';
file('bad.yaml', BAD_YAML);

async function command(argv: string[], input: Buffer): Promise<{ code: number; out: string; err: string }> {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const out: Buffer[] = [];
  const err: Buffer[] = [];
  stdout.on('data', (chunk: Buffer) => out.push(chunk));
  stderr.on('data', (chunk: Buffer) => err.push(chunk));
  const code = await run(['-o', '-', ...argv], { stdin: [input], stdout, stderr, cwd: folder, stdinIsTTY: false }, assets);
  return { code, out: Buffer.concat(out).toString('utf8'), err: Buffer.concat(err).toString('utf8') };
}

async function page(input: Buffer | Chunks, options: Parameters<typeof convert>[2]): Promise<{ html: string; warnings: string[] }> {
  const pieces: string[] = [];
  const { warnings } = await convert(Buffer.isBuffer(input) ? [input] : input, (piece) => { pieces.push(piece); }, options);
  return { html: pieces.join(''), warnings };
}

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
void (true satisfies Same<Chunks, ChunkSource>);

async function refusal(input: Buffer, options: Parameters<typeof convert>[2]): Promise<string> {
  const error: unknown = await convert([input], () => {}, options).then(() => null, (thrown: unknown) => thrown);
  assert.ok(error instanceof InputError, `convert refused with ${String(error)}`);
  assert.equal(error.name, 'InputError');
  return `${error.message}\n`;
}

const warningLines = (warnings: readonly string[]): string => warnings.map((line) => `Warning: ${line}\n`).join('');

describe('convert', () => {
  const pages: [name: string, input: Buffer, argv: string[], options: Parameters<typeof convert>[2]][] = [
    ['the defaults', SBOM, [], {}],
    ['a title, a language, a theme, an icon, no edit, the table only', SBOM, ['-t', 'T <&>', '--lang', 'ja', '--theme', 'dracula', '--icon', 'icon.png', '--edit', 'off', '--view', 'table'], { title: 'T <&>', lang: 'ja', theme: 'dracula', icon: { name: 'icon.png', bytes: ICON }, edit: false, view: 'table' }],
    ['the graph only', SBOM, ['--view', 'graph'], { view: 'graph' }],
    ['a column configuration', SBOM, ['--config', 'columns.yaml'], { config: CONFIG }],
    ['two OpenVEX files', SBOM, ['--vex', 'vendor.openvex.json', '--vex', 'distributor.openvex.json'], { vex: [{ name: 'vendor.openvex.json', text: VENDOR }, { name: 'distributor.openvex.json', text: DISTRIBUTOR }] }],
    ['an older document', AFTER, ['--diff', 'before.spdx.json'], { diff: { name: 'before.spdx.json', input: [BEFORE] } }],
    ['no license texts', SBOM, ['--license-texts', 'off'], { licenseTexts: false }],
    ['an inexact number in the input and in the older document', INEXACT, ['--diff', file('inexact.json', INEXACT)], { diff: { name: 'inexact.json', input: [INEXACT] } }],
  ];
  for (const [name, input, argv, options] of pages) {
    it(`writes the page of the command, and returns its warning lines: ${name}`, async () => {
      const cli = await command(argv, input);
      assert.equal(cli.code, 0, cli.err);
      const { html, warnings } = await page(input, options);
      assert.ok(html === cli.out, `the page of convert differs from the page of the command (${html.length} and ${cli.out.length} characters)`);
      assert.equal(warningLines(warnings), cli.err);
    });
  }

  const refused: [name: string, input: Buffer, argv: string[], options: Parameters<typeof convert>[2], code: number][] = [
    ['an unknown theme', SBOM, ['--theme', 'nope'], { theme: 'nope' }, 1],
    ['a language that is not ja or en', SBOM, ['--lang', 'fr'], { lang: 'fr' as 'en' }, 1],
    ['a view that is not both, table or graph', SBOM, ['--view', 'all'], { view: 'all' as 'both' }, 1],
    ['an icon that is not png, svg, jpg or ico', SBOM, ['--icon', 'icon.gif'], { icon: { name: 'icon.gif', bytes: ICON } }, 1],
    ['a configuration that is not YAML', SBOM, ['--config', 'bad.yaml'], { config: BAD_YAML }, 2],
    ['OpenVEX with the graph only', SBOM, ['--vex', 'vendor.openvex.json', '--view', 'graph'], { vex: [{ name: 'vendor.openvex.json', text: VENDOR }], view: 'graph' }, 2],
    ['a file that is not OpenVEX', SBOM, ['--vex', 'bad.yaml'], { vex: [{ name: 'bad.yaml', text: BAD_YAML }] }, 2],
    ['an older document with the graph only', SBOM, ['--diff', 'before.spdx.json', '--view', 'graph'], { diff: { name: 'before.spdx.json', input: [BEFORE] }, view: 'graph' }, 2],
    ['an older document that is not JSON', SBOM, ['--diff', 'broken.json'], { diff: { name: 'broken.json', input: ['{"@graph":['] } }, 2],
    ['an input that is not JSON', Buffer.from('{"@graph":['), [], {}, 2],
    ['the first error of the command when two options are wrong', SBOM, ['--icon', 'icon.gif', '--config', 'bad.yaml'], { icon: { name: 'icon.gif', bytes: ICON }, config: BAD_YAML }, 1],
  ];
  for (const [name, input, argv, options, code] of refused) {
    it(`refuses with the message of the command: ${name}`, async () => {
      const cli = await command(argv, input);
      assert.equal(cli.code, code);
      assert.equal(await refusal(input, options), cli.err);
    });
  }

  const wrong: [name: string, input: unknown, write: unknown, options: unknown, message: string][] = [
    ['an input that is not iterable', 5, () => {}, {}, 'Invalid input. Use an iterable or an async iterable of Uint8Array or string pieces.'],
    ['a write that is not a function', [SBOM], 'out.html', {}, 'Invalid write. Use a function.'],
    ['no write', [SBOM], undefined, {}, 'Invalid write. Use a function.'],
    ['options that are null', [SBOM], () => {}, null, 'Invalid options. Use an object.'],
    ['options that are a string', [SBOM], () => {}, 'table', 'Invalid options. Use an object.'],
    ['a title that is not a string', [SBOM], () => {}, { title: 5 }, 'Invalid title. Use a string.'],
    ['a language that is null', [SBOM], () => {}, { lang: null }, 'Invalid language. Use ja or en.'],
    ['a theme that is not a string', [SBOM], () => {}, { theme: 123 }, 'Unknown theme: 123. Use one of: '],
    ['a theme that names a property of every object', [SBOM], () => {}, { theme: 'constructor' }, 'Unknown theme: constructor. Use one of: '],
    ['an edit that is not a boolean', [SBOM], () => {}, { edit: 'no' }, 'Invalid edit. Use true or false.'],
    ['an edit that the options inherit', [SBOM], () => {}, Object.create({ edit: 'no' }), 'Invalid edit. Use true or false.'],
    ['a view that is null', [SBOM], () => {}, { view: null }, 'Invalid view. Use both, table or graph.'],
    ['an icon without bytes', [SBOM], () => {}, { icon: { name: 'a.png' } }, 'Invalid icon. Use { name: string, bytes: Uint8Array }.'],
    ['an icon whose bytes are a string', [SBOM], () => {}, { icon: { name: 'a.png', bytes: 'abc' } }, 'Invalid icon. Use { name: string, bytes: Uint8Array }.'],
    ['a config that is not a string', [SBOM], () => {}, { config: null }, 'Invalid config. Use a string.'],
    ['a vex that is not an array', [SBOM], () => {}, { vex: 'vendor.openvex.json' }, 'Invalid vex. Use an array of { name: string, text: string }.'],
    ['a vex file without text', [SBOM], () => {}, { vex: [{ name: 'a' }] }, 'Invalid vex. Use an array of { name: string, text: string }.'],
    ['a diff without input', [SBOM], () => {}, { diff: { name: 'before.spdx.json' } }, 'Invalid diff. Use { name: string, input: Chunks }.'],
    ['a diff whose input is not iterable', [SBOM], () => {}, { diff: { name: 'before.spdx.json', input: 5 } }, 'Invalid diff. Use { name: string, input: Chunks }.'],
    ['a licenseTexts that is not a boolean', [SBOM], () => {}, { licenseTexts: 0 }, 'Invalid licenseTexts. Use true or false.'],
  ];
  for (const [name, input, write, options, message] of wrong) {
    it(`refuses before it writes: ${name}`, async () => {
      let calls = 0;
      const counted = typeof write === 'function' ? (...pieces: unknown[]) => { calls += 1; return write(...pieces) as unknown; } : write;
      const error: unknown = await (convert as (...values: unknown[]) => Promise<unknown>)(input, counted, options).then(() => null, (thrown: unknown) => thrown);
      assert.ok(error instanceof InputError, `convert refused with ${String(error)}`);
      assert.ok(error.message.startsWith(message), error.message);
      assert.equal(calls, 0);
    });
  }

  it('takes the bytes of an icon from another realm', async () => {
    const foreign: Uint8Array = runInNewContext('new Uint8Array(bytes)', { bytes: [...ICON] });
    const pieces: string[] = [];
    await convert([SBOM], (piece) => void pieces.push(piece), { icon: { name: 'icon.png', bytes: foreign } });
    const own: string[] = [];
    await convert([SBOM], (piece) => void own.push(piece), { icon: { name: 'icon.png', bytes: ICON } });
    assert.ok(pieces.join('') === own.join(''));
  });

  it('waits for each write, and passes the pieces in order', async () => {
    let active = 0;
    const pieces: string[] = [];
    await convert([SBOM], async (piece) => {
      active += 1;
      assert.equal(active, 1, 'write was called before the last write finished');
      await new Promise((resolve) => setTimeout(resolve, 1));
      pieces.push(piece);
      active -= 1;
    });
    assert.ok(pieces.length > 2);
    assert.ok(pieces.join('') === (await page(SBOM, {})).html);
  });

  it('rejects with the error that write throws', async () => {
    const failure = new Error('the disk is full');
    await assert.rejects(convert([SBOM], () => Promise.reject(failure)), (error) => error === failure);
  });

  const own: [name: string, failure: Error, call: (failure: Error) => Promise<unknown>][] = [
    ['a RangeError that write throws on its second call', new RangeError('the buffer is full'), (failure) => {
      let calls = 0;
      return convert([SBOM], () => {
        calls += 1;
        if (calls === 2) throw failure;
      });
    }],
    ['an error that write rejects with midway', new Error('the client left'), (failure) => {
      let calls = 0;
      return convert([SBOM], async () => {
        calls += 1;
        if (calls === 3) throw failure;
      });
    }],
    ['an error that the input throws after its first piece', new Error('the upstream reset'), (failure) => convert((async function* () {
      yield SBOM.subarray(0, 100);
      throw failure;
    })(), () => {})],
    ['an error that the input of diff throws', new Error('the older document is gone'), (failure) => convert([AFTER], () => {}, { diff: { name: 'before.spdx.json', input: (async function* () {
      yield BEFORE.subarray(0, 100);
      throw failure;
    })() } })],
  ];
  for (const [name, failure, call] of own) {
    it(`rejects with the same object: ${name}`, async () => {
      const error = await call(failure).then(() => null, (thrown: unknown) => thrown);
      assert.strictEqual(error, failure);
    });
  }

  it('refuses a root that one string cannot hold', async (t) => {
    const stringify = JSON.stringify;
    t.mock.method(JSON, 'stringify', (value: unknown, replacer?: (this: unknown, key: string, value: unknown) => unknown, space?: number) => {
      const text = stringify(value, replacer, space);
      if (text.includes('large root')) throw new RangeError('Invalid string length');
      return text;
    });
    assert.equal(await refusal(Buffer.from('{"x":"large root","@graph":[{"a":1}]}'), {}), `The root without @graph is too large to write as one string. A string holds at most ${constants.MAX_STRING_LENGTH} characters\n`);
  });

  it('reads a Node.js Readable, a web ReadableStream and pieces of one byte as it reads one buffer', async () => {
    const { html } = await page(SBOM, {});
    const inputs: [name: string, input: Chunks][] = [
      ['Readable', createReadStream(repoPath('fixtures/vex/sbom.spdx.json'), { highWaterMark: 64 })],
      ['ReadableStream', new Blob([SBOM]).stream()],
      ['pieces of one byte', [...SBOM].map((byte) => Uint8Array.of(byte))],
    ];
    for (const [name, input] of inputs) assert.ok((await page(input, {})).html === html, name);
  });

  it('writes two pages at once as it writes each alone', async () => {
    const alone = [(await page(SBOM, {})).html, (await page(AFTER, { diff: { name: 'before.spdx.json', input: [BEFORE] }, theme: 'nord' })).html];
    const together = await Promise.all([page(SBOM, {}), page(AFTER, { diff: { name: 'before.spdx.json', input: [BEFORE] }, theme: 'nord' })]);
    assert.ok(together.every(({ html }, at) => html === alone[at]));
  });

  it('writes a control character of an OpenVEX name as an escape in its warning line', async () => {
    const unmatched = JSON.stringify({ '@context': 'https://openvex.dev/ns/v0.2.0', '@id': 'https://example.org/vex', author: 'a', timestamp: '2026-01-01T00:00:00Z', version: 1, statements: [{ vulnerability: { name: 'CVE-2026-0001' }, products: [{ '@id': 'pkg:npm/missing@1' }], status: 'under_investigation' }] });
    const { warnings } = await page(SBOM, { vex: [{ name: 'a\n\u001b[31mb.json', text: unmatched }] });
    assert.deepEqual(warnings, ['a\\u000a\\u001b[31mb.json: pkg:npm/missing@1 matches no package']);
  });

  it('returns the warning lines and prints nothing', async (t) => {
    const write = t.mock.method(process.stderr, 'write');
    const { warnings } = await page(INEXACT, {});
    assert.equal(warnings.length, 1);
    assert.equal(write.mock.callCount(), 0);
  });

  it('adds no listener to the process when it is imported', () => {
    assert.deepEqual(imported, before);
  });
});

describe('the declaration file', () => {
  it('imports nothing, and types a consumer that imports the package by its name', () => {
    const declarations = readFileSync(repoPath('dist/index.d.ts'), 'utf8');
    assert.doesNotMatch(declarations, /\bfrom\s*['"]|\bimport\s*\(/);
    const consumer = tempDir('api-consumer');
    mkdirSync(join(consumer, 'node_modules'));
    symlinkSync(repoPath(), join(consumer, 'node_modules', 'spdx3tohtml'), 'dir');
    writeFileSync(join(consumer, 'consumer.mts'), [
      "import { convert, InputError, type Chunks, type ConvertOptions, type Converted } from 'spdx3tohtml';",
      "const input: Chunks = ['{}'];",
      "const options: ConvertOptions = { title: 't', lang: 'ja', theme: 'nord', edit: false, view: 'table', icon: { name: 'a.png', bytes: new Uint8Array() }, config: '', vex: [{ name: 'v', text: '' }], diff: { name: 'd', input }, licenseTexts: false };",
      'const done: Promise<Converted> = convert(input, async (piece: string) => { void piece; }, options);',
      'void done.catch((error: unknown) => error instanceof InputError ? error.message : error);',
      "const name: 'InputError' = new InputError('x').name;",
      'void name;',
      "// @ts-expect-error: view takes both, table or graph",
      "void convert(input, () => {}, { view: 'all' });",
      '',
    ].join('\n'));
    execFileSync(process.execPath, [repoPath('node_modules/typescript/bin/tsc'), '--ignoreConfig', 'consumer.mts', '--noEmit', '--strict', '--module', 'nodenext', '--target', 'es2022'], { cwd: consumer, encoding: 'utf8' });
  });
});
