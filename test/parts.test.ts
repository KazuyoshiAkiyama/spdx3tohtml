import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pageParts, partScript, partWriter, readParts, rootScript, writeParts, gzipBase64, PartsError, type PackedPart, type PartInput } from '../src/parts/index.ts';
import { gzipBase64Level9 } from '../src/parts/node.ts';

const DAMAGED = new PartsError('The parts of the document are incomplete or damaged');
const asObject = (value: unknown): object | undefined => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value : undefined);
const root = (count: number) => ({ version: '1', count: String(count), json: '{"@graph":[]}' });
const body = async (gaps: unknown, elements: unknown[], count = elements.length): Promise<PartInput> =>
  ({ encoding: 'gzip+base64', count: String(count), data: await gzipBase64Level9.pack(JSON.stringify([gaps, ...elements])) });
const input = (part: PackedPart): PartInput => ({ encoding: part.encoding, count: String(part.count), data: part.data });

describe('the parts', () => {
  it('give back the elements in input order through the page, whichever codec packed them', async () => {
    const elements = Array.from({ length: 50 }, (_, at) => ({ at, group: 'abc'.charAt(at % 3), text: 'x'.repeat(at) }));
    for (const codec of [gzipBase64, gzipBase64Level9]) {
      let html = '';
      const writer = partWriter((element: { group: string }) => element.group, codec, (part) => { html += partScript('d', part); }, 200);
      for (const element of elements) await writer.add(element);
      const count = await writer.end();
      html += rootScript('r', '{"x":"</script>","@graph":[]}', count, { 'data-name': 'a"<&>' });
      const { root: found, parts } = pageParts(html, 'd', 'r');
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
    const cases: [string, PartInput[], number][] = [
      ['duplicate', [await body([0, 0], [{}, {}])], 2],
      ['hole', [await body([0, 2], [{}, {}])], 3],
      ['beyond the count', [await body([0, 2], [{}, {}])], 2],
      ['negative', [await body([-1, 1], [{}, {}])], 2],
      ['not an integer', [await body([0.5, 1], [{}, {}])], 2],
      ['a duplicate across parts', [await body([0], [{}]), await body([0], [{}])], 2],
      ['a part count', [await body([0, 1], [{}, {}], 3)], 2],
      ['a total', [await body([0, 1], [{}, {}])], 3],
      ['a gap missing', [await body([0], [{}, {}])], 2],
      ['an element that is not one', [await body([0], [1])], 1],
      ['a body that is not an array', [{ encoding: 'gzip+base64', count: '0', data: await gzipBase64Level9.pack('{}') }], 0],
      ['a body that is not JSON', [{ encoding: 'gzip+base64', count: '0', data: await gzipBase64Level9.pack('[[],') }], 0],
      ['no count on a part', [{ ...await body([0], [{}]), count: undefined }], 1],
      ['a count that is not a number', [{ ...await body([0], [{}]), count: '1e0' }], 1],
    ];
    for (const [name, parts, count] of cases) await assert.rejects(readParts(root(count), parts, asObject), DAMAGED, name);
    await assert.rejects(readParts({ ...root(1), count: undefined }, [await body([0], [{}])], asObject), DAMAGED);
    assert.deepEqual((await readParts(root(3), [await body([1], [{ b: 1 }]), await body([0, 2], [{ a: 1 }, { c: 1 }])], asObject)).elements, [{ a: 1 }, { b: 1 }, { c: 1 }]);
  });

  it('refuse another version and a missing root before they decode a part', async () => {
    let decoded = false;
    const parts = function* (): Generator<PartInput> {
      decoded = true;
      yield { encoding: 'gzip+base64', count: '0', data: '' };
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
    assert.equal(await writeParts([], () => 'g', gzipBase64Level9, (part) => parts.push(part)), 0);
    assert.deepEqual(parts, []);
    assert.deepEqual((await readParts(root(0), parts.map(input), asObject)).elements, []);
  });
});
