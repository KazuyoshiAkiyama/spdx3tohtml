import { constants, isUtf8 } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { constants as fsConstants, createWriteStream } from 'node:fs';
import { access, open, readlink, realpath, rename, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { Readable, Transform, type TransformCallback } from 'node:stream';
import { finished, pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { stringLimit } from '../model/document.ts';
import { bareObject, parseJsonText, type Json, type JsonObject } from '../model/json.ts';
import { textCollector, type LicenseTexts } from '../model/license-texts.ts';
import { unmatchedProducts, type UnmatchedProduct, type VexStatement } from '../model/vex.ts';
import { oneLine } from './one-line.ts';
import { NESTING_LIMIT, rootKeyProblem, TOO_DEEP } from './whole-text.ts';
import { renderPage } from '../html/page.ts';
import type { Packed } from '../html/packed.ts';

export class StreamError extends Error {}

const NOT_JSON = 'The input is not JSON';
const NOT_ARRAY = '@graph must be an array';
const BATCH = 1 << 16;

export type InputFacts = { replaced: boolean; inexactNumbers: number };

const rangeFault = (): StreamError => new StreamError(`An element of @graph is too large to read as one string. ${stringLimit(constants.MAX_STRING_LENGTH)}`);

function fromInput<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    throw error instanceof RangeError ? rangeFault() : error;
  }
}

type Item =
  | { kind: 'entry'; key: string; value: Json }
  | { kind: 'graph' }
  | { kind: 'element'; value: JsonObject };

export type ChunkSource = AsyncIterable<Uint8Array | string> | Iterable<Uint8Array | string>;

export const toBytes = (chunk: Uint8Array | string): Uint8Array => typeof chunk === 'string' ? Buffer.from(chunk) : chunk;

async function* decodeChunks(source: ChunkSource, facts: InputFacts): AsyncGenerator<string> {
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let tail: Uint8Array = new Uint8Array(0);
  try {
    for await (const chunk of source) {
      const piece = toBytes(chunk);
      if (!facts.replaced) {
        const bytes = tail.length === 0 ? piece : Buffer.concat([tail, piece]);
        const whole = bytes.length - unfinishedBytes(bytes);
        if (!isUtf8(bytes.subarray(0, whole))) facts.replaced = true;
        tail = new Uint8Array(bytes.subarray(whole));
      }
      yield decoder.decode(piece, { stream: true });
    }
  } catch {
    throw new StreamError('Cannot read the input');
  }
  if (tail.length > 0) facts.replaced = true;
  const rest = decoder.decode();
  if (rest !== '') yield rest;
}

function unfinishedBytes(bytes: Uint8Array): number {
  for (let back = 1; back <= Math.min(3, bytes.length); back += 1) {
    const byte = bytes[bytes.length - back] ?? 0;
    if (byte < 0x80) return 0;
    if (byte >= 0xc0) return (byte >= 0xf0 ? 4 : byte >= 0xe0 ? 3 : 2) > back ? back : 0;
  }
  return 0;
}

const END = -1;

class Reader {
  private chunk = '';
  private at = 0;
  private started = false;

  private readonly chunks: AsyncGenerator<string>;

  constructor(chunks: AsyncGenerator<string>) {
    this.chunks = chunks;
  }

  close(): Promise<unknown> {
    return this.chunks.return(undefined);
  }

  private async refill(): Promise<boolean> {
    for (;;) {
      const next = await this.chunks.next();
      if (next.done) return false;
      let text = next.value;
      if (!this.started && text !== '') {
        this.started = true;
        if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
      }
      if (text !== '') {
        this.chunk = text;
        this.at = 0;
        return true;
      }
    }
  }

  async peek(): Promise<number> {
    for (;;) {
      if (this.at >= this.chunk.length && !(await this.refill())) return END;
      const chunk = this.chunk;
      for (let i = this.at; i < chunk.length; i += 1) {
        const c = chunk.charCodeAt(i);
        // JSON whitespace is these four characters and no other.
        if (c !== 32 && c !== 10 && c !== 13 && c !== 9) {
          this.at = i;
          return c;
        }
      }
      this.at = chunk.length;
    }
  }

