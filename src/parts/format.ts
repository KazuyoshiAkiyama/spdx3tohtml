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
  json?: string | undefined;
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
  json: named['data-json'],
  data,
});

const MAX_ARRAY_LENGTH = 2 ** 32 - 1;

export const countOf = (text: string | undefined): number => {
  if (text === undefined || !/^\d+$/.test(text) || Number(text) > MAX_ARRAY_LENGTH) throw new PartsError(DAMAGED);
  return Number(text);
};

const isElement = (value: unknown): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value);

export interface CheckedPart {
  keys: Uint32Array;
  elements: JsonObject[];
}

export function checkedRoot(root: RawRoot | null): { json: string; count: number } {
  if (root === null) throw new PartsError('The document has no root');
  if (root.version !== String(PARTS_VERSION)) throw new PartsError(`The document has parts of version ${root.version}, and this reader reads version ${PARTS_VERSION}`);
  return { json: root.json, count: countOf(root.count) };
}

export function checkedEncoding(part: RawPart): string {
  if (part.encoding !== ENCODING) throw new PartsError(`A part has an unknown encoding: ${part.encoding}`);
  return part.data;
}

export const notEncoded = (): never => {
  throw new PartsError(`A part is not valid ${ENCODING}`);
};

// Every gap after the first is at least 1, so keys rise and elementAt can binary-search them.
export function checkedPart(text: string, count: number): CheckedPart {
  const [gaps, ...elements] = parsedBody(text);
  if (!Array.isArray(gaps) || gaps.length !== elements.length || elements.length !== count) throw new PartsError(DAMAGED);
  const keys = new Uint32Array(count);
  let key = 0;
  for (const [at, item] of elements.entries()) {
    const gap: unknown = gaps[at];
    key += Number(gap);
    if (!Number.isSafeInteger(gap) || (at > 0 && Number(gap) < 1) || !isElement(item) || !(key >= 0 && key < MAX_ARRAY_LENGTH)) throw new PartsError(DAMAGED);
    keys[at] = key;
  }
  return { keys, elements: elements as JsonObject[] };
}

// Marks the keys of a part in a bitmap of the whole document, and throws when one is out of range or taken.
export function placeKeys(keys: Uint32Array, taken: Uint8Array, count: number): void {
  for (const key of keys) {
    const bit = 1 << (key & 7);
    if (key >= count || (taken[key >> 3] ?? 0) & bit) throw new PartsError(DAMAGED);
    taken[key >> 3] = (taken[key >> 3] ?? 0) | bit;
  }
}

export async function readParts<T>({ root, parts }: FoundParts, asElement: (value: JsonObject) => T, onPart?: () => void): Promise<{ root: string; elements: T[] }> {
  const { json, count } = checkedRoot(root);
  const placed: T[] = new Array(count);
  const taken = new Uint8Array(Math.ceil(count / 8));
  let filled = 0;
  for (const part of parts) {
    const text = await unpack(checkedEncoding(part)).catch(notEncoded);
    const { keys, elements } = checkedPart(text, countOf(part.count));
    placeKeys(keys, taken, count);
    elements.forEach((element, at) => {
      placed[keys[at] ?? 0] = asElement(element);
    });
    filled += elements.length;
    onPart?.();
  }
  if (filled !== count) throw new PartsError(DAMAGED);
  return { root: json, elements: placed };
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
