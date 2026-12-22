import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { documentWriter, gzipBase64Pack, partsInDocument, partsInHtml, readParts, PartsError, type Pack, type RawPart } from '../src/parts/index.ts';
import { gzipBase64PackLevel9 } from '../src/parts/node.ts';

const DAMAGED = new PartsError('The parts of the document are incomplete or damaged');
const asObject = (value: object): object => value;
const root = (count: number) => ({ version: '1', count: String(count), json: '{"@graph":[]}' });
const body = async (gaps: unknown, elements: unknown[], count = elements.length): Promise<RawPart> =>
  ({ group: 'g', encoding: 'gzip+base64', count: String(count), data: await gzipBase64PackLevel9(JSON.stringify([gaps, ...elements])) });

async function written<T>(elements: readonly T[], options: { doc?: string; rootId?: string; groupOf?: (element: T) => string; pack?: Pack; partCharacters?: number; root?: object; extra?: Record<string, string> } = {}): Promise<{ html: string; count: number }> {
  let html = '';
  const writer = documentWriter({ doc: options.doc ?? 'd', rootId: options.rootId ?? 'r', groupOf: options.groupOf ?? (() => 'g'), pack: options.pack ?? gzipBase64PackLevel9, put: (text) => { html += text; }, partCharacters: options.partCharacters });
  for (const element of elements) await writer.add(element);
  const count = await writer.end(options.root ?? { '@graph': elements }, options.extra);
  return { html, count };
}

describe('the parts', () => {
  it('give back the elements in input order through the page, whichever pack wrote them, with the root after every part', async () => {
    const elements = Array.from({ length: 50 }, (_, at) => ({ at, group: 'abc'.charAt(at % 3), text: 'x'.repeat(at) }));
    for (const pack of [gzipBase64Pack, gzipBase64PackLevel9]) {
      const { html, count } = await written(elements, { groupOf: (element) => element.group, pack, partCharacters: 200, root: { x: '</script>', '@graph': elements }, extra: { 'data-name': 'a"<&>' } });
      const { root: found, parts } = partsInHtml(html, 'd', 'r');
      assert.ok(parts.length > 3);
      assert.equal(count, elements.length);
      const read = await readParts(found, parts, asObject);
      assert.deepEqual(read, { root: '{"x":"\\u003c/script\\u003e","@graph":[]}', elements });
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
    const { html, count } = await written([]);
    const { root: found, parts } = partsInHtml(html, 'd', 'r');
    assert.deepEqual([count, parts], [0, []]);
    assert.deepEqual((await readParts(found, parts, asObject)).elements, []);
  });

  it('are found in a page by the name of their document and the id of its root, among other scripts', async () => {
    let html = '<script type="application/json" id="config">{"a":1}</script>\n';
    for (const [doc, id, elements] of [['one', 'root-one', [{ a: 1 }, { b: 2 }]], ['two', 'root-two', [{ c: 3 }]]] as [string, string, object[]][]) {
      html += `${(await written(elements, { doc, rootId: id, groupOf: () => doc })).html}\n<script type="application/json" id="after-${doc}">[]</script>\n`;
    }
    const one = partsInHtml(html, 'one', 'root-one');
    const two = partsInHtml(html, 'two', 'root-two');
    assert.deepEqual([one.parts.map((part) => part.group), two.parts.map((part) => part.group)], [['one'], ['two']]);
    assert.deepEqual([(await readParts(one.root, one.parts, asObject)).elements, (await readParts(two.root, two.parts, asObject)).elements], [[{ a: 1 }, { b: 2 }], [{ c: 3 }]]);
    assert.deepEqual(partsInHtml(html, 'one', 'root-two').root?.count, '1');
    assert.equal(partsInHtml(html, 'three', 'root-three').root, null);
  });

  it('refuse a name of a document or a root id that an attribute or a selector cannot carry as it is, and a root attribute that the format sets', async () => {
    for (const name of ['', 'a b', 'a"b', 'a]b']) {
      await assert.rejects(written([], { doc: name }), PartsError, name);
      await assert.rejects(written([], { rootId: name }), PartsError, name);
      assert.throws(() => partsInHtml('', name, 'r'), PartsError, name);
      assert.throws(() => partsInHtml('', 'd', name), PartsError, name);
      assert.throws(() => partsInDocument({ getElementById: () => null, querySelectorAll: () => [] }, name, 'r'), PartsError, name);
    }
    for (const name of ['data-version', 'data-count', 'id', 'data-a"b']) await assert.rejects(written([], { extra: { [name]: 'x' } }), PartsError, name);
  });

  it('are read from a document object, which loses each part script once the reader has its text', async () => {
    const elements = Array.from({ length: 20 }, (_, at) => ({ at, text: 'x'.repeat(at) }));
    const { html } = await written(elements, { groupOf: (element) => String(element.at % 2), partCharacters: 50 });
    const { document } = parseHTML(`<!DOCTYPE html><html><body>${html}</body></html>`);
    const scripts = [...document.querySelectorAll('script.jsonld-part')];
    const found = partsInDocument(document, 'd', 'r');
    assert.ok(scripts.length > 2);
    assert.equal(found.partCount, scripts.length);
    assert.equal(found.estimatedHeap, 3 * scripts.reduce((sum, script) => sum + Number(script.getAttribute('data-json')), 0));
    assert.deepEqual(await readParts(found.root, found.parts, asObject), { root: '{"@graph":[]}', elements });
    assert.equal(document.querySelectorAll('script.jsonld-part').length, 0);
  });
});
