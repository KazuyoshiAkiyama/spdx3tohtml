// The calls into the kernel, and what each part of the program needs of it. The other files have the questions of one part, as the files of kernel/src/ do.
import type { ChangesAt } from '../model/diff.ts';
import type { PropertyFact } from '../model/schema-facts.generated.ts';
import { TAB_IDS, type TabId } from '../model/tabs.ts';

export type Bytes = Uint8Array<ArrayBuffer>;

export interface Column {
  name: string;
  // The property that its cells are made of and edit, or ''. The Id cell has '' too: its key comes with the cell.
  property: string;
  // Of a column that shows a property as propertyCell of src/model/cell.ts: what the schema says of it.
  fact?: PropertyFact | undefined;
}

export interface Facts {
  counts: Readonly<Record<TabId, number>>;
  document: number | null;
  // Changes with each edit, and comes back with undo and redo.
  version: number;
  // The numbers of all versions that the kernel still has.
  versions: readonly number[];
  // Another number means that the kernel made the rows of the version again.
  made: number;
}

// The kernel refuses what was asked for. A refused edit leaves the document as it was.
export class Refused extends Error {}

export type Kernel = ReturnType<typeof kernelOf>;

export const NONE = 0xffffffff;
export const utf8 = new TextDecoder('utf-8', { ignoreBOM: true });
const encoder = new TextEncoder();

// A word of an answer. One that is not there is a fault of the calls, and not a value.
export function word(words: Uint32Array | Uint8Array, at: number): number {
  const found = words[at];
  if (found === undefined) throw new Error('The answer of the kernel is too short');
  return found;
}

export const wordsAsBytes = (list: Iterable<number>): Bytes => new Uint8Array(new Uint32Array(list).buffer);

// A filter can have a value for each file, and for a short text the call of encodeInto takes longer than this loop.
const SHORT = 256;
function writeText(text: string, all: Uint8Array, at: number): number {
  for (let i = 0; text.length <= SHORT; i++) {
    if (i === text.length) return i;
    const code = text.charCodeAt(i);
    if (code > 127) break;
    all[at + i] = code;
  }
  return encoder.encodeInto(text, all.subarray(at)).written;
}

// Words, and texts with their length before them.
export function argument(values: readonly (number | string)[]): Bytes {
  // A UTF-16 unit has at most 3 bytes in UTF-8.
  const all = new Uint8Array(values.reduce<number>((sum, value) => sum + 4 + (typeof value === 'string' ? value.length * 3 : 0), 0)), words = new DataView(all.buffer);
  let at = 0;
  for (const value of values) {
    const length = typeof value === 'string' ? writeText(value, all, at + 4) : 0;
    words.setUint32(at, typeof value === 'string' ? length : value, true);
    at += 4 + length;
  }
  return all.subarray(0, at);
}

// The names have the order of `change_of` in kernel/src/edits.rs. `text` is JSON, or the id of a rename.
const OPERATIONS = ['append', 'set', 'unset', 'rename', 'insert'] as const;
export interface Operation {
  do: typeof OPERATIONS[number];
  node?: number;
  key?: string;
  text?: string;
}

export const operationsArgument = (operations: readonly Operation[]): Bytes => argument(operations.flatMap(({ do: name, node = 0, key = '', text = '' }) => [OPERATIONS.indexOf(name), node, key, text]));

// `onTrap` takes the error that stopped the kernel. Its state is lost then, and each later call fails too.
export function callsOf(instance: WebAssembly.Instance, onTrap: (error: unknown) => void = () => {}) {
  const exports = instance.exports as Record<string, (...args: number[]) => number>, memory = instance.exports['memory'] as WebAssembly.Memory;
  const call = (name: string, ...args: number[]): number => {
    try {
      return exports[name]!(...args);
    } catch (error) {
      onTrap(error);
      throw error;
    }
  };
  // Valid only until the next call, which can grow the memory.
  const view = (at: number, length: number): Bytes => new Uint8Array(memory.buffer as ArrayBuffer, at, length);
  const put = (bytes: Uint8Array): void => view(call('input', bytes.length) >>> 0, bytes.length).set(bytes);
  const answer = (): Uint32Array => new Uint32Array(memory.buffer, exports['result']!(), 4);
  const list = (at: number): Uint32Array<ArrayBuffer> => {
    const [start = 0, count = 0] = answer();
    if (at >= count) throw new Error('The answer of the kernel is too short');
    const [address, length] = new Uint32Array(memory.buffer, start + at * 8, 2);
    return new Uint32Array(memory.buffer as ArrayBuffer, address, length).slice();
  };
  const words = (): Uint32Array<ArrayBuffer> => list(0);
  const bytes = (): Bytes => { const found = answer(); return view(word(found, 2), word(found, 3)); };
  const text = (): string => utf8.decode(bytes());
  const accepted = (refused: number): void => { if (refused !== 0) throw new Refused(text()); };
  return { call, view, put, list, words, bytes, text, accepted };
}

// Whoever knows the hashes can write a document that takes very long to open. So a random number goes into them, before a document is opened or read.
export function seedHashes(instance: WebAssembly.Instance): void {
  (instance.exports['seed'] as (seed: bigint) => void)(crypto.getRandomValues(new BigUint64Array(1))[0]!);
}

const CHANGE: Column = { name: 'change', property: '' };

export function kernelOf(calls: ReturnType<typeof callsOf>, columns: readonly (readonly Column[])[]) {
  const { call, put, text } = calls;
  let properties: readonly (readonly Column[])[] = [], changes: ChangesAt | null = null, shown = columns;
  const arrange = (): void => { shown = columns.map((of, at) => [...of, ...properties[at] ?? [], ...(changes ? [CHANGE] : [])]); };
  return {
    calls,
    columnsOf: (tab: TabId): readonly Column[] => shown[TAB_IDS.indexOf(tab)] ?? [],
    // The columns of properties of each tab, after its others. showProperties of view.ts makes them, because the command needs no tables.
    addColumns(added: readonly (readonly Column[])[]): void {
      properties = added;
      arrange();
      put(argument(added.flatMap((of, tab) => of.flatMap(({ property, fact }) => [tab, property, fact?.kind === 'ref' ? 1 : 0]))));
      call('set_properties');
    },
    // What changed since the older document, or null without one. The tables then have a column for it, after all others.
    changes: (): ChangesAt | null => changes,
    showChanges(found: ChangesAt): void {
      changes = found;
      arrange();
    },
    facts(): Facts {
      call('facts');
      const { counts, document, versions, now, made } = JSON.parse(text()) as { counts: number[]; document: number | null; versions: number[]; now: number; made: number };
      return { counts: Object.fromEntries(TAB_IDS.map((tab, i) => [tab, counts[i]])) as Record<TabId, number>, document, version: versions[now]!, versions, made };
    },
    step(forward: boolean): void { call('step', Number(forward)); },
  };
}
