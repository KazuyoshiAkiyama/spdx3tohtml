// The glue of the kernel. It counts the calls and the bytes that cross, without the calls of result().
import { TAB_IDS, gridTabFor } from '../src/model/tabs.ts';
import { decodeLone, encodeText, kindOf, NONE, OBJECT, PAYLOAD, SECTIONS } from './format.mjs';
import { LINK_KEYS } from './tables.mjs';
import { finishNeighbors } from './twin.mjs';

const LISTS = ['dependencies', 'contents', 'owners', 'linksOut', 'linksInto'];
const utf8 = new TextDecoder('utf-8', { ignoreBOM: true });
export const REFUSED = ['', 'The input is not JSON', 'A value in the input is nested more than 2000 levels deep', 'The root must be an object', '@graph must be an array', 'Each item of @graph must be an object'];

const FILES = TAB_IDS.indexOf('files');
const ORDER = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
let known;
// The place of each ASCII character in the order, and 0 for one that the collator skips.
function weights() {
  if (known) return known;
  const all = Array.from({ length: 128 }, (_, code) => String.fromCharCode(code)), ranked = all.filter((text) => ORDER.compare(text, '') !== 0).sort(ORDER.compare);
  known = new Uint8Array(128);
  ranked.forEach((text, i) => { const before = ranked[i - 1]; known[text.charCodeAt(0)] = before !== undefined && ORDER.compare(before, text) === 0 ? known[before.charCodeAt(0)] : i + 1; });
  return known;
}

function joined(pieces) {
  const all = new Uint8Array(pieces.reduce((sum, { length }) => sum + length, 0));
  pieces.reduce((at, piece) => { all.set(piece, at); return at + piece.length; }, 0);
  return all;
}

// Words, and texts with their length before them.
const word = (number) => new Uint8Array(Uint32Array.of(number).buffer);
const argument = (values) => joined(values.flatMap((value) => {
  if (typeof value === 'number') return [word(value)];
  const text = encodeText(value);
  return [word(text.length), text];
}));

function caller(instance) {
  const { exports } = instance, crossed = { calls: 0, bytesIn: 0, bytesOut: 0 };
  const call = (name, ...args) => { crossed.calls++; return exports[name](...args); };
  const memory = () => exports.memory.buffer;
  const put = (bytes) => {
    const at = call('input', bytes.byteLength);
    crossed.bytesIn += bytes.byteLength;
    new Uint8Array(memory(), at, bytes.byteLength).set(bytes);
  };
  const answer = () => new Uint32Array(memory(), exports.result(), 4);
  const words = () => { const [at, length] = answer(); crossed.bytesOut += length * 4; return new Uint32Array(memory(), at, length).slice(); };
  const bytes = () => { const [, , at, length] = answer(); crossed.bytesOut += length; return new Uint8Array(memory(), at, length); };
  return { crossed, call, put, words, bytes, answer };
}

async function readPage(reader, call, answer, crossed, memory) {
  let chunk = new Uint8Array(0);
  for (;;) {
    call('read_page');
    const [at, length] = answer(), room = new Uint8Array(memory.buffer, at, length);
    if (length === 0) return;
    for (let filled = 0; filled < length;) {
      if (chunk.length === 0) {
        const { done, value } = await reader.read();
        if (done) throw new Error('The data of the page ends too early');
        chunk = value;
      }
      const part = chunk.subarray(0, length - filled);
      room.set(part, filled);
      filled += part.length;
      chunk = chunk.subarray(part.length);
    }
    crossed.bytesIn += length;
  }
}

