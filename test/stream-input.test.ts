import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmodSync, createWriteStream, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { PassThrough } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { run } from '../src/cli/run.ts';
import { STREAM_FROM, streamRefusal } from '../src/cli/stream.ts';
import { defaultConfigText, fixture, licenseTexts, noticesJson, repoPath } from './fixture.ts';

const assets = { css: 'body{color:#111}', js: 'globalThis.EMBEDDED = true;', notices: noticesJson(), defaultConfig: defaultConfigText(), licenseTexts };
const EVERYTHING = 0;
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);

let cwd = '';
before(() => { cwd = mkdtempSync(join(tmpdir(), 'spdx3-stream-')); });
after(() => rmSync(cwd, { recursive: true, force: true }));

interface Result { code: number; out: string; err: string }

async function convert(argv: string[], options: { stdin?: Uint8Array[]; streamFrom?: number } = {}): Promise<Result> {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let out = '';
  let err = '';
  stdout.on('data', (chunk: Buffer) => { out += chunk.toString(); });
  stderr.on('data', (chunk: Buffer) => { err += chunk.toString(); });
  const code = await run(argv, { stdin: options.stdin ?? [], stdout, stderr, cwd, stdinIsTTY: false }, assets, options.streamFrom ?? STREAM_FROM);
  return { code, out, err };
}

const bytesOf = (text: string | Buffer): Buffer => typeof text === 'string' ? Buffer.from(text) : text;
const oneByteChunks = (bytes: Buffer): Buffer[] => Array.from(bytes, (byte) => Buffer.from([byte]));
let counter = 0;
const write = (bytes: Buffer): string => {
  counter += 1;
  const path = join(cwd, `input-${counter}.json`);
  writeFileSync(path, bytes);
  return path;
};

async function both(argv: string[], bytes: Buffer, how: 'file' | 'stdin' | 'one-byte chunks'): Promise<{ current: Result; stream: Result }> {
  const input = how === 'file' ? [write(bytes)] : [];
  const stdin = how === 'one-byte chunks' ? oneByteChunks(bytes) : [bytes];
  return {
    current: await convert([...input, ...argv, '-o', '-'], { stdin }),
    stream: await convert([...input, ...argv, '-o', '-'], { stdin, streamFrom: EVERYTHING }),
  };
}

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
        if (name === '--vex' && current.code === 0) {
          assert.match(stream.err, /the products of --vex are not checked/, label);
          assert.equal(stream.err.replace(/^Warning: the products of --vex.*\n/m, ''), current.err.replace(/^Warning: .*matches no package\n/gm, ''), label);
        } else {
          assert.equal(stream.err, current.err, label);
        }
      }
    });
  }

  it('also reads standard input, in one chunk and in chunks of 64 KiB', async () => {
    const bytes = readFileSync(repoPath('fixtures', 'rich-sample.spdx.json'));
    const chunks = Array.from({ length: Math.ceil(bytes.length / 65536) }, (_, at) => bytes.subarray(at * 65536, (at + 1) * 65536));
    const current = await convert(['-o', '-'], { stdin: [bytes] });
    assert.equal(current.code, 0);
    for (const stdin of [[bytes], chunks]) {
      const stream = await convert(['-o', '-'], { stdin, streamFrom: EVERYTHING });
      assert.equal(stream.out === current.out, true);
      assert.equal(stream.err, current.err);
    }
  });

  it('writes a file in place of standard output, and leaves no other file', async () => {
    const input = repoPath('fixtures', 'rich-sample.spdx.json');
    const before = readdirSync(cwd);
    assert.equal((await convert([input, '-o', 'current.html'])).code, 0);
    assert.equal((await convert([input, '-o', 'stream.html'], { streamFrom: EVERYTHING })).code, 0);
    assert.deepEqual(readdirSync(cwd).filter((name) => !before.includes(name)).sort(), ['current.html', 'stream.html']);
    assert.equal(readFileSync(join(cwd, 'stream.html')).equals(readFileSync(join(cwd, 'current.html'))), true);
  });

  it('packs the document into the same gzip bytes as gzipSync does', async () => {
    const input = repoPath('fixtures', 'external', 'syft', 'ubuntu-24.04-linux-amd64.spdx3.jsonld');
    const current = await convert([input, '-o', '-']);
    const stream = await convert([input, '-o', '-'], { streamFrom: EVERYTHING });
    const packed = (html: string): string => /id="spdx-data"[^>]*>([^<]*)</.exec(html)?.[1] ?? '';
    assert.ok(packed(current.out).length > 100_000);
    assert.equal(packed(stream.out), packed(current.out));
    assert.equal(createHash('sha256').update(stream.out).digest('hex'), createHash('sha256').update(current.out).digest('hex'));
  });
});

