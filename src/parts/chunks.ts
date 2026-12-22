// The parts format of docs/parts-format.md.

export const PARTS_VERSION = 1;

export class PartsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PartsError';
  }
}

const INCOMPLETE = 'The embedded document is incomplete or damaged';

export const CHUNK_JSON_CHARACTERS = 3_300_000;

export interface PackedChunk {
  group: string;
  count: number;
  json: number;
  data: string;
}

export interface ParsedChunk<T> {
  keys: number[];
  elements: T[];
}

export interface PartsHeader {
  version: number;
  count: number;
}

export type Compress = (text: string) => Promise<string>;

export interface ChunkWriter<T> {
  add(element: T): Promise<void>;
  end(): Promise<number>;
}

// shortcut: the writer gives every element the next key, so a save re-keys densely; a writer that keeps untouched chunks must keep the keys it read.
export function chunkWriter<T>(groupOf: (element: T) => string, compress: Compress, emit: (chunk: PackedChunk) => unknown, chunkCharacters = CHUNK_JSON_CHARACTERS): ChunkWriter<T> {
  const open = new Map<string, { keys: number[]; texts: string[]; size: number }>();
  let key = 0;
  const flush = async (group: string, batch: { keys: number[]; texts: string[] }): Promise<void> => {
    const gaps = batch.keys.map((at, index) => at - (batch.keys[index - 1] ?? 0));
    const text = `[${JSON.stringify(gaps)},${batch.texts.join(',')}]`;
    await emit({ group, count: batch.keys.length, json: text.length, data: await compress(text) });
  };
  return {
    async add(element) {
      const group = groupOf(element);
      const batch = open.get(group) ?? { keys: [], texts: [], size: 0 };
      open.set(group, batch);
      const text = JSON.stringify(element);
      batch.keys.push(key);
      key += 1;
      batch.texts.push(text);
      batch.size += text.length + 1;
      if (batch.size < chunkCharacters) return;
      open.delete(group);
      await flush(group, batch);
    },
    async end() {
      for (const [group, batch] of open) await flush(group, batch);
      open.clear();
      return key;
    },
  };
}

export async function writeChunks<T>(elements: Iterable<T>, groupOf: (element: T) => string, compress: Compress, emit: (chunk: PackedChunk) => unknown): Promise<number> {
  const writer = chunkWriter(groupOf, compress, emit);
  for (const element of elements) await writer.add(element);
  return writer.end();
}

export function parseChunk<T>(text: string, asElement: (value: unknown) => T | undefined): ParsedChunk<T> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new PartsError(INCOMPLETE);
  }
  const [gaps, ...rest] = Array.isArray(value) ? value : [];
  if (!Array.isArray(gaps) || gaps.length !== rest.length) throw new PartsError(INCOMPLETE);
  const keys: number[] = [];
  const elements: T[] = [];
  let key = 0;
  for (const [at, item] of rest.entries()) {
    const gap: unknown = gaps[at];
    const read = asElement(item);
    if (!Number.isSafeInteger(gap) || read === undefined) throw new PartsError(INCOMPLETE);
    key += Number(gap);
    keys.push(key);
    elements.push(read);
  }
  return { keys, elements };
}

export function assembleChunks<T>(chunks: readonly { group: string; chunk: ParsedChunk<T> }[], header: PartsHeader): T[] {
  if (header.version !== PARTS_VERSION) throw new PartsError(`The embedded document has parts of version ${header.version}, and this page reads version ${PARTS_VERSION}`);
  const groups = new Map<string, { keys: number[]; elements: T[]; at: number }>();
  for (const { group, chunk } of chunks) {
    const into = groups.get(group) ?? { keys: [], elements: [], at: 0 };
    groups.set(group, into);
    for (const key of chunk.keys) into.keys.push(key);
    for (const element of chunk.elements) into.elements.push(element);
  }
  const open = [...groups.values()];
  const ordered: T[] = [];
  let last = -Infinity;
  for (;;) {
    let next: (typeof open)[number] | undefined;
    for (const group of open) {
      const key = group.keys[group.at];
      if (key !== undefined && key < (next?.keys[next.at] ?? Infinity)) next = group;
    }
    if (next === undefined) break;
    const key = next.keys[next.at] ?? Infinity;
    if (key <= last || next.at >= next.elements.length) throw new PartsError(INCOMPLETE);
    ordered.push(next.elements[next.at] as T);
    last = key;
    next.at += 1;
  }
  if (ordered.length !== header.count || open.some((group) => group.at !== group.elements.length)) throw new PartsError(INCOMPLETE);
  return ordered;
}
