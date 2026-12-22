// The parts format of docs/parts-format.md.

import { gzipBase64, type Codec } from './codec.ts';

export const PARTS_VERSION = 1;

export class PartsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PartsError';
  }
}

export const DAMAGED = 'The parts of the document are incomplete or damaged';

export const PART_CHARACTERS = 3_300_000;

export interface PackedPart {
  group: string;
  encoding: string;
  count: number;
  json: number;
  data: string;
}

export interface PartWriter<T> {
  add(element: T): Promise<void>;
  end(): Promise<number>;
}

export function partWriter<T>(groupOf: (element: T) => string, codec: Codec, emit: (part: PackedPart) => unknown, partCharacters = PART_CHARACTERS): PartWriter<T> {
  const open = new Map<string, { keys: number[]; texts: string[]; size: number }>();
  let key = 0;
  const flush = async (group: string, batch: { keys: number[]; texts: string[] }): Promise<void> => {
    const gaps = batch.keys.map((at, index) => at - (batch.keys[index - 1] ?? 0));
    const text = `[${JSON.stringify(gaps)},${batch.texts.join(',')}]`;
    await emit({ group, encoding: codec.encoding, count: batch.keys.length, json: text.length, data: await codec.pack(text) });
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
      if (batch.size < partCharacters) return;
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

export async function writeParts<T>(elements: Iterable<T>, groupOf: (element: T) => string, codec: Codec, emit: (part: PackedPart) => unknown): Promise<number> {
  const writer = partWriter(groupOf, codec, emit);
  for (const element of elements) await writer.add(element);
  return writer.end();
}

// The attributes and texts of the scripts as a page holds them, not yet checked.
export interface RootInput {
  version: string | undefined;
  count: string | undefined;
  json: string;
}

export interface PartInput {
  encoding: string | undefined;
  count: string | undefined;
  data: string;
}

const countOf = (text: string | undefined): number => {
  if (text === undefined || !/^\d+$/.test(text)) throw new PartsError(DAMAGED);
  return Number(text);
};

export async function readParts<T>(root: RootInput | null, parts: Iterable<PartInput>, asElement: (value: unknown) => T | undefined, onPart?: () => void): Promise<{ root: string; elements: T[] }> {
  if (root === null) throw new PartsError('The document has no root');
  if (root.version !== String(PARTS_VERSION)) throw new PartsError(`The document has parts of version ${root.version}, and this reader reads version ${PARTS_VERSION}`);
  const placed: (T | undefined)[] = new Array(countOf(root.count));
  let filled = 0;
  for (const part of parts) {
    if (part.encoding !== gzipBase64.encoding) throw new PartsError(`A part has an unknown encoding: ${part.encoding}`);
    const count = countOf(part.count);
    const text = await gzipBase64.unpack(part.data).catch(() => {
      throw new PartsError(`A part is not valid ${gzipBase64.encoding}`);
    });
    const [gaps, ...elements] = parsedBody(text);
    if (!Array.isArray(gaps) || gaps.length !== elements.length || elements.length !== count) throw new PartsError(DAMAGED);
    let key = 0;
    for (const [at, item] of elements.entries()) {
      const gap: unknown = gaps[at];
      const element = asElement(item);
      key += Number(gap);
      if (!Number.isSafeInteger(gap) || element === undefined || !(key >= 0 && key < placed.length) || placed[key] !== undefined) throw new PartsError(DAMAGED);
      placed[key] = element;
      filled += 1;
    }
    onPart?.();
  }
  if (filled !== placed.length) throw new PartsError(DAMAGED);
  return { root: root.json, elements: placed as T[] };
}

function parsedBody(text: string): unknown[] {
  try {
    const value: unknown = JSON.parse(text);
    if (Array.isArray(value)) return value;
  } catch {
    // A text that is not JSON is damaged like one that is not an array.
  }
  throw new PartsError(DAMAGED);
}