const DOC = (graph: string, before = '', after = ''): string => `{${before}"@graph":${graph}${after}}`;
const EDGES = {
  'a byte order mark': Buffer.concat([BOM, bytesOf(fixture('minimum-elements.spdx.json'))]),
  'two byte order marks': Buffer.concat([BOM, BOM, bytesOf(fixture('minimum-elements.spdx.json'))]),
  'invalid UTF-8 in a string': Buffer.concat([bytesOf('{"@graph":[{"name":"a'), Buffer.from([0xff, 0xe2, 0x82]), bytesOf('b"}]}')]),
  'an incomplete sequence at a quote': Buffer.concat([bytesOf('{"@graph":[{"name":"a'), Buffer.from([0xe2, 0x82]), bytesOf('"}]}')]),
  'the character U+FFFD': bytesOf(DOC('[{"name":"a\u{fffd}b"}]')),
  'inexact numbers': bytesOf(DOC('[{"a":12345678901234567890,"b":[1e400,0.1],"c":{"d":-9007199254740993}}]', '"n":1e999,', ',"m":123456789012345678901')),
  'an empty @graph': bytesOf(DOC('[]', '"@context":"x",')),
  'an empty @graph with white space': bytesOf(DOC(' [ \n ] ', '"@context":"x",')),
  'root keys after @graph': bytesOf(DOC('[{"a":1}]', '"x":1,', ',"y":{"z":[1,2]},"@context":"c"')),
  'root keys before @graph only': bytesOf(DOC('[{"a":1},{"b":[]}]', '"@context":["a","b"],"y":null,')),
  'a compact document': bytesOf(DOC('[{"a":"{}[]\\"\\\\","b":[{"c":{}}]},{}]')),
  'strings with brackets, quotes, backslashes, and multi-byte characters': bytesOf(DOC('[{"s":"{ } [ ] \\" \\\\ \\\\\\" 日本語 \u{1f600} \\u00e9 \\ud83d\\ude00","}":"]"},{"k":"\\\\"}]')),
  'CRLF and tabs': bytesOf('{\r\n\t"@context" : "c" ,\r\n\t"@graph" : [\r\n\t\t{ "a" : 1 } ,\r\n\t\t{ "b" : [ true , false , null ] }\r\n\t]\r\n}\r\n'),
  'repeated keys and __proto__': bytesOf(DOC('[{"a":1,"b":2,"a":3,"__proto__":{"x":1},"2":"n","1":"m"}]', '"k":1,"k":2,')),
  'a large element': bytesOf(DOC(`[{"name":"${'x'.repeat(300_000)}","list":[${Array.from({ length: 5000 }, (_, at) => `{"i":${at}}`).join(',')}]}]`)),
  'licenses of the SPDX License List': bytesOf(DOC('[{"type":"simplelicensing_LicenseExpression","simplelicensing_licenseExpression":"MIT"},{"type":"simplelicensing_LicenseExpression","simplelicensing_licenseExpression":"Apache-2.0"},{"type":"simplelicensing_LicenseExpression","simplelicensing_licenseExpression":"mit"}]')),
  'an inexact number that a repeated root key replaces': bytesOf('{"x":12345678901234567890,"x":1,"@graph":[]}'),
  'an exact number that a repeated root key replaces with an inexact one': bytesOf('{"x":1,"x":12345678901234567890,"@graph":[]}'),
} satisfies Record<string, Buffer>;

describe('the stream path and the one-string path agree on edge inputs', () => {
  for (const [name, bytes] of Object.entries(EDGES)) {
    for (const how of ['file', 'stdin', 'one-byte chunks'] as const) {
      if (how === 'one-byte chunks' && bytes.length > 100_000) continue;
      it(`${name}, from ${how}`, async () => {
        const { current, stream } = await both([], bytes, how);
        assert.equal(current.code, 0);
        assert.equal(stream.code, 0);
        assert.equal(stream.out === current.out, true);
        assert.equal(stream.err, current.err);
      });
    }
  }

  it('warns about the invalid UTF-8 and the inexact numbers as the one-string path does', async () => {
    const utf8 = await both([], EDGES['invalid UTF-8 in a string'], 'file');
    assert.match(utf8.stream.err, /^Warning: the input held invalid UTF-8, and those bytes were replaced with U\+FFFD\n$/);
    const numbers = await both([], EDGES['inexact numbers'], 'file');
    assert.match(numbers.stream.err, /Warning: \d+ numbers in the input cannot be carried exactly, and the page holds a different value/);
    const clean = await both([], EDGES['the character U+FFFD'], 'file');
    assert.equal(clean.stream.err, '');
  });
});

