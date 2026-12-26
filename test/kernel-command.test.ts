import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { StreamError, inputWarnings, type ChunkSource } from '../src/convert/input.ts';
import { readBase, streamPage } from '../src/convert/kernel-stream.ts';
import { encoding } from '../src/kernel/index.ts';
import { newInstance } from '../src/kernel/node.ts';
import { embeddedJson, fixture, indentedByJsonParse, licenseTexts } from './fixture.ts';
import { kernel } from './support/kernel-asset.ts';
import { REFUSED } from './support/kernel-documents.ts';

const asset = kernel(), list = licenseTexts(), assets = { kernel: () => asset, licenseTexts: () => list };
const page = { title: 'T', css: '', js: '', graph: '', validator: '', notices: '{}' };
const bytesOf = (text: string): Buffer => Buffer.from(text);

async function converted(source: ChunkSource): Promise<{ html: string; warnings: string[] }> {
  let html = '';
  const { problems } = await streamPage({ source, page, assets, licenseTexts: true, vex: [], put: (text) => { html += text; } });
  return { html, warnings: inputWarnings(problems, 'the page', '') };
}

// The message of a refused input, of which nothing was written.
async function refusal(source: ChunkSource): Promise<string> {
  let writes = 0;
  const error: unknown = await streamPage({ source, page, assets, licenseTexts: true, vex: [], put: () => { writes += 1; } }).then(() => null, (thrown: unknown) => thrown);
  assert.ok(error instanceof StreamError, String(error));
  assert.equal(writes, 0);
  return error.message;
}

const refused = (text: string, advice: string): string => `The input is refused: ${text}. ${advice}`;
const PART = 'Check the program that wrote the input, because an SBOM needs less';
const PROPERTIES = 'If the object is the @context, write the URL of the context in its place. Else check the program that wrote the input, because an SBOM needs fewer';
// What is too much, the last start of the text that the place is of, and what to do.
const MESSAGES: Readonly<Record<string, readonly [text: string, place: string, advice: string]>> = {
  'a repeated name': ['an object has a property twice', '"b"', 'Keep only one of the two'],
  '101 types': ['more than 100 types of an object', '"t100"', PART],
  '65 levels': ['more than 64 objects and arrays inside each other', '[', PART],
  '257 properties': ['more than 256 properties in an object', '"k256"', PROPERTIES],
  '4,097 names': ['more than 4096 different names of properties', '"k4094"', 'Divide the document into smaller ones'],
  'a long name': ['more than 1024 bytes in the name of a property', '"kk', PART],
  'a long number': ['more than 64 characters in a number', ':1', PART],
  'a long id': ['more than 32768 bytes in an id', '"ii', PART],
  'a long string': ['more than 4194304 bytes in a string', '"ss', PART],
};

describe('the conversion with the kernel refuses an input, says where and what to do, and writes nothing', () => {
  for (const [name, [text]] of Object.entries(REFUSED)) {
    it(name, async () => {
      const [what, start, advice] = MESSAGES[name]!, at = text.lastIndexOf(start) + Number(start.startsWith(':'));
      assert.equal(await refusal([text]), refused(`${what}, at byte ${at}`, advice));
    });
  }

  it('a name that the root has twice', async () => {
    assert.equal(await refusal(['{"@graph":[],"a":1,"\\u0061":2}']), refused('an object has a property twice, at byte 19', 'Keep only one of the two'));
  });

  it('an input that ends in the middle, is not JSON, has no list of elements, or cannot be read', async () => {
    const cases: [ChunkSource, string][] = [
      [[], 'The input is not JSON'],
      [['{"@graph":[{"a":1},{"b":'], 'The input is not JSON'],
      [['{"@graph":[]} x'], 'The input is not JSON'],
      [['[]'], 'The root must be an object'],
      [['{"a":1}'], '@graph must be an array'],
      [['{"type":"Person","spdxId":"urn:p"}'], '@graph must be an array'],
      [['{"@graph":[{},1]}'], 'Each item of @graph must be an object'],
      [(async function* () { yield '{"@graph":['; throw new Error('the disk is gone'); })(), 'Cannot read the input'],
    ];
    for (const [source, message] of cases) assert.equal(await refusal(source), message);
  });

  it('an older document, with its name before the message', async () => {
    await assert.rejects(readBase('old\n.json', ['{"@graph":[{"a":1,"a":2}]}'], assets), new StreamError(`old\\u000a.json: ${refused('an object has a property twice, at byte 18', 'Keep only one of the two')}`));
  });
});

