import assert from 'node:assert/strict';
import looseAssert from 'node:assert';
import { readFileSync } from 'node:fs';
import { after, describe, it } from 'node:test';
import { inspect } from 'node:util';
import { computed, effect, ref } from 'vue';
import { repoPath } from './fixture.ts';

const table = document.createElement('table');
table.innerHTML = Array.from({ length: 2 }, (_, i) => `<tr data-row="r${i}"><td>row ${i}</td></tr>`).join('');
document.body.append(table);
after(() => table.remove());
const [first, second] = table.querySelectorAll('tr') as unknown as [HTMLElement, HTMLElement];
const [firstText, secondText] = [first.firstChild!.firstChild!, second.firstChild!.firstChild!];

function failure(run: () => void): assert.AssertionError {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof assert.AssertionError, `threw ${String(error)}`);
    return error;
  }
  return assert.fail('the assertion passed');
}

function assertShortWith(error: assert.AssertionError, ...tags: string[]): void {
  for (const tag of tags) assert.ok(error.message.includes(tag), `the message does not name ${tag}`);
  assert.ok(error.message.length < 400, `the message has ${error.message.length} characters`);
}

function assertFewLines(message: string): void {
  assert.ok(message.split('\n').length < 200, `the message has ${message.split('\n').length} lines`);
}

const [FIRST_TAG, SECOND_TAG] = ['<tr data-row="r0">', '<tr data-row="r1">'];

const firstFrame = (error: Error) => error.stack?.split('\n').find((line) => line.trimStart().startsWith('at ')) ?? '';