const ERRORS: Record<string, string> = {
  'an empty input': '',
  'white space only': ' \n',
  'text that is not JSON': 'not json',
  'a truncated document': '{"@graph":[{"a":1},{"b":',
  'a truncated string': '{"@graph":[{"a":"b',
  'a missing closing brace': '{"@graph":[{"a":1}]',
  'garbage after the root': '{"@graph":[]} x',
  'a second root': '{"@graph":[]}{"@graph":[]}',
  'a trailing comma in the graph': '{"@graph":[{},]}',
  'a trailing comma in the root': '{"@graph":[],}',
  'a missing comma': '{"@graph":[{}{}]}',
  'a missing colon': '{"@graph" []}',
  'a key that is not a string': '{1:[]}',
  'a bad escape in an element': '{"@graph":[{"a":"\\q"}]}',
  'a raw newline in a string': '{"@graph":[{"a":"b\nc"}]}',
  'a mismatched bracket': '{"@graph":[{"a":1]}',
  'an array as the root': '[]',
  'a string as the root': '"x"',
  'a number as the root': '5',
  'a root that is not JSON and not an object': '[1,',
  'an empty root': '{}',
  'a root without @graph': '{"a":1}',
  'an object as @graph': '{"@graph":{}}',
  'a number as @graph': '{"@graph":5}',
  'null as @graph': '{"@graph":null}',
  'an element that is a number': '{"@graph":[1]}',
  'an element that is null': '{"@graph":[{},null]}',
  'an element that is an array': '{"@graph":[[]]}',
  'a syntax error after a structure error in the graph': '{"@graph":[1,{"a":1}],"x":}',
  'a syntax error after a non-array @graph': '{"@graph":5,"x":[}',
  'a syntax error in an element after a non-object element': '{"@graph":[1,{"a":}]}',
};

describe('the stream path refuses what the one-string path refuses', () => {
  for (const [name, text] of Object.entries(ERRORS)) {
    for (const how of ['file', 'stdin'] as const) {
      it(`${name}, from ${how}: same message and exit code, and no output file`, async () => {
        const bytes = bytesOf(text);
        const input = how === 'file' ? [write(bytes)] : [];
        const before = readdirSync(cwd).sort();
        const current = await convert([...input, '-o', join(cwd, 'never.html')], { stdin: [bytes] });
        const stream = await convert([...input, '-o', join(cwd, 'never.html')], { stdin: [bytes], streamFrom: EVERYTHING });
        assert.equal(current.code, 2);
        assert.equal(stream.code, 2);
        assert.equal(stream.err, current.err);
        assert.deepEqual(readdirSync(cwd).sort().filter((entry) => !before.includes(entry)), []);
      });
    }
  }

  it('reports the missing file as the one-string path does', async () => {
    const current = await convert(['missing.json', '-o', '-']);
    const stream = await convert(['missing.json', '-o', '-'], { streamFrom: EVERYTHING });
    assert.deepEqual([stream.code, stream.err], [current.code, current.err]);
    assert.equal(current.code, 2);
  });

  it('refuses a key after @graph that JavaScript lists before it, and a second @graph', async () => {
    for (const text of ['{"@graph":[],"5":1}', '{"a":1,"@graph":[],"a":2}', '{"@graph":[],"@graph":[]}']) {
      const stream = await convert(['-o', '-'], { stdin: [bytesOf(text)], streamFrom: EVERYTHING });
      assert.equal(stream.code, 2, text);
      assert.match(stream.err, /^The input is read as a stream\. That needs @graph once/, text);
    }
    const same = await convert(['-o', '-'], { stdin: [bytesOf('{"a":1,"@graph":[{"b":1}],"a":1}')], streamFrom: EVERYTHING });
    assert.equal(same.code, 0);
  });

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
    const code = await run(['-o', '-'], { stdin: input(), stdout, stderr, cwd, stdinIsTTY: false }, assets, EVERYTHING);
    assert.equal(code, 2);
    assert.match(err, /^An element of @graph is too large to read as one string\. A string holds at most \d+ characters\n$/);
  });
});

