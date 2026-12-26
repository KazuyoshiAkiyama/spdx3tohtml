// The glue of the kernel. It counts the calls and the bytes that cross, without the calls of result().
import { TAB_IDS, type TabId } from '../src/model/tabs.ts';
import { activeColumns, type ColumnFilters, type Facet, type TableSort } from '../src/model/tables.ts';

type Bytes = Uint8Array<ArrayBuffer>;

type Exported = 'input' | 'result' | 'decode_base64' | 'image_room' | 'open_image' | 'open_tabs' | 'facts' | 'view' | 'shown' | 'rows' | 'rank' | 'set_ranks' | 'facets' | 'give' | 'security'
  | 'elements' | 'frame' | 'defined' | 'edit' | 'remove' | 'step' | 'export' | 'export_next' | 'read' | 'image';

export interface ViewAsk {
  tab: TabId;
  sort?: TableSort | null;
  query?: string;
  within?: string;
  filters?: ColumnFilters;
}

export interface Column {
  name: string;
  // The property that its cells show and edit, or ''.
  property: string;
}

// The lists of `View::rows` in kernel/src/view.rs, and the texts of the parts.
export interface RowBatch {
  rows: Uint32Array;
  ends: Uint32Array;
  firstEnds: Uint32Array;
  secondEnds: Uint32Array;
  numbers: Uint32Array;
  bytes: Uint8Array;
}

// Cells that only JS can compute. An item has a value that begins the shown text.
export interface GivenCell {
  tab: TabId;
  column: string;
  element: number;
  items: readonly { shown: string; value: string }[];
}

export interface Facts {
  counts: Readonly<Record<TabId, number>>;
  document: number | null;
  // Changes with each edit, and comes back with undo and redo.
  version: number;
  // The numbers of all versions that the kernel still has.
  versions: readonly number[];
  canUndo: boolean;
  canRedo: boolean;
  // Another number means that the kernel forgot the last question to the version. So does `give`, which keeps the number.
  made: number;
}

// The names have the order of `change_of` in kernel/src/edits.rs. `text` is JSON, or the id of a rename.
const OPERATIONS = ['append', 'set', 'unset', 'rename'] as const;
export interface Operation {
  do: typeof OPERATIONS[number];
  node?: number;
  key?: string;
  text?: string;
}

// The kernel refuses what was asked for, and stays as it was.
export class Refused extends Error {}

interface OpenOptions {
  // Takes the error that stopped the kernel. Its state is lost then, and each later call fails too.
  onTrap?: (error: unknown) => void;
  lap?: (name: string) => void;
}

export type Kernel = Awaited<ReturnType<typeof open>>;

export const NONE = 0xffffffff;
const utf8 = new TextDecoder('utf-8', { ignoreBOM: true }), encoder = new TextEncoder();

const ORDER = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
let known: Uint8Array | undefined;
// `Weights` of kernel/src/collate.rs. The place of an ASCII character in the order counts from 1.
function weights(): Uint8Array {
  if (known) return known;
  const all = Array.from({ length: 384 }, (_, code) => String.fromCharCode(code)), ascii = all.slice(0, 128).filter((text) => ORDER.compare(text, '') !== 0).sort(ORDER.compare);
  const found = new Uint8Array(384);
  ascii.forEach((text, i) => { const before = ascii[i - 1]; found[text.charCodeAt(0)] = before !== undefined && ORDER.compare(before, text) === 0 ? word(found, before.charCodeAt(0)) : i + 1; });
  all.slice(128).forEach((text, i) => { found[128 + i] = ascii.find((other) => ORDER.compare(other, text) === 0)?.charCodeAt(0) ?? 0; });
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
const wordsAsBytes = (list: Iterable<number>): Bytes => new Uint8Array(new Uint32Array(list).buffer);
const argument = (values: readonly (number | string)[]): Bytes => joined(values.flatMap((value) => {
  if (typeof value === 'number') return [wordsAsBytes([value])];
  const text = encoder.encode(value);
  return [wordsAsBytes([text.length]), text];
}));

function caller(instance: WebAssembly.Instance, onTrap: (error: unknown) => void = () => {}) {
  const exports = instance.exports as Record<Exported, (...args: number[]) => number> & { memory: WebAssembly.Memory }, crossed = { calls: 0, bytesIn: 0, bytesOut: 0 };
  // Sees the module stop.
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
  // A view of `length` new bytes of the kernel, which dies at the next call.
  const room = (length: number): Bytes => { crossed.bytesIn += length; return view(call('input', length) >>> 0, length); };
  const put = (bytes: Uint8Array): void => room(bytes.length).set(bytes);
  const answer = (): Uint32Array => new Uint32Array(exports.memory.buffer, exports.result(), 4);
  // The lists of an answer. One that is not there is a fault of the passage, and not a value.
  const list = (at: number): Uint32Array<ArrayBuffer> => {
    const [start = 0, count = 0] = answer();
    if (at >= count) throw new Error('The answer of the kernel is too short');
    const [address, length = 0] = new Uint32Array(exports.memory.buffer, start + at * 8, 2);
    crossed.bytesOut += length * 4;
    return new Uint32Array(exports.memory.buffer, address, length).slice();
  };
  const words = (): Uint32Array<ArrayBuffer> => list(0);
  const bytes = (): Bytes => { const found = answer(), length = word(found, 3); crossed.bytesOut += length; return view(word(found, 2), length); };
  const text = (): string => utf8.decode(bytes());
  const accepted = (refused: number): void => { if (refused !== 0) throw new Refused(text()); };
  return { crossed, call, view, put, list, words, bytes, text, accepted };
}

// Ends the task, so that the browser can draw and answer. A timer in a chain of timers waits at least 4 ms.
export const turn = (): Promise<void> => new Promise((done) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); done(); };
  port2.postMessage(null);
});

