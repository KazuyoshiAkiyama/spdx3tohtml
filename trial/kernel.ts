// The glue of the kernel. It counts the calls and the bytes that cross, without the calls of result().
import { TAB_IDS, gridTabFor } from '../src/model/tabs.ts';
import type { Json } from '../src/model/json.ts';
import type { Facet } from '../src/model/tables.ts';
import { decodeLone, encodeText, kindOf, NONE, OBJECT, PAYLOAD, SECTIONS } from './format.mjs';
import { LINK_KEYS } from './tables.mjs';
import { finishNeighbors } from './twin.mjs';

type Bytes = Uint8Array<ArrayBuffer>;

type Exported = 'input' | 'result' | 'read_page' | 'decode_base64' | 'build_index' | 'section' | 'kinds' | 'root' | 'texts' | 'foreign' | 'set_lowered' | 'search' | 'view' | 'shown' | 'rows' | 'rank' | 'set_ranks' | 'facets' | 'give'
  | 'security' | 'package_counts' | 'lists' | 'owner' | 'scope' | 'neighbors' | 'license_users' | 'export' | 'encode_start' | 'encode_chunk' | 'encode_end';

// Columns are numbers in COLUMNS of rows.ts, and needles are in lower case.
export interface ViewAsk {
  tab: number;
  sort?: { column: number; descending: boolean } | null;
  query?: string;
  within?: string;
  filters?: readonly { column: number; contains: string; values: readonly string[] | null }[];
}

// Words and bytes of a page of rows, as rows.ts reads them.
export interface RowBatch {
  words: Uint32Array;
  bytes: Uint8Array;
}

// Cells that only JS can compute. An item has a value that begins the shown text.
export interface GivenCell {
  column: number;
  element: number;
  items: readonly { shown: string; value: string }[];
}

interface OpenOptions {
  // Takes the error that stopped the kernel. Its state is lost then, and each later call fails too.
  onTrap?: (error: unknown) => void;
  lap?: (name: string) => void;
}

export type Kernel = Awaited<ReturnType<typeof open>>;

const LISTS = ['dependencies', 'contents', 'owners', 'linksOut', 'linksInto'] as const;
const utf8 = new TextDecoder('utf-8', { ignoreBOM: true });
export const REFUSED = ['', 'The input is not JSON', 'A value in the input is nested more than 2000 levels deep', 'The root must be an object', '@graph must be an array', 'Each item of @graph must be an object'];

const FILES = TAB_IDS.indexOf('files');
const ORDER = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
let known: Uint8Array | undefined;
// The place of each ASCII character in the order, and 0 for one that the collator skips.
function weights(): Uint8Array {
  if (known) return known;
  const all = Array.from({ length: 128 }, (_, code) => String.fromCharCode(code)), ranked = all.filter((text) => ORDER.compare(text, '') !== 0).sort(ORDER.compare);
  const found = new Uint8Array(128);
  ranked.forEach((text, i) => { const before = ranked[i - 1]; found[text.charCodeAt(0)] = before !== undefined && ORDER.compare(before, text) === 0 ? word(found, before.charCodeAt(0)) : i + 1; });
  return (known = found);
}

// A word of an answer. One that is not there is a fault of the passage, and not a value.
export function word(words: Uint32Array | Uint8Array, at: number): number {
  const found = words[at];
  if (found === undefined) throw new Error('The answer of the kernel is too short');
  return found;
}

function joined(pieces: readonly Uint8Array[]): Bytes {
  const all = new Uint8Array(pieces.reduce((sum, { length }) => sum + length, 0));
  pieces.reduce((at, piece) => { all.set(piece, at); return at + piece.length; }, 0);
  return all;
}

// Words, and texts with their length before them.
const bytesOf = (number: number): Bytes => new Uint8Array(Uint32Array.of(number).buffer);
const argument = (values: readonly (number | string)[]): Bytes => joined(values.flatMap((value) => {
  if (typeof value === 'number') return [bytesOf(value)];
  const text = encodeText(value);
  return [bytesOf(text.length), text];
}));

