import { checkedEncoding, checkedPart, checkedRoot, countOf, DAMAGED, PartsError, placeKeys, type FoundParts, type JsonObject } from './format.ts';
import type { PartPool } from './pool.ts';

export interface PartInfo {
  group: string;
  count: number;
  json: number;
  bytes: Uint8Array<ArrayBuffer>;
}

export interface ParsedPart {
  keys: Uint32Array;
  elements: readonly JsonObject[];
}

export interface Hold {
  release(): void;
}

export interface PartStore {
  readonly parts: readonly PartInfo[];
  parsed(part: number): ParsedPart | undefined;
  hold(parts: Iterable<number>, signal?: AbortSignal): Promise<Hold>;
}

export interface StoreOptions<Task, Result> {
  found: FoundParts;
  pool: PartPool;
  task: Task;
  asElement(value: JsonObject): JsonObject;
  // With elements, the store also parses each part on the main thread and hands over its elements.
  elements: boolean;
  // The store calls reader once with the element count of the document, and its answer once for each part.
  reader(count: number): (part: number, read: PartRead<Result>) => void;
}

export interface PartRead<Result> {
  keys: Uint32Array;
  result: Result;
  elements?: JsonObject[];
}

// Parsed JSON takes about 3 bytes of JS heap for each character of its text.
export const HEAP_PER_JSON_CHARACTER = 3;
const CACHE_CHARACTERS = 256_000_000 / HEAP_PER_JSON_CHARACTER;

const parsedElements = (text: string, count: number, asElement: (value: JsonObject) => JsonObject): ParsedPart & { elements: JsonObject[] } => {
  const part = checkedPart(text, count);
  return { keys: part.keys, elements: part.elements.map(asElement) };
};

export async function openStore<Task, Result>(options: StoreOptions<Task, Result>): Promise<{ root: string; count: number; store: PartStore }> {
  const { pool, task, asElement } = options;
  const root = checkedRoot(options.found.root);
  const onPart = options.reader(root.count);
  const taken = new Uint8Array(Math.ceil(root.count / 8));
  const parts: PartInfo[] = [];
  const failed = new AbortController();
  const reading = new Set<Promise<void>>();
  let filled = 0;

  async function read(part: number, data: string): Promise<void> {
    const info = parts[part] as PartInfo;
    let elements: JsonObject[] | undefined;
    const onText = options.elements ? (text: string) => void (elements = parsedElements(text, info.count, asElement).elements) : undefined;
    const reply = await pool.run<Task, Result>(data, info.count, task, { onText, signal: failed.signal });
    placeKeys(reply.keys, taken, root.count);
    filled += reply.keys.length;
    info.bytes = reply.bytes ?? info.bytes;
    onPart(part, { keys: reply.keys, result: reply.result, ...(elements ? { elements } : {}) });
  }

  try {
    for (const raw of options.found.parts) {
      const data = checkedEncoding(raw);
      parts.push({ group: raw.group ?? '', count: countOf(raw.count), json: countOf(raw.json), bytes: new Uint8Array() });
      const reads = read(parts.length - 1, data).finally(() => reading.delete(reads));
      reading.add(reads);
      // Two parts wait for each worker, so that a worker never waits for the main thread.
      if (reading.size >= pool.size * 2) await Promise.race(reading);
    }
    await Promise.all(reading);
  } catch (error) {
    failed.abort(error);
    throw error;
  }
  if (filled !== root.count) throw new PartsError(DAMAGED);
  return { root: root.json, count: root.count, store: partStore(parts, pool, asElement) };
}

function partStore(parts: readonly PartInfo[], pool: PartPool, asElement: (value: JsonObject) => JsonObject): PartStore {
  const cache = new Map<number, ParsedPart>();
  const loading = new Map<number, Promise<void>>();
  const pins = new Map<number, number>();
  let characters = 0;

  function evict(): void {
    for (const part of cache.keys()) {
      if (characters <= CACHE_CHARACTERS) return;
      if (pins.has(part)) continue;
      cache.delete(part);
      characters -= parts[part]?.json ?? 0;
    }
  }

  function load(part: number, signal: AbortSignal | undefined): Promise<void> {
    const info = parts[part];
    if (info === undefined) throw new RangeError(`No part ${part}`);
    const known = loading.get(part);
    if (known) return known;
    const loaded = pool.inflate(info.bytes, signal).then((text) => {
      cache.set(part, parsedElements(text, info.count, asElement));
      characters += info.json;
    }).finally(() => loading.delete(part));
    loading.set(part, loaded);
    return loaded;
  }

  function unpin(held: readonly number[]): void {
    for (const part of held) {
      const left = (pins.get(part) ?? 0) - 1;
      if (left > 0) pins.set(part, left);
      else pins.delete(part);
    }
    evict();
  }

  // A read moves a part to the end of the map, which evict() walks from its oldest entry.
  function parsed(part: number): ParsedPart | undefined {
    const found = cache.get(part);
    if (found === undefined) return undefined;
    cache.delete(part);
    cache.set(part, found);
    return found;
  }

  return {
    parts,
    parsed,
    async hold(wanted, signal) {
      const held = [...new Set(wanted)];
      for (const part of held) pins.set(part, (pins.get(part) ?? 0) + 1);
      try {
        await Promise.all(held.filter((part) => !cache.has(part)).map((part) => load(part, signal)));
      } catch (error) {
        unpin(held);
        throw error;
      }
      for (const part of held) parsed(part);
      evict();
      let released = false;
      return {
        release() {
          if (released) return;
          released = true;
          unpin(held);
        },
      };
    },
  };
}
