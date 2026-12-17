import { constants, isUtf8 } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, readFile, realpath, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { Readable, Transform, type TransformCallback } from 'node:stream';
import { finished, pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { isStackOverflow, parseJsonText, stringLimit, type SpdxDocument } from '../model/document.ts';
import { bareObject, type Json, type JsonObject } from '../model/json.ts';
import { textCollector, type LicenseTexts } from '../model/license-texts.ts';
import { unmatchedView, type VexStatement } from '../model/vex.ts';
import { renderPage } from '../html/page.ts';
import type { Packed } from '../html/packed.ts';

// From this many bytes of input the page is written as a stream. The one-string path holds the indented document as one
// string of at most 536,870,888 UTF-16 units, so it converts N bytes while N times the ratio of indented units to input
// bytes stays under that. The ratio was at most 1.43 over 56 of the 57 documents of fixtures/ that have a @graph, 1.61
// when they are minified, and 1.16 for AGL, and it has no upper bound. AGL input converted that way at 461,396,801 bytes
// and failed at 465,586,257. At 256 MiB the one-string path holds a ratio of 2.0, 1.24 times the largest seen; a margin
// of 1.2 over it allows only 265 MiB. The stream path writes the same page and was faster and smaller at every size
// measured: for 452 MB, 5.2 s and 302 MiB against 8.4 s and 4,325 MiB. docs/cli.md, "Convert a large input", has the numbers.
export const STREAM_FROM = 256 * 1024 * 1024;

// rehash, --diff and --serve have no stream path. They read an input whole up to this many bytes, because the decoded
// input is one string of at most this many UTF-16 units, and N bytes of UTF-8 decode to at most N units.
export const WHOLE_UP_TO = constants.MAX_STRING_LENGTH;

export class StreamError extends Error {}

export type Opened = { kind: 'whole'; bytes: Uint8Array } | { kind: 'stream'; source: AsyncIterable<Uint8Array>; atLeast: number };

export type ChunkSource = AsyncIterable<Uint8Array | string> | Iterable<Uint8Array | string>;

export async function openFile(path: string, streamFrom: number): Promise<Opened> {
  const info = await stat(path);
  if (!info.isFile()) return openChunks(createReadStream(path, { highWaterMark: 1 << 20 }), streamFrom);
  return info.size >= streamFrom ? { kind: 'stream', source: fileChunks(path), atLeast: info.size } : { kind: 'whole', bytes: await readFile(path) };
}

export async function openChunks(chunkSource: ChunkSource, streamFrom: number): Promise<Opened> {
  const iterator: AsyncIterator<Uint8Array | string> | Iterator<Uint8Array | string> = Symbol.asyncIterator in chunkSource ? chunkSource[Symbol.asyncIterator]() : chunkSource[Symbol.iterator]();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < streamFrom) {
    const next = await iterator.next();
    if (next.done) return { kind: 'whole', bytes: Buffer.concat(chunks) };
    const chunk = toBytes(next.value);
    chunks.push(chunk);
    size += chunk.length;
  }
  return { kind: 'stream', source: chainChunks(chunks, iterator), atLeast: size };
}

export function wholeRefusal(atLeast: number, wholeUpTo: number, reader: string): string {
  return `The input is too large for ${reader}. It has at least ${atLeast} bytes, and ${reader} reads at most ${wholeUpTo} bytes, because it holds the whole document as one string`;
}

const toBytes = (chunk: Uint8Array | string): Uint8Array => typeof chunk === 'string' ? Buffer.from(chunk) : chunk;

async function* fileChunks(path: string): AsyncGenerator<Uint8Array> {
  yield* createReadStream(path, { highWaterMark: 1 << 20 });
}

async function* chainChunks(first: Uint8Array[], iterator: AsyncIterator<Uint8Array | string> | Iterator<Uint8Array | string>): AsyncGenerator<Uint8Array> {
  try {
    for (let chunk = first.shift(); chunk !== undefined; chunk = first.shift()) yield chunk;
    for (let next = await iterator.next(); !next.done; next = await iterator.next()) yield toBytes(next.value);
  } finally {
    await iterator.return?.();
  }
}

// The messages of parseDocument, which the usual path gives.
export const NOT_JSON = 'The input is not JSON';
export const ROOT_NOT_OBJECT = 'The root must be an object';
const NOT_ARRAY = '@graph must be an array';
const BATCH = 1 << 16;