describe('the conversion with the kernel', () => {
  const TEXT = '\uFEFF{"@context":"c","@graph":[{"type":"simplelicensing_LicenseExpression","simplelicensing_licenseExpression":"MIT","a":"\\"日本😀\\ud83d\\ude00\\\\","n":[-1.5e3,12345678901234567890,true,null]},{}]}';

  it('writes the same page however the input is cut', async () => {
    const bytes = bytesOf(TEXT), whole = await converted([bytes]);
    assert.equal(await embeddedJson(whole.html), indentedByJsonParse(bytes));
    assert.match(whole.html, /id="license-texts">\{"version":"[^"]+","texts":\{"MIT":/);
    assert.deepEqual(whole.warnings, ['1 number in the input cannot be stored exactly, and the page contains a different value']);
    assert.deepEqual(await converted(Array.from(bytes, (byte) => Uint8Array.of(byte))), whole, 'pieces of one byte');
    for (let at = 0; at <= bytes.length; at += 1) assert.deepEqual(await converted([bytes.subarray(0, at), bytes.subarray(at)]), whole, `cut at ${at}`);
  });

  it('replaces each lone surrogate, and says how many', async () => {
    const { html, warnings } = await converted(['{"@graph":[{"a":"x\\ud800","b":"\\udc00\\ud83d\\ude00"}]}']);
    assert.deepEqual(JSON.parse(await embeddedJson(html)), { '@graph': [{ a: 'x\ufffd', b: '\ufffd😀' }] });
    assert.deepEqual(warnings, ['the input contained 2 characters of which only one half was written (a lone surrogate such as \\ud800), replaced with U+FFFD']);
  });

  it('keeps a character of two halves whole in a string of more than one piece', async () => {
    for (const before of [0, 1]) {
      const text = `{"@graph":[{"a":"${'x'.repeat(before)}${'😀'.repeat(600_000)}"}]}`;
      const { html, warnings } = await converted([text]);
      assert.deepEqual([warnings, await embeddedJson(html) === indentedByJsonParse(bytesOf(text))], [[], true]);
    }
  });

  it('writes the module, the document and the older one before the program, under a policy that lets the module run', async () => {
    const { base, warnings } = await readBase('old "1".json', ['{"@graph":[{"a":1}]}'], assets);
    let html = '';
    await streamPage({ source: [TEXT], page, assets, diff: base, licenseTexts: false, vex: [], put: (text) => { html += text; } });
    assert.deepEqual([warnings, Array.from(html.matchAll(/<script [^>]*?id="([^"]*)"/g), ([, id]) => id)], [[], ['kernel', 'image', 'diff-base', 'license-notices', 'graph-script', 'validator-script', 'app-script']]);
    assert.match(html, /script-src 'unsafe-inline' 'wasm-unsafe-eval';/);
    assert.match(html, /id="diff-base" data-name="old &quot;1&quot;.json">/);
    assert.deepEqual(JSON.parse(await embeddedJson(html, 'base')), { '@graph': [{ a: 1 }] });
  });

  it('writes two pages at once, whose pieces arrive in turn, as it writes each alone', async () => {
    const texts = [fixture('rich-sample.spdx.json'), fixture('vex/sbom.spdx.json')];
    async function* slowly(text: string): AsyncGenerator<string> {
      for (let at = 0; at < text.length; at += 5000) {
        await new Promise((resolve) => setImmediate(resolve));
        yield text.slice(at, at + 5000);
      }
    }
    const alone = [];
    for (const text of texts) alone.push(await converted([text]));
    assert.deepEqual(await Promise.all(texts.map((text) => converted(slowly(text)))), alone);
  });

  it('ends at an error of write in the middle of the data, reads the next document, and passes the same error on', async () => {
    const failure = new RangeError('the disk is full');
    for (const failing of [1, 2, 3, 4]) {
      let writes = 0;
      await assert.rejects(streamPage({ source: [TEXT], page, assets, licenseTexts: true, vex: [], put: async () => { if ((writes += 1) === failing) throw failure; } }), (error) => error === failure);
      assert.equal(writes, failing);
    }
    assert.equal(await embeddedJson((await converted([TEXT])).html), indentedByJsonParse(bytesOf(TEXT)));
  });

  const many = (count: number): string => JSON.stringify({ '@graph': Array.from({ length: count }, (_, i) => ({ type: 'software_File', spdxId: `urn:f/${i}`, name: `file ${i * 7919}` })) });

  it('lets other work run between its steps, also for an input in one piece', async () => {
    let turns = 0, isOver = false;
    const count = (): void => { turns += 1; if (!isOver) setImmediate(count); };
    setImmediate(count);
    await converted([many(200_000)]);
    isOver = true;
    assert.ok(turns > 5, `${turns} turns`);
  });

  it('gives the image and the elements in small steps', () => {
    const reading = encoding(newInstance());
    reading.add(bytesOf(many(200_000)));
    reading.end();
    const elements = [...reading.elements('software_File')], pieces = [...reading.image()].map(({ length }) => length);
    assert.deepEqual([elements.flat().length, Math.max(...elements.map((some) => JSON.stringify(some).length)) < 70_000], [200_000, true]);
    assert.ok(Math.max(...pieces) <= 2 << 20 && pieces.length > 5, `${pieces.length} pieces of at most ${Math.max(...pieces)} bytes`);
  });

  it('frees its memory', async () => {
    setFlagsFromString('--expose-gc');
    const gc = runInNewContext('gc') as () => void, text = many(100_000);
    const held = async (): Promise<number> => {
      await converted([text]);
      await new Promise((resolve) => setImmediate(resolve));
      gc();
      const { external, arrayBuffers } = process.memoryUsage();
      return (external + arrayBuffers) / 2 ** 20;
    };
    const first = await held();
    for (let i = 0; i < 5; i += 1) await held();
    const last = await held();
    assert.ok(last - first < 10, `${first} MiB, then ${last} MiB`);
  });
});
