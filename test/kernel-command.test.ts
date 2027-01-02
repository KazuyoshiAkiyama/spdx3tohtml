import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { loadAssets, StartError } from '../src/assets.ts';
import { StreamError, inputWarnings, type ChunkSource } from '../src/convert/input.ts';
import { rehash } from '../src/cli/verification-code.ts';
import { readBase, streamPage } from '../src/convert/stream.ts';
import { encoding } from '../src/kernel/index.ts';
import { newInstance } from '../src/kernel/node.ts';
import { parseDocument } from '../src/model/document.ts';
import { LICENSES_READ } from '../src/model/license-texts.ts';
import type { VexStatement } from '../src/model/vex.ts';
import { embeddedJson, fixture, indented, indentedByJsonParse, repoPath } from './fixture.ts';
import { REFUSED } from './support/kernel-documents.ts';
import { recomputeVerificationCodes } from './today/verification-code.ts';
import { cpuTime } from './support/cpu-time.ts';

const assets = loadAssets(repoPath('dist')), kernel = assets.kernel();
const page = { title: 'T', css: '', js: '', graph: '', validator: '', notices: '{}' };
const bytesOf = (text: string): Buffer => Buffer.from(text);

async function converted(source: ChunkSource, given = assets): Promise<{ html: string; warnings: string[] }> {
  let html = '';
  const { problems } = await streamPage({ source, page, assets: given, licenseTexts: true, vex: [], put: (text) => { html += text; } });
  return { html, warnings: inputWarnings(problems!, 'the page', '') };
}

// The message of a refused input, of which nothing was written.
async function refusal(source: ChunkSource, given = assets): Promise<string> {
  let writes = 0;
  const error: unknown = await streamPage({ source, page, assets: given, licenseTexts: true, vex: [], put: () => { writes += 1; } }).then(() => null, (thrown: unknown) => thrown);
  assert.ok(error instanceof StreamError, String(error));
  assert.equal(writes, 0);
  return error.message;
}

// The kernel with other functions in the place of some of its own.
const changed = (exports: Record<string, unknown>): typeof assets => ({ ...assets, kernel: () => ({ ...kernel, start: () => ({ exports: { ...kernel.start().exports, ...exports } }) as WebAssembly.Instance }) });

