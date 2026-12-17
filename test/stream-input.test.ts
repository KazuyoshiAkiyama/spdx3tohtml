import assert from 'node:assert/strict';
import { constants } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { chmodSync, createWriteStream, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { after, before, describe, it, type TestContext } from 'node:test';
import { run } from '../src/cli/run.ts';
import { STREAM_FROM, WHOLE_UP_TO } from '../src/cli/stream.ts';
import { defaultConfigText, embeddedJson, fixture, indentedByJsonParse, licenseTexts, noticesJson, repoPath } from './fixture.ts';
import { warningsFromTable, warningsOf } from './support/old-vex-warnings.ts';

const assets = { css: 'body{color:#111}', js: 'globalThis.EMBEDDED = true;', notices: noticesJson(), defaultConfig: defaultConfigText(), licenseTexts };
const EVERYTHING = 0;
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);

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

describe('the stream path writes the page of the one-string path', () => {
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
  'root keys and values with brackets, quotes, escapes, and the keys of the root': bytesOf('{"\\u0061":{"\\u0061":"}{[,\\"","5":1},"b\\\\":["]",{"c":"{"}],"@graph":[]}'),
  'a compact document': bytesOf(DOC('[{"a":"{}[]\\"\\\\","b":[{"c":{}}]},{}]')),
  'strings with brackets, quotes, backslashes, and multi-byte characters': bytesOf(DOC('[{"s":"{ } [ ] \\" \\\\ \\\\\\" 日本語 \u{1f600} \\u00e9 \\ud83d\\ude00","}":"]"},{"k":"\\\\"}]')),
  'CRLF and tabs': bytesOf('{\r\n\t"@context" : "c" ,\r\n\t"@graph" : [\r\n\t\t{ "a" : 1 } ,\r\n\t\t{ "b" : [ true , false , null ] }\r\n\t]\r\n}\r\n'),
  'repeated keys, __proto__ and whole-number keys inside an element': bytesOf(DOC('[{"a":1,"b":2,"a":3,"__proto__":{"x":1},"2":"n","1":"m","c":{"d":1,"d":[2]}}]', '"k":1,"__proto__":{"p":1},')),
  'whole-number root keys first, in ascending order': bytesOf(DOC('[{"a":1}]', '"1":"a","2":{"b":2},"@context":"c",', ',"4294967295":"not an array index"')),
  'a whole-number root key that is already first': bytesOf(DOC('[]', '"5":1,')),
  'a large element': bytesOf(DOC(`[{"name":"${'x'.repeat(300_000)}","list":[${Array.from({ length: 5000 }, (_, at) => `{"i":${at}}`).join(',')}]}]`)),
  'licenses of the SPDX License List': bytesOf(DOC('[{"type":"simplelicensing_LicenseExpression","simplelicensing_licenseExpression":"MIT"},{"type":"simplelicensing_LicenseExpression","simplelicensing_licenseExpression":"Apache-2.0"},{"type":"simplelicensing_LicenseExpression","simplelicensing_licenseExpression":"mit"}]')),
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
        assert.equal(embeddedJson(stream.out) === indentedByJsonParse(bytes), true);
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
  'a syntax error after a repeated root key': '{"a":1,"a":2,"@graph":[],"x":}',
  'a value too deep for JavaScript in a repeated root key after @graph': `{"a":1,"@graph":[],"a":${'['.repeat(20000)}${']'.repeat(20000)}}`,
  'a value too deep for JavaScript in a whole-number root key after @graph': `{"@graph":[],"5":${'['.repeat(20000)}${']'.repeat(20000)}}`,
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

});