function caller(instance: WebAssembly.Instance, onTrap: (error: unknown) => void = () => {}) {
  const exports = instance.exports as Record<Exported, (...args: number[]) => number> & { memory: WebAssembly.Memory }, crossed = { calls: 0, bytesIn: 0, bytesOut: 0 };
  // The one way into the module, so the one place that sees it stop.
  const call = (name: Exported, ...args: number[]): number => {
    crossed.calls++;
    try {
      return exports[name](...args);
    } catch (error) {
      onTrap(error);
      throw error;
    }
  };
  const view = (at: number, length: number): Bytes => new Uint8Array(exports.memory.buffer as ArrayBuffer, at, length);
  const put = (bytes: Uint8Array): void => {
    const at = call('input', bytes.byteLength);
    crossed.bytesIn += bytes.byteLength;
    view(at, bytes.byteLength).set(bytes);
  };
  const answer = (): [number, number, number, number] => { const found = new Uint32Array(exports.memory.buffer, exports.result(), 4); return [word(found, 0), word(found, 1), word(found, 2), word(found, 3)]; };
  const words = (): Uint32Array<ArrayBuffer> => { const [at, length] = answer(); crossed.bytesOut += length * 4; return new Uint32Array(exports.memory.buffer, at, length).slice(); };
  const bytes = (): Bytes => { const [, , at, length] = answer(); crossed.bytesOut += length; return view(at, length); };
  return { crossed, call, put, words, bytes, answer, view };
}

// Ends the task, so that the browser can draw and answer. A timer would wait 4 ms from the fifth time on.
export const turn = (): Promise<void> => new Promise((done) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); done(); };
  port2.postMessage(null);
});

// The bytes of a base64 text. The kernel decodes them, because Uint8Array.fromBase64 is new and atob is slow.
export function fromBase64(instance: WebAssembly.Instance, text: string, { onTrap }: OpenOptions = {}): ReadableStream<Bytes> {
  const { call, put, bytes } = caller(instance, onTrap), PIECE = 1 << 18;
  let at = 0;
  return new ReadableStream({
    pull(controller) {
      if (at >= text.length) return controller.close();
      put(encodeText(text.slice(at, at += PIECE)));
      call('decode_base64');
      controller.enqueue(bytes().slice());
    },
  });
}

async function readPage(reader: ReadableStreamDefaultReader<Uint8Array>, { call, answer, crossed, view }: ReturnType<typeof caller>): Promise<void> {
  let chunk: Uint8Array = new Uint8Array(0);
  for (;;) {
    call('read_page');
    const [at, length] = answer();
    if (length === 0) return;
    await turn();
    for (let filled = 0; filled < length;) {
      if (chunk.length === 0) {
        const { done, value } = await reader.read();
        if (done) throw new Error('The data of the page ends too early');
        chunk = value;
      }
      const part = chunk.subarray(0, length - filled);
      // Not one view for the room: the stream can call the kernel, and a view dies when the memory grows.
      view(at + filled, part.length).set(part);
      filled += part.length;
      chunk = chunk.subarray(part.length);
    }
    crossed.bytesIn += length;
  }
}