  take(): void {
    this.at += 1;
  }

  async cutValueText(maxDepth: number): Promise<string> {
    const parts: string[] = [];
    let depth = 0;
    let inString = false;
    let escaped = false;
    const first = this.chunk.charCodeAt(this.at);
    const literal = first !== 34 && first !== 123 && first !== 91;
    for (;;) {
      const chunk = this.chunk;
      const from = this.at;
      const end = chunk.length;
      let i = from;
      let done = false;
      if (literal) {
        for (; i < end; i += 1) {
          const c = chunk.charCodeAt(i);
          if (c === 44 || c === 125 || c === 93 || c === 32 || c === 10 || c === 13 || c === 9) {
            done = true;
            break;
          }
        }
      } else {
        for (; i < end; i += 1) {
          const c = chunk.charCodeAt(i);
          if (inString) {
            if (escaped) escaped = false;
            else if (c === 92) escaped = true;
            else if (c === 34) {
              inString = false;
              if (depth === 0) {
                i += 1;
                done = true;
                break;
              }
            }
          } else if (c === 34) inString = true;
          else if (c === 123 || c === 91) {
            depth += 1;
            if (depth > maxDepth) throw new StreamError(TOO_DEEP);
          } else if (c === 125 || c === 93) {
            depth -= 1;
            if (depth === 0) {
              i += 1;
              done = true;
              break;
            }
          }
        }
      }
      parts.push(from === 0 && i === end ? chunk : chunk.slice(from, i));
      this.at = i;
      if (done || !(await this.refill())) return parts.length === 1 ? parts[0] ?? '' : fromInput(() => parts.join(''));
    }
  }
}

const isShallowObject = (value: unknown): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value);

async function* scanRoot(reader: Reader, facts: InputFacts): AsyncGenerator<Item, string | null> {
  let inexact = 0;
  const options = { onInexactNumber: () => { inexact += 1; } };
  const parse = (text: string): Json => {
    inexact = 0;
    try {
      return parseJsonText(text, options);
    } catch (error) {
      throw error instanceof RangeError ? rangeFault() : new StreamError(NOT_JSON);
    }
  };
  const value = async (levelsAbove: number): Promise<Json> => {
    if (await reader.peek() === END) throw new StreamError(NOT_JSON);
    return parse(await reader.cutValueText(NESTING_LIMIT - levelsAbove));
  };
  let problem: string | null = null;
  const inexactOfRootValue = new Map<string, number>();
  const keys: string[] = [];

  async function* scanGraph(keep: boolean): AsyncGenerator<Item> {
    reader.take();
    if (keep) yield { kind: 'graph' };
    if (await reader.peek() === 93) {
      reader.take();
      return;
    }
    for (;;) {
      const element = await value(2);
      if (keep) {
        facts.inexactNumbers += inexact;
        if (!isShallowObject(element)) problem ??= 'Each element of @graph must be an object';
        else if (problem === null) yield { kind: 'element', value: element };
      }
      const c = await reader.peek();
      if (c !== 44 && c !== 93) throw new StreamError(NOT_JSON);
      reader.take();
      if (c === 93) return;
    }
  }

  let c = await reader.peek();
  if (c !== 123) {
    await value(0);
    if (await reader.peek() !== END) throw new StreamError(NOT_JSON);
    throw new StreamError('The root must be an object');
  }
  reader.take();
  let seenGraph = false;
  c = await reader.peek();
  if (c === 125) {
    reader.take();
  } else {
    for (;;) {
      if (c !== 34) throw new StreamError(NOT_JSON);
      const key = String(parse(await reader.cutValueText(0)));
      if (await reader.peek() !== 58) throw new StreamError(NOT_JSON);
      reader.take();
      keys.push(key);
      if (key !== '@graph') {
        const entry = await value(1);
        inexactOfRootValue.set(key, inexact);
        yield { kind: 'entry', key, value: entry };
      } else {
        const keep = !seenGraph;
        seenGraph = true;
        if (await reader.peek() === 91) yield* scanGraph(keep);
        else {
          await value(1);
          if (keep) problem ??= NOT_ARRAY;
        }
      }
      c = await reader.peek();
      if (c === 44) {
        reader.take();
        c = await reader.peek();
        continue;
      }
      if (c !== 125) throw new StreamError(NOT_JSON);
      reader.take();
      break;
    }
  }
  if (await reader.peek() !== END) throw new StreamError(NOT_JSON);
  if (!seenGraph) problem ??= NOT_ARRAY;
  for (const count of inexactOfRootValue.values()) facts.inexactNumbers += count;
  return rootKeyProblem(keys) ?? problem;
}

