import assert from 'node:assert/strict';
import { constants } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { chmodSync, createWriteStream, linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { PassThrough } from 'node:stream';
import { after, before, describe, it, type TestContext } from 'node:test';
import { run } from '../src/cli/run.ts';
import { readDocument } from '../src/convert/input.ts';
import { parseJsonText } from '../src/model/json.ts';
import { defaultConfigText, embeddedJson, fixture, indentedByJsonParse, licenseTexts, noticesJson, repoPath } from './fixture.ts';
import { tempDir } from './support/temp.ts';

const assets = { css: 'body{color:#111}', js: 'globalThis.EMBEDDED = true;', graph: '', notices: noticesJson(), defaultConfig: defaultConfigText(), licenseTexts };
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);

let cwd = '';
before(() => { cwd = tempDir('spdx3-stream-'); });
after(() => rmSync(cwd, { recursive: true, force: true }));

interface Result { code: number; out: string; err: string }

async function convert(argv: string[], options: { stdin?: Iterable<Uint8Array> } = {}): Promise<Result> {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let out = '';
  let err = '';
  stdout.on('data', (chunk: Buffer) => { out += chunk.toString(); });
  stderr.on('data', (chunk: Buffer) => { err += chunk.toString(); });
  const code = await run(argv, { stdin: options.stdin ?? [], stdout, stderr, cwd, stdinIsTTY: false }, assets);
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

async function page(bytes: Buffer, how: 'file' | 'one-byte chunks', argv: string[] = []): Promise<Result> {
  return how === 'file' ? convert([write(bytes), ...argv, '--title', 'T', '-o', '-']) : convert([...argv, '--title', 'T', '-o', '-'], { stdin: oneByteChunks(bytes) });
}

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

describe('a conversion of edge inputs', () => {
  for (const [name, bytes] of Object.entries(EDGES)) {
    it(`${name}: the page holds the JSON.parse form of the input, from a file and from one-byte chunks`, async () => {
      const file = await page(bytes, 'file');
      assert.equal(file.code, 0);
      assert.equal(await embeddedJson(file.out) === indentedByJsonParse(bytes), true);
      if (bytes.length > 100_000) return;
      const chunks = await page(bytes, 'one-byte chunks');
      assert.deepEqual([chunks.code, chunks.err, chunks.out === file.out], [0, file.err, true]);
    });
  }

  it('warns about the invalid UTF-8 and the inexact numbers', async () => {
    assert.equal((await page(EDGES['invalid UTF-8 in a string'], 'file')).err, 'Warning: the input held invalid UTF-8, and those bytes were replaced with U+FFFD\n');
    assert.match((await page(EDGES['inexact numbers'], 'file')).err, /^Warning: \d+ numbers in the input cannot be carried exactly, and the page holds a different value\n$/);
    assert.equal((await page(EDGES['the character U+FFFD'], 'file')).err, '');
  });
});

describe('the count of numbers that a double does not carry, wherever a read chunk ends', () => {
  const table: [string, number][] = [
    ['"a":9007199254740993', 1],
    ['"a":9007199254740992', 0],
    ['"a":-12345678901234567890', 1],
    ['"a":72083725.48143371', 1],
    ['"a":1234567.1234567', 0],
    ['"a":0.12345678901234567890', 1],
    ['"a":[1e400,1E400,1e+400,1E+400,-1e400]', 5],
    ['"a":[1e-400,1E-400,-1e-400]', 3],
    ['"a":[1.5e3,1E2,0e0,1e-5]', 0],
    ['"a":[true,false,1e400]', 1],
    ['"12345678901234567":1,"1e400":2', 0],
    ['"a":"12345678901234567","b":"x:1e400,"', 0],
    ['"a":"\\"12345678901234567"', 0],
    ['"a":"\\\\","b":12345678901234567', 1],
    ['"a":"\\"","b":1e400', 1],
  ];
  for (const [members, count] of table) {
    it(`counts ${count} in {${members}}`, async () => {
      const text = `{"@graph":[{${members}}],"x":0}`;
      let parsed = 0;
      parseJsonText(text, { onInexactNumber: () => { parsed += 1; } });
      assert.equal(parsed, count, 'parseJsonText');
      for (let cut = 0; cut <= text.length; cut += 1) {
        const { facts } = await readDocument([text.slice(0, cut), text.slice(cut)]);
        assert.equal(facts.inexactNumbers, count, `cut at ${cut}`);
      }
    });
  }
});

const NOT_JSON = 'The input is not JSON\n';
const NOT_OBJECT_ROOT = 'The root must be an object\n';
const NOT_ARRAY = '@graph must be an array\n';
const NOT_OBJECTS = 'Each element of @graph must be an object\n';
const TOO_DEEP = 'A value in the input is nested more than 2000 levels deep. At most 2000 levels can be read\n';
const ERRORS: Record<string, [string, string]> = {
  'an empty input': ['', NOT_JSON],
  'white space only': [' \n', NOT_JSON],
  'text that is not JSON': ['not json', NOT_JSON],
  'a truncated document': ['{"@graph":[{"a":1},{"b":', NOT_JSON],
  'a truncated string': ['{"@graph":[{"a":"b', NOT_JSON],
  'a missing closing brace': ['{"@graph":[{"a":1}]', NOT_JSON],
  'garbage after the root': ['{"@graph":[]} x', NOT_JSON],
  'a second root': ['{"@graph":[]}{"@graph":[]}', NOT_JSON],
  'a trailing comma in the graph': ['{"@graph":[{},]}', NOT_JSON],
  'a trailing comma in the root': ['{"@graph":[],}', NOT_JSON],
  'a missing comma': ['{"@graph":[{}{}]}', NOT_JSON],
  'a missing colon': ['{"@graph" []}', NOT_JSON],
  'a key that is not a string': ['{1:[]}', NOT_JSON],
  'a bad escape in an element': ['{"@graph":[{"a":"\\q"}]}', NOT_JSON],
  'a raw newline in a string': ['{"@graph":[{"a":"b\nc"}]}', NOT_JSON],
  'a mismatched bracket': ['{"@graph":[{"a":1]}', NOT_JSON],
  'an array as the root': ['[]', NOT_OBJECT_ROOT],
  'a string as the root': ['"x"', NOT_OBJECT_ROOT],
  'a number as the root': ['5', NOT_OBJECT_ROOT],
  'a root that is not JSON and not an object': ['[1,', NOT_JSON],
  'an empty root': ['{}', NOT_ARRAY],
  'a root without @graph': ['{"a":1}', NOT_ARRAY],
  'an object as @graph': ['{"@graph":{}}', NOT_ARRAY],
  'a number as @graph': ['{"@graph":5}', NOT_ARRAY],
  'null as @graph': ['{"@graph":null}', NOT_ARRAY],
  'an element that is a number': ['{"@graph":[1]}', NOT_OBJECTS],
  'an element that is null': ['{"@graph":[{},null]}', NOT_OBJECTS],
  'an element that is an array': ['{"@graph":[[]]}', NOT_OBJECTS],
  'a syntax error after a structure error in the graph': ['{"@graph":[1,{"a":1}],"x":}', NOT_JSON],
  'a syntax error after a non-array @graph': ['{"@graph":5,"x":[}', NOT_JSON],
  'a syntax error in an element after a non-object element': ['{"@graph":[1,{"a":}]}', NOT_JSON],
  'a syntax error after a repeated root key': ['{"a":1,"a":2,"@graph":[],"x":}', NOT_JSON],
  'a value too deep for JavaScript in a repeated root key after @graph': [`{"a":1,"@graph":[],"a":${'['.repeat(20000)}${']'.repeat(20000)}}`, TOO_DEEP],
  'a value too deep for JavaScript in a whole-number root key after @graph': [`{"@graph":[],"5":${'['.repeat(20000)}${']'.repeat(20000)}}`, TOO_DEEP],
};

describe('an input that is wrong', () => {
  for (const [name, [text, err]] of Object.entries(ERRORS)) {
    it(`${name}: exit code 2, one line, and no output file`, async () => {
      const input = write(bytesOf(text));
      const before = readdirSync(cwd).sort();
      const result = await convert([input, '-o', join(cwd, 'never.html')]);
      assert.deepEqual([result.code, result.out, result.err], [2, '', err]);
      assert.deepEqual(readdirSync(cwd).sort().filter((entry) => !before.includes(entry)), []);
    });
  }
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

describe('the strict root: a repeated root key and a root key that JavaScript would move are refused', () => {
  for (const [name, { text, err }] of Object.entries(STRICT)) {
    it(`${name}: exit code 2, the message, and no output file`, async () => {
      const input = write(bytesOf(text));
      const before = readdirSync(cwd).sort();
      const result = await convert([input, '-o', join(cwd, 'never.html')]);
      assert.deepEqual([result.code, result.out, result.err], [2, '', err]);
      assert.deepEqual(readdirSync(cwd).sort().filter((entry) => !before.includes(entry)), []);
    });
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

const WRONG: Record<string, string | Buffer> = {
  ...Object.fromEntries(Object.entries(ERRORS).map(([name, [text]]) => [name, text])),
  ...Object.fromEntries(Object.entries(STRICT).map(([name, { text }]) => [name, text])),
  'a byte order mark before a truncated document': Buffer.concat([BOM, bytesOf('{"@graph":[')]),
  'three byte order marks before a document': Buffer.concat([BOM, BOM, BOM, bytesOf(DOC('[]'))]),
  'invalid UTF-8 outside a string': Buffer.concat([bytesOf('{"@graph":['), Buffer.from([0xff]), bytesOf(']}')]),
  'invalid UTF-8 in a key of the root, which repeats': Buffer.concat([bytesOf('{"a'), Buffer.from([0xff]), bytesOf('":1,"a\u{fffd}":2,"@graph":[]}')]),
  'a value nested 2001 levels in an element': DOC(`[{"x":${'['.repeat(1998)}1${']'.repeat(1998)}}]`),
  'a value nested 2001 levels in a root value': DOC('[]', '', `,"x":${'['.repeat(2000)}1${']'.repeat(2000)}`),
  'a value nested 2001 levels after a syntax error': `{"@graph":[}],"x":${'['.repeat(2001)}${']'.repeat(2001)}}`,
  'a value nested 2001 levels in a root that is an array': `${'['.repeat(2001)}${']'.repeat(2001)}`,
  'a value nested 2001 levels in a second @graph': `{"@graph":[],"@graph":[${'['.repeat(2001)}${']'.repeat(2001)}]}`,
  'a value nested 2001 levels after an element that is not an object': `{"@graph":[1,{"x":${'['.repeat(2001)}${']'.repeat(2001)}}]}`,
  'a number at the root before a value nested 2001 levels': `5 ${'['.repeat(2001)}${']'.repeat(2001)}`,
  'trailing bytes nested 2001 levels after the root': `{"@graph":[]}${'['.repeat(2001)}${']'.repeat(2001)}`,
  'a truncated element before a value nested 2001 levels': `{"@graph":[{"a":,"x":${'['.repeat(2001)}`,
  'a repeated root key before a syntax error': '{"a":1,"a":2,"@graph":[}',
  'a repeated root key in a root that is not JSON at its end': '{"a":1,"a":2,"@graph":[]',
  'a whole-number root key out of order and an element that is not an object': '{"x":1,"5":1,"@graph":[1]}',
  'an element that is not an object and a non-array second @graph': '{"@graph":[1],"@graph":5}',
};

describe('one input, read by the conversion, by rehash, and as the older document of --diff', () => {
  const good = (): string => write(Buffer.from(fixture('diff/before.spdx.json')));
  const inputs: [string, () => string][] = [
    ...Object.entries(WRONG).map(([name, text]): [string, () => string] => [name, () => write(bytesOf(text))]),
    ['a missing file', () => join(cwd, 'missing.json')],
    ['a folder', () => cwd],
  ];
  for (const [name, input] of inputs) {
    it(`${name}: the conversion, rehash, and --diff exit and report alike`, async () => {
      const path = input();
      const conversion = await convert([path, '-o', join(cwd, 'never.html')]);
      const rehash = await convert(['rehash', path]);
      const diff = await convert([good(), '--diff', path, '-o', '-']);
      assert.deepEqual({
        conversion: [conversion.code, conversion.out, conversion.err],
        rehash: [rehash.code, rehash.out, rehash.err],
        diff: [diff.code, diff.out, diff.err],
      }, {
        conversion: [2, '', conversion.err],
        rehash: [2, '', conversion.err],
        diff: [2, '', `${basename(path)}: ${conversion.err}`],
      });
      assert.equal(readdirSync(cwd).includes('never.html'), false);
    });
  }

  for (const name of ['a byte order mark', 'two byte order marks', 'invalid UTF-8 in a string', 'an incomplete sequence at a quote', 'inexact numbers', 'repeated keys, __proto__ and whole-number keys inside an element', 'whole-number root keys first, in ascending order', 'root keys and values with brackets, quotes, escapes, and the keys of the root'] as const) {
    it(`${name}: rehash writes the JSON.parse form, and all three warn alike`, async () => {
      const input = write(EDGES[name]);
      const conversion = await convert([input, '-o', join(cwd, 'page.html')]);
      const rehash = await convert(['rehash', input]);
      const diff = await convert([good(), '--diff', input, '-o', join(cwd, 'diff.html')]);
      assert.deepEqual([conversion.code, rehash.code, diff.code], [0, 0, 0]);
      assert.equal(rehash.out, indentedByJsonParse(EDGES[name]));
      assert.equal(rehash.err, `${conversion.err.replaceAll('the page', 'the output')}Recomputed 0 package verification codes, 0 changed, 0 skipped\n`);
      assert.equal(diff.err, conversion.err.replaceAll('Warning: ', `Warning: ${basename(input)}: `));
    });
  }
});

describe('a value nested deeper than a page opens', () => {
  const ROOT_GRAPH_AND_ELEMENT = 3;
  const ROOT = 1;
  const inElement = (levels: number): Buffer => bytesOf(DOC(`[{"x":${'['.repeat(levels - ROOT_GRAPH_AND_ELEMENT)}1${']'.repeat(levels - ROOT_GRAPH_AND_ELEMENT)}}]`));
  const inRootValue = (levels: number): Buffer => bytesOf(DOC('[]', '', `,"x":${'['.repeat(levels - ROOT)}1${']'.repeat(levels - ROOT)}`));

  it('reads 2000 levels and refuses 2001 with exit code 2 in the conversion, rehash, and --diff', async () => {
    const good = write(Buffer.from(fixture('diff/before.spdx.json')));
    for (const nested of [inElement, inRootValue]) {
      const most = write(nested(2000));
      const deep = write(nested(2001));
      for (const [argv, code, err] of [
        [[most, '-o', '-'], 0, ''],
        [['rehash', most], 0, 'Recomputed 0 package verification codes, 0 changed, 0 skipped\n'],
        [[good, '--diff', most, '-o', '-'], 0, ''],
        [[deep, '-o', '-'], 2, TOO_DEEP],
        [['rehash', deep], 2, TOO_DEEP],
        [[good, '--diff', deep, '-o', '-'], 2, `${deep.split('/').at(-1)}: ${TOO_DEEP}`],
      ] as const) {
        const result = await convert([...argv]);
        assert.deepEqual([result.code, result.err], [code, err], `${nested.name} ${argv.join(' ')}`);
      }
    }
  });

  it('does not count brackets inside a string, after an escaped quote or backslash', async () => {
    const text = write(bytesOf(DOC(`[{"x":"\\\\","y":"\\"${'['.repeat(3000)}"}]`)));
    for (const argv of [[text, '-o', '-'], ['rehash', text]]) assert.equal((await convert(argv)).code, 0, argv.join(' '));
  });
});

describe('a document with an element whose indented JSON one string cannot hold', () => {
  const NEW = Buffer.from(fixture('diff/after.spdx.json'));
  const OLD = Buffer.from(fixture('diff/before.spdx.json'));
  const TOO_LARGE = `An element of @graph or the root without @graph is too large to write as one string. A string holds at most ${constants.MAX_STRING_LENGTH} characters\n`;

  function overflowIndentedJsonWith(t: TestContext, marker: string): void {
    const stringify = JSON.stringify;
    t.mock.method(JSON, 'stringify', (value: unknown, replacer?: (this: unknown, key: string, value: unknown) => unknown, space?: number) => {
      const text = stringify(value, replacer, space);
      if (space === 2 && text.includes(marker)) throw new RangeError('Invalid string length');
      return text;
    });
  }

  it('exits rehash with code 2 and writes nothing, to standard output or to a file', async (t) => {
    overflowIndentedJsonWith(t, '/diff/after/');
    const input = write(NEW);
    const before = readdirSync(cwd).sort();
    for (const argv of [['rehash', input], ['rehash', input, '-o', join(cwd, 'never.json')]]) {
      const result = await convert(argv);
      assert.deepEqual([result.code, result.out, result.err], [2, '', TOO_LARGE], argv.join(' '));
    }
    assert.deepEqual(readdirSync(cwd).sort(), before);
  });

  it('reports a root that the page cannot hold before a repeated key of the root', async (t) => {
    const stringify = JSON.stringify;
    t.mock.method(JSON, 'stringify', (value: unknown, replacer?: (this: unknown, key: string, value: unknown) => unknown, space?: number) => {
      const text = stringify(value, replacer, space);
      if (text.includes('large root')) throw new RangeError('Invalid string length');
      return text;
    });
    const result = await convert([write(bytesOf('{"x":"large root","@graph":[{"a":1}],"x":2,"y":"large root"}')), '-o', '-']);
    assert.deepEqual([result.code, result.out, result.err], [2, '', `The root without @graph is too large to write as one string. A string holds at most ${constants.MAX_STRING_LENGTH} characters\n`]);
  });

  it('does not bound the older document of --diff, which the page holds in parts', async (t) => {
    overflowIndentedJsonWith(t, '/diff/before/');
    const old = join(cwd, 'older-large.json');
    writeFileSync(old, OLD);
    const result = await convert([write(NEW), '--diff', old, '-o', '-']);
    assert.deepEqual([result.code, result.err], [0, '']);
  });
});

describe('the output', () => {
  const INPUT = repoPath('fixtures', 'rich-sample.spdx.json');
  const folders: string[] = [];
  const folder = (): string => {
    const path = tempDir('spdx3-stream-out-');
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
    const result = await convert([INPUT, '-o', '/dev/null']);
    assert.deepEqual([result.code, result.err], [0, '']);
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
    assert.equal((await convert([INPUT, '-o', link])).code, 0);
    assert.equal(lstatSync(link).isSymbolicLink(), true);
    assert.equal(readFileSync(real).equals(expected), true);
    assert.equal(statSync(real).mode & 0o777, 0o640);
    assert.deepEqual(readdirSync(directory).sort(), ['link.html', 'real.html']);
  });

  it('creates the file that a dangling symbolic link names, relative to the folder of the link, and keeps the link', { skip: posix }, async () => {
    const expected = await expectedPage();
    const directory = folder();
    mkdirSync(join(directory, 'links'));
    const link = join(directory, 'links', 'link.html');
    symlinkSync('../real.html', link);
    assert.equal((await convert([INPUT, '-o', link])).code, 0);
    assert.equal(lstatSync(link).isSymbolicLink(), true);
    assert.equal(readFileSync(join(directory, 'real.html')).equals(expected), true);
    assert.deepEqual(readdirSync(directory).sort(), ['links', 'real.html']);
  });

  it('refuses an output path that is the input file, also through a symbolic or a hard link, before it writes anything', { skip: posix }, async () => {
    const directory = folder();
    const input = join(directory, 'in.json');
    const link = join(directory, 'link.html');
    const hard = join(directory, 'hard.html');
    writeFileSync(input, readFileSync(INPUT));
    symlinkSync('in.json', link);
    linkSync(input, hard);
    for (const output of [input, link, hard]) {
      const result = await convert([input, '-o', output]);
      assert.deepEqual([result.code, result.err], [1, 'The output path is the input file\n']);
    }
    assert.equal(readFileSync(input).equals(readFileSync(INPUT)), true);
    assert.deepEqual(readdirSync(directory).sort(), ['hard.html', 'in.json', 'link.html']);
  });

  it('refuses an output path that is the file of --config, --vex, or --icon, and leaves that file as it was', async () => {
    const directory = folder();
    const files = { '--config': 'columns.yaml', '--vex': 'vex.json', '--icon': 'logo.svg' };
    writeFileSync(join(directory, files['--config']), defaultConfigText());
    writeFileSync(join(directory, files['--vex']), fixture('vex/vendor.openvex.json'));
    writeFileSync(join(directory, files['--icon']), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    const before = readdirSync(directory).map((name) => [name, readFileSync(join(directory, name), 'utf8')]);
    for (const [option, name] of Object.entries(files)) {
      const path = join(directory, name);
      const result = await convert([INPUT, option, path, '-o', path]);
      assert.deepEqual([result.code, result.err], [1, `The output path is the file that ${option} names\n`], option);
    }
    assert.deepEqual(readdirSync(directory).map((name) => [name, readFileSync(join(directory, name), 'utf8')]), before);
  });

  it('exits with 3, names the output, and keeps the old file when the folder of the output cannot be written', { skip: posix || process.getuid?.() === 0 && 'the root user can write to any folder' }, async () => {
    const locked = folder();
    const output = join(locked, 'out.html');
    writeFileSync(output, 'old');
    chmodSync(locked, 0o555);
    const result = await convert([INPUT, '-o', output]);
    assert.deepEqual([result.code, result.err], [3, `Cannot create a temporary file next to ${realpathSync(output)}\n`]);
    assert.equal(readFileSync(output, 'utf8'), 'old');
    assert.deepEqual(readdirSync(locked), ['out.html']);
  });

  it('exits with 3 and keeps a write-protected output file as it was', { skip: posix || process.getuid?.() === 0 && 'the root user can write to any file' }, async () => {
    const directory = folder();
    const output = join(directory, 'out.html');
    writeFileSync(output, 'old');
    chmodSync(output, 0o444);
    const result = await convert([INPUT, '-o', output]);
    assert.deepEqual([result.code, result.err], [3, 'Cannot write the output\n']);
    assert.equal(readFileSync(output, 'utf8'), 'old');
    assert.deepEqual(readdirSync(directory), ['out.html']);
  });

  it('exits with 3 and names TMPDIR when it cannot hold the page or the rehash output for standard output or a device', { skip: posix }, async (t) => {
    const missing = join(folder(), 'missing');
    const saved = process.env['TMPDIR'];
    process.env['TMPDIR'] = missing;
    t.after(() => { if (saved === undefined) delete process.env['TMPDIR']; else process.env['TMPDIR'] = saved; });
    for (const output of ['-', '/dev/null']) {
      for (const argv of [[INPUT, '-o', output], ['rehash', INPUT, '-o', output]]) {
        const result = await convert(argv);
        assert.deepEqual([result.code, result.out, result.err], [3, '', `Cannot create a temporary file in ${missing}. Set TMPDIR to a folder that can be written\n`], argv.join(' '));
      }
    }
  });

  it('refuses a folder as the output before it reads the input', async () => {
    let read = false;
    function* input(): Generator<Uint8Array> {
      read = true;
      yield Buffer.from('{"@graph":[]}');
    }
    const result = await convert(['-o', folder()], { stdin: input() });
    assert.deepEqual([result.code, result.out, result.err, read], [3, '', 'Cannot write the output\n', false]);
  });

  const REHASHED = 'Recomputed 0 package verification codes, 0 changed, 0 skipped\n';

  it('rehash writes the same bytes to a file, to standard output, through a symbolic link, and to a device', { skip: posix }, async () => {
    const directory = folder();
    const stdout = await convert(['rehash', INPUT]);
    assert.deepEqual([stdout.code, stdout.err], [0, REHASHED]);
    const file = join(directory, 'out.json');
    assert.deepEqual(await convert(['rehash', INPUT, '-o', file]), { code: 0, out: '', err: REHASHED });
    assert.equal(readFileSync(file, 'utf8') === stdout.out, true);
    writeFileSync(join(directory, 'real.json'), 'old');
    chmodSync(join(directory, 'real.json'), 0o640);
    symlinkSync('real.json', join(directory, 'link.json'));
    assert.equal((await convert(['rehash', INPUT, '-o', join(directory, 'link.json')])).code, 0);
    assert.equal(readFileSync(join(directory, 'real.json'), 'utf8') === stdout.out, true);
    assert.deepEqual([lstatSync(join(directory, 'link.json')).isSymbolicLink(), statSync(join(directory, 'real.json')).mode & 0o777], [true, 0o640]);
    assert.deepEqual(readdirSync(directory).sort(), ['link.json', 'out.json', 'real.json']);
    assert.deepEqual(await convert(['rehash', INPUT, '-o', '/dev/null']), { code: 0, out: '', err: REHASHED });
  });

  it('rehash breaks a hard link to the output file, and names the output when its folder is missing', { skip: posix }, async () => {
    const directory = folder();
    writeFileSync(join(directory, 'a.json'), 'old');
    linkSync(join(directory, 'a.json'), join(directory, 'b.json'));
    assert.deepEqual(await convert(['rehash', INPUT, '-o', join(directory, 'a.json')]), { code: 0, out: '', err: REHASHED });
    assert.equal(readFileSync(join(directory, 'b.json'), 'utf8'), 'old');
    assert.equal(readFileSync(join(directory, 'a.json'), 'utf8'), (await convert(['rehash', INPUT])).out);
    const missing = join(directory, 'missing', 'out.json');
    assert.deepEqual(await convert(['rehash', INPUT, '-o', missing]), { code: 3, out: '', err: `Cannot create a temporary file next to ${missing}\n` });
    assert.deepEqual(readdirSync(directory).sort(), ['a.json', 'b.json']);
  });

  it('rehash exits with 3 when it cannot write the output, and leaves what was there, as the conversion does', { skip: posix || process.getuid?.() === 0 && 'the root user can write to any file' }, async () => {
    const locked = folder();
    writeFileSync(join(locked, 'kept.json'), 'old');
    chmodSync(locked, 0o555);
    const directory = folder();
    writeFileSync(join(directory, 'protected.json'), 'old');
    chmodSync(join(directory, 'protected.json'), 0o444);
    const cases: [string, string, Result][] = [
      ['a folder as the output', directory, { code: 3, out: '', err: 'Cannot write the output\n' }],
      ['a write-protected file', join(directory, 'protected.json'), { code: 3, out: '', err: 'Cannot write the output\n' }],
      ['a new file in a folder that cannot be written', join(locked, 'new.json'), { code: 3, out: '', err: `Cannot create a temporary file next to ${join(locked, 'new.json')}\n` }],
      ['a file in a folder that cannot be written', join(locked, 'kept.json'), { code: 3, out: '', err: `Cannot create a temporary file next to ${realpathSync(join(locked, 'kept.json'))}\n` }],
      ['a device that is full', '/dev/full', { code: 3, out: '', err: 'Cannot write the output\n' }],
    ];
    for (const [name, output, expected] of cases) assert.deepEqual(await convert(['rehash', INPUT, '-o', output]), expected, name);
    assert.deepEqual([readdirSync(locked), readFileSync(join(locked, 'kept.json'), 'utf8')], [['kept.json'], 'old']);
    assert.deepEqual([readdirSync(directory), readFileSync(join(directory, 'protected.json'), 'utf8')], [['protected.json'], 'old']);
  });
});

describe('a named pipe as the input', () => {
  const NEW = Buffer.from(fixture('diff/after.spdx.json'));
  const directory = tempDir('spdx3-stream-fifo-');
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

  it('converts it as it converts a file', async (t) => {
    const path = fifo(NEW, t);
    if (path === null) return;
    const file = await convert([write(NEW), '--title', 'T', '-o', '-']);
    const result = await convert([path, '--title', 'T', '-o', '-']);
    assert.equal(result.code, 0);
    assert.equal(result.out === file.out, true);
  });
});

describe('--vex: one warning for each product that matches no package, in statement order', () => {
  const vulnerability = (name: string, ...cves: string[]): Record<string, unknown> => ({ type: 'security_Vulnerability', name, externalIdentifier: cves.map((identifier) => ({ type: 'ExternalIdentifier', externalIdentifierType: 'cve', identifier })) });
  const documentOf = (...graph: Record<string, unknown>[]): Buffer => bytesOf(JSON.stringify({ '@graph': [{ type: 'software_Package', name: 'a', software_packageUrl: 'pkg:npm/a@1' }, ...graph] }));
  const statement = (name: string, ...products: (string | Record<string, unknown>)[]): Record<string, unknown> => ({ vulnerability: { name }, products: products.map((product) => (typeof product === 'string' ? { '@id': product } : product)), status: 'under_investigation' });
  const vexFile = (...statements: Record<string, unknown>[]): string => write(bytesOf(JSON.stringify({ '@context': 'https://openvex.dev/ns/v0.2.0', '@id': 'https://example.org/vex', author: 'a', timestamp: '2026-01-01T00:00:00Z', version: 1, statements })));
  const vexOf = (...statements: [string, string][]): string => vexFile(...statements.map(([name, product]) => statement(name, product)));
  const unmatched = (vex: string, ...products: string[]): string => products.map((product) => `Warning: ${vex.split('/').at(-1) ?? ''}: ${product} matches no package\n`).join('');
  const agree = async (vex: string[], bytes: Buffer): Promise<string> => {
    const result = await convert([...vex.flatMap((path) => ['--vex', path]), '-o', '-'], { stdin: [bytes] });
    assert.equal(result.code, 0);
    return result.err;
  };

  it('gives the warnings of the VEX fixtures, from a file and from standard input', async () => {
    const vex = ['--vex', repoPath('fixtures', 'vex', 'vendor.openvex.json'), '--vex', repoPath('fixtures', 'vex', 'distributor.openvex.json')];
    for (const how of ['file', 'one-byte chunks'] as const) {
      const result = await page(Buffer.from(fixture('vex/sbom.spdx.json')), how, vex);
      assert.deepEqual([result.code, result.err], [0, [
        'Warning: vendor.openvex.json: pkg:npm/epsilon@5.0.1 matches no package',
        'Warning: vendor.openvex.json: pkg:npm/zeta matches no package',
        'Warning: vendor.openvex.json: a product without a package URL matches no package',
        '',
      ].join('\n')], how);
    }
  });

  it('follows the order of the statements and their products, not the order of the vulnerabilities of the document', async () => {
    const vex = vexFile(statement('GHSA-x', 'pkg:npm/x@1'), statement('GHSA-y', 'pkg:npm/y2@1', 'pkg:npm/y1@1'));
    const document = documentOf(vulnerability('GHSA-y'), vulnerability('GHSA-x'));
    assert.equal(await agree([vex], document), unmatched(vex, 'pkg:npm/x@1', 'pkg:npm/y2@1', 'pkg:npm/y1@1'));
  });

  it('names each product as its statement wrote it, whatever vulnerabilities the document holds', async () => {
    const vex = vexOf(['GHSA-1', 'pkg:npm/Foo@1'], ['GHSA-2', 'pkg:npm/foo@1']);
    const apart = documentOf();
    const sharingCve = documentOf(vulnerability('GHSA-1', 'CVE-2026-0001'), vulnerability('GHSA-2', 'CVE-2026-0001'));
    const eachSpelling = unmatched(vex, 'pkg:npm/Foo@1', 'pkg:npm/foo@1');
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

  it('writes one line per unmatched product, in statement order, for shared CVEs, aliases, two files, and products without a package URL', async () => {
    const shared = vexOf(['GHSA-late', 'pkg:npm/late@1'], ['CVE-2026-0005', 'pkg:npm/middle@1'], ['GHSA-first', 'pkg:npm/a@1']);
    const aliased = vexFile({ vulnerability: { name: 'GHSA-alias', aliases: ['CVE-2026-0001'] }, products: [{ '@id': 'pkg:npm/aliased@1' }, { '@id': 'pkg:npm/a@1' }], status: 'fixed' }, statement('CVE-2026-0001', 'pkg:npm/aliased@1', 'pkg:npm/b@2'));
    const first = vexOf(['CVE-2026-0001', 'pkg:npm/one@1']);
    const second = vexOf(['CVE-2026-0001', 'pkg:npm/two@1'], ['CVE-2026-0002', 'pkg:npm/one@1']);
    const withoutPurl = vexFile(statement('CVE-2026-0001', { identifiers: { cpe23: 'cpe:2.3:a:x:y:1:*:*:*:*:*:*:*' } }, 'urn:no-purl', 'pkg:npm/e'), { vulnerability: { name: 'CVE-2026-0002' }, status: 'fixed' });
    const cases: { name: string; vex: string[]; document: Buffer; err: string }[] = [
      { name: 'a shared CVE, through a vulnerability that no statement names', vex: [shared], document: documentOf(vulnerability('GHSA-first', 'CVE-2026-0001'), vulnerability('OSV-unnamed', 'CVE-2026-0001', 'CVE-2026-0002'), vulnerability('CVE-2026-0005'), vulnerability('GHSA-late', 'CVE-2026-0002'), vulnerability('OSV-other', 'CVE-2026-0009')), err: unmatched(shared, 'pkg:npm/late@1', 'pkg:npm/middle@1') },
      { name: 'an alias and a product claimed twice', vex: [aliased], document: documentOf(vulnerability('CVE-2026-0001'), vulnerability('GHSA-alias')), err: unmatched(aliased, 'pkg:npm/aliased@1', 'pkg:npm/b@2') },
      { name: 'two files that name one vulnerability', vex: [first, second], document: documentOf(vulnerability('CVE-2026-0002'), vulnerability('CVE-2026-0001')), err: unmatched(first, 'pkg:npm/one@1') + unmatched(second, 'pkg:npm/two@1', 'pkg:npm/one@1') },
      { name: 'products without a package URL', vex: [withoutPurl], document: documentOf(vulnerability('CVE-2026-0002')), err: unmatched(withoutPurl, 'a product without a package URL', 'urn:no-purl', 'pkg:npm/e') },
    ];
    for (const { name, vex, document, err } of cases) assert.equal(await agree(vex, document), err, name);
  });

  it('refuses a value too deep for JavaScript in an identifier of a package', async () => {
    const vex = vexOf(['CVE-2026-0001', 'pkg:npm/missing@1']);
    const bytes = bytesOf(`{"@graph":[{"type":"software_Package","externalIdentifier":[{"identifier":${'['.repeat(20000)}${']'.repeat(20000)}}]}]}`);
    const result = await page(bytes, 'file', ['--vex', vex]);
    assert.deepEqual([result.code, result.err], [2, TOO_DEEP]);
  });

  it('matches a product to a package by the purl key, case and qualifiers included, whatever comes between', async () => {
    const vex = vexOf(['CVE-2026-0001', 'pkg:NPM/a@1'], ['CVE-2026-0001', 'pkg:npm/A@1'], ['CVE-2026-0001', 'pkg:npm/b@2?arch=x']);
    const bytes = documentOf(vulnerability('CVE-2026-0001'), { type: 'software_Package', name: 'b', externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'packageUrl', identifier: 'pkg:npm/b@2?arch=x' }] });
    const result = await page(bytes, 'file', ['--vex', vex]);
    assert.deepEqual([result.code, result.err], [0, '']);
  });
});
