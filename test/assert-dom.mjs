// node:assert renders a failing operand with inspect at depth 1000 without custom inspect and without a total bound, so a linkedom
// document or a graph of shared references renders once per path, and its diff of two long renders takes gigabytes outside the V8 heap.
// This module renders the operands itself under a total budget and leaves to node:assert only what renders small.
import assert from 'node:assert';
import { syncBuiltinESMExports } from 'node:module';
import { inspect, types } from 'node:util';

// A render stops at this many characters: rendering 2 million integers up to it takes about 0.2 s and 80 MB.
const CHARACTER_LIMIT = 4_000_000;
// node:assert diffs two one-line renders char by char when colors are on: two strings of 1000 characters take about 25 MB.
const NODE_MESSAGE_CHARS = 2000;
// inspect cuts a string at its default maxStringLength, and so does this render.
const STRING_CHARS = 10_000;
// A node shows its opening tag cut to TAG_CHARS characters and closed, or the first TEXT_CHARS characters of its text.
const TAG_CHARS = 79;
const TEXT_CHARS = 40;
// A typed array, a Buffer, or an ArrayBuffer shows this many of its items and its length.
const BYTES_SHOWN = 16;
// A typed array or a String object longer than this shows no own keys.
const INDEXED_KEYS = 100_000;
// inspect in node:assert stops at this depth, and so does this render.
const DEPTH = 1000;
// A large failure shows this many lines of each render, each cut to WIDTH characters.
const WINDOW = 40;
const WIDTH = 160;
// Lines shown before the first differing line, and, when the differing column is at or past WIDTH, characters shown before it.
const CONTEXT_LINES = 3;
const CONTEXT_COLUMNS = 20;
// shortcut: copies the private options of inspectValue in node's lib/internal/assert/assertion_error.js, compare them on a Node upgrade.
const NODE_VIEW = { compact: false, customInspect: false, depth: 1000, maxArrayLength: Infinity, showHidden: false, showProxy: false, sorted: true, getters: true };

// The text functions below take omitted from walk and pass every cut they make through it.
const quote = (text, omitted) => {
  const quoted = `'${JSON.stringify(text.slice(0, STRING_CHARS)).slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")}'`;
  return text.length > STRING_CHARS ? omitted(`${quoted}... ${text.length - STRING_CHARS} more characters`) : quoted;
};
const keyName = (key, omitted) => {
  if (typeof key === 'symbol') return `[${String(key)}]`;
  return /^[A-Za-z_$][\w$]*$/.test(key) && key.length <= STRING_CHARS ? key : quote(key, omitted);
};

function describeError(error) {
  try {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  } catch {
    return 'a value that does not convert to a string';
  }
}

function nodeLabel(node) {
  if (node.nodeType === 1) {
    let tag = `<${node.localName}`;
    for (const name of node.getAttributeNames()) {
      if (tag.length >= TAG_CHARS) break;
      tag += ` ${name}="${node.getAttribute(name).slice(0, TAG_CHARS)}"`;
    }
    return `Node ${tag.slice(0, TAG_CHARS)}>`;
  }
  if (node.nodeType === 3 || node.nodeType === 8) return `Node ${node.nodeName} ${JSON.stringify(node.data.slice(0, TEXT_CHARS))}`;
  return `Node ${node.nodeName}`;
}

function leaf(value, omitted) {
  if (typeof value === 'string') return quote(value, omitted);
  if (typeof value === 'bigint') return `${value}n`;
  if (typeof value === 'number') return Object.is(value, -0) ? '-0' : String(value);
  return String(value);
}

