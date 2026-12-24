import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { documentWriter, gzipBase64Pack, partsInHtml, readParts, PartsError, takePartsFromDocument, type JsonObject, type Pack, type RawPart } from '../src/parts/index.ts';
import { gzipBase64PackLevel9 } from '../src/parts/node.ts';

const DAMAGED = new PartsError('The parts of the document are incomplete or damaged');
const asObject = (value: object): object => value;
const root = (count: number) => ({ version: '1', count: String(count), attributes: {}, json: '{"@graph":[]}' });
const body = async (gaps: unknown, elements: unknown[], count = elements.length): Promise<RawPart> =>
  ({ group: 'g', encoding: 'gzip+base64', count: String(count), data: await gzipBase64PackLevel9(JSON.stringify([gaps, ...elements])) });

async function written(elements: JsonObject[], options: { doc?: string; rootId?: string; groupOf?: (element: JsonObject) => string; pack?: Pack; partCharacters?: number; packsInFlight?: number; root?: JsonObject; extra?: Record<string, string> } = {}): Promise<{ html: string; count: number }> {
  let html = '';
  const writer = documentWriter({ doc: options.doc ?? 'd', rootId: options.rootId ?? 'r', groupOf: options.groupOf ?? (() => 'g'), pack: options.pack ?? gzipBase64PackLevel9, put: (text) => { html += text; }, partCharacters: options.partCharacters, packsInFlight: options.packsInFlight });
  for (const element of elements) await writer.add(element);
  const count = await writer.end(options.root ?? { '@graph': elements }, options.extra);
  return { html, count };
}