describe('the threshold', () => {
  const NEW = Buffer.from(fixture('diff/after.spdx.json'));
  const OLD = Buffer.from(fixture('diff/before.spdx.json'));

  it('takes the stream path from the size of the input, for a file and for standard input', async () => {
    const path = write(NEW);
    const size = NEW.length;
    const old = join(cwd, 'old.json');
    writeFileSync(old, OLD);
    for (const [input, stdin] of [[[path], []], [[], [NEW]], [[], oneByteChunks(NEW.subarray(0, 100)).concat(NEW.subarray(100))]] as const) {
      const below = await convert([...input, '--diff', old, '-o', '-'], { stdin: [...stdin], streamFrom: size + 1 });
      assert.deepEqual([below.code, below.err], [0, '']);
      const at = await convert([...input, '--diff', old, '-o', '-'], { stdin: [...stdin], streamFrom: size });
      assert.equal(at.code, 2);
      assert.equal(at.err, `The input is at least ${size} bytes. From ${size} bytes the page is written as a stream, and --diff needs both documents in memory\n`);
    }
  });

  it('refuses --diff, rehash, and --serve for an input at the threshold, and writes nothing', async () => {
    const path = write(NEW);
    const old = join(cwd, 'old.json');
    writeFileSync(old, OLD);
    const reasons = [
      [[path, '--diff', old, '-o', '-'], '--diff needs both documents in memory'],
      [['rehash', path], 'the rehash command needs the whole document in memory'],
      [[path, '--serve'], '--serve needs the whole page in memory'],
    ] as const;
    for (const [argv, reason] of reasons) {
      const result = await convert([...argv], { streamFrom: NEW.length });
      assert.deepEqual([result.code, result.out], [2, ''], argv.join(' '));
      assert.match(result.err, new RegExp(`^The input is at least ${NEW.length} bytes\\. From ${NEW.length} bytes the page is written as a stream, and ${reason}\n$`));
    }
  });

  it('refuses an older document at the threshold with the name of the file', async () => {
    const old = join(cwd, 'older.json');
    writeFileSync(old, OLD);
    const result = await convert([write(Buffer.from('{"@graph":[]}')), '--diff', old, '-o', '-'], { streamFrom: OLD.length });
    assert.equal(result.code, 2);
    assert.match(result.err, /^older\.json: The input is at least \d+ bytes\. From \d+ bytes the page is written as a stream, and --diff needs both documents in memory\n$/);
  });

  it('names the default threshold in MiB', () => {
    assert.equal(STREAM_FROM, 268_435_456);
    assert.match(streamRefusal(300_000_000, STREAM_FROM, 'x'), /^The input is at least 300000000 bytes\. From 268435456 bytes \(256 MiB\) the page is written as a stream, and x$/);
  });
});