// The text before the entries of an object: '' for an Object or an Array, the full name and message for an Error.
function heading(value, omitted) {
  if (typeof value === 'function') return `[Function: ${value.name || '(anonymous)'}]`;
  if (value instanceof Error) return describeError(value);
  if (types.isDate(value)) return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
  if (types.isRegExp(value)) return String(value);
  if (types.isBoxedPrimitive(value)) return `[${Object.prototype.toString.call(value).slice(8, -1)}: ${leaf(value.valueOf(), omitted)}]`;
  const proto = Object.getPrototypeOf(value);
  if (proto === null) return '[Object: null prototype]';
  const name = Object.getOwnPropertyDescriptor(proto, 'constructor')?.value?.name ?? '';
  if (types.isAnyArrayBuffer(value) || ArrayBuffer.isView(value)) {
    const bytes = types.isAnyArrayBuffer(value) ? new Uint8Array(value)
      : types.isDataView(value) ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength) : value;
    const shown = Array.from(bytes.subarray(0, BYTES_SHOWN), String).join(', ');
    return `${name}(${bytes.length}) [ ${bytes.length > BYTES_SHOWN ? omitted(`${shown}, ...`) : shown} ]`;
  }
  if (types.isMap(value) || types.isSet(value)) return `${name}(${value.size})`;
  return name === 'Object' || name === 'Array' ? '' : name;
}

// inspect names an object after its own Symbol.toStringTag and constructor, enumerable or not, which the render does not walk.
function isPlainShape(value) {
  const proto = Object.getPrototypeOf(value);
  const plainProto = Array.isArray(value) ? proto === Array.prototype : proto === Object.prototype || proto === null;
  return plainProto && !Object.hasOwn(value, Symbol.toStringTag) && !Object.hasOwn(value, 'constructor');
}

// Renders a value one entry a line with the keys node:assert compares, getters run once, and stops at CHARACTER_LIMIT characters and DEPTH levels.
// complete: nothing was cut. plain: only primitives and plain Objects and Arrays without accessors or proxies, whose walk is inspect's.
function walk(root) {
  const lines = [];
  let size = 0;
  let complete = true;
  let plain = true;
  const path = new Set();
  const emit = (depth, text) => {
    const line = `${'  '.repeat(depth)}${text}`;
    size += line.length + 1;
    lines.push(line);
  };
  // Every text that stands for a part of an operand the render leaves out passes through here.
  const omitted = (text) => {
    complete = false;
    return text;
  };
  const cut = (depth, left, what) => emit(depth, omitted(`... ${left} more ${what}`));
  function property(depth, value, key, prefix) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !('get' in descriptor)) return guardedEntry(depth, prefix, () => value[key]);
    plain = false;
    if (!descriptor.get) return emit(depth, `${prefix}[Setter]`);
    guardedEntry(depth, `${prefix}[Getter] `, () => descriptor.get.call(value));
  }
  function keyEntries(value, depth, skipIndexes) {
    const strings = Object.keys(value).filter((key) => !skipIndexes || !/^(0|[1-9]\d*)$/.test(key));
    // Sorted keys line up two objects whose keys differ in order only.
    strings.sort();
    const keys = [...strings, ...Object.getOwnPropertySymbols(value).filter((key) => Object.prototype.propertyIsEnumerable.call(value, key))];
    for (const [i, key] of keys.entries()) {
      if (size >= CHARACTER_LIMIT) return cut(depth, keys.length - i, 'keys');
      property(depth, value, key, `${keyName(key, omitted)}: `);
    }
  }
  function entries(value, depth) {
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i += 1) {
        if (size >= CHARACTER_LIMIT) return cut(depth, value.length - i, 'items');
        if (Object.hasOwn(value, i)) property(depth, value, i, '');
        else emit(depth, '<empty item>');
      }
      return keyEntries(value, depth, true);
    }
    if (types.isMap(value) || types.isSet(value)) {
      const isMap = types.isMap(value);
      let i = 0;
      for (const [key, item] of value.entries()) {
        if (size >= CHARACTER_LIMIT) return cut(depth, value.size - i, 'entries');
        if (isMap) guardedEntry(depth, '', () => key);
        guardedEntry(depth, isMap ? '=> ' : '', () => item);
        i += 1;
      }
    }
    if (value instanceof Error) {
      for (const key of ['cause', 'errors']) {
        if (Object.hasOwn(value, key) && !Object.prototype.propertyIsEnumerable.call(value, key)) property(depth, value, key, `[${key}]: `);
      }
    }
    if (!types.isTypedArray(value) && !types.isStringObject(value)) return keyEntries(value, depth, false);
    // shortcut: a typed array or String object longer than INDEXED_KEYS shows no own keys, read past its indexes when a test needs them.
    if (value.length <= INDEXED_KEYS) keyEntries(value, depth, true);
  }
  function entry(depth, prefix, value) {
    if (typeof value !== 'object' && typeof value !== 'function') return emit(depth, `${prefix}${leaf(value, omitted)}`);
    if (value === null) return emit(depth, `${prefix}null`);
    // Node is the global that register-vue.mjs installs.
    if (value instanceof Node) {
      plain = false;
      return emit(depth, `${prefix}${omitted(nodeLabel(value))}`);
    }
    if (path.has(value)) return emit(depth, `${prefix}[Circular]`);
    if (depth > DEPTH) return emit(depth, `${prefix}${omitted(`... more than ${DEPTH} levels deep`)}`);
    if (types.isProxy(value) || !isPlainShape(value)) plain = false;
    let head = heading(value, omitted);
    const room = Math.max(0, CHARACTER_LIMIT - size);
    if (head.length > room) head = omitted(`${head.slice(0, room)}... ${head.length - room} more characters`);
    const [open, close] = Array.isArray(value) ? ['[', ']'] : ['{', '}'];
    const at = lines.length;
    emit(depth, `${prefix}${head}${head && ' '}${open}`);
    path.add(value);
    try {
      entries(value, depth + 1);
    } finally {
      path.delete(value);
    }
    if (lines.length > at + 1) return emit(depth, close);
    // A container without entries shows on one line, as inspect does.
    const line = `${'  '.repeat(depth)}${prefix}${head || `${open}${close}`}`;
    size += line.length - lines[at].length;
    lines[at] = line;
  }
  // A getter, a proxy trap, or a valueOf of the operands may throw; the render shows that and goes on.
  function guardedEntry(depth, prefix, read) {
    try {
      entry(depth, prefix, read());
    } catch (error) {
      plain = false;
      emit(depth, `${prefix}<threw ${describeError(error).slice(0, WIDTH)}>`);
    }
  }
  guardedEntry(0, '', () => root);
  return { text: lines.join('\n'), complete, plain };
}