// The base64 of the bytes in pieces whose length is a multiple of 3, so the pieces join to the base64 of the whole.
class Base64 extends Transform {
  private rest = Buffer.alloc(0);

  override _transform(chunk: Buffer, _encoding: BufferEncoding, done: TransformCallback): void {
    const all = this.rest.length === 0 ? chunk : Buffer.concat([this.rest, chunk]);
    const whole = all.length - (all.length % 3);
    this.rest = Buffer.from(all.subarray(whole));
    done(null, whole === 0 ? undefined : all.toString('base64', 0, whole));
  }

  override _flush(done: TransformCallback): void {
    done(null, this.rest.length === 0 ? undefined : this.rest.toString('base64'));
  }
}

const put = (sink: NodeJS.WritableStream, text: string): Promise<void> =>
  new Promise((resolve, reject) => { sink.write(text, (error) => (error ? reject(error) : resolve())); });

export type PageInput = Omit<Parameters<typeof renderPage>[0], 'packedDocument' | 'licenseTexts'>;

function renderAround(page: PageInput, licenseTexts: string | null): [string, string] {
  const packedMark = randomUUID() as Packed;
  const [head, tail, ...more] = renderPage({ ...page, packedDocument: packedMark, ...(licenseTexts === null ? {} : { licenseTexts }) }).split(packedMark);
  if (head === undefined || tail === undefined || more.length > 0) throw new Error('The page must hold the packed document once');
  return [head, tail];
}

export async function streamPage(input: { source: ChunkSource; page: PageInput; list: (() => LicenseTexts) | null; vex: readonly VexStatement[]; sink: NodeJS.WritableStream }): Promise<{ facts: InputFacts; unmatched: UnmatchedProduct[] }> {
  const { page, sink } = input;
  const facts: InputFacts = { replaced: false, inexactNumbers: 0 };
  const reader = new Reader(decodeChunks(input.source, facts));
  const items = scanRoot(reader, facts);
  const collector = input.list === null ? null : textCollector(input.list);
  const unmatched = unmatchedProducts(input.vex);
  const skeleton = bareObject();
  const graphMark = randomUUID();
  const marker = JSON.stringify(graphMark);
  const splitSkeleton = (): [string, string] => {
    const text = fromInput(() => JSON.stringify(skeleton, null, 2));
    const at = text.indexOf(marker);
    return [text.slice(0, at), text.slice(at + marker.length)];
  };
  const keepEntry = (item: Item): void => {
    if (item.kind === 'entry') skeleton[item.key] = item.value;
  };
  const assertSerializable = (): void => {
    splitSkeleton();
  };
  const finish = (problem: string | null): void => {
    if (problem === null) return;
    assertSerializable();
    throw new StreamError(problem);
  };

  async function* pieces(before: string): AsyncGenerator<string> {
    let batch = `${before}[`;
    let first = true;
    let next = await items.next();
    for (; !next.done; next = await items.next()) {
      const item = next.value;
      if (item.kind !== 'element') {
        keepEntry(item);
        continue;
      }
      collector?.add(item.value);
      fromInput(() => unmatched.add(item.value));
      const element = item.value;
      batch = fromInput(() => `${batch}${first ? '' : ','}\n    ${JSON.stringify(element, null, 2).replaceAll('\n', '\n    ')}`);
      first = false;
      if (batch.length >= BATCH) {
        yield batch;
        batch = '';
      }
    }
    finish(next.value);
    const [again, after] = splitSkeleton();
    if (again !== before) throw new Error('The text before @graph changed after it was written');
    yield `${batch}${first ? ']' : '\n  ]'}${after}\n`;
  }

  try {
    let next = await items.next();
    for (; !next.done && next.value.kind !== 'graph'; next = await items.next()) keepEntry(next.value);
    if (next.done) {
      finish(next.value);
      throw new Error('The scan ended without @graph, and it returns a problem then');
    }
    skeleton['@graph'] = graphMark;
    const [before] = splitSkeleton();
    const [head, tail] = renderAround(page, null);
    await put(sink, head);
    await pipeline(Readable.from(pieces(before)), createGzip({ level: 6, chunkSize: 1 << 18 }), new Base64(), sink, { end: false });
    const texts = collector?.texts() ?? null;
    const [again, after] = texts === null ? [head, tail] : renderAround(page, JSON.stringify(texts));
    if (again !== head) throw new Error('The page before the packed document changed with the license texts');
    sink.end(after);
    await finished(sink);
  } finally {
    await reader.close();
  }
  return { facts, unmatched: unmatched.products() };
}