describe('the stream path writes the output as the one-string path does', () => {
  const INPUT = repoPath('fixtures', 'rich-sample.spdx.json');
  const folders: string[] = [];
  const folder = (): string => {
    const path = mkdtempSync(join(tmpdir(), 'spdx3-stream-out-'));
    folders.push(path);
    return path;
  };
  after(() => { for (const path of folders) { chmodSync(path, 0o700); rmSync(path, { recursive: true, force: true }); } });
  const posix = process.platform === 'win32' ? 'POSIX file systems only' : false;

  async function expectedPage(): Promise<Buffer> {
    const path = join(folder(), 'expected.html');
    assert.equal((await convert([INPUT, '-o', path])).code, 0);
    return readFileSync(path);
  }

  it('writes to a device', { skip: posix }, async () => {
    for (const streamFrom of [STREAM_FROM, EVERYTHING]) {
      const result = await convert([INPUT, '-o', '/dev/null'], { streamFrom });
      assert.deepEqual([result.code, result.err], [0, ''], `streamFrom ${streamFrom}`);
    }
    assert.equal(statSync('/dev/null').isCharacterDevice(), true);
  });

  it('writes through a symbolic link and keeps the link and the mode of the file', { skip: posix }, async () => {
    const expected = await expectedPage();
    const directory = folder();
    const real = join(directory, 'real.html');
    const link = join(directory, 'link.html');
    writeFileSync(real, 'old');
    chmodSync(real, 0o640);
    symlinkSync('real.html', link);
    assert.equal((await convert([INPUT, '-o', link], { streamFrom: EVERYTHING })).code, 0);
    assert.equal(lstatSync(link).isSymbolicLink(), true);
    assert.equal(readFileSync(real).equals(expected), true);
    assert.equal(statSync(real).mode & 0o777, 0o640);
    assert.deepEqual(readdirSync(directory).sort(), ['link.html', 'real.html']);
  });

  it('does not follow a symbolic link that stands where a temporary file used to be named', { skip: posix }, async () => {
    const expected = await expectedPage();
    const directory = folder();
    const victim = join(directory, 'victim.txt');
    writeFileSync(victim, 'precious');
    for (const name of ['.out.html.tmp', `.out.html.${process.pid}.tmp`]) symlinkSync(victim, join(directory, name));
    assert.equal((await convert([INPUT, '-o', join(directory, 'out.html')], { streamFrom: EVERYTHING })).code, 0);
    assert.equal(readFileSync(victim, 'utf8'), 'precious');
    assert.equal(readFileSync(join(directory, 'out.html')).equals(expected), true);
  });

  it('refuses an output path that is the input file, also through a link, before it writes anything', { skip: posix }, async () => {
    const directory = folder();
    const input = join(directory, 'in.json');
    const link = join(directory, 'link.html');
    writeFileSync(input, readFileSync(INPUT));
    symlinkSync('in.json', link);
    for (const output of [input, link]) {
      const result = await convert([input, '-o', output], { streamFrom: EVERYTHING });
      assert.deepEqual([result.code, result.err], [1, 'The output path is the input file\n']);
    }
    assert.equal(readFileSync(input).equals(readFileSync(INPUT)), true);
    assert.deepEqual(readdirSync(directory).sort(), ['in.json', 'link.html']);
  });

  it('exits with 3 and leaves no file when the folder of the output cannot be written', { skip: posix || process.getuid?.() === 0 && 'the root user can write to any folder' }, async () => {
    const directory = folder();
    const locked = join(directory, 'locked');
    mkdirSync(locked);
    chmodSync(locked, 0o500);
    const result = await convert([INPUT, '-o', join(locked, 'out.html')], { streamFrom: EVERYTHING });
    assert.deepEqual([result.code, result.err], [3, 'Cannot write the output\n']);
    assert.deepEqual(readdirSync(locked), []);
  });
});

describe('the stream path reads a named pipe', () => {
  const NEW = Buffer.from(fixture('diff/after.spdx.json'));
  const OLD = Buffer.from(fixture('diff/before.spdx.json'));
  const directory = mkdtempSync(join(tmpdir(), 'spdx3-stream-fifo-'));
  after(() => rmSync(directory, { recursive: true, force: true }));
  let count = 0;

  function fifo(bytes: Buffer, t: { skip(reason: string): void }): string | null {
    count += 1;
    const path = join(directory, `pipe-${count}`);
    try {
      execFileSync('mkfifo', [path]);
    } catch {
      t.skip('mkfifo is not available');
      return null;
    }
    createWriteStream(path).end(bytes);
    return path;
  }

  it('reads it below the threshold as the one-string path reads a file', async (t) => {
    const path = fifo(NEW, t);
    if (path === null) return;
    const current = await convert([write(NEW), '--title', 'T', '-o', '-']);
    const result = await convert([path, '--title', 'T', '-o', '-']);
    assert.equal(result.code, 0);
    assert.equal(result.out === current.out, true);
  });

  it('takes the stream path from the bytes that it read, though the size of a pipe is 0', async (t) => {
    const path = fifo(NEW, t);
    const second = fifo(NEW, t);
    const old = join(directory, 'old.json');
    writeFileSync(old, OLD);
    if (path === null || second === null) return;
    const at = await convert([path, '--diff', old, '-o', '-'], { streamFrom: 100 });
    assert.equal(at.code, 2);
    assert.match(at.err, /^The input is at least \d+ bytes\. From 100 bytes the page is written as a stream, and --diff needs both documents in memory\n$/);
    const current = await convert([write(NEW), '--title', 'T', '-o', '-']);
    const stream = await convert([second, '--title', 'T', '-o', '-'], { streamFrom: EVERYTHING });
    assert.equal(stream.out === current.out, true);
  });
});