// The index where the line that holds index i of text starts.
const lineStart = (text, i) => (i === 0 ? 0 : text.lastIndexOf('\n', i - 1) + 1);

// The number of line breaks in text from index from up to index to, counted without splitting it.
function breaks(text, from, to) {
  let count = 0;
  for (let at = text.indexOf('\n', from); at !== -1 && at < to; at = text.indexOf('\n', at + 1)) count += 1;
  return count;
}

// Up to count lines of text from index from on, and the index past the last of them.
function linesFrom(text, from, count) {
  const lines = [];
  while (lines.length < count && from <= text.length) {
    const end = text.indexOf('\n', from);
    lines.push(text.slice(from, end === -1 ? text.length : end));
    from = end === -1 ? text.length + 1 : end + 1;
  }
  return lines;
}

function clip(line, from) {
  const before = from > 0 ? `(${from} characters) ...` : '';
  const after = line.length > from + WIDTH ? `... (${line.length - from - WIDTH} characters)` : '';
  return `${before}${line.slice(from, from + WIDTH)}${after}`;
}

const lineCount = (count) => `${count} ${count === 1 ? 'line' : 'lines'}`;

// The index of the first character where the texts differ, or undefined when they are equal.
function firstDifference([actual, expected]) {
  let at = 0;
  while (at < actual.length && actual[at] === expected[at]) at += 1;
  return at < actual.length || at < expected.length ? at : undefined;
}

// Both texts show the same window of lines around index focus, where they do not yet differ, so it sits at the same place in each.
function summarize(texts, focus) {
  const [actual] = texts;
  const line = breaks(actual, 0, focus);
  const column = focus - lineStart(actual, focus);
  let start = focus - column;
  let startLine = line;
  for (; startLine > line - CONTEXT_LINES && start > 0; startLine -= 1) start = lineStart(actual, start - 1);
  const from = column >= WIDTH ? column - CONTEXT_COLUMNS : 0;
  const counts = texts.map((text) => breaks(text, 0, text.length) + 1);
  const shown = texts.map((text, i) => {
    const window = linesFrom(text, start, WINDOW).map((each, j) => clip(each, startLine + j === line ? from : 0));
    const after = counts[i] - startLine - window.length;
    return [...(startLine > 0 ? [`... ${lineCount(startLine)} before`] : []), ...window, ...(after > 0 ? [`... ${lineCount(after)} after`] : [])].join('\n');
  });
  return { shown, line, column, total: `actual ${lineCount(counts[0])}, expected ${lineCount(counts[1])}` };
}