// Works in steps with a turn between them. The side keeps no view of the memory over a call.
export async function open(instance: WebAssembly.Instance, stream: ReadableStream<Uint8Array>, { onTrap, lap = () => {} }: OpenOptions = {}) {
  const passage = caller(instance, onTrap), { crossed, call, put, words, bytes } = passage;
  await readPage(stream.getReader(), passage);
  lap('read');
  call('kinds');
  const kinds = JSON.parse(utf8.decode(bytes())) as [type: Json, relationshipType: string][];
  put(Uint8Array.from(kinds, ([type]) => TAB_IDS.indexOf(gridTabFor({ type }))));
  while (call('build_index') === 0) await turn();
  lap('index');
  const facts = words(), n = word(facts, 0), idCount = word(facts, 1), document = word(facts, 2), counts = [...facts.subarray(3)];
  call('root');
  const root = utf8.decode(bytes());

  const putWords = (list: Iterable<number>): void => put(new Uint8Array(new Uint32Array(list).buffer));
  const textsOf = (cells: ArrayLike<number> & Iterable<number>): string[] => {
    putWords(cells);
    call('texts');
    const start = words(), texts = bytes();
    return Array.from(cells, (_, i) => decodeLone(texts.subarray(start[i], start[i + 1])));
  };
  const lists = (which: typeof LISTS[number], keys: ArrayLike<number> & Iterable<number>): Uint32Array[] => {
    putWords(keys);
    call('lists', LISTS.indexOf(which));
    const found = words(), items = found.subarray(keys.length + 1);
    return Array.from(keys, (_, i) => items.subarray(found[i], found[i + 1]));
  };
  let isLowered = false;
  const lower = (): void => {
    if (isLowered) return;
    call('foreign');
    put(encodeText(decodeLone(bytes()).toLowerCase()));
    call('set_lowered');
    isLowered = true;
  };
  const search = (needle: string): Uint32Array => { lower(); put(encodeText(needle)); call('search'); return words(); };
  // The texts of an answer whose words hold the end of each: one word, or `step` words a text.
  const textsAt = (ends: Uint32Array, step = 1): string[] => {
    const from = bytes(), texts: string[] = [];
    for (let i = 0; i < ends.length; i += step) texts.push(decodeLone(from.subarray(i === 0 ? 0 : ends[i - step], ends[i])));
    return texts;
  };
  const makeRanks = (tab: number, column: number): void => {
    put(weights());
    call('rank', tab, column);
    const ends = words();
    if (ends.length === 0) return;
    const texts = textsAt(ends).map((text, at) => ({ text, at })).sort((a, b) => ORDER.compare(a.text, b.text)), ranks = new Uint32Array(texts.length);
    texts.forEach(({ text, at }, i) => { const before = texts[i - 1]; ranks[at] = before && ORDER.compare(before.text, text) === 0 ? word(ranks, before.at) : i; });
    putWords(ranks);
    call('set_ranks', tab, column);
  };
  const view = ({ tab, sort = null, query = '', within = '', filters = [] }: ViewAsk): { searched: number; shown: number } => {
    if (sort) makeRanks(tab, sort.column);
    if (query !== '' || within !== '' || filters.some(({ contains }) => contains !== '')) lower();
    put(argument([tab, sort?.column ?? NONE, sort?.descending ? 1 : 0, query, within,
      ...filters.flatMap(({ column, contains, values }) => [column, contains, values?.length ?? NONE, ...values ?? []])]));
    call('view');
    const found = words();
    return { searched: word(found, 0), shown: word(found, 1) };
  };
  const ask = (name: Exported) => (element: number): Uint32Array => { call(name, element); return words(); };
  return {
    n, counts, document: document === NONE ? null : document, root, textsOf, lists, crossed, instance,
    // The links as the arrays of the other sides, for check.mjs.
    index() {
      const elements = Uint32Array.from({ length: n }, (_, p) => p), ids = Uint32Array.from({ length: idCount }, (_, id) => id);
      const flat = (which: typeof LISTS[number], keys: Uint32Array, step: number): { start: Uint32Array; items: Uint32Array } => {
        const found = lists(which, keys), start = new Uint32Array(keys.length + 1);
        found.forEach((list, i) => { start[i + 1] = word(start, i) + list.length / step; });
        return { start, items: Uint32Array.from(found.flatMap((list) => Array.from(list))) };
      };
      const pairs = ({ start, items }: { start: Uint32Array; items: Uint32Array }): [Uint32Array, Uint32Array, Uint8Array] => [start, items.filter((_, i) => i % 2 === 0), Uint8Array.from(items.filter((_, i) => i % 2 === 1))];
      const [start, target, code] = pairs(flat('linksOut', elements, 2)), [intoStart, into, intoCode] = pairs(flat('linksInto', ids, 2));
      const contents = flat('contents', elements, 1), owners = flat('owners', elements, 1);
      const owner = Uint32Array.from(ids, (id) => (call('owner', id) >>> 0));
      return { owner, start, target, code, intoStart, into, intoCode, contentStart: contents.start, contentItems: contents.items, ownerStart: owners.start, ownerItems: owners.items };
    },
    search, view,
    searchFiles(needle: string) { view({ tab: FILES, query: needle }); call('shown'); return words(); },
    shown: () => { call('shown'); return words(); },
    rows(from: number, count: number): RowBatch { call('rows', from, count); return { words: words(), bytes: bytes().slice() }; },
    facets(column: number): Facet[] {
      call('facets', column);
      const found = words(), at = (i: number, fact: number): number => word(found, i * 5 + fact);
      // Values that the collator holds equal keep the order of the rows.
      return textsAt(found, 5).map((value, i) => ({ value, count: at(i, 1), isIdentifier: at(i, 2) === 1, row: at(i, 3), place: at(i, 4) }))
        .sort((a, b) => Number(a.value === '') - Number(b.value === '') || ORDER.compare(a.value, b.value) || a.row - b.row || a.place - b.place)
        .map(({ value, count, isIdentifier }) => (isIdentifier ? { value, count, identifier: true } : { value, count }));
    },
    // The cells take the place of the ones before.
    give(cells: Iterable<GivenCell>): void {
      const texts: Uint8Array[] = [], ends: number[] = [], places: number[] = [];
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
    packageCounts: ask('package_counts'), dependencies: (elements: Uint32Array) => lists('dependencies', elements), scope: ask('scope'),
    licenseUsers: (element: number) => call('license_users', element),
    neighbors(center: number) {
      const found = ask('neighbors')(center), nodeCount = word(found, 2), nodeAt = 3, edgeAt = nodeAt + nodeCount * 2;
      const edgeCount = (found.length - edgeAt) / 4, labels = Array.from({ length: edgeCount }, (_, i) => word(found, edgeAt + i * 4 + 3));
      const cells = [...new Set(labels)].filter((label) => kindOf(label) !== OBJECT), texts = textsOf(cells);
      const nodes = Array.from({ length: nodeCount }, (_, i) => ({ index: word(found, nodeAt + i * 2), side: ['', 'in', 'out', 'center'][word(found, nodeAt + i * 2 + 1)] }));
      const edges = labels.map((label, i) => {
        const [index, source, target] = [0, 1, 2].map((part) => word(found, edgeAt + i * 4 + part));
        return { index: index === NONE ? undefined : index, source, target, label: kindOf(label) === OBJECT ? LINK_KEYS[label & PAYLOAD] : texts[cells.indexOf(label)] };
      });
      return finishNeighbors(center, nodes, edges, { in: word(found, 0), out: word(found, 1) });
    },
    // Each piece is a copy: a stream reads a chunk after the next call has changed the memory.
    *exportPieces(size = 4 << 20): Generator<Bytes> {
      for (let from = 0; from < n;) { from = call('export', from, size); yield bytes().slice(); }
    },
  };
}

// Takes the bytes of a document in chunks. end() gives the sections of its image; root is the JSON of the root as JSON.stringify writes it.
export function encoding(instance: WebAssembly.Instance) {
  const { call, put, bytes } = caller(instance);
  const checked = (reason: number): void => { if (reason > 0) throw new Error(REFUSED[reason]); };
  call('encode_start');
  return {
    add(chunk: Uint8Array): void { put(chunk); checked(call('encode_chunk')); },
    end() {
      checked(call('encode_end'));
      const sections = Object.fromEntries(SECTIONS.map(([name, size], i) => { call('section', i); const { buffer, byteOffset, byteLength } = bytes(); return [name, size === 1 ? new Uint8Array(buffer, byteOffset, byteLength) : new Uint32Array(buffer, byteOffset, byteLength / 4)]; })) as Record<string, Uint8Array | Uint32Array>;
      return { ...sections, root: encodeText(JSON.stringify(JSON.parse(utf8.decode(sections.root)))) };
    },
  };
}