describe('a failing assertion on DOM nodes', () => {
  it('names the opening tags of two different elements in a short message', () => {
    for (const run of [() => assert.equal(first, second), () => assert.strictEqual(first, second), () => looseAssert.equal(first, second)]) {
      assertShortWith(failure(run), FIRST_TAG, SECOND_TAG);
    }
  });

  it('names the element that is the same on both sides of notEqual and notStrictEqual', () => {
    for (const run of [() => assert.notEqual(first, first), () => assert.notStrictEqual(first, first), () => looseAssert.notEqual(first, first)]) {
      assertShortWith(failure(run), FIRST_TAG);
    }
  });

  it('names the elements inside an array or an object of a deep assertion', () => {
    assertShortWith(failure(() => assert.deepEqual([first, { row: first }], [second, { row: second }])), FIRST_TAG, SECOND_TAG);
    assertShortWith(failure(() => assert.deepStrictEqual({ rows: [first] }, { rows: [second] })), FIRST_TAG, SECOND_TAG);
    assertShortWith(failure(() => assert.notDeepStrictEqual({ rows: [first] }, { rows: [first] })), FIRST_TAG);
  });

  it('cuts a long opening tag and keeps its closing bracket', () => {
    const wide = document.createElement('td');
    wide.setAttribute('title', 'x'.repeat(200));
    const { message } = failure(() => assert.equal(wide, first));
    assert.match(message, /Node <td title="x{68}>/);
  });

  it('names a text node by its text', () => {
    assertShortWith(failure(() => assert.equal(firstText, secondText)), '#text "row 0"', '#text "row 1"');
  });

  it('keeps the message of the caller, and points the stack at the line of the test', () => {
    const error = failure(() => assert.equal(first, second, 'the rows differ'));
    assert.ok(error.message.startsWith('the rows differ'), error.message);
    assertShortWith(error, FIRST_TAG, SECOND_TAG);
    assert.match(firstFrame(error), /assert-dom\.test\.ts/);
  });

  it('names the elements inside a shared object, a cycle, and a Map, and under partialDeepStrictEqual', () => {
    const row = { el: first };
    assertShortWith(failure(() => assert.deepEqual([row, row], [{ el: second }, { el: second }])), FIRST_TAG, SECOND_TAG);
    const [cycle, otherCycle] = [{ el: first, self: {} }, { el: second, self: {} }];
    [cycle.self, otherCycle.self] = [cycle, otherCycle];
    assertShortWith(failure(() => assert.deepEqual(cycle, otherCycle)), FIRST_TAG, SECOND_TAG);
    assertShortWith(failure(() => assert.deepEqual(new Map([['a', first]]), new Map([['a', second]]))), FIRST_TAG, SECOND_TAG);
    assertShortWith(failure(() => assert.partialDeepStrictEqual({ a: first }, { a: second })), FIRST_TAG, SECOND_TAG);
  });

  it('names the element compared with window, whose globals make a longer message', () => {
    const { message } = failure(() => assert.equal(window, first));
    assert.ok(message.includes(`Node ${FIRST_TAG}`), message);
    assert.ok(message.length < 5000, `the message has ${message.length} characters`);
  });

  it('keeps the operator of loose equal and notEqual', () => {
    assert.equal(failure(() => looseAssert.equal(first, second)).operator, '==');
    assert.equal(failure(() => looseAssert.notEqual(first, first)).operator, '!=');
  });

  it('names an element that an object with its own inspect.custom holds', () => {
    const holder = { row: first, [inspect.custom]: () => 'Holder' };
    assertShortWith(failure(() => assert.deepEqual(holder, { row: 1 })), FIRST_TAG);
  });

  it('passes as before when the assertion holds', () => {
    assert.equal(first, first);
    assert.notEqual(first, second);
    assert.deepEqual({ rows: [first] }, { rows: [first] });
    looseAssert.notDeepStrictEqual([first], [second]);
  });
});

describe('the wrapper of node:assert', () => {
  it('keeps the TypeError of a missing argument', () => {
    // @ts-expect-error: one argument is the case under test
    assert.throws(() => looseAssert.equal(first), { name: 'TypeError', code: 'ERR_MISSING_ARGS' });
  });

  it('takes an empty message as no message', () => {
    const error = failure(() => assert.equal(first, second, ''));
    assert.ok(error.message.startsWith('assert.strictEqual failed\n'), error.message);
    assert.equal(error.generatedMessage, true);
  });

  it('throws the Error given as the message', () => {
    const error = new Error('the caller error');
    assert.throws(() => assert.deepEqual([first], [second], error), (thrown) => thrown === error);
    assert.throws(() => assert.equal(1, 2, error), (thrown) => thrown === error);
  });
});

describe("an assertion that passes, or fails with node's own message", () => {
  it('passes as before', () => {
    looseAssert.equal(1, '1');
    looseAssert.equal(null, undefined);
    assert.equal(undefined, undefined);
    assert.deepEqual([null, undefined], [null, undefined]);
    looseAssert.deepEqual({ count: 1 }, { count: '1' });
    assert.equal(NaN, NaN);
    assert.deepEqual({ count: 1 }, { count: 1 });
    const nested = Array.from({ length: 20_000 }).reduce<object>((inner) => ({ inner }), {});
    assert.deepEqual(nested, nested);
  });

  it("fails with node's own message, operator, and stack", () => {
    assert.equal(failure(() => assert.equal(NaN, 0)).message, new assert.AssertionError({ actual: NaN, expected: 0, operator: 'strictEqual' }).message);
    assert.equal(failure(() => assert.equal(1, 2)).message, new assert.AssertionError({ actual: 1, expected: 2, operator: 'strictEqual' }).message);
    assert.equal(failure(() => assert.deepEqual({ count: 1 }, { count: 2 })).message, new assert.AssertionError({ actual: { count: 1 }, expected: { count: 2 }, operator: 'deepStrictEqual' }).message);
    assert.equal(failure(() => looseAssert.equal(1, 2, 'one is not two')).message, 'one is not two');
    const error = failure(() => assert.equal(1, 2));
    assert.equal(error.operator, 'strictEqual');
    assert.ok(error.stack?.startsWith('AssertionError [ERR_ASSERTION]: Expected values to be strictly equal'), error.stack);
    assert.match(firstFrame(error), /assert-dom\.test\.ts/);
  });
});

describe('a failure that takes the built message', () => {
  it('cuts the message of a failing assertion on 5000 objects to a bounded number of lines', () => {
    const objects = (prefix: string) => Array.from({ length: 5000 }, (_, i) => ({ id: `${prefix}${i}`, value: i }));
    const { message } = failure(() => assert.deepEqual(objects('a'), objects('b')));
    assert.match(message, /\d+ lines after/);
    assertFewLines(message);
  });

  it('shows the first difference of two long values even when it lies past the cut', () => {
    const objects = (changed: number) => Array.from({ length: 5000 }, (_, i) => ({ id: `id${i}`, value: i === 900 ? changed : i }));
    const { message } = failure(() => assert.deepEqual(objects(-1), objects(900)));
    assert.match(message, /lines before/);
    assert.match(message, /value: -1/);
    assert.match(message, /value: 900/);
    assertFewLines(message);
  });

  // With a broken guard, node:assert diffs the two strings char by char with colors on, and each of these takes hundreds of megabytes or more.
  for (const [what, actual, expected, column] of [
    ['two long one-line strings', 'a'.repeat(20_000), `aaaaa${'b'.repeat(19_995)}`, 6],
    ['a string of control characters that inspect writes four times as wide', '\x85'.repeat(1994), '', 1],
  ] as const) {
    it(`shows the first difference of ${what} in a short message when colors are on`, () => {
      const color = process.env.FORCE_COLOR;
      process.env.FORCE_COLOR = '1';
      try {
        const error = failure(() => assert.equal(actual, expected));
        assert.match(error.message, new RegExp(`^assert\\.strictEqual failed\nfirst difference at line 1, column ${column} `));
        const window = (text: string) => (text.length > 160 ? `${text.slice(0, 160)}... (${text.length - 160} characters)` : text);
        assert.deepEqual([error.actual, error.expected], [window(actual), window(expected)]);
        assert.ok(error.message.length < 2000, `the message has ${error.message.length} characters`);
      } finally {
        if (color === undefined) delete process.env.FORCE_COLOR;
        else process.env.FORCE_COLOR = color;
      }
    });
  }

  it('shows the differing text of each kind of value that is not plain data', () => {
    const named = (name: string) => ({ [name]: () => 1 })[name];
    const pairs: [unknown, unknown, RegExp, RegExp][] = [
      [new Date(0), new Date(1), /00:00:00\.000Z/, /00:00:00\.001Z/],
      [/a/g, /a/i, /\/a\/g/, /\/a\/i/],
      [new Set([1]), new Set([2]), /^ {2}1$/m, /^ {2}2$/m],
      [new Error('e', { cause: 'x' }), new Error('e', { cause: 'y' }), /\[cause\]: 'x'/, /\[cause\]: 'y'/],
      [new String('a'), new String('b'), /\[String: 'a'\]/, /\[String: 'b'\]/],
      [named('f'), named('g'), /\[Function: f\]/, /\[Function: g\]/],
      [Object.defineProperty({ a: 1 }, Symbol.toStringTag, { value: 'Tagged' }), { a: 2 }, /^ {2}a: 1$/m, /^ {2}a: 2$/m],
    ];
    for (const [actual, expected, actualText, expectedText] of pairs) {
      const error = failure(() => assert.deepEqual(actual, expected));
      assert.equal(typeof error.actual, 'string', String(actual));
      assert.match(String(error.actual), actualText);
      assert.match(String(error.expected), expectedText);
    }
  });

  it('shows the differing row of a value with wide lines, around the column that differs', () => {
    const rows = Array.from({ length: 1500 }, (_, i) => `${i}`.padEnd(2000, 'x'));
    const changed = rows.map((row, i) => (i === 500 ? `${row.slice(0, 1500)}DIFFERENT${row.slice(1509)}` : row));
    const { message } = failure(() => assert.deepEqual(rows, changed));
    assert.match(message, /DIFFERENT/);
    assert.ok(message.length < 20_000, `the message has ${message.length} characters`);
  });

  it('shows the raw lines of two long strings, not quoted pieces', () => {
    const text = (last: string) => `${Array.from({ length: 600 }, (_, i) => `line ${i}`).join('\n')}\n${last}`;
    const error = failure(() => assert.equal(text('end'), text('END')));
    assert.match(error.message, /^line 599$/m);
    assert.match(error.message, /^END$/m);
    assert.ok(!error.message.includes("\\n' +"), error.message);
    assert.equal(error.operator, 'strictEqual');
    assert.equal(typeof error.actual, 'string');
    assert.ok((error.actual as string).length < 10_000);
  });

  it('shows the start of two equal long values of notDeepStrictEqual', () => {
    const objects = () => Array.from({ length: 2000 }, (_, i) => ({ id: `id${i}` }));
    const error = failure(() => assert.notDeepStrictEqual(objects(), objects()));
    assert.match(error.message, /^actual and expected are equal \(/m);
    assert.match(error.message, /id: 'id0'/);
    assert.equal(error.operator, 'notDeepStrictEqual');
  });

  it('says why two values fail when their renders read the same', () => {
    const cell = (text: string) => Object.assign(document.createElement('td'), { textContent: text });
    const long = 'x'.repeat(10_000);
    const twin = () => new (class A {})();
    const lastByte = Object.assign(new Uint8Array(17), { 16: 1 });
    const numbers = Array.from({ length: 600 }, (_, i) => i);
    const numbersText = `[\n${numbers.map((i) => `  ${i}`).join('\n')}\n]`;
    const hidden = 'actual and expected show no difference where the render shows them';
    const rows: [() => void, string][] = [
      [() => assert.deepEqual(cell('a'), cell('b')), `${hidden} (actual 1 line, expected 1 line)`],
      [() => assert.deepEqual({ n: cell('a') }, { n: cell('b') }), `${hidden} (actual 3 lines, expected 3 lines)`],
      [() => assert.deepEqual(new String(`${long}a`), new String(`${long}b`)), `${hidden} (actual 1 line, expected 1 line)`],
      [() => assert.deepEqual({ [`${long}a`]: 1 }, { [`${long}b`]: 1 }), `${hidden} (actual 3 lines, expected 3 lines)`],
      [() => assert.deepEqual({ s: `${long}a` }, { s: `${long}b` }), `${hidden} (actual 3 lines, expected 3 lines)`],
      [() => assert.deepEqual(new Uint8Array(17), lastByte), `${hidden} (actual 1 line, expected 1 line)`],
      [() => assert.strictEqual(cell('a'), cell('b')), 'actual and expected are not reference-equal but show no difference (actual 1 line, expected 1 line)'],
      [() => assert.strictEqual(Symbol(long), Symbol(long)), 'actual and expected are not the same value but show no difference (actual 1 line, expected 1 line)'],
      [() => assert.deepEqual(twin(), twin()), 'the render cannot tell actual and expected apart (actual 1 line, expected 1 line)'],
      [() => assert.deepStrictEqual(numbersText, numbers), 'actual is a string and expected is not (actual 602 lines, expected 602 lines)'],
    ];
    for (const [run, line] of rows) {
      const { message } = failure(run);
      assert.equal(message.split('\n')[1], line, message.slice(0, 300));
    }
  });

  it('says a not assertion failed because the values are equal, even when their renders differ', () => {
    const long = 'x'.repeat(10_000);
    const rows: [() => void, string][] = [
      [() => assert.notDeepStrictEqual(new Set([1, 2]), new Set([2, 1])), 'actual and expected are equal (actual 4 lines, expected 4 lines)'],
      [() => looseAssert.notDeepEqual({ a: 1, s: long }, { a: '1', s: long }), 'actual and expected are equal (actual 4 lines, expected 4 lines)'],
    ];
    for (const [run, line] of rows) {
      const { message } = failure(run);
      assert.equal(message.split('\n')[1], line, message.slice(0, 300));
    }
  });

  it('shows a short message for a value in a graph of shared references', () => {
    let shared: object = { leaf: 1 };
    for (let level = 0; level < 40; level += 1) shared = { a: shared, b: shared };
    const { message } = failure(() => assert.deepEqual(shared, { leaf: 1 }));
    assert.match(message, /first difference at line 2/);
    assert.match(message, /lines after/);
    assertFewLines(message);
  });

  it('shows a change at the deepest value of an SPDX document', () => {
    const document = JSON.parse(readFileSync(repoPath('fixtures', 'rich-sample.spdx.json'), 'utf8'));
    const changed = structuredClone(document);
    let deepest = { depth: 0, holder: changed, key: '' };
    const find = (value: Record<string, unknown>, depth: number) => {
      for (const [key, inner] of Object.entries(value)) {
        if (typeof inner === 'object' && inner !== null) find(inner as Record<string, unknown>, depth + 1);
        else if (depth > deepest.depth) deepest = { depth, holder: value, key };
      }
    };
    find(changed, 0);
    assert.ok(deepest.depth >= 6, `the deepest value is at depth ${deepest.depth}`);
    deepest.holder[deepest.key] = 'CHANGED';
    const { message } = failure(() => assert.deepEqual(document, changed));
    assert.match(message, new RegExp(`${deepest.key}: 'CHANGED'`));
    assertFewLines(message);
  });

  it('shows how many items of a long array it leaves out', () => {
    const numbers = Array.from({ length: 2_000_000 }, (_, i) => i);
    const { message } = failure(() => assert.deepEqual(numbers, [...numbers, 1]));
    const [actualLeft, expectedLeft] = [...message.matchAll(/^ *\.\.\. (\d+) more items$/gm)].map((match) => Number(match[1]));
    assert.equal(expectedLeft, actualLeft! + 1, message);
  });

  // inspect cuts a cycle only on the current path, so these shapes render once per path; node:assert's own render of each takes over 1 GB.
  it('shows a short message for rows that each refer to ten other rows', () => {
    const rows = Array.from({ length: 200 }, (_, i) => ({ id: `SPDXRef-${i}`, refs: [] as unknown[] }));
    for (const [i, row] of rows.entries()) for (let j = 1; j <= 10; j += 1) row.refs.push(rows[(i * 7 + j * 13) % 200]);
    const { message } = failure(() => assert.deepEqual(rows, rows.slice(1)));
    assert.match(message, /^ {4}id: 'SPDXRef-0'$/m);
    assert.match(message, /^ {4}id: 'SPDXRef-1'$/m);
    assertFewLines(message);
  });

  it('shows a short message for arrays of a thousand items that share their items, three levels deep', () => {
    let shared: unknown = 'leaf';
    for (let level = 0; level < 3; level += 1) shared = Array(1000).fill(shared);
    const { message } = failure(() => assert.deepEqual(shared, []));
    assert.match(message, /lines after/);
    assertFewLines(message);
  });

  it('shows a short message for objects of 300 keys that share their values', () => {
    const leaf = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`k${i}`, i]));
    const middle = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`m${i}`, leaf]));
    const top = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`t${i}`, middle]));
    const { message } = failure(() => assert.deepEqual(top, {}));
    assert.match(message, /lines after/);
    assertFewLines(message);
  });

  it('shows the keys of an operand whose inspect.custom throws', () => {
    const throwing = { a: 1, [inspect.custom]: () => { throw new Error('custom inspect'); } };
    assert.match(failure(() => assert.deepEqual(throwing, { a: 2 })).message, /a: 1/);
  });

  it('reads a getter of a failing operand once beyond the comparison', () => {
    let reads = 0;
    const counted = { get value() { reads += 1; return reads; } };
    const { message } = failure(() => assert.deepEqual(counted, { value: 0 }));
    // node:assert's comparison reads it once and the render once more.
    assert.equal(reads, 2);
    assert.match(message, /value: \[Getter\] 2/);
  });

  it('shows a short message for a Vue ref that reactive values depend on', () => {
    const refs = Array.from({ length: 4 }, (_, i) => ref(i));
    const sums = refs.map((_, i) => computed(() => refs.reduce((sum, each) => sum + each.value, i)));
    for (const sum of sums) effect(() => sum.value);
    const { message } = failure(() => assert.equal(refs[0], 'x'));
    assert.match(message, /^actual:\nRefImpl \{$/m);
    assertFewLines(message);
  });

  it('shows a short message for a typed array that holds a graph of shared references', () => {
    // node's inspect walks the graph once per path, so node's own message of this failure takes gigabytes.
    let shared: object = { leaf: 1 };
    for (let level = 0; level < 16; level += 1) shared = { a: shared, b: shared };
    const bytes = Object.assign(new Uint8Array(1), { shared });
    const error = failure(() => assert.deepEqual({ bytes, z: 1 }, { bytes, z: 2 }));
    assert.equal(typeof error.actual, 'string');
    assert.match(error.message, /^ {2}bytes: Uint8Array\(1\) \[ 0 \] \{$/m);
    assertFewLines(error.message);
  });

  it('shows the differing line of two errors with long messages', () => {
    const error = (changed: string) => new Error(Array.from({ length: 2000 }, (_, i) => (i === 1500 ? changed : `problem ${i}`)).join('\n'));
    const { message } = failure(() => assert.deepEqual(error('first'), error('second')));
    assert.match(message, /first difference at line 1501/);
    assert.match(message, /^first$/m);
    assert.match(message, /^second$/m);
    assertFewLines(message);
  });

  it('shows the own keys of a date', () => {
    const date = (x: number) => Object.assign(new Date(0), { x });
    const error = failure(() => assert.deepEqual(date(1), date(2)));
    assert.equal(typeof error.actual, 'string');
    assert.match(error.message, /^ {2}x: 1$/m);
    assert.match(error.message, /^ {2}x: 2$/m);
  });

  it('shows a difference after a value nested deeper than inspect goes', () => {
    let nested: unknown = 1;
    for (let level = 0; level < 3000; level += 1) nested = [nested];
    const { message } = failure(() => assert.deepEqual({ nested, z: 1 }, { nested, z: 2 }));
    assert.match(message, /first difference at line 2003, column 6/);
    assert.match(message, /^ {2}z: 1$/m);
    assert.match(message, /^ {2}z: 2$/m);
  });

  it('shows where two strings of 10 million lines differ', () => {
    const text = 'ab\n'.repeat(10_000_000);
    const { message } = failure(() => assert.equal(text, `${text}x`));
    assert.match(message, /first difference at line 10000001, column 1 \(actual 10000001 lines, expected 10000001 lines\)/);
    assert.match(message, /^\.\.\. 9999997 lines before$/m);
    assert.match(message, /^x$/m);
  });
});