const REPEATED = (key: string): string => `The key ${JSON.stringify(key)} appears more than once in the root. Each key of the root must appear once\n`;
const MOVED = (key: string, before: string): string => `The key ${JSON.stringify(key)} of the root is a whole number, so JavaScript lists it before ${JSON.stringify(before)}. Put the whole-number keys of the root first, in ascending order\n`;
const STRICT: Record<string, { text: string; err: string }> = {
  'a repeated root key, repeated before @graph': { text: '{"a":1,"a":2,"@graph":[]}', err: REPEATED('a') },
  'a repeated root key, repeated after @graph': { text: '{"a":1,"@graph":[{"b":1}],"a":2}', err: REPEATED('a') },
  'a repeated root key with the same value': { text: '{"a":1,"@graph":[],"a":1}', err: REPEATED('a') },
  '@graph twice': { text: '{"@graph":[{"a":1}],"@graph":[]}', err: REPEATED('@graph') },
  '@graph three times': { text: '{"@graph":[],"@graph":[],"@graph":[]}', err: REPEATED('@graph') },
  '@graph twice, the first not an array': { text: '{"@graph":5,"@graph":[]}', err: REPEATED('@graph') },
  '@graph twice, the last not an array': { text: '{"@graph":[],"@graph":5}', err: REPEATED('@graph') },
  '@graph twice, the first with an element that is not an object': { text: '{"@graph":[1],"@graph":[{}]}', err: REPEATED('@graph') },
  'a repeated root key and no @graph': { text: '{"a":1,"a":2}', err: REPEATED('a') },
  'a repeated root key after root values with brackets, quotes, and backslashes': { text: '{"a":"}{[,\\"\\\\","b":["]",{"a":1}],"a":2,"@graph":[]}', err: REPEATED('a') },
  'a root key repeated in another spelling': { text: '{"a":1,"\\u0061":2,"@graph":[]}', err: REPEATED('a') },
  '__proto__ twice in the root': { text: '{"__proto__":{},"@graph":[],"__proto__":{}}', err: REPEATED('__proto__') },
  'an inexact number that a repeated root key replaces': { text: '{"x":12345678901234567890,"x":1,"@graph":[]}', err: REPEATED('x') },
  'an exact number that a repeated root key replaces with an inexact one': { text: '{"x":1,"x":12345678901234567890,"@graph":[]}', err: REPEATED('x') },
  'a whole-number root key before @graph, after another key': { text: '{"@context":"c","5":1,"@graph":[]}', err: MOVED('5', '@context') },
  'a whole-number root key after @graph': { text: '{"@graph":[{"a":1}],"5":1}', err: MOVED('5', '@graph') },
  'whole-number root keys in descending order': { text: '{"2":1,"1":1,"@graph":[]}', err: MOVED('1', '2') },
  'a repeated key and a whole-number key out of order': { text: '{"a":1,"5":1,"a":2,"@graph":[]}', err: REPEATED('a') },
  'a repeated root key that holds control characters': { text: '{"a\u007f\u0085\u009bb":1,"@graph":[],"a\u007f\u0085\u009bb":2}', err: 'The key "a\\u007f\\u0085\\u009bb" appears more than once in the root. Each key of the root must appear once\n' },
};

describe('the strict root: both paths refuse a repeated root key and a root key that JavaScript would move', () => {
  for (const [name, { text, err }] of Object.entries(STRICT)) {
    for (const how of ['file', 'stdin'] as const) {
      it(`${name}, from ${how}: exit code 2, the message, and no output file`, async () => {
        const bytes = bytesOf(text);
        const input = how === 'file' ? [write(bytes)] : [];
        const before = readdirSync(cwd).sort();
        for (const streamFrom of [STREAM_FROM, EVERYTHING]) {
          const result = await convert([...input, '-o', join(cwd, 'never.html')], { stdin: [bytes], streamFrom });
          assert.deepEqual([result.code, result.out, result.err], [2, '', err], `streamFrom ${streamFrom}`);
        }
        assert.deepEqual(readdirSync(cwd).sort().filter((entry) => !before.includes(entry)), []);
      });
    }
  }

  it('refuses it in rehash, in --serve, and in either document of --diff', async () => {
    const bad = write(bytesOf(STRICT['@graph twice']?.text ?? ''));
    const good = write(Buffer.from(fixture('diff/before.spdx.json')));
    for (const [argv, err] of [
      [['rehash', bad], REPEATED('@graph')],
      [[bad, '--serve', '-p', '0', '-o', join(cwd, 'never-served.html')], REPEATED('@graph')],
      [[bad, '--diff', good, '-o', '-'], REPEATED('@graph')],
      [[good, '--diff', bad, '-o', '-'], `${bad.split('/').at(-1)}: ${REPEATED('@graph')}`],
    ] as const) {
      const result = await convert([...argv]);
      assert.deepEqual([result.code, result.out, result.err], [2, '', err], argv.join(' '));
    }
    assert.equal(readdirSync(cwd).includes('never-served.html'), false);
  });
});