export type InputFacts = { replaced: boolean; inexactNumbers: number };

const rangeFault = (error: RangeError): StreamError => isStackOverflow(error) ? new StreamError(NOT_JSON) : new StreamError(`An element of @graph is too large to read as one string. ${stringLimit(constants.MAX_STRING_LENGTH)}`);

function fromInput<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    throw error instanceof RangeError ? rangeFault(error) : error;
  }
}

// A root key that repeats, or that JSON.parse lists earlier than the input does, makes the root of the input differ from
// the document. Both paths refuse it, the stream path because it has written the text before @graph when the key comes.
export function rootKeyProblem(keys: readonly string[]): string | null {
  const parsed = bareObject();
  for (const key of keys) {
    if (Object.hasOwn(parsed, key)) return `The key ${JSON.stringify(key)} appears more than once in the root. Each key of the root must appear once`;
    parsed[key] = null;
  }
  const at = Object.keys(parsed).findIndex((key, index) => key !== keys[index]);
  if (at < 0) return null;
  return `The key ${JSON.stringify(Object.keys(parsed)[at])} of the root is a whole number, so JavaScript lists it before ${JSON.stringify(keys[at])}. Put the whole-number keys of the root first, in ascending order`;
}

type Item =
  | { kind: 'entry'; key: string; value: Json }
  | { kind: 'graph' }
  | { kind: 'element'; value: JsonObject };

