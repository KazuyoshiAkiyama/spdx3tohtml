import { constants, isUtf8 } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { constants as fsConstants, createWriteStream } from 'node:fs';
import { access, open, readlink, realpath, rename, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { finished, pipeline } from 'node:stream/promises';
import { graphOf, indentedPieces, stringLimit, withGraph, type SpdxDocument } from '../model/document.ts';
import { bareObject, isNode, parseJsonText, type Json, type JsonObject } from '../model/json.ts';
import { textCollector, type LicenseTexts } from '../model/license-texts.ts';
import { unmatchedProducts, type UnmatchedProduct, type VexStatement } from '../model/vex.ts';
import { oneLine } from './one-line.ts';
import { pageHead, pageTail, spdxWriter, type PageInput } from '../html/page.ts';
import { gzipBase64PackLevel9 } from '../parts/node.ts';

export class StreamError extends Error {}

const NOT_JSON = 'The input is not JSON';
// docs/cli.md gives the Chromium measurements behind this limit.
const NESTING_LIMIT = 2000;
const TOO_DEEP = `A value in the input is nested more than ${NESTING_LIMIT} levels deep. At most ${NESTING_LIMIT} levels can be read`;
const NOT_ARRAY = '@graph must be an array';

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

const toBytes = (chunk: Uint8Array | string): Uint8Array => typeof chunk === 'string' ? Buffer.from(chunk) : chunk;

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

  async cutValueText(maxDepth: number): Promise<{ text: string; mayBeInexact: boolean }> {
    const parts: string[] = [];
    let depth = 0;
    let inString = false;
    let escaped = false;
    const first = this.chunk.charCodeAt(this.at);
    const literal = first !== 34 && first !== 123 && first !== 91;
    let mayBeInexact = literal;
    let digits = 0;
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
          } else if (c >= 48 && c <= 57) {
            digits += 1;
            if (digits === 8) mayBeInexact = true;
          } else if ((c === 101 || c === 69) && digits > 0) mayBeInexact = true;
          else {
            digits = 0;
            if (c === 34) inString = true;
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
      }
      parts.push(from === 0 && i === end ? chunk : chunk.slice(from, i));
      this.at = i;
      if (done || !(await this.refill())) return { text: parts.length === 1 ? parts[0] ?? '' : fromInput(() => parts.join('')), mayBeInexact };
    }
  }
}

function rootKeyProblem(keys: readonly string[]): string | null {
  const parsed = bareObject();
  for (const key of keys) {
    if (Object.hasOwn(parsed, key)) return `The key ${oneLine(JSON.stringify(key))} appears more than once in the root. Each key of the root must appear once`;
    parsed[key] = null;
  }
  const at = Object.keys(parsed).findIndex((key, index) => key !== keys[index]);
  if (at < 0) return null;
  return `The key ${oneLine(JSON.stringify(Object.keys(parsed)[at]))} of the root is a whole number, so JavaScript lists it before ${oneLine(JSON.stringify(keys[at]))}. Put the whole-number keys of the root first, in ascending order`;
}

async function* scanRoot(reader: Reader, facts: InputFacts): AsyncGenerator<Item, string | null> {
  let inexact = 0;
  const options = { onInexactNumber: () => { inexact += 1; } };
  const parse = ({ text, mayBeInexact }: { text: string; mayBeInexact: boolean }): Json => {
    inexact = 0;
    try {
      return mayBeInexact ? parseJsonText(text, options) : JSON.parse(text);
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
        if (!isNode(element)) problem ??= 'Each element of @graph must be an object';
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

async function readInput(source: ChunkSource, onElement: (element: JsonObject) => Promise<void> | void): Promise<{ root: JsonObject; facts: InputFacts; problem: string | null }> {
  const facts: InputFacts = { replaced: false, inexactNumbers: 0 };
  const reader = new Reader(decodeChunks(source, facts));
  const items = scanRoot(reader, facts);
  const root = bareObject();
  try {
    let next = await items.next();
    for (; !next.done; next = await items.next()) {
      const item = next.value;
      if (item.kind === 'entry') root[item.key] = item.value;
      else if (item.kind === 'graph') root['@graph'] = [];
      else await onElement(item.value);
    }
    return { root, facts, problem: next.value };
  } finally {
    await reader.close();
  }
}

export async function readDocument(source: ChunkSource): Promise<{ document: SpdxDocument; facts: InputFacts }> {
  const graph: JsonObject[] = [];
  const { root, facts, problem } = await readInput(source, (element) => { graph.push(element); });
  if (problem !== null) throw new StreamError(problem);
  return { document: withGraph({ root }, graph), facts };
}

// The parts gzip on the libuv thread pool while the input is read; it runs 4 at once by default.
const PACKS_IN_FLIGHT = 4;

export async function streamPage(input: { source: ChunkSource; page: Omit<PageInput, 'licenseTexts'>; diff?: { name: string; document: SpdxDocument }; list: (() => LicenseTexts) | null; vex: readonly VexStatement[]; sink: NodeJS.WritableStream; partCharacters?: number }): Promise<{ facts: InputFacts; unmatched: UnmatchedProduct[] }> {
  const { page, sink } = input;
  const collector = input.list === null ? null : textCollector(input.list);
  const unmatched = unmatchedProducts(input.vex);
  const write = (text: string): Promise<void> => put(sink, text);
  await write(pageHead(page));
  const writer = spdxWriter('main', gzipBase64PackLevel9, write, input.partCharacters, PACKS_IN_FLIGHT);
  const { root, facts, problem } = await readInput(input.source, async (element) => {
    collector?.add(element);
    fromInput(() => unmatched.add(element));
    await writing('An element of @graph', writer.add(element));
  });
  await writing('The root without @graph', writer.end(root));
  if (problem !== null) throw new StreamError(problem);
  if (input.diff !== undefined) {
    const { name, document } = input.diff;
    const prefix = `${oneLine(name)}: `;
    const base = spdxWriter('base', gzipBase64PackLevel9, write, undefined, PACKS_IN_FLIGHT);
    for (const element of graphOf(document)) await writing(`${prefix}An element of @graph`, base.add(element));
    await writing(`${prefix}The root without @graph`, base.end(document.root, { 'data-name': name }));
  }
  const texts = collector?.texts() ?? null;
  sink.end(pageTail(texts === null ? page : { ...page, licenseTexts: JSON.stringify(texts) }));
  await finished(sink);
  return { facts, unmatched: unmatched.products() };
}

export const writeDocument = (document: SpdxDocument, put: (text: string) => Promise<void>): Promise<void> => writing('An element of @graph or the root without @graph', (async () => {
  for (const piece of indentedPieces(document)) await put(piece);
})());

const writing = <T>(what: string, work: Promise<T>): Promise<T> => work.catch((error: unknown) => {
  throw error instanceof RangeError ? new StreamError(`${what} is too large to write as one string. ${stringLimit(constants.MAX_STRING_LENGTH)}`) : error;
});

export interface Output {
  sink: NodeJS.WritableStream;
  temporary: string;
  commit(): Promise<void>;
  abort(): Promise<void>;
}

export class OutputError extends Error {}

export const put = (sink: NodeJS.WritableStream, text: string): Promise<void> =>
  new Promise((resolve, reject) => { sink.write(text, (error) => (error ? reject(error) : resolve())); });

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
  // The rename would replace a write-protected file, which a write in place refuses.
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