export interface Output {
  sink: NodeJS.WritableStream;
  temporary: string;
  commit(): Promise<void>;
  abort(): Promise<void>;
}

export class OutputError extends Error {}

// realpath refuses a symbolic link whose file does not exist yet, so the links are followed one by one to the path to create.
async function linkTarget(path: string): Promise<string> {
  for (let hops = 0; hops < 40; hops += 1) {
    const link = await readlink(path).catch(() => null);
    if (link === null) return path;
    path = resolve(await realpath(dirname(path)), link);
  }
  throw new OutputError('Cannot write the output');
}

export async function openOutput(destination: string | null, stdout: NodeJS.WritableStream): Promise<Output> {
  const existing = destination === null ? null : await stat(destination).catch(() => null);
  if (existing?.isDirectory()) throw new OutputError('Cannot write the output');
  // The rename would replace a write-protected file, which a write in place refuses, as 0.10.0 and rehash do.
  if (destination !== null && existing?.isFile()) await access(destination, fsConstants.W_OK).catch(() => { throw new OutputError('Cannot write the output'); });
  const target = destination !== null && (existing === null || existing.isFile()) ? await realpath(destination).catch(() => linkTarget(destination)) : null;
  const temporary = target === null ? join(tmpdir(), `spdx3tohtml.${randomUUID()}.tmp`) : join(dirname(target), `.${basename(target)}.${randomUUID()}.tmp`);
  const handle = await open(temporary, 'wx').catch(() => {
    throw new OutputError(target === null ? `Cannot create a temporary file in ${oneLine(tmpdir())}. Set TMPDIR to a folder that can be written` : `Cannot create a temporary file next to ${oneLine(target)}`);
  });
  try {
    if (existing?.isFile()) await handle.chmod(existing.mode & 0o7777);
  } catch (error) {
    await handle.close();
    await rm(temporary, { force: true });
    throw error;
  }
  const sink = handle.createWriteStream({ highWaterMark: 1 << 20 });
  sink.on('error', () => {});
  return {
    sink,
    temporary,
    async commit() {
      if (target !== null) return rename(temporary, target);
      const page = await open(temporary);
      await rm(temporary);
      await pipeline(page.createReadStream(), destination === null ? stdout : createWriteStream(destination), { end: destination !== null });
    },
    async abort() {
      sink.destroy();
      await rm(temporary, { force: true });
    },
  };
}