// Why an assertion fails when actual and expected render the same.
function sameRender(name, operands, walks) {
  const strings = operands.map((value) => typeof value === 'string');
  if (strings[0] !== strings[1]) return strings[0] ? 'actual is a string and expected is not' : 'expected is a string and actual is not';
  if (name === 'equal' || name === 'strictEqual') {
    return operands.every((value) => value !== null && (typeof value === 'object' || typeof value === 'function')) ? 'actual and expected are not reference-equal but show no difference'
      : 'actual and expected are not the same value but show no difference';
  }
  const partial = walks.some((walk) => !walk.complete);
  return partial ? 'actual and expected show no difference where the render shows them' : 'the render cannot tell actual and expected apart';
}

// node:assert builds its own message for small plain data. The walk check runs first to keep inspect to that data;
// inspect renders some characters wider, such as U+0085 as \x85.
function nodeBuildsMessage(actual, expected, walks) {
  return walks.every(({ complete, plain }) => complete && plain) && walks[0].text.length + walks[1].text.length <= NODE_MESSAGE_CHARS
    && inspect(actual, NODE_VIEW).length + inspect(expected, NODE_VIEW).length <= NODE_MESSAGE_CHARS;
}

// An Error as the message makes node:assert throw it as is and build no message, so the original method decides pass or fail at its own cost.
const FAILED = new Error('failed');
const OPERATORS = { equal: '==', notEqual: '!=' };
// shortcut: the assert of a node:test TestContext (t.assert) is not wrapped, wrap its methods when a test uses it.
for (const target of [assert, assert.strict]) {
  for (const name of ['equal', 'strictEqual', 'notEqual', 'notStrictEqual', 'deepEqual', 'deepStrictEqual', 'notDeepEqual', 'notDeepStrictEqual', 'partialDeepStrictEqual']) {
    const original = target[name];
    // partialDeepStrictEqual arrives in Node 22.13, and engines in package.json allows any Node from 22.
    if (!original) continue;
    target[name] = function guarded(actual, expected, message) {
      if (arguments.length < 2) return original(...arguments);
      try {
        return original(actual, expected, FAILED);
      } catch (error) {
        if (error !== FAILED) throw error;
      }
      if (message instanceof Error) throw message;
      // assert.strict.equal is strictEqual, so original.name, not the loop name, names the operator.
      const operator = OPERATORS[original.name] ?? original.name;
      const walks = [walk(actual), walk(expected)];
      if (nodeBuildsMessage(actual, expected, walks)) throw new assert.AssertionError({ actual, expected, operator, message, stackStartFn: guarded });
      // A string shows its raw lines, because the render would quote and escape them.
      const texts = [actual, expected].map((value, i) => (typeof value === 'string' ? value : walks[i].text));
      // A not operator fails on equal values, so a difference in their renders is not why it failed.
      const not = original.name.startsWith('not');
      const at = not ? undefined : firstDifference(texts);
      const { shown, line, column, total } = summarize(texts, at ?? 0);
      let reason = `first difference at line ${line + 1}, column ${column + 1}`;
      if (not) reason = 'actual and expected are equal';
      else if (at === undefined) reason = sameRender(original.name, [actual, expected], walks);
      const text = `${message || `assert.${original.name} failed`}\n${reason} (${total})\nactual:\n${shown[0]}\nexpected:\n${shown[1]}`;
      // Operator 'fail' makes node:assert take the message as is and build no diff.
      const error = new assert.AssertionError({ message: text, operator: 'fail', stackStartFn: guarded });
      // node:test reporters print actual and expected, so they hold the shown texts, never the operands.
      Object.assign(error, { operator, actual: shown[0], expected: shown[1], generatedMessage: !message });
      throw error;
    };
  }
}
// Named imports such as import { equal } from 'node:assert' see the wrapped methods only after this.
syncBuiltinESMExports();