// Whoever knows the hashes can write a document that takes very long to open. So a random number goes into them, before a document is opened or read.
export function seedHashes(instance: WebAssembly.Instance): void {
  (instance.exports.seed as (seed: bigint) => void)(crypto.getRandomValues(new BigUint64Array(1))[0]!);
}

// The bytes of a base64 text. The kernel decodes them, because Uint8Array.fromBase64 is new and atob is slow.
export function fromBase64(instance: WebAssembly.Instance, text: string, { onTrap }: OpenOptions = {}): ReadableStream<Bytes> {
  const { call, put, bytes } = caller(instance, onTrap), PIECE = 1 << 18;
  let at = 0;
  return new ReadableStream({
    async pull(controller) {
      await turn();
      if (at >= text.length) return controller.close();
      put(encoder.encode(text.slice(at, at += PIECE)));
      call('decode_base64');
      controller.enqueue(bytes().slice());
    },
  });
}

// Works in steps with a turn between them. `stream` has an image of the library of `length` bytes.
export async function open(instance: WebAssembly.Instance, stream: ReadableStream<Uint8Array>, length: number, { onTrap, lap = () => {} }: OpenOptions = {}) {
  const { crossed, call, view, put, list, words, bytes, text, accepted } = caller(instance, onTrap), image = call('image_room', length) >>> 0, reader = stream.getReader();
  for (let at = 0; ;) {
    const { done, value } = await reader.read();
    if (done) break;
    view(image + at, value.length).set(value);
    crossed.bytesIn += value.length;
    at += value.length;
  }
  await turn();
  lap('read');
  let left;
  while ((left = call('open_image')) === 2) await turn();
  if (left !== 0) throw new Error('The data of the page cannot be read');
  await turn();
  lap('image');
  while (call('open_tabs') === 1) await turn();
  const columns = (JSON.parse(text()) as [name: string, property: string][][]).map((of) => of.map(([name, property]): Column => ({ name, property })));
  await turn();
  lap('tabs');

  const place = (tab: TabId): number => TAB_IDS.indexOf(tab);
  const columnsOf = (tab: TabId): readonly Column[] => columns[place(tab)] ?? [];
  const columnAt = (tab: TabId, column: string): number => {
    const at = columnsOf(tab).findIndex(({ name }) => name === column);
    if (at < 0) throw new Error(`The kernel has no column ${column} in ${tab}`);
    return at;
  };
  // The texts of an answer by their ends.
  const textsAt = (ends: Uint32Array): string[] => {
    const from = bytes();
    return Array.from(ends, (end, i) => utf8.decode(from.subarray(i === 0 ? 0 : ends[i - 1], end)));
  };
  // The place of each text in the order. Texts that the collator holds equal share one.
  const ranksOf = (texts: readonly string[]): Uint32Array => {
    const sorted = texts.map((text, at) => ({ text, at })).sort((a, b) => ORDER.compare(a.text, b.text)), ranks = new Uint32Array(texts.length);
    sorted.forEach(({ text, at }, i) => { const before = sorted[i - 1]; ranks[at] = before && ORDER.compare(before.text, text) === 0 ? word(ranks, before.at) : i; });
    return ranks;
  };
  const makeRanks = (tab: number, column: number): void => {
    put(weights());
    call('rank', tab, column);
    const ends = words();
    if (ends.length === 0) return;
    put(wordsAsBytes(ranksOf(textsAt(ends))));
    call('set_ranks', tab, column);
  };
  return {
    crossed, instance, columnsOf,
    facts(): Facts {
      call('facts');
      const { counts, document, versions, now, made } = JSON.parse(text()) as { counts: number[]; document: number | null; versions: number[]; now: number; made: number };
      return { counts: Object.fromEntries(TAB_IDS.map((tab, i) => [tab, counts[i]])) as Record<TabId, number>, document, version: versions[now]!, versions, canUndo: now > 0, canRedo: now < versions.length - 1, made };
    },
    view({ tab, sort = null, query = '', within = '', filters = {} }: ViewAsk): { searched: number; shown: number } {
      const needle = (text: string): string => text.trim().toLowerCase(), order = sort ? columnAt(tab, sort.column) : NONE;
      if (sort) makeRanks(place(tab), order);
      put(argument([place(tab), order, sort?.direction === 'desc' ? 1 : 0, needle(query), needle(within),
        ...activeColumns(filters).flatMap((column) => { const { contains, values } = filters[column]!; return [columnAt(tab, column), needle(contains), values?.length ?? NONE, ...values ?? []]; })]));
      call('view');
      const found = words();
      return { searched: word(found, 0), shown: word(found, 1) };
    },
    shown: () => { call('shown'); return words(); },
    rows(from: number, count: number): RowBatch { call('rows', from, count); return { rows: list(0), ends: list(1), firstEnds: list(2), secondEnds: list(3), numbers: list(4), bytes: bytes().slice() }; },
    // Of the last question, which was for this tab.
    facets(tab: TabId, column: string): Facet[] {
      put(weights());
      call('facets', columnAt(tab, column));
      const values = textsAt(list(0)), counts = list(1), identifiers = list(2), ranked = list(3), ranks = ranked.length > 0 ? ranked : ranksOf(values);
      const rankOf = (i: number): number => (values[i] === '' ? NONE : word(ranks, i));
      // Values that the collator holds equal keep the order of the kernel, which is that of the rows.
      return Array.from(values.keys()).sort((a, b) => rankOf(a) - rankOf(b)).map((i) => ({ value: values[i]!, count: word(counts, i), ...(identifiers[i] === 1 && { identifier: true }) }));
    },
    // The cells take the place of the ones before, in the state that is shown.
    give(cells: readonly GivenCell[]): void {
      const places = cells.map((cell) => ({ ...cell, tab: place(cell.tab), column: columnAt(cell.tab, cell.column) }));
      places.sort((a, b) => a.tab - b.tab || a.column - b.column || a.element - b.element);
      put(argument(places.flatMap(({ tab, column, element, items }) => items.flatMap(({ shown, value }) => [tab, column, element, shown, value]))));
      call('give');
    },
    // The elements that the findings about vulnerabilities come from, as nodes and as the JSON of a graph.
    security() { call('security'); return { nodes: words(), graph: text() }; },
    elements(nodes: Iterable<number>): string { put(wordsAsBytes(nodes)); call('elements'); return text(); },
    frame(): number[] { call('frame'); return [...words()]; },
    // The nodes that have the id, and whether those or an object inside a node have it.
    defined(id: string): { nodes: Uint32Array; isDefined: boolean } { put(encoder.encode(id)); return { isDefined: call('defined') === 1, nodes: words() }; },
    // Gives the nodes that the operations were for.
    edit(operations: readonly Operation[]): Uint32Array {
      put(argument(operations.flatMap(({ do: name, node = 0, key = '', text = '' }) => [OPERATIONS.indexOf(name), node, key, text])));
      accepted(call('edit'));
      return words();
    },
    remove(node: number): void { accepted(call('remove', node)); },
    step(forward: boolean): void { call('step', Number(forward)); },
    // Each piece is a copy: a stream reads a chunk after the next call has changed the memory.
    *exportPieces(size = 4 << 20): Generator<Bytes> {
      call('export');
      for (;;) {
        call('export_next', size);
        const piece = bytes().slice();
        if (piece.length === 0) return;
        yield piece;
      }
    },
  };
}

// What the reader noticed: bytes that are not UTF-8, halves of characters, and numbers that JavaScript changes.
export interface Report {
  replaced: boolean;
  halves: number;
  inexactNumbers: number;
}

// Takes the bytes of a document in chunks. end() gives the image of the library.
export function encoding(instance: WebAssembly.Instance) {
  const { call, put, words, bytes, accepted } = caller(instance);
  return {
    add(chunk: Uint8Array): void { put(chunk); accepted(call('read')); },
    end(): { image: Bytes; report: Report } {
      accepted(call('image'));
      const found = words();
      return { image: bytes().slice(), report: { replaced: word(found, 0) === 1, halves: word(found, 1), inexactNumbers: word(found, 2) } };
    },
  };
}