describe('the parts', () => {
  it('give back the elements in input order through the page, whichever pack wrote them, with the root after every part', async () => {
    const elements = Array.from({ length: 50 }, (_, at) => ({ at, group: 'abc'.charAt(at % 3), text: 'x'.repeat(at) }));
    for (const pack of [gzipBase64Pack, gzipBase64PackLevel9]) {
      const { html, count } = await written(elements, { groupOf: (element) => String(element['group']), pack, partCharacters: 200, root: { x: '</script>', '@graph': elements }, extra: { 'data-name': 'a"<&>' } });
      const found = partsInHtml(html, 'd', 'r');
      assert.ok(found.parts.length > 3);
      assert.equal(count, elements.length);
      assert.deepEqual(await readParts(found, asObject), { root: '{"x":"\\u003c/script\\u003e","@graph":[]}', elements });
      assert.deepEqual(found.root?.attributes, { 'data-name': 'a"<&>' });
      assert.match(html, / data-name="a&quot;&lt;&amp;&gt;"/);
      assert.ok(html.lastIndexOf('class="jsonld-part"') < html.indexOf(' id="r"'));
    }
  });

  it('put one element larger than a part in a part of its own', async () => {
    const { html } = await written([{ text: 'a long element' }], { partCharacters: 10 });
    assert.deepEqual([...html.matchAll(/data-count="(\d+)" data-json="(\d+)"/g)].map(([, count, json]) => [Number(count), Number(json)]), [[1, '[[0],{"text":"a long element"}]'.length]]);
  });

  it('refuse keys that are not 0 to n - 1, a part whose count differs, and a total that differs', async () => {
    const cases: [string, RawPart[], number][] = [
      ['duplicate', [await body([0, 0], [{}, {}])], 2],
      ['hole', [await body([0, 2], [{}, {}])], 3],
      ['beyond the count', [await body([0, 2], [{}, {}])], 2],
      ['negative', [await body([-1, 1], [{}, {}])], 2],
      ['keys that do not rise inside a part', [await body([2, -1], [{}, {}]), await body([0], [{}])], 3],
      ['not an integer', [await body([0.5, 1], [{}, {}])], 2],
      ['a duplicate across parts', [await body([0], [{}]), await body([0], [{}])], 2],
      ['a part count', [await body([0, 1], [{}, {}], 3)], 2],
      ['a total', [await body([0, 1], [{}, {}])], 3],
      ['a gap missing', [await body([0], [{}, {}])], 2],
      ['an element that is not one', [await body([0], [1])], 1],
      ['a body that is not an array', [{ group: 'g', encoding: 'gzip+base64', count: '0', data: await gzipBase64PackLevel9('{}') }], 0],
      ['a body that is not JSON', [{ group: 'g', encoding: 'gzip+base64', count: '0', data: await gzipBase64PackLevel9('[[],') }], 0],
      ['no count on a part', [{ ...await body([0], [{}]), count: undefined }], 1],
      ['a count that is not a number', [{ ...await body([0], [{}]), count: '1e0' }], 1],
      ['a count past the length of an array', [{ ...await body([0], [{}]), count: '4294967296' }], 1],
    ];
    for (const [name, parts, count] of cases) await assert.rejects(readParts({ root: root(count), parts }, asObject), DAMAGED, name);
    await assert.rejects(readParts({ root: { ...root(1), count: undefined }, parts: [await body([0], [{}])] }, asObject), DAMAGED);
    await assert.rejects(readParts({ root: { ...root(1), count: '4294967296' }, parts: [await body([0], [{}])] }, asObject), DAMAGED);
    assert.deepEqual((await readParts({ root: root(3), parts: [await body([1], [{ b: 1 }]), await body([0, 2], [{ a: 1 }, { c: 1 }])] }, asObject)).elements, [{ a: 1 }, { b: 1 }, { c: 1 }]);
  });

  it('refuse another version and a missing root before they decode a part', async () => {
    let decoded = false;
    const parts = function* (): Generator<RawPart> {
      decoded = true;
      yield { group: 'g', encoding: 'gzip+base64', count: '0', data: '' };
    };
    await assert.rejects(readParts({ root: { ...root(0), version: '2' }, parts: parts() }, asObject), new PartsError('The document has parts of version 2, and this reader reads version 1'));
    await assert.rejects(readParts({ root: null, parts: parts() }, asObject), new PartsError('The document has no root'));
    assert.equal(decoded, false);
  });

  it('refuse broken base64, broken gzip and an unknown encoding', async () => {
    const valid = await body([0], [{}]);
    const invalid = new PartsError('A part is not valid gzip+base64');
    await assert.rejects(readParts({ root: root(1), parts: [{ ...valid, data: 'not*base64' }] }, asObject), invalid);
    await assert.rejects(readParts({ root: root(1), parts: [{ ...valid, data: valid.data.slice(0, 20) }] }, asObject), invalid);
    await assert.rejects(readParts({ root: root(1), parts: [{ ...valid, data: btoa('not gzip') }] }, asObject), invalid);
    await assert.rejects(readParts({ root: root(1), parts: [{ ...valid, encoding: 'br' }] }, asObject), new PartsError('A part has an unknown encoding: br'));
    await assert.rejects(readParts({ root: root(1), parts: [{ ...valid, encoding: undefined }] }, asObject), new PartsError('A part has an unknown encoding: undefined'));
  });

  it('are written in the order of one pack at a time when four pack at once and later packs finish first', async () => {
    const elements = Array.from({ length: 40 }, (_, at) => ({ at, group: 'ab'.charAt(at % 2), text: 'x'.repeat(at) }));
    const options = { groupOf: (element: JsonObject) => String(element['group']), partCharacters: 100 };
    let started = 0;
    let running = 0;
    let most = 0;
    const finished: number[] = [];
    const slowFirst: Pack = async (text) => {
      const call = started++;
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 4 * (4 - (call % 4))));
      running -= 1;
      finished.push(call);
      return gzipBase64PackLevel9(text);
    };
    const serial = await written(elements, options);
    const overlapped = await written(elements, { ...options, pack: slowFirst, packsInFlight: 4 });
    assert.equal(overlapped.html, serial.html);
    assert.equal(most, 4);
    assert.notDeepEqual(finished, [...finished].sort((left, right) => left - right));
  });

  it('start a pack only while the packs in flight hold fewer characters than four parts, and read on only below that', async () => {
    const elements = Array.from({ length: 30 }, (_, at) => ({ at, text: 'x'.repeat(at === 10 || at === 11 ? 1000 : 60) }));
    let inFlight = 0;
    let mostBeforeStart = 0;
    let mostAfterAdd = 0;
    const pack: Pack = async (text) => {
      mostBeforeStart = Math.max(mostBeforeStart, inFlight);
      inFlight += text.length;
      await new Promise((resolve) => setTimeout(resolve, 2));
      inFlight -= text.length;
      return '';
    };
    const writer = documentWriter({ doc: 'd', rootId: 'r', groupOf: () => 'g', pack, put: () => {}, partCharacters: 100, packsInFlight: 4 });
    for (const element of elements) {
      await writer.add(element);
      mostAfterAdd = Math.max(mostAfterAdd, inFlight);
    }
    await writer.end({});
    assert.ok(mostBeforeStart < 400 && mostAfterAdd < 400, `${mostBeforeStart} and ${mostAfterAdd} characters in flight`);
    assert.ok(mostAfterAdd > 100, `${mostAfterAdd} characters in flight`);
  });

  it('reject with the error of a failed pack or put while other packs run, write nothing after it, and leave no rejection unhandled', async () => {
    const unhandled: unknown[] = [];
    const record = (reason: unknown): void => void unhandled.push(reason);
    process.on('unhandledRejection', record);
    try {
      const elements = Array.from({ length: 40 }, (_, at) => ({ at, text: 'x'.repeat(50) }));
      for (const failing of ['pack', 'put'] as const) {
        const failure = new Error(failing);
        let packs = 0;
        let puts = 0;
        const pack: Pack = async (text) => {
          packs += 1;
          if (packs === 1) await new Promise((resolve) => setTimeout(resolve, 20));
          else if (failing === 'pack') throw failure;
          return gzipBase64PackLevel9(text);
        };
        const put = (): unknown => (++puts === 2 && failing === 'put' ? Promise.reject(failure) : undefined);
        const writer = documentWriter({ doc: 'd', rootId: 'r', groupOf: () => 'g', pack, put, partCharacters: 100, packsInFlight: 4 });
        await assert.rejects((async () => {
          for (const element of elements) await writer.add(element);
          await writer.end({});
        })(), failure, failing);
        await new Promise((resolve) => setTimeout(resolve, 50));
        assert.equal(puts, failing === 'pack' ? 1 : 2, failing);
      }
    } finally {
      process.off('unhandledRejection', record);
    }
    assert.deepEqual(unhandled, []);
  });

  it('count the elements that they write, and write none for none', async () => {
    const { html, count } = await written([]);
    const found = partsInHtml(html, 'd', 'r');
    assert.deepEqual([count, found.parts], [0, []]);
    assert.deepEqual((await readParts(found, asObject)).elements, []);
  });

  it('are found in a page by the name of their document and the id of its root, among other scripts', async () => {
    let html = '<script type="application/json" id="config">{"a":1}</script>\n';
    for (const [doc, id, elements] of [['one', 'root-one', [{ a: 1 }, { b: 2 }]], ['two', 'root-two', [{ c: 3 }]]] as [string, string, JsonObject[]][]) {
      html += `${(await written(elements, { doc, rootId: id, groupOf: () => doc })).html}\n<script type="application/json" id="after-${doc}">[]</script>\n`;
    }
    const one = partsInHtml(html, 'one', 'root-one');
    const two = partsInHtml(html, 'two', 'root-two');
    assert.deepEqual([one.parts.map((part) => part.group), two.parts.map((part) => part.group)], [['one'], ['two']]);
    assert.deepEqual([(await readParts(one, asObject)).elements, (await readParts(two, asObject)).elements], [[{ a: 1 }, { b: 2 }], [{ c: 3 }]]);
    assert.deepEqual(partsInHtml(html, 'one', 'root-two').root?.count, '1');
    assert.equal(partsInHtml(html, 'three', 'root-three').root, null);
  });

  it('refuse a name of a document or a root id that an attribute or a selector cannot carry as it is, and a root attribute that the format sets', async () => {
    for (const name of ['', 'a b', 'a"b', 'a]b']) {
      await assert.rejects(written([], { doc: name }), PartsError, name);
      await assert.rejects(written([], { rootId: name }), PartsError, name);
      assert.throws(() => partsInHtml('', name, 'r'), PartsError, name);
      assert.throws(() => partsInHtml('', 'd', name), PartsError, name);
      assert.throws(() => takePartsFromDocument({ getElementById: () => null, querySelectorAll: () => [] }, name, 'r'), PartsError, name);
    }
    for (const name of ['data-version', 'data-count', 'id', 'data-a"b']) await assert.rejects(written([], { extra: { [name]: 'x' } }), PartsError, name);
  });

  it('are read from a document object, which loses each part script once the reader has its text', async () => {
    const elements = Array.from({ length: 20 }, (_, at) => ({ at, text: 'x'.repeat(at) }));
    const { html } = await written(elements, { groupOf: (element) => String(Number(element['at']) % 2), partCharacters: 50, extra: { 'data-name': 'n' } });
    const { document } = parseHTML(`<!DOCTYPE html><html><body>${html}</body></html>`);
    const scripts = [...document.querySelectorAll('script.jsonld-part')];
    const found = takePartsFromDocument(document, 'd', 'r');
    assert.ok(scripts.length > 2);
    assert.equal(found.partCount, scripts.length);
    assert.equal(found.jsonCharacters, scripts.reduce((sum, script) => sum + Number(script.getAttribute('data-json')), 0));
    assert.deepEqual(found.root?.attributes, { 'data-name': 'n' });
    assert.deepEqual(await readParts(found, asObject), { root: '{"@graph":[]}', elements });
    assert.equal(document.querySelectorAll('script.jsonld-part').length, 0);
  });

  it('are damaged when a part script names no whole number of characters of JSON', async () => {
    const { html } = await written([{ a: 1 }]);
    for (const json of ['', 'x', '-1', '1.5']) {
      const { document } = parseHTML(`<!DOCTYPE html><html><body>${html.replace(/data-json="\d+"/, `data-json="${json}"`)}</body></html>`);
      assert.throws(() => takePartsFromDocument(document, 'd', 'r'), DAMAGED, json);
    }
  });
});