const notJson = (at: number): string => `The input is not JSON, at byte ${at}. Correct it there, or write the file again if it is not complete`;
const refused = (text: string, advice: string): string => `The input is refused: ${text}. ${advice}`;
const PART = 'No SBOM needs this much, so report it to the maker of the program that wrote the input';
const PROPERTIES = 'If the object is the @context, replace it with the URL of the context. Otherwise report it to the maker of the program that wrote the input, because no SBOM needs this many';
// `place`: the message gives the byte of its last occurrence.
const MESSAGES: Readonly<Record<string, readonly [text: string, place: string, advice: string]>> = {
  'a repeated name': ['an object has a property twice', '"b"', 'Keep only one of the two'],
  '101 types': ['more than 100 types of an object', '"t100"', PART],
  '65 levels': ['more than 64 objects and arrays inside each other', '[', PART],
  '257 properties': ['more than 256 properties in an object', '"k256"', PROPERTIES],
  '4,097 names': ['more than 4096 different names of properties', '"k4094"', PART],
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
      [[], notJson(0)],
      [['{"@graph":[{"a":1},{"b":'], notJson(24)],
      [['{"@graph":[]} x'], notJson(14)],
      [['\uFEFF\uFEFF{"@graph":[]}'], notJson(3)],
      [['[]'], 'The root must be an object'],
      [['{"a":1}'], '@graph must be an array'],
      [['{"type":"Person","spdxId":"urn:p"}'], '@graph must be an array'],
      [['{"@graph":[{},1]}'], 'Each item of @graph must be an object, and item 2 is not'],
      [[new Uint8Array(8).buffer as unknown as Uint8Array], 'A piece of the input is neither a Uint8Array nor a string. Give each piece as one of the two'],
      [(async function* () { yield '{"@graph":['; throw new Error('the disk is gone'); })(), 'Cannot read the input'],
    ];
    for (const [source, message] of cases) assert.equal(await refusal(source), message);
  });

  it('a kernel that stops because its memory is full or it has a fault', async () => {
    const stopping = changed({ image_next: () => { throw new WebAssembly.RuntimeError('unreachable'); } });
    await assert.rejects(converted(['{"@graph":[]}'], stopping), (error: Error) => error instanceof StreamError && error.message.startsWith('spdx3tohtml stopped. '));
    await assert.rejects(readBase('old.json', ['{"@graph":[]}'], stopping), /^Error: old\.json: spdx3tohtml stopped\. /);
  });

  it('a Node.js in which WebAssembly cannot start', async (t) => {
    const { Instance } = WebAssembly;
    t.after(() => { WebAssembly.Instance = Instance; });
    WebAssembly.Instance = class { constructor() { throw new RangeError('Cannot allocate Wasm memory'); } } as unknown as typeof Instance;
    await assert.rejects(converted(['{"@graph":[]}']), StartError);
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

  it('moves a whole-number key of the root to the front, as JSON.parse does', async () => {
    assert.equal(await embeddedJson((await converted(['{"b":1,"7":2,"@graph":[]}'])).html), `${JSON.stringify({ 7: 2, b: 1, '@graph': [] }, null, 2)}\n`);
  });

  it('gives its hashes another random number for each document, before it reads', async () => {
    const seeds: unknown[] = [];
    let isRead = false;
    for (let i = 0; i < 2; i += 1) {
      const { seed, start_reading } = kernel.start().exports as Record<string, (value?: unknown) => unknown>;
      isRead = false;
      await converted(['{"@graph":[]}'], changed({
        seed: (value: unknown) => { assert.ok(!isRead); seeds.push(value); return seed!(value); },
        start_reading: () => { isRead = true; return start_reading!(); },
      }));
    }
    assert.equal(new Set(seeds).size, 2);
  });

  it('writes the module, the document and the older one after the program, under a policy that lets the module run', async () => {
    const { base, warnings } = await readBase('old "1".json', ['{"@graph":[{"a":1}]}'], assets);
    let html = '';
    await streamPage({ source: [TEXT], page, assets, diff: base, licenseTexts: false, vex: [], put: (text) => { html += text; } });
    assert.deepEqual([warnings, Array.from(html.matchAll(/<script [^>]*?id="([^"]*)"/g), ([, id]) => id)], [[], ['app-script', 'kernel', 'image', 'diff-base', 'license-notices', 'graph-script', 'validator-script']]);
    assert.match(html, /script-src 'unsafe-inline' 'wasm-unsafe-eval';/);
    assert.match(html, /id="diff-base" data-name="old &quot;1&quot;.json">/);
    assert.deepEqual(JSON.parse(await embeddedJson(html, 'base')), { '@graph': [{ a: 1 }] });
  });

  it('finds the package of a VEX statement by an identifier that is an element of another class too', async () => {
    const text = JSON.stringify({ '@graph': [
      { type: ['ExternalIdentifier', 'software_File'], spdxId: 'i', externalIdentifierType: 'packageUrl', identifier: 'pkg:npm/a@1' }, { type: 'software_Package', spdxId: 'p', externalIdentifier: ['i'] },
    ] });
    const products = ['a', 'b'].map((label) => ({ label, purls: [`pkg:npm/${label}@1`] })) as unknown as VexStatement['products'];
    const vex: VexStatement[] = [{ source: 's', vulnerability: 'CVE-1', aliases: [], status: 'fixed', products, justification: '', notes: '', impact: '', action: '', time: '' }];
    const { unmatched } = await streamPage({ source: [text], page, assets, licenseTexts: false, vex, put: () => {} });
    assert.deepEqual(unmatched.map(({ label }) => label), ['b']);
  });

  it('writes two pages at once, whose pieces arrive in turn, as it writes each alone', async () => {
    const texts = [fixture('yocto-like-sample.spdx.json'), fixture('vex/sbom.spdx.json')];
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

  it('lets other work run after each step that ends late, also while it reads an input in one piece', async (t) => {
    const text = `${' '.repeat(20 << 20)}${many(40_000)}`, reading = encoding(newInstance());
    reading.add(bytesOf(text));
    const steps = [reading.end(), reading.refuseRing(), reading.image()].map((some) => [...some].length);
    let now = 0, turnsOfReading = 0;
    t.mock.method(performance, 'now', () => (now += 10));
    const { mock } = t.mock.method(globalThis, 'setImmediate');
    await streamPage({ source: [text], page, assets, licenseTexts: false, vex: [], put: () => { turnsOfReading ||= mock.callCount(); } });
    // The program reads 1 MiB in a step.
    assert.deepEqual([turnsOfReading, mock.callCount() - turnsOfReading], [Math.ceil(text.length / (1 << 20)) + steps[0]! + steps[1]!, steps[2]]);
    assert.ok(steps.every((count) => count > 1), String(steps));
  });

  it('gives the image and the elements in small steps', () => {
    const reading = encoding(newInstance());
    reading.add(bytesOf(many(200_000)));
    [...reading.end()];
    const elements = [...reading.elements('software_File', ['spdxId', 'name'])].map((some) => some.elements), pieces = [...reading.image()].map(({ length }) => length);
    assert.deepEqual([elements.flat().length, Math.max(...elements.map((some) => JSON.stringify(some).length)) < 70_000], [200_000, true]);
    assert.ok(Math.max(...pieces) <= 2 << 20 && pieces.length > 5, `${pieces.length} pieces of at most ${Math.max(...pieces)} bytes`);
  });

  it('reads only the named properties of an element', () => {
    const reading = encoding(newInstance()), license = { type: 'simplelicensing_LicenseExpression', simplelicensing_licenseExpression: 'MIT' };
    reading.add(bytesOf(JSON.stringify({ '@graph': [{ comment: 'x', ...license }, {}, { type: license.type }] })));
    [...reading.end()];
    assert.deepEqual([...reading.elements(license.type, LICENSES_READ.properties)], [{ nodes: new Uint32Array([0, 2]), elements: [license, { type: license.type }] }]);
  });

  it('frees its memory', async () => {
    setFlagsFromString('--expose-gc');
    const gc = runInNewContext('gc') as () => void, text = many(100_000);
    const held = async (): Promise<number> => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      gc();
      const { external, arrayBuffers } = process.memoryUsage();
      return (external + arrayBuffers) / 2 ** 20;
    };
    // Node frees buffers in the background after a collection, on a busy computer much later. What leaks stays after each collection.
    const least = async (isEnough: (now: number) => boolean): Promise<number> => {
      let now = await held();
      for (let i = 0; i < 100 && !isEnough(now); i += 1) now = Math.min(now, await held());
      return now;
    };
    await converted([text]);
    let settled = Infinity;
    const first = await least((now) => { const isSame = Math.abs(settled - now) < 0.01; settled = now; return isSame; });
    for (let i = 0; i < 6; i += 1) await converted([text]);
    const last = await least((now) => now - first < 2);
    assert.ok(last - first < 2, `${first} MiB, then ${last} MiB`);
  });
});

describe('rehash with the kernel', () => {
  const SHA1 = 'a'.repeat(40), STALE = '0'.repeat(40);
  const document = (files: number, code: object = {}): string => JSON.stringify({ '@graph': [
    { type: 'software_Package', spdxId: 'urn:p', verifiedUsing: [{ type: 'PackageVerificationCode', algorithm: 'sha1', hashValue: STALE, ...code }] },
    { type: 'Relationship', spdxId: 'urn:r', relationshipType: 'contains', from: 'urn:p', to: Array.from({ length: files }, (_, i) => `urn:f/${i}`) },
    ...Array.from({ length: files }, (_, i) => ({ type: 'software_File', spdxId: `urn:f/${i}`, verifiedUsing: [{ type: 'Hash', algorithm: 'sha1', hashValue: SHA1 }] })),
  ] });
  async function written(source: ChunkSource, given = assets): Promise<{ text: string; pieces: number; result: Awaited<ReturnType<typeof rehash>> }> {
    const result = await rehash(source, given), pieces: Uint8Array[] = [];
    await result.write(async (piece) => { pieces.push(piece as Uint8Array); });
    return { text: Buffer.concat(pieces).toString(), pieces: pieces.length, result };
  }

  it('replaces a lone surrogate, and says so', async () => {
    const { text, result } = await written(['{"@graph":[{"a":"x\\ud800"}]}']);
    assert.deepEqual([JSON.parse(text), result.problems], [{ '@graph': [{ a: 'x\ufffd' }] }, { replaced: false, halves: 1, inexactNumbers: 0 }]);
  });

  it('takes the class of an element with several types as today', async () => {
    const both = ['software_Package', 'software_File'], { '@graph': graph } = JSON.parse(document(3)) as { '@graph': Record<string, unknown>[] };
    const typed = (node: Record<string, unknown>, type: unknown): object => ({ ...node, type });
    const [holder, relationship, first, ...rest] = graph, documents = [
      [holder!, relationship!, typed(first!, both), ...rest], [holder!, relationship!, typed(first!, ['software_File', 'ai_AIPackage']), ...rest], [holder!, relationship!, typed(first!, ['x_Own', 'software_File']), ...rest],
      [typed(holder!, both), relationship!, first!, ...rest], [typed(holder!, ['Person', 'software_Package']), relationship!, first!, ...rest],
    ].map((graph) => JSON.stringify({ '@graph': graph }));
    const recomputed: number[] = [];
    for (const text of documents) {
      const today = recomputeVerificationCodes(parseDocument(text)), { text: output, result } = await written([text]);
      assert.deepEqual([output, result.recomputed, result.changed, result.skipped], [indented(today.document), today.recomputed, today.changed, today.skipped]);
      recomputed.push(result.recomputed);
    }
    assert.deepEqual(recomputed, [1, 1, 1, 0, 1]);
  });

  it('refuses a change that takes the document over a limit, and writes nothing', async () => {
    const many = Object.fromEntries(Array.from({ length: 254 }, (_, i) => [`k${i}`, 0]));
    let writes = 0;
    const result = await rehash([document(1, { hashValue: undefined, ...many })], assets);
    await assert.rejects(result.write(async () => { writes += 1; }), new StreamError(`The output is refused: more than 256 properties in an object, with the new package verification codes. ${PART}`));
    assert.equal(writes, 0);
  });

  it('refuses codes that JavaScript writes longer than a string can be', async (t) => {
    const text = document(1);
    t.mock.method(JSON, 'stringify', () => { throw new RangeError('Invalid string length'); });
    await assert.rejects(rehash([text], assets), new StreamError(refused('the properties of one element have more than 512 MB', PART)));
  });

  it('says that it stopped when the kernel stops, while it computes and while it writes, and passes an error of the output on', async () => {
    const trap = (): never => { throw new WebAssembly.RuntimeError('unreachable'); };
    await assert.rejects(rehash([document(1)], changed({ elements_of_next: trap })), /^Error: spdx3tohtml stopped\. /);
    const result = await rehash([document(1)], changed({ export_next: trap }));
    await assert.rejects(result.write(async () => {}), (error: Error) => error instanceof StreamError && error.message.startsWith('spdx3tohtml stopped. '));
    const failure = new Error('the disk is full');
    await assert.rejects((await rehash([document(1)], assets)).write(async () => { throw failure; }), (error) => error === failure);
  });

  it('walks each relationship once, however often its `from` leads to it', async () => {
    const count = 5000, many = (name: string): string[] => Array.from({ length: count }, (_, i) => `urn:${name}/${i}`), directories = many('d'), start = cpuTime();
    const { '@graph': graph } = JSON.parse(document(count)) as { '@graph': object[] };
    const text = JSON.stringify({ '@graph': [...graph,
      ...directories.map((spdxId) => ({ type: 'software_File', spdxId, software_fileKind: 'directory' })),
      { type: 'Relationship', spdxId: 'urn:s', relationshipType: 'contains', from: [...Array<string>(count).fill('urn:p'), ...directories], to: [...directories, ...many('f')] },
    ] });
    assert.equal((await rehash([text], assets)).recomputed, 1);
    assert.ok(cpuTime() - start < 1000);
  });

  it('asks once for a node that many files name', async () => {
    const asked: number[] = [], { exports } = kernel.start(), { input, elements_named } = exports as Record<string, (length?: number) => number>;
    let length = 0;
    const counting = changed({ ...exports, input: (bytes: number) => input!(length = bytes), elements_named: () => { asked.push(length); return elements_named!(); } });
    const { '@graph': graph } = JSON.parse(document(3000)) as { '@graph': Record<string, unknown>[] };
    const text = JSON.stringify({ '@graph': [...graph.map((node) => (node['type'] === 'software_File' ? { ...node, verifiedUsing: ['_:h'] } : node)), { type: 'Hash', '@id': '_:h', algorithm: 'sha1', hashValue: SHA1 }] });
    const { recomputed, skipped } = await rehash([text], counting);
    assert.deepEqual([recomputed, skipped, asked.length > 2, asked.filter((bytes) => bytes > 0).length], [1, [], true, 1]);
  });

  it('finds the hashes of files that are nodes with long ids', async () => {
    const id = (i: number): string => `urn:${'h'.repeat(100)}/${i}`, { '@graph': graph } = JSON.parse(document(3000)) as { '@graph': Record<string, unknown>[] };
    const text = JSON.stringify({ '@graph': [...graph.map((node, i) => (node['type'] === 'software_File' ? { ...node, verifiedUsing: [id(i)] } : node)), ...graph.map((_, i) => ({ type: 'Hash', spdxId: id(i), algorithm: 'sha1', hashValue: SHA1 }))] });
    const { recomputed, skipped } = await rehash([text], assets);
    assert.deepEqual([recomputed, skipped], [1, []]);
  });

  it('computes and writes in steps, and lets other work run between them', async (t) => {
    let now = 0;
    t.mock.method(performance, 'now', () => (now += 10));
    const { mock } = t.mock.method(globalThis, 'setImmediate');
    const turns = async (text: string): Promise<number> => {
      const before = mock.callCount();
      assert.ok((await rehash([text], assets)).recomputed > 0);
      return mock.callCount() - before;
    };
    const text = document(1), one = await turns(text), [stale] = /\{"type":"PackageVerificationCode".*?\}/.exec(text)!, [holder] = /\{"type":"software_Package".*?\]\}/.exec(text)!;
    assert.ok(await turns(document(20_000)) > one + 10);
    // One after each code, and one after each package.
    assert.ok(await turns(text.replace(stale, Array(50).fill(stale).join())) >= one + 49);
    assert.ok(await turns(text.replace(holder, Array(50).fill(holder).join())) >= one + 98);
    const result = await rehash([document(20_000)], assets), computed = mock.callCount();
    let pieces = 0;
    await result.write(async (piece) => { pieces += 1; assert.ok(piece.length < 2 << 20); });
    assert.ok(pieces > 3 && mock.callCount() - computed > 3, `${pieces} pieces`);
  });
});
