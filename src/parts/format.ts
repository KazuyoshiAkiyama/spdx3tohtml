import { ENCODING, unpack } from './codec.ts';

export const PARTS_VERSION = 1;

export class PartsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PartsError';
  }
}

export const DAMAGED = 'The parts of the document are incomplete or damaged';

// A copy of src/model/json.ts, so that src/parts imports nothing outside it.
export type Json = null | boolean | number | string | Json[] | JsonObject;

export interface JsonObject {
  [key: string]: Json;
}

export interface RawRoot {
  version: string | undefined;
  count: string | undefined;
  attributes: Record<string, string>;
  json: string;
}

export interface RawPart {
  group: string | undefined;
  encoding: string | undefined;
  count: string | undefined;
  data: string;
}

export interface FoundParts {
  root: RawRoot | null;
  parts: Iterable<RawPart>;
}

export const rawRoot = (named: Readonly<Record<string, string>>, json: string): RawRoot => ({
  version: named['data-version'],
  count: named['data-count'],
  attributes: Object.fromEntries(Object.entries(named).filter(([name]) => name.startsWith('data-') && name !== 'data-version' && name !== 'data-count')),
  json,
});

export const rawPart = (named: Readonly<Record<string, string>>, data: string): RawPart => ({
  group: named['data-group'],
  encoding: named['data-encoding'],
  count: named['data-count'],
  data,
});

const MAX_ARRAY_LENGTH = 2 ** 32 - 1;

export const countOf = (text: string | undefined): number => {
  if (text === undefined || !/^\d+$/.test(text) || Number(text) > MAX_ARRAY_LENGTH) throw new PartsError(DAMAGED);
  return Number(text);
};

const isElement = (value: unknown): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value);

export async function readParts<T>({ root, parts }: FoundParts, asElement: (value: JsonObject) => T, onPart?: () => void): Promise<{ root: string; elements: T[] }> {
  if (root === null) throw new PartsError('The document has no root');
  if (root.version !== String(PARTS_VERSION)) throw new PartsError(`The document has parts of version ${root.version}, and this reader reads version ${PARTS_VERSION}`);
  const placed: (T | undefined)[] = new Array(countOf(root.count));
  let filled = 0;
  for (const part of parts) {
    if (part.encoding !== ENCODING) throw new PartsError(`A part has an unknown encoding: ${part.encoding}`);
    const count = countOf(part.count);
    const text = await unpack(part.data).catch(() => {
      throw new PartsError(`A part is not valid ${ENCODING}`);
    });
    const [gaps, ...elements] = parsedBody(text);
    if (!Array.isArray(gaps) || gaps.length !== elements.length || elements.length !== count) throw new PartsError(DAMAGED);
    let key = 0;
    for (const [at, item] of elements.entries()) {
      const gap: unknown = gaps[at];
      key += Number(gap);
      if (!Number.isSafeInteger(gap) || (at > 0 && Number(gap) < 1) || !isElement(item) || !(key >= 0 && key < placed.length) || placed[key] !== undefined) throw new PartsError(DAMAGED);
      placed[key] = asElement(item);
      filled += 1;
    }
    onPart?.();
  }
  if (filled !== placed.length) throw new PartsError(DAMAGED);
  return { root: root.json, elements: placed as T[] };
}

function parsedBody(text: string): unknown[] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new PartsError(DAMAGED);
  }
  if (!Array.isArray(value)) throw new PartsError(DAMAGED);
  return value;
}
