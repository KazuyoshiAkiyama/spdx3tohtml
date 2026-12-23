import { checkedEncoding, checkedPart, checkedRoot, countOf, DAMAGED, PartsError, placeKeys, type JsonObject } from './format.ts';
import type { PartsInDocument } from './dom.ts';
import type { PartPool } from './pool.ts';

interface PartInfo {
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
  parsed(part: number): ParsedPart | undefined;
  hold(parts: Iterable<number>): Promise<Hold>;
}

export interface PartRead<Result> {
  keys: Uint32Array;
  result: Result;
}

export interface StoreOptions<Task, Result> {
  found: PartsInDocument;
  pool: PartPool;
  task: Task;
  asElement(value: JsonObject): JsonObject;
  onPart(part: number, read: PartRead<Result>): void;
  // Parts that no hold keeps leave memory, oldest first, past this many characters of JSON.
  cacheCharacters: number;
}

// So that a worker never waits for the main thread.
const PARTS_IN_FLIGHT_PER_WORKER = 2;

// The count sizes the arrays of a reader, so a damaged count must fail before they are allocated.
export function rootCount(found: PartsInDocument): number {
  const { count } = checkedRoot(found.root);
  if (count !== found.elementCount) throw new PartsError(DAMAGED);
  return count;
}

export async function openStore<Task, Result>(options: StoreOptions<Task, Result>): Promise<{ root: string; store: PartStore }> {
  const { found, pool, task, onPart } = options;
  const count = rootCount(found);
  const taken = new Uint8Array(Math.ceil(count / 8));
  const parts: PartInfo[] = [];
  const failed = new AbortController();
  const reading = new Set<Promise<void>>();

  async function read(part: number, data: string): Promise<void> {
    const info = parts[part] as PartInfo;
    const reply = await pool.run<Task, Result>(data, info.count, task, failed.signal);
    placeKeys(reply.keys, taken, count);
    info.bytes = reply.bytes ?? info.bytes;
    onPart(part, { keys: reply.keys, result: reply.result });
  }

  try {
    for (const raw of found.parts) {
      const data = checkedEncoding(raw);
      parts.push({ count: countOf(raw.count), json: countOf(raw.json), bytes: new Uint8Array() });
      const reads = read(parts.length - 1, data).finally(() => reading.delete(reads));
      reading.add(reads);
      if (reading.size >= pool.size * PARTS_IN_FLIGHT_PER_WORKER) await Promise.race(reading);
    }
    await Promise.all(reading);
  } catch (error) {
    failed.abort(error);
    await Promise.allSettled(reading);
    throw error;
  }
  return { root: checkedRoot(found.root).json, store: partStore(parts, pool, options.asElement, options.cacheCharacters) };
}

function partStore(parts: readonly PartInfo[], pool: PartPool, asElement: (value: JsonObject) => JsonObject, cacheCharacters: number): PartStore {
  const cache = new Map<number, ParsedPart>();
  const loading = new Map<number, Promise<void>>();
  const pins = new Map<number, number>();
  let characters = 0;

  // The map keeps its insertion order, so a reinsertion makes it least recently used first.
  function touch(part: number, parsed: ParsedPart): void {
    cache.delete(part);
    cache.set(part, parsed);
  }

  function evict(): void {
    for (const part of cache.keys()) {
      if (characters <= cacheCharacters) return;
      if (pins.has(part)) continue;
      cache.delete(part);
      characters -= parts[part]?.json ?? 0;
    }
  }

  function load(part: number): Promise<void> {
    const info = parts[part];
    if (info === undefined) throw new RangeError(`No part ${part}`);
    const known = loading.get(part);
    if (known) return known;
    const loaded = pool.inflate(info.bytes).then((text) => {
      const checked = checkedPart(text, info.count);
      cache.set(part, { keys: checked.keys, elements: checked.elements.map(asElement) });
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

  function parsed(part: number): ParsedPart | undefined {
    const found = cache.get(part);
    if (found !== undefined) touch(part, found);
    return found;
  }

  return {
    parsed,
    async hold(wanted) {
      const held = [...new Set(wanted)];
      for (const part of held) pins.set(part, (pins.get(part) ?? 0) + 1);
      try {
        await Promise.all(held.filter((part) => !cache.has(part)).map(load));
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