describe('the threshold', () => {
  const NEW = Buffer.from(fixture('diff/after.spdx.json'));
  const OLD = Buffer.from(fixture('diff/before.spdx.json'));
  const NOT_JSON = Buffer.from('{"@graph":[],"x":}');
  const fromStdin = (bytes: Buffer): Buffer[] => oneByteChunks(bytes.subarray(0, 100)).concat(bytes.subarray(100));
  const refusal = (reader: string, size: number, limit: number): string => `The input is too large for ${reader}. It has at least ${size} bytes, and ${reader} reads at most ${limit} bytes, because it holds the whole document as one string\n`;

  it('takes the stream path, which reads --icon before the input, from the size of the input, for a file and for standard input', async () => {
    const size = NOT_JSON.length;
    const icon = ['--icon', join(cwd, 'missing.png')];
    for (const [input, stdin] of [[[write(NOT_JSON)], []], [[], [NOT_JSON]], [[], oneByteChunks(NOT_JSON)]] as const) {
      const below = await convert([...input, ...icon, '-o', '-'], { stdin: [...stdin], streamFrom: size + 1 });
      assert.deepEqual([below.code, below.out, below.err], [2, '', 'The input is not JSON\n']);
      const at = await convert([...input, ...icon, '-o', '-'], { stdin: [...stdin], streamFrom: size });
      assert.deepEqual([at.code, at.out, at.err], [2, '', 'Cannot read the icon\n']);
    }
  });

  const SERVED = join(tmpdir(), `spdx3-served-${process.pid}.html`);
  after(() => rmSync(SERVED, { force: true }));
  const readers = (input: string[], old: string): [string[], string][] => [
    [[...input, '--diff', old, '-o', '-'], '--diff'],
    [['rehash', ...input], 'the rehash command'],
    [[...input, '--serve', '-p', '0', '-o', SERVED], '--serve'],
  ];
  const withoutPort = ({ code, out, err }: Result): Result => ({ code, out: out.replace(/:\d+\//, ':PORT/'), err });

  it('reads the whole input for --diff, rehash, and --serve above the stream threshold, up to the limit', async () => {
    const old = write(OLD);
    for (const [input, stdin] of [[[write(NEW)], []], [[], fromStdin(NEW)]] as const) {
      for (const [argv, reader] of readers([...input], old)) {
        const usual = withoutPort(await convert(argv, { stdin: [...stdin] }));
        assert.equal(usual.code, 0, reader);
        const above = withoutPort(await convert(argv, { stdin: [...stdin], streamFrom: EVERYTHING, wholeUpTo: NEW.length }));
        assert.deepEqual(above, usual, reader);
      }
    }
  });

  it('refuses --diff, rehash, and --serve above the limit, and writes nothing', async () => {
    const old = write(OLD);
    for (const [input, stdin] of [[[write(NEW)], []], [[], fromStdin(NEW)]] as const) {
      for (const [argv, reader] of readers([...input], old)) {
        rmSync(SERVED, { force: true });
        const result = await convert(argv, { stdin: [...stdin], streamFrom: EVERYTHING, wholeUpTo: NEW.length - 1 });
        assert.deepEqual([result.code, result.out, result.err], [2, '', refusal(reader, NEW.length, NEW.length - 1)], `${reader} ${input.length === 0 ? 'stdin' : 'file'}`);
        assert.throws(() => statSync(SERVED), { code: 'ENOENT' });
      }
    }
  });

  it('refuses an older document above the limit with the name of the file, and writes no output file', async () => {
    const old = join(cwd, 'older.json');
    writeFileSync(old, OLD);
    const output = join(cwd, 'never-diff.html');
    const result = await convert([write(Buffer.from('{"@graph":[]}')), '--diff', old, '-o', output], { wholeUpTo: OLD.length - 1 });
    assert.deepEqual([result.code, result.err], [2, `older.json: ${refusal('--diff', OLD.length, OLD.length - 1)}`]);
    assert.throws(() => statSync(output), { code: 'ENOENT' });
  });
});

describe('a document whose indented JSON one string cannot hold', () => {
  const NEW = Buffer.from(fixture('diff/after.spdx.json'));
  const OLD = Buffer.from(fixture('diff/before.spdx.json'));
  const TOO_LARGE = `The indented JSON of the document is too large for one string. A string holds at most ${constants.MAX_STRING_LENGTH} characters\n`;
  const output = join(tmpdir(), `spdx3-too-large-${process.pid}.html`);

  function overflowIndentedJsonWith(t: TestContext, marker: string): void {
    const stringify = JSON.stringify;
    t.mock.method(JSON, 'stringify', (value: unknown, replacer?: (this: unknown, key: string, value: unknown) => unknown, space?: number) => {
      const text = stringify(value, replacer, space);
      if (space === 2 && text.includes(marker)) throw new RangeError('Invalid string length');
      return text;
    });
  }

  it('exits with code 2 and writes nothing, for a conversion, rehash, and --serve', async (t) => {
    overflowIndentedJsonWith(t, '/diff/after/');
    const path = write(NEW);
    for (const argv of [[path, '-o', output], ['rehash', path], [path, '--serve', '-p', '0', '-o', output]]) {
      const result = await convert(argv);
      assert.deepEqual([result.code, result.out, result.err], [2, '', TOO_LARGE], argv.join(' '));
      assert.throws(() => statSync(output), { code: 'ENOENT' });
    }
  });

  it('names the older document of --diff', async (t) => {
    overflowIndentedJsonWith(t, '/diff/before/');
    const old = join(cwd, 'older-large.json');
    writeFileSync(old, OLD);
    const result = await convert([write(NEW), '--diff', old, '-o', '-']);
    assert.deepEqual([result.code, result.out, result.err], [2, '', `older-large.json: ${TOO_LARGE}`]);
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

  it('counts the bytes of a pipe, whose size is 0, to refuse a whole read and to take the stream path', async (t) => {
    const path = fifo(NEW, t);
    const second = fifo(NEW, t);
    if (path === null || second === null) return;
    const at = await convert(['rehash', path], { wholeUpTo: 100 });
    assert.equal(at.code, 2);
    assert.match(at.err, /^The input is too large for the rehash command\. It has at least \d+ bytes, and the rehash command reads at most 100 bytes/);
    const current = await convert([write(NEW), '--title', 'T', '-o', '-']);
    const stream = await convert([second, '--title', 'T', '-o', '-'], { streamFrom: EVERYTHING });
    assert.equal(stream.out === current.out, true);
  });
});

describe('--vex on both paths: one warning for each product that matches no package, in statement order', () => {
  const vulnerability = (name: string, ...cves: string[]): Record<string, unknown> => ({ type: 'security_Vulnerability', name, externalIdentifier: cves.map((identifier) => ({ type: 'ExternalIdentifier', externalIdentifierType: 'cve', identifier })) });
  const documentOf = (...graph: Record<string, unknown>[]): Buffer => bytesOf(JSON.stringify({ '@graph': [{ type: 'software_Package', name: 'a', software_packageUrl: 'pkg:npm/a@1' }, ...graph] }));
  const statement = (name: string, ...products: (string | Record<string, unknown>)[]): Record<string, unknown> => ({ vulnerability: { name }, products: products.map((product) => (typeof product === 'string' ? { '@id': product } : product)), status: 'under_investigation' });
  const vexFile = (...statements: Record<string, unknown>[]): string => write(bytesOf(JSON.stringify({ '@context': 'https://openvex.dev/ns/v0.2.0', '@id': 'https://example.org/vex', author: 'a', timestamp: '2026-01-01T00:00:00Z', version: 1, statements })));
  const vexOf = (...statements: [string, string][]): string => vexFile(...statements.map(([name, product]) => statement(name, product)));
  const unmatched = (vex: string, ...products: string[]): string => products.map((product) => `Warning: ${vex.split('/').at(-1) ?? ''}: ${product} matches no package\n`).join('');
  const agree = async (vex: string[], bytes: Buffer): Promise<string> => {
    const { current, stream } = await both(vex.flatMap((path) => ['--vex', path]), bytes, 'stdin');
    assert.deepEqual([current.code, stream.code, stream.err, stream.out === current.out], [0, 0, current.err, true]);
    return current.err;
  };

  it('gives the warnings of the VEX fixtures, from a file and from standard input', async () => {
    const vex = ['--vex', repoPath('fixtures', 'vex', 'vendor.openvex.json'), '--vex', repoPath('fixtures', 'vex', 'distributor.openvex.json')];
    for (const how of ['file', 'stdin'] as const) {
      const { current, stream } = await both(vex, Buffer.from(fixture('vex/sbom.spdx.json')), how);
      assert.equal(current.err, [
        'Warning: vendor.openvex.json: pkg:npm/epsilon@5.0.1 matches no package',
        'Warning: vendor.openvex.json: pkg:npm/zeta matches no package',
        'Warning: vendor.openvex.json: a product without a package URL matches no package',
        '',
      ].join('\n'));
      assert.deepEqual([stream.code, stream.err, stream.out === current.out], [0, current.err, true], how);
    }
  });

  it('follows the statements and their products, where 0.10.0 followed the vulnerabilities of the document', async () => {
    const vex = vexFile(statement('GHSA-x', 'pkg:npm/x@1'), statement('GHSA-y', 'pkg:npm/y2@1', 'pkg:npm/y1@1'));
    const document = documentOf(vulnerability('GHSA-y'), vulnerability('GHSA-x'));
    assert.equal(`${warningsFromTable(write(document), [vex]).lines.join('\n')}\n`, unmatched(vex, 'pkg:npm/y2@1', 'pkg:npm/y1@1', 'pkg:npm/x@1'));
    assert.equal(await agree([vex], document), unmatched(vex, 'pkg:npm/x@1', 'pkg:npm/y2@1', 'pkg:npm/y1@1'));
  });

  it('names each product as its statement wrote it, whatever vulnerabilities the document holds', async () => {
    const vex = vexOf(['GHSA-1', 'pkg:npm/Foo@1'], ['GHSA-2', 'pkg:npm/foo@1']);
    const apart = documentOf();
    const sharingCve = documentOf(vulnerability('GHSA-1', 'CVE-2026-0001'), vulnerability('GHSA-2', 'CVE-2026-0001'));
    const eachSpelling = unmatched(vex, 'pkg:npm/Foo@1', 'pkg:npm/foo@1');
    assert.equal(`${warningsFromTable(write(apart), [vex]).lines.join('\n')}\n`, eachSpelling);
    assert.equal(`${warningsFromTable(write(sharingCve), [vex]).lines.join('\n')}\n`, unmatched(vex, 'pkg:npm/Foo@1'), '0.10.0 merged the spellings of one shared vulnerability');
    for (const bytes of [apart, sharingCve]) {
      assert.equal(await agree([vex], bytes), eachSpelling);
    }
  });

  it('writes every warning when a vulnerability that no statement names shares a CVE identifier with a named one', async () => {
    const shared = vexOf(['GHSA-late', 'pkg:npm/late@1'], ['CVE-2026-0005', 'pkg:npm/middle@1']);
    assert.equal(await agree([shared], documentOf(vulnerability('OSV-unnamed', 'CVE-2026-0001'), vulnerability('CVE-2026-0005'), vulnerability('GHSA-late', 'CVE-2026-0001'))), unmatched(shared, 'pkg:npm/late@1', 'pkg:npm/middle@1'));
    const earlier = vexOf(['CVE-2026-0001', 'pkg:npm/missing@1']);
    assert.equal(await agree([earlier], documentOf(vulnerability('CVE-2026-0001'), vulnerability('OSV-0', 'CVE-2026-0003'), vulnerability('OSV-1', 'CVE-2026-0001', 'CVE-2026-0003'))), unmatched(earlier, 'pkg:npm/missing@1'));
  });

  it('writes the lines of 0.10.0, in statement order, for shared CVEs, aliases, two files, and products without a package URL', async () => {
    const aliased = { vulnerability: { name: 'GHSA-alias', aliases: ['CVE-2026-0001'] }, products: [{ '@id': 'pkg:npm/aliased@1' }, { '@id': 'pkg:npm/a@1' }], status: 'fixed' };
    const cases: { name: string; vex: string[]; document: Buffer }[] = [
      { name: 'a shared CVE, through a vulnerability that no statement names', vex: [vexOf(['GHSA-late', 'pkg:npm/late@1'], ['CVE-2026-0005', 'pkg:npm/middle@1'], ['GHSA-first', 'pkg:npm/a@1'])], document: documentOf(vulnerability('GHSA-first', 'CVE-2026-0001'), vulnerability('OSV-unnamed', 'CVE-2026-0001', 'CVE-2026-0002'), vulnerability('CVE-2026-0005'), vulnerability('GHSA-late', 'CVE-2026-0002'), vulnerability('OSV-other', 'CVE-2026-0009')) },
      { name: 'an alias and a product claimed twice', vex: [vexFile(aliased, statement('CVE-2026-0001', 'pkg:npm/aliased@1', 'pkg:npm/b@2'))], document: documentOf(vulnerability('CVE-2026-0001'), vulnerability('GHSA-alias')) },
      { name: 'two files that name one vulnerability', vex: [vexOf(['CVE-2026-0001', 'pkg:npm/one@1']), vexOf(['CVE-2026-0001', 'pkg:npm/two@1'], ['CVE-2026-0002', 'pkg:npm/one@1'])], document: documentOf(vulnerability('CVE-2026-0002'), vulnerability('CVE-2026-0001')) },
      { name: 'products without a package URL', vex: [vexFile(statement('CVE-2026-0001', { identifiers: { cpe23: 'cpe:2.3:a:x:y:1:*:*:*:*:*:*:*' } }, 'urn:no-purl', 'pkg:npm/e'), { vulnerability: { name: 'CVE-2026-0002' }, status: 'fixed' })], document: documentOf(vulnerability('CVE-2026-0002')) },
    ];
    for (const { name, vex, document } of cases) {
      const err = await agree(vex, document);
      const old = warningsFromTable(write(document), vex);
      assert.equal(old.mayHaveMergedSpellings, false, name);
      assert.deepEqual(warningsOf(err).sort(), old.lines.sort(), name);
      assert.ok(old.lines.length >= 2, name);
    }
  });

  it('refuses a value too deep for JavaScript in an identifier of a package as not JSON, as the usual path does', async () => {
    const vex = vexOf(['CVE-2026-0001', 'pkg:npm/missing@1']);
    const bytes = bytesOf(`{"@graph":[{"type":"software_Package","externalIdentifier":[{"identifier":${'['.repeat(20000)}${']'.repeat(20000)}}]}]}`);
    const { current, stream } = await both(['--vex', vex], bytes, 'file');
    assert.deepEqual([current.code, current.err], [2, 'The input is not JSON\n']);
    assert.deepEqual([stream.code, stream.err], [2, 'The input is not JSON\n']);
  });

  it('matches a product to a package by the purl key, case and qualifiers included, whatever comes between', async () => {
    const vex = vexOf(['CVE-2026-0001', 'pkg:NPM/a@1'], ['CVE-2026-0001', 'pkg:npm/A@1'], ['CVE-2026-0001', 'pkg:npm/b@2?arch=x']);
    const bytes = documentOf(vulnerability('CVE-2026-0001'), { type: 'software_Package', name: 'b', externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'packageUrl', identifier: 'pkg:npm/b@2?arch=x' }] });
    const { current, stream } = await both(['--vex', vex], bytes, 'file');
    assert.deepEqual([stream.code, stream.err], [0, current.err]);
  });
});
