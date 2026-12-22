import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { partsInDocument, partsInHtml, partScript, partWriter, readParts, rootScript, gzipBase64, PartsError, type PackedPart, type RawPart } from '../src/parts/index.ts';
import { gzipBase64Level9 } from '../src/parts/node.ts';

const DAMAGED = new PartsError('The parts of the document are incomplete or damaged');
const asObject = (value: object): object => value;
const root = (count: number) => ({ version: '1', count: String(count), json: '{"@graph":[]}' });
const body = async (gaps: unknown, elements: unknown[], count = elements.length): Promise<RawPart> =>
  ({ group: 'g', encoding: 'gzip+base64', count: String(count), data: await gzipBase64Level9.pack(JSON.stringify([gaps, ...elements])) });
const input = (part: PackedPart): RawPart => ({ group: part.group, encoding: part.encoding, count: String(part.count), data: part.data });

describe('the parts', () => {
  it('give back the elements in input order through the page, whichever codec packed them', async () => {
    const elements = Array.from({ length: 50 }, (_, at) => ({ at, group: 'abc'.charAt(at % 3), text: 'x'.repeat(at) }));
    for (const codec of [gzipBase64, gzipBase64Level9]) {
      let html = '';
      const writer = partWriter((element: { group: string }) => element.group, codec, (part) => { html += partScript('d', part); }, 200);
      for (const element of elements) await writer.add(element);
      const count = await writer.end();
      html += rootScript('r', '{"x":"</script>","@graph":[]}', count, { 'data-name': 'a"<&>' });
      const { root: found, parts } = partsInHtml(html, 'd', 'r');
      assert.ok(parts.length > 3);
      const read = await readParts(found, parts, asObject);
      assert.deepEqual(read, { root: '{"x":"\\u003c/script\\u003e","@graph":[]}', elements });
      assert.match(html, / data-name="a&quot;&lt;&amp;&gt;"/);
    }
  });

  it('put one element larger than a part in a part of its own', async () => {
    const parts: PackedPart[] = [];
    const writer = partWriter(() => 'g', gzipBase64Level9, (part) => parts.push(part), 10);
    await writer.add({ text: 'a long element' });
    await writer.end();
    assert.deepEqual(parts.map(({ count, json }) => [count, json]), [[1, '[[0],{"text":"a long element"}]'.length]]);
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
      ['a body that is not an array', [{ group: 'g', encoding: 'gzip+base64', count: '0', data: await gzipBase64Level9.pack('{}') }], 0],
      ['a body that is not JSON', [{ group: 'g', encoding: 'gzip+base64', count: '0', data: await gzipBase64Level9.pack('[[],') }], 0],
      ['no count on a part', [{ ...await body([0], [{}]), count: undefined }], 1],
      ['a count that is not a number', [{ ...await body([0], [{}]), count: '1e0' }], 1],
      ['a count past the length of an array', [{ ...await body([0], [{}]), count: '4294967296' }], 1],
    ];
    for (const [name, parts, count] of cases) await assert.rejects(readParts(root(count), parts, asObject), DAMAGED, name);
    await assert.rejects(readParts({ ...root(1), count: undefined }, [await body([0], [{}])], asObject), DAMAGED);
    await assert.rejects(readParts({ ...root(1), count: '4294967296' }, [await body([0], [{}])], asObject), DAMAGED);
    assert.deepEqual((await readParts(root(3), [await body([1], [{ b: 1 }]), await body([0, 2], [{ a: 1 }, { c: 1 }])], asObject)).elements, [{ a: 1 }, { b: 1 }, { c: 1 }]);
  });

  it('refuse another version and a missing root before they decode a part', async () => {
    let decoded = false;
    const parts = function* (): Generator<RawPart> {
      decoded = true;
      yield { group: 'g', encoding: 'gzip+base64', count: '0', data: '' };
    };
    await assert.rejects(readParts({ ...root(0), version: '2' }, parts(), asObject), new PartsError('The document has parts of version 2, and this reader reads version 1'));
    await assert.rejects(readParts(null, parts(), asObject), new PartsError('The document has no root'));
    assert.equal(decoded, false);
  });

  it('refuse broken base64, broken gzip and an unknown encoding', async () => {
    const valid = await body([0], [{}]);
    const invalid = new PartsError('A part is not valid gzip+base64');
    await assert.rejects(readParts(root(1), [{ ...valid, data: 'not*base64' }], asObject), invalid);
    await assert.rejects(readParts(root(1), [{ ...valid, data: valid.data.slice(0, 20) }], asObject), invalid);
    await assert.rejects(readParts(root(1), [{ ...valid, data: btoa('not gzip') }], asObject), invalid);
    await assert.rejects(readParts(root(1), [{ ...valid, encoding: 'br' }], asObject), new PartsError('A part has an unknown encoding: br'));
    await assert.rejects(readParts(root(1), [{ ...valid, encoding: undefined }], asObject), new PartsError('A part has an unknown encoding: undefined'));
  });

  it('count the elements that they write, and write none for none', async () => {
    const parts: PackedPart[] = [];
    assert.equal(await partWriter(() => 'g', gzipBase64Level9, (part) => parts.push(part)).end(), 0);
    assert.deepEqual(parts, []);
    assert.deepEqual((await readParts(root(0), parts.map(input), asObject)).elements, []);
  });

  it('are found in a page by the name of their document and the id of its root, among other scripts', async () => {
    let html = '<script type="application/json" id="config">{"a":1}</script>\n';
    for (const [doc, id, elements] of [['one', 'root-one', [{ a: 1 }, { b: 2 }]], ['two', 'root-two', [{ c: 3 }]]] as const) {
      const writer = partWriter(() => doc, gzipBase64Level9, (part) => { html += partScript(doc, part); });
      for (const element of elements) await writer.add(element);
      const count = await writer.end();
      html += `${rootScript(id, '{"@graph":[]}', count)}\n<script type="application/json" id="after-${doc}">[]</script>\n`;
    }
    const one = partsInHtml(html, 'one', 'root-one');
    const two = partsInHtml(html, 'two', 'root-two');
    assert.deepEqual([one.parts.map((part) => part.group), two.parts.map((part) => part.group)], [['one'], ['two']]);
    assert.deepEqual([(await readParts(one.root, one.parts, asObject)).elements, (await readParts(two.root, two.parts, asObject)).elements], [[{ a: 1 }, { b: 2 }], [{ c: 3 }]]);
    assert.deepEqual(partsInHtml(html, 'one', 'root-two').root?.count, '1');
    assert.equal(partsInHtml(html, 'three', 'root-three').root, null);
  });

  it('refuse a name of a document or a root id that an attribute or a selector cannot carry as it is, and a root attribute that the format sets', async () => {
    const part = { group: 'g', encoding: 'gzip+base64', count: 0, json: 0, data: '' };
    for (const name of ['', 'a b', 'a"b', 'a]b']) {
      assert.throws(() => partScript(name, part), PartsError, name);
      assert.throws(() => rootScript(name, '{}', 0), PartsError, name);
      assert.throws(() => partsInHtml('', name, 'r'), PartsError, name);
      assert.throws(() => partsInHtml('', 'd', name), PartsError, name);
      assert.throws(() => partsInDocument({ getElementById: () => null, querySelectorAll: () => [] }, name, 'r'), PartsError, name);
    }
    for (const name of ['data-version', 'data-count', 'id', 'data-a"b']) assert.throws(() => rootScript('r', '{}', 0, { [name]: 'x' }), PartsError, name);
  });

  it('are read from a document object, which loses each part script once the reader has its text', async () => {
    const elements = Array.from({ length: 20 }, (_, at) => ({ at, text: 'x'.repeat(at) }));
    const scripts: { attributes: Record<string, string>; textContent: string; removed: boolean }[] = [];
    const writer = partWriter((element: { at: number }) => String(element.at % 2), gzipBase64Level9, (part) => {
      scripts.push({ attributes: { 'data-group': part.group, 'data-count': String(part.count), 'data-json': String(part.json), 'data-encoding': part.encoding }, textContent: part.data, removed: false });
    }, 50);
    for (const element of elements) await writer.add(element);
    const count = await writer.end();
    const element = (script: (typeof scripts)[number]) => ({ getAttribute: (name: string) => script.attributes[name] ?? null, textContent: script.textContent, remove: () => { script.removed = true; } });
    const rootElement = { attributes: { 'data-version': '1', 'data-count': String(count) }, textContent: '{"@graph":[]}', removed: false };
    const selectors: string[] = [];
    const found = partsInDocument({
      getElementById: (id) => (id === 'r' ? element(rootElement) : null),
      querySelectorAll: (selector) => { selectors.push(selector); return scripts.map(element); },
    }, 'd', 'r');
    assert.deepEqual(selectors, ['script.jsonld-part[data-doc="d"]']);
    assert.equal(found.partCount, scripts.length);
    assert.equal(found.estimatedHeap, 3 * scripts.reduce((sum, script) => sum + Number(script.attributes['data-json']), 0));
    assert.deepEqual(await readParts(found.root, found.parts, asObject), { root: '{"@graph":[]}', elements });
    assert.ok(scripts.every((script) => script.removed));
  });
});