// The side keeps no view of the memory over a call, because a view dies when the memory grows.
export async function open(instance, stream, lap = () => {}) {
  const { crossed, call, put, words, bytes, answer } = caller(instance);
  await readPage(stream.getReader(), call, answer, crossed, instance.exports.memory);
  lap('read');
  call('kinds');
  const kinds = JSON.parse(utf8.decode(bytes()));
  put(Uint8Array.from(kinds, ([type]) => TAB_IDS.indexOf(gridTabFor({ type }))));
  call('build_index');
  lap('index');
  const [n, idCount, document, ...counts] = words();
  call('root');
  const root = utf8.decode(bytes());

  const putWords = (list) => put(new Uint8Array(Uint32Array.from(list).buffer));
  const textsOf = (cells) => {
    putWords(cells);
    call('texts');
    const start = words(), texts = bytes();
    return Array.from(cells, (_, i) => decodeLone(texts.subarray(start[i], start[i + 1])));
  };
  const lists = (which, keys) => {
    putWords(keys);
    call('lists', LISTS.indexOf(which));
    const found = words(), items = found.subarray(keys.length + 1);
    return Array.from(keys, (_, i) => items.subarray(found[i], found[i + 1]));
  };
  let isLowered = false;
  const lower = () => {
    if (isLowered) return;
    call('foreign');
    put(encodeText(decodeLone(bytes()).toLowerCase()));
    call('set_lowered');
    isLowered = true;
  };
  const search = (needle) => { lower(); put(encodeText(needle)); call('search'); return words(); };
  // The texts of an answer whose words hold the end of each: one word, or `step` words a text.
  const textsAt = (ends, step = 1) => {
    const from = bytes(), texts = [];
    for (let i = 0, start = 0; i < ends.length; start = ends[i], i += step) texts.push(decodeLone(from.subarray(start, ends[i])));
    return texts;
  };
  const makeRanks = (tab, column) => {
    put(weights());
    call('rank', tab, column);
    const ends = words();
    if (ends.length === 0) return;
    const texts = textsAt(ends), order = Uint32Array.from(texts, (_, i) => i).sort((a, b) => ORDER.compare(texts[a], texts[b])), ranks = new Uint32Array(texts.length);
    order.forEach((text, i) => { ranks[text] = i > 0 && ORDER.compare(texts[order[i - 1]], texts[text]) === 0 ? ranks[order[i - 1]] : i; });
    putWords(ranks);
    call('set_ranks', tab, column);
  };
  // Shows a tab. `sort` is { column, descending } or null, a filter { column, contains, values }, and needles are in lower case.
  const view = ({ tab, sort = null, query = '', within = '', filters = [] }) => {
    if (sort) makeRanks(tab, sort.column);
    if (query !== '' || within !== '' || filters.some(({ contains }) => contains !== '')) lower();
    put(argument([tab, sort?.column ?? NONE, sort?.descending ? 1 : 0, query, within,
      ...filters.flatMap(({ column, contains, values }) => [column, contains, values?.length ?? NONE, ...values ?? []])]));
    call('view');
    const [searched, shown] = words();
    return { searched, shown };
  };
  const ask = (name) => (element) => { call(name, element); return words(); };
  return {
    n, counts, document: document === NONE ? null : document, root, textsOf, lists, crossed, instance,
    // The links as the arrays of the other sides, for check.mjs.
    index() {
      const elements = Uint32Array.from({ length: n }, (_, p) => p), ids = Uint32Array.from({ length: idCount }, (_, id) => id);
      const flat = (which, keys, step) => {
        const found = lists(which, keys), start = new Uint32Array(keys.length + 1);
        found.forEach((list, i) => { start[i + 1] = start[i] + list.length / step; });
        return { start, items: Uint32Array.from(found.flatMap((list) => Array.from(list))) };
      };
      const pairs = ({ start, items }) => [start, items.filter((_, i) => i % 2 === 0), Uint8Array.from(items.filter((_, i) => i % 2 === 1))];
      const [start, target, code] = pairs(flat('linksOut', elements, 2)), [intoStart, into, intoCode] = pairs(flat('linksInto', ids, 2));
      const contents = flat('contents', elements, 1), owners = flat('owners', elements, 1);
      const owner = Uint32Array.from(ids, (id) => (call('owner', id) >>> 0));
      return { owner, start, target, code, intoStart, into, intoCode, contentStart: contents.start, contentItems: contents.items, ownerStart: owners.start, ownerItems: owners.items };
    },
    search, view,
    searchFiles(needle) { view({ tab: FILES, query: needle }); call('shown'); return words(); },
    shown: () => { call('shown'); return words(); },
    // Words and bytes of a page of rows, as rows.mjs reads them.
    rows(from, count) { call('rows', from, count); return { words: words(), bytes: bytes().slice() }; },
    facets(column) {
      call('facets', column);
      const found = words(), at = (i) => found.subarray(i * 5, i * 5 + 5);
      // Values that the collator holds equal keep the order of the rows.
      return textsAt(found, 5).map((value, i) => ({ value, fact: at(i) }))
        .sort((a, b) => (a.value === '') - (b.value === '') || ORDER.compare(a.value, b.value) || a.fact[3] - b.fact[3] || a.fact[4] - b.fact[4])
        .map(({ value, fact }) => (fact[2] === 1 ? { value, count: fact[1], identifier: true } : { value, count: fact[1] }));
    },
    // Cells that only JS can compute. Each is { column, element, items }, an item { shown, value } with a value that begins the shown text.
    give(cells) {
      const texts = [], ends = [], places = [];
      let end = 0, count = 0;
      for (const { column, element, items } of cells) {
        for (const { shown, value } of items) {
          const [text, lowered] = [encodeText(shown), encodeText(shown.toLowerCase())];
          texts.push(text, lowered);
          ends.push(end + text.length, end + encodeText(value).length, end += text.length + lowered.length);
        }
        places.push(column, element, count += items.length);
      }
      const list = Uint32Array.from([count, ...ends, ...places]);
      put(joined([new Uint8Array(list.buffer), ...texts]));
      call('give', list.length);
    },
    // The elements that the findings about vulnerabilities come from, as positions and as the JSON of a graph.
    security() { call('security'); return { positions: words(), graph: `[${utf8.decode(bytes())}]` }; },
    packageCounts: ask('package_counts'), dependencies: (elements) => lists('dependencies', elements), scope: ask('scope'),
    licenseUsers: (element) => call('license_users', element),
    neighbors(center) {
      const [hiddenIn, hiddenOut, count, ...rest] = ask('neighbors')(center), nodes = [], edges = [];
      const cells = [...new Set(rest.filter((_, i) => i >= count * 2 && (i - count * 2) % 4 === 3))].filter((word) => kindOf(word) !== OBJECT), texts = textsOf(cells);
      const labelOf = (word) => (kindOf(word) === OBJECT ? LINK_KEYS[word & PAYLOAD] : texts[cells.indexOf(word)]);
      for (let i = 0; i < count; i++) nodes.push({ index: rest[i * 2], side: ['', 'in', 'out', 'center'][rest[i * 2 + 1]] });
      for (let i = count * 2; i < rest.length; i += 4) edges.push({ index: rest[i] === NONE ? undefined : rest[i], source: rest[i + 1], target: rest[i + 2], label: labelOf(rest[i + 3]) });
      return finishNeighbors(center, nodes, edges, { in: hiddenIn, out: hiddenOut });
    },
    // Each piece is a copy: a stream reads a chunk after the next call has changed the memory.
    *exportPieces(size = 4 << 20) {
      for (let from = 0; from < n;) { from = call('export', from, size); yield bytes().slice(); }
    },
  };
}

// Takes the bytes of a document in chunks. end() gives the sections of its image; root is the JSON of the root as JSON.stringify writes it.
export function encoding(instance) {
  const { call, put, bytes } = caller(instance);
  const checked = (reason) => { if (reason > 0) throw new Error(REFUSED[reason]); };
  call('encode_start');
  return {
    add(chunk) { put(chunk); checked(call('encode_chunk')); },
    end() {
      checked(call('encode_end'));
      const sections = Object.fromEntries(SECTIONS.map(([name, size], i) => { call('section', i); const { buffer, byteOffset, byteLength } = bytes(); return [name, size === 1 ? new Uint8Array(buffer, byteOffset, byteLength) : new Uint32Array(buffer, byteOffset, byteLength / 4)]; }));
      return { ...sections, root: encodeText(JSON.stringify(JSON.parse(utf8.decode(sections.root)))) };
    },
  };
}
