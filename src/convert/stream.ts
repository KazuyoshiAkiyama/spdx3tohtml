// Reads the documents with the kernel, and writes the page that opens them with it, in steps, so that a server can answer between them.
import { pipeline } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { isUint8Array } from 'node:util/types';
import { createGzip, gzipSync } from 'node:zlib';
import type { Assets } from '../assets.ts';
import { escapeHtmlText } from '../html/escape.ts';
import { DATA_END, dataStart, IMAGE_ID } from '../html/documents.ts';
import { pageStart, pageTail, type PageInput } from '../html/page.ts';
import { encoding, Refused, seedHashes } from '../kernel/index.ts';
import { usedTexts } from '../model/license-texts.ts';
import { oneLine } from '../model/one-line.ts';
import { PACKAGES_READ, unmatchedProducts, type UnmatchedProduct, type VexStatement } from '../model/vex.ts';
import { inputWarnings, StreamError, type ChunkSource, type InputProblems, type Put } from './input.ts';

export { pagePolicy } from '../html/page.ts';

export type StreamAssets = Pick<Assets, 'kernel' | 'licenseTexts'>;

// `packed` is what the page contains of the document.
export type Base = { name: string; packed: string };

interface PageStream {
  // Null for a page whose adapter loads the document.
  source: ChunkSource | null;
  page: Omit<PageInput, 'licenseTexts' | 'allLicenseTexts'>;
  diff?: Base;
  assets: StreamAssets;
  licenseTexts: boolean;
  vex: readonly VexStatement[];
  put: Put;
}

type Reading = ReturnType<typeof encoding>;

const TURN_MS = 10;
const CHUNK = 1 << 20;

const STOPPED = 'spdx3tohtml stopped. The document needs more than the 4 GB of memory that WebAssembly has, or spdx3tohtml has a fault. Divide a large document into smaller ones. If the document is small, report the fault at https://github.com/KazuyoshiAkiyama/spdx3tohtml/issues';

export async function refusing<T>(prefix: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof WebAssembly.RuntimeError) throw new StreamError(prefix + STOPPED);
    throw error instanceof Refused || error instanceof StreamError ? new StreamError(prefix + error.message) : error;
  }
}

// Lets the other work of the program run between two steps when the last pause is some time ago.
export async function* paced<T>(steps: AsyncIterable<T> | Iterable<T>): AsyncGenerator<T> {
  let last = performance.now();
  for await (const step of steps) {
    yield step;
    if (performance.now() - last < TURN_MS) continue;
    await new Promise((resolve) => setImmediate(resolve));
    last = performance.now();
  }
}

async function* chunksOf(source: ChunkSource): AsyncGenerator<Uint8Array> {
  try {
    for await (const chunk of source) {
      const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      if (!isUint8Array(bytes)) throw new StreamError('A piece of the input is neither a Uint8Array nor a string. Give each piece as one of the two');
      for (let at = 0; at < bytes.length; at += CHUNK) yield bytes.subarray(at, at + CHUNK);
    }
  } catch (error) {
    throw error instanceof StreamError ? error : new StreamError('Cannot read the input');
  }
}

export async function read(source: ChunkSource, instance: WebAssembly.Instance): Promise<{ reading: Reading; problems: InputProblems }> {
  seedHashes(instance);
  const reading = encoding(instance);
  for await (const chunk of paced(chunksOf(source))) reading.add(chunk);
  let report;
  for await (report of paced(reading.end()));
  return { reading, problems: report! };
}

// A page whose adapter loads the document opens one with a ring too.
async function readForPage(source: ChunkSource, instance: WebAssembly.Instance): ReturnType<typeof read> {
  const found = await read(source, instance);
  found.reading.refuseRing();
  return found;
}

// The header of gzip names the operating system in its byte 9, and a page has the same bytes on all of them: 3, which is Unix.
const withUnix = (gzip: Buffer): Buffer => { gzip[9] = 3; return gzip; };

async function* packed(reading: Reading): AsyncGenerator<string> {
  const base64 = new StringDecoder('base64');
  let isStart = true;
  // An error reaches the loop, so the callback has nothing to do.
  for await (const bytes of pipeline(paced(reading.image()), createGzip({ level: 7, chunkSize: 1 << 18 }), () => {})) {
    yield base64.write(isStart ? withUnix(bytes) : bytes);
    isStart = false;
  }
  yield base64.end();
}

export async function readBase(name: string, source: ChunkSource, assets: StreamAssets): Promise<{ base: Base; warnings: string[] }> {
  const prefix = `${oneLine(name)}: `, instance = assets.kernel().start();
  return refusing(prefix, async () => {
    const { reading, problems } = await readForPage(source, instance);
    let text = '';
    for await (const piece of packed(reading)) text += piece;
    return { base: { name, packed: text }, warnings: inputWarnings(problems, 'the page', prefix) };
  });
}

export async function streamPage({ source, page, diff, assets, licenseTexts, vex, put }: PageStream): Promise<{ problems: InputProblems | null; unmatched: UnmatchedProduct[] }> {
  const kernel = assets.kernel(), older = diff === undefined ? '' : dataStart(IMAGE_ID.base, ` data-name="${escapeHtmlText(diff.name)}"`) + diff.packed + DATA_END;
  const every = licenseTexts && page.adapter ? { allLicenseTexts: withUnix(gzipSync(JSON.stringify(assets.licenseTexts()))).toString('base64') } : null;
  if (source === null) {
    await put(pageStart(page, kernel.packed));
    await put(older + pageTail({ ...page, ...every }));
    return { problems: null, unmatched: [] };
  }
  const instance = kernel.start();
  return refusing('', async () => {
    const { reading, problems } = await readForPage(source, instance);
    const unmatched = unmatchedProducts(vex);
    if (vex.length > 0) for (const name of PACKAGES_READ.classes) for await (const { elements } of paced(reading.elements(name, PACKAGES_READ.properties))) elements.forEach(unmatched.add);
    const texts = licenseTexts && !every ? await usedTexts((name, properties) => paced(reading.elements(name, properties)), assets.licenseTexts) : null;
    // Nothing is written before this line, so a failure until here leaves no part of a page.
    await put(pageStart(page, kernel.packed) + dataStart(IMAGE_ID.main));
    for await (const piece of packed(reading)) await put(piece);
    await put(DATA_END);
    await put(older + pageTail({ ...page, ...every, ...(texts && { licenseTexts: JSON.stringify(texts) }) }));
    return { problems, unmatched: unmatched.products() };
  });
}
