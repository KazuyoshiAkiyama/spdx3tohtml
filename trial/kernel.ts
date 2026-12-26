// The glue of the kernel. It counts the calls and the bytes that cross, without the calls of result().
import { TAB_IDS, type TabId } from '../src/model/tabs.ts';
import type { Facet } from '../src/model/tables.ts';

type Bytes = Uint8Array<ArrayBuffer>;

type Exported = 'input' | 'result' | 'decode_base64' | 'image_room' | 'open_image' | 'open_tabs' | 'facts' | 'view' | 'shown' | 'rows' | 'rank' | 'set_ranks' | 'facets' | 'give' | 'security'
  | 'elements' | 'frame' | 'defined' | 'edit' | 'remove' | 'step' | 'export' | 'export_next' | 'read' | 'image';

// Needles are trimmed and in lower case.
export interface ViewAsk {
  tab: TabId;
  sort?: { column: string; descending: boolean } | null;
  query?: string;
  within?: string;
  filters?: readonly { column: string; contains: string; values: readonly string[] | null }[];
}

// Words and bytes of a page of rows, as rows.ts reads them.
export interface RowBatch {
  words: Uint32Array;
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
  canUndo: boolean;
  canRedo: boolean;
  // Another number means that the kernel forgot the last question to the version.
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
  // A view of `length` new bytes of the kernel, which dies at the next call.
  const room = (length: number): Bytes => { crossed.bytesIn += length; return view(call('input', length) >>> 0, length); };
  const put = (bytes: Uint8Array): void => room(bytes.length).set(bytes);
  const answer = (): Uint32Array => new Uint32Array(exports.memory.buffer, exports.result(), 4);
  const words = (): Uint32Array<ArrayBuffer> => { const found = answer(), length = word(found, 1); crossed.bytesOut += length * 4; return new Uint32Array(exports.memory.buffer, word(found, 0), length).slice(); };
  const bytes = (): Bytes => { const found = answer(), length = word(found, 3); crossed.bytesOut += length; return view(word(found, 2), length); };
  const text = (): string => utf8.decode(bytes());
  return { crossed, call, view, room, put, words, bytes, text };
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
  const { crossed, call, view, put, words, bytes, text } = caller(instance, onTrap), image = call('image_room', length) >>> 0, reader = stream.getReader();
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
  const columns: readonly string[][] = JSON.parse(text());
  await turn();
  lap('tabs');

  const place = (tab: TabId): number => TAB_IDS.indexOf(tab);
  const columnsOf = (tab: TabId): readonly string[] => columns[place(tab)] ?? [];
  const columnAt = (tab: TabId, column: string): number => {
    const at = columnsOf(tab).indexOf(column);
    if (at < 0) throw new Error(`The kernel has no column ${column} in ${tab}`);
    return at;
  };
  let shownTab: TabId = 'packages';
  // The texts of an answer, `step` words a text, of which the first is its end.
  const textsAt = (ends: Uint32Array, step = 1): string[] => {
    const from = bytes(), texts: string[] = [];
    for (let i = 0; i < ends.length; i += step) texts.push(utf8.decode(from.subarray(i === 0 ? 0 : ends[i - step], ends[i])));
    return texts;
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
  const accepted = (refused: number): void => { if (refused !== 0) throw new Error(text()); };
  return {
    crossed, instance, columnsOf,
    facts(): Facts {
      call('facts');
      const found = words(), fact = (at: number): number => word(found, TAB_IDS.length + at);
      return { counts: Object.fromEntries(TAB_IDS.map((tab, i) => [tab, word(found, i)])) as Record<TabId, number>, document: fact(0) === NONE ? null : fact(0), version: fact(1), canUndo: fact(2) > 0, canRedo: fact(3) > 0, made: fact(4) };
    },
    view({ tab, sort = null, query = '', within = '', filters = [] }: ViewAsk): { searched: number; shown: number } {
      const order = sort ? columnAt(tab, sort.column) : NONE;
      if (sort) makeRanks(place(tab), order);
      put(argument([place(tab), order, sort?.descending ? 1 : 0, query, within,
        ...filters.flatMap(({ column, contains, values }) => [columnAt(tab, column), contains, values?.length ?? NONE, ...values ?? []])]));
      call('view');
      shownTab = tab;
      const found = words();
      return { searched: word(found, 0), shown: word(found, 1) };
    },
    shown: () => { call('shown'); return words(); },
    rows(from: number, count: number): RowBatch { call('rows', from, count); return { words: words(), bytes: bytes().slice() }; },
    facets(column: string): Facet[] {
      put(weights());
      call('facets', columnAt(shownTab, column));
      const found = words(), at = (i: number, fact: number): number => word(found, i * 6 + fact), values = textsAt(found, 6);
      const ranks = found[5] === NONE ? ranksOf(values) : null;
      const rankOf = (i: number): number => (values[i] === '' ? NONE : ranks ? word(ranks, i) : at(i, 5));
      // Values that the collator holds equal keep the order of the rows.
      return Array.from(values.keys()).sort((a, b) => rankOf(a) - rankOf(b) || at(a, 3) - at(b, 3) || at(a, 4) - at(b, 4))
        .map((i) => ({ value: values[i]!, count: at(i, 1), ...(at(i, 2) === 1 && { identifier: true }) }));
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
    // The JSON of a list of elements.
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
  const { call, put, words, bytes, text } = caller(instance);
  const accepted = (refused: number): void => { if (refused !== 0) throw new Error(text()); };
  return {
    add(chunk: Uint8Array): void { put(chunk); accepted(call('read')); },
    end(): { image: Bytes; report: Report } {
      accepted(call('image'));
      const found = words();
      return { image: bytes().slice(), report: { replaced: word(found, 0) === 1, halves: word(found, 1), inexactNumbers: word(found, 2) } };
    },
  };
}