async function* decodeChunks(source: AsyncIterable<Uint8Array>, facts: InputFacts): AsyncGenerator<string> {
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let tail: Uint8Array = new Uint8Array(0);
  try {
    for await (const piece of source) {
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

  async cutValueText(): Promise<string> {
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
          else if (c === 123 || c === 91) depth += 1;
          else if (c === 125 || c === 93) {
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

// The keys of the root of a JSON text that JSON.parse read as an object, in the order of the text.
export async function rootKeysOf(text: string): Promise<string[]> {
  const reader = new Reader((async function* () { yield text; })());
  const keys: string[] = [];
  await reader.peek();
  reader.take();
  for (let c = await reader.peek(); c !== 125; c = await reader.peek()) {
    if (c === 44) {
      reader.take();
      continue;
    }
    keys.push(String(JSON.parse(await reader.cutValueText())));
    await reader.peek();
    reader.take();
    await reader.peek();
    await reader.cutValueText();
  }
  return keys;
}

const isShallowObject = (value: unknown): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value);

async function* scanRoot(reader: Reader, facts: InputFacts): AsyncGenerator<Item> {
  let inexact = 0;
  const options = { onInexactNumber: () => { inexact += 1; } };
  const parse = (text: string): Json => {
    inexact = 0;
    try {
      return parseJsonText(text, options);
    } catch (error) {
      throw error instanceof RangeError ? rangeFault(error) : new StreamError(NOT_JSON);
    }
  };
  const value = async (): Promise<Json> => {
    if (await reader.peek() === END) throw new StreamError(NOT_JSON);
    return parse(await reader.cutValueText());
  };
  let problem: string | null = null;
  const inexactOfRootValue = new Map<string, number>();
  const keys: string[] = [];

  // A @graph after the first is an error of the root keys. It is read element by element all the same, so it never needs one string.
  async function* scanGraph(first: boolean): AsyncGenerator<Item> {
    reader.take();
    if (first) yield { kind: 'graph' };
    if (await reader.peek() === 93) {
      reader.take();
      return;
    }
    for (;;) {
      const element = await value();
      if (first) {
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
    await value();
    if (await reader.peek() !== END) throw new StreamError(NOT_JSON);
    throw new StreamError(ROOT_NOT_OBJECT);
  }
  reader.take();
  let seenGraph = false;
  c = await reader.peek();
  if (c === 125) {
    reader.take();
  } else {
    for (;;) {
      if (c !== 34) throw new StreamError(NOT_JSON);
      const key = String(parse(await reader.cutValueText()));
      if (await reader.peek() !== 58) throw new StreamError(NOT_JSON);
      reader.take();
      keys.push(key);
      if (key !== '@graph') {
        const entry = await value();
        inexactOfRootValue.set(key, inexact);
        yield { kind: 'entry', key, value: entry };
      } else {
        const first = !seenGraph;
        seenGraph = true;
        if (await reader.peek() === 91) yield* scanGraph(first);
        else {
          await value();
          if (first) problem ??= NOT_ARRAY;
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
  const keyProblem = rootKeyProblem(keys);
  if (keyProblem !== null) throw new StreamError(keyProblem);
  if (!seenGraph) problem ??= NOT_ARRAY;
  if (problem !== null) throw new StreamError(problem);
  for (const count of inexactOfRootValue.values()) facts.inexactNumbers += count;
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

export type PageInput = Omit<Parameters<typeof renderPage>[0], 'packedDocument' | 'licenseTexts' | 'diff'>;

// The page cut at the place of the packed document: what comes before it and what comes after it.
function renderAround(page: PageInput, licenseTexts: string | null): [string, string] {
  const packedMark = randomUUID() as Packed;
  const [head, tail, ...more] = renderPage({ ...page, packedDocument: packedMark, ...(licenseTexts === null ? {} : { licenseTexts }) }).split(packedMark);
  if (head === undefined || tail === undefined || more.length > 0) throw new Error('The page must hold the packed document once');
  return [head, tail];
}

export async function streamPage(input: { source: AsyncIterable<Uint8Array>; page: PageInput; list: LicenseTexts | null; vex: readonly VexStatement[]; sink: NodeJS.WritableStream }): Promise<{ facts: InputFacts; unmatched: SpdxDocument | null }> {
  const { page, sink } = input;
  const facts: InputFacts = { replaced: false, inexactNumbers: 0 };
  const reader = new Reader(decodeChunks(input.source, facts));
  const items = scanRoot(reader, facts);
  const collector = input.list === null ? null : textCollector(input.list);
  const view = input.vex.length === 0 ? null : unmatchedView(input.vex);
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

  async function* pieces(before: string): AsyncGenerator<string> {
    let batch = `${before}[`;
    let first = true;
    for (let next = await items.next(); !next.done; next = await items.next()) {
      const item = next.value;
      if (item.kind !== 'element') {
        keepEntry(item);
        continue;
      }
      collector?.add(item.value);
      view?.add(item.value);
      const element = item.value;
      batch = fromInput(() => `${batch}${first ? '' : ','}\n    ${JSON.stringify(element, null, 2).replaceAll('\n', '\n    ')}`);
      first = false;
      if (batch.length >= BATCH) {
        yield batch;
        batch = '';
      }
    }
    const [again, after] = splitSkeleton();
    // rootKeyProblem refuses each root key that could change the text before @graph after it was written.
    if (again !== before) throw new Error('The text before @graph changed after it was written');
    yield `${batch}${first ? ']' : '\n  ]'}${after}\n`;
  }

  try {
    let next = await items.next();
    for (; !next.done && next.value.kind !== 'graph'; next = await items.next()) keepEntry(next.value);
    if (next.done) throw new Error('The scan ended without @graph, and it throws then');
    skeleton['@graph'] = graphMark;
    const [before] = splitSkeleton();
    await put(sink, renderAround(page, null)[0]);
    await pipeline(Readable.from(pieces(before)), createGzip({ level: 6, chunkSize: 1 << 18 }), new Base64(), sink, { end: false });
    const texts = collector?.texts() ?? null;
    await put(sink, renderAround(page, texts === null ? null : JSON.stringify(texts))[1]);
  } finally {
    await reader.close();
  }
  return { facts, unmatched: view?.document() ?? null };
}

export interface Output {
  sink: NodeJS.WritableStream;
  commit(): Promise<void>;
  abort(): Promise<void>;
}

// Standard output, or a file written as the one-string path writes it: a device or a pipe gets the page directly, and any
// other file is replaced by a temporary file beside the real target (a symbolic link is followed) when the page is complete.
export async function openOutput(destination: string | null, stdout: NodeJS.WritableStream): Promise<Output> {
  if (destination === null) return { sink: stdout, commit: async () => {}, abort: async () => {} };
  const existing = await stat(destination).catch(() => null);
  const direct = existing !== null && !existing.isFile();
  const target = direct ? destination : await realpath(destination).catch(() => destination);
  const temporary = direct ? destination : join(dirname(target), `.${basename(target)}.${randomUUID()}.tmp`);
  const handle = await open(temporary, direct ? 'w' : 'wx');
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
    async commit() {
      sink.end();
      await finished(sink);
      if (!direct) await rename(temporary, target);
    },
    async abort() {
      sink.destroy();
      if (!direct) await rm(temporary, { force: true });
    },
  };
}
