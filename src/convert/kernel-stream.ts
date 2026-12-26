// Reads the documents with the kernel, and writes the page that opens them with it, in steps, so that a server can answer between them.
import { pipeline } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { isUint8Array } from 'node:util/types';
import { createGzip } from 'node:zlib';
import type { Assets } from '../assets.ts';
import { escapeHtmlText } from '../html/escape.ts';
import { DATA_END, dataStart, IMAGE_ID, KERNEL_ID } from '../html/documents.ts';
import { KERNEL_SECURITY_POLICY, pageHead, pageTail, type PageInput } from '../html/page.ts';
import { encoding, Refused, seedHashes } from '../kernel/index.ts';
import { LICENSES_READ, textCollector } from '../model/license-texts.ts';
import { oneLine } from '../model/one-line.ts';
import { PACKAGES_READ, unmatchedProducts, type UnmatchedProduct, type VexStatement } from '../model/vex.ts';
import { inputWarnings, StreamError, type ChunkSource, type InputProblems, type Put } from './input.ts';

export { KERNEL_SECURITY_POLICY as PAGE_POLICY } from '../html/page.ts';

export type StreamAssets = Pick<Assets, 'kernel' | 'licenseTexts'>;

// `packed` is what the page contains of the document.
export type Base = { name: string; packed: string };

interface PageStream {
  source: ChunkSource;
  page: Omit<PageInput, 'licenseTexts'>;
  diff?: Base;
  assets: StreamAssets;
  licenseTexts: boolean;
  vex: readonly VexStatement[];
  put: Put;
}

type Reading = ReturnType<typeof encoding>;

const TURN_MS = 10;
const CHUNK = 1 << 20;

const STOPPED = 'The conversion stopped. The document needs more than the 4 GB of memory that WebAssembly has, or spdx3tohtml has a fault. Divide a large document into smaller ones. If the document is small, report the fault at https://github.com/KazuyoshiAkiyama/spdx3tohtml/issues';

async function refusing<T>(prefix: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof WebAssembly.RuntimeError) throw new StreamError(prefix + STOPPED);
    throw error instanceof Refused || error instanceof StreamError ? new StreamError(prefix + error.message) : error;
  }
}

// Lets the other work of the program run between two steps when the last pause is some time ago.
async function* paced<T>(steps: AsyncIterable<T> | Iterable<T>): AsyncGenerator<T> {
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

async function read(source: ChunkSource, instance: WebAssembly.Instance): Promise<{ reading: Reading; problems: InputProblems }> {
  seedHashes(instance);
  const reading = encoding(instance);
  for await (const chunk of paced(chunksOf(source))) reading.add(chunk);
  // shortcut: one long step for a large document, until spdx3-rs ends its reading in steps.
  return { reading, problems: reading.end() };
}

async function* packed(reading: Reading): AsyncGenerator<string> {
  const base64 = new StringDecoder('base64');
  // An error reaches the loop, so the callback has nothing to do.
  for await (const bytes of pipeline(paced(reading.image()), createGzip({ level: 9, chunkSize: 1 << 18 }), () => {})) yield base64.write(bytes);
  yield base64.end();
}

export async function readBase(name: string, source: ChunkSource, assets: StreamAssets): Promise<{ base: Base; warnings: string[] }> {
  const prefix = `${oneLine(name)}: `, instance = assets.kernel().start();
  return refusing(prefix, async () => {
    const { reading, problems } = await read(source, instance);
    let text = '';
    for await (const piece of packed(reading)) text += piece;
    return { base: { name, packed: text }, warnings: inputWarnings(problems, 'the page', prefix) };
  });
}

export async function streamPage({ source, page, diff, assets, licenseTexts, vex, put }: PageStream): Promise<{ problems: InputProblems; unmatched: UnmatchedProduct[] }> {
  const kernel = assets.kernel(), instance = kernel.start();
  return refusing('', async () => {
    const { reading, problems } = await read(source, instance);
    const collector = textCollector(assets.licenseTexts), unmatched = unmatchedProducts(vex);
    const wanted = [
      ...(licenseTexts ? [{ ...LICENSES_READ, add: collector.add }] : []),
      ...(vex.length > 0 ? [{ ...PACKAGES_READ, add: unmatched.add }] : []),
    ];
    for (const { classes, properties, add } of wanted) {
      for (const name of classes) for await (const elements of paced(reading.elements(name, properties))) elements.forEach(add);
    }
    const texts = collector.texts();
    // Nothing is written before this line, so a failure until here leaves no part of a page.
    await put(pageHead({ ...page, policy: KERNEL_SECURITY_POLICY }));
    await put(dataStart(KERNEL_ID) + kernel.packed + DATA_END);
    await put(dataStart(IMAGE_ID.main));
    for await (const piece of packed(reading)) await put(piece);
    await put(DATA_END);
    if (diff !== undefined) await put(dataStart(IMAGE_ID.base, ` data-name="${escapeHtmlText(diff.name)}"`) + diff.packed + DATA_END);
    await put(pageTail(texts === null ? page : { ...page, licenseTexts: JSON.stringify(texts) }));
    return { problems, unmatched: unmatched.products() };
  });
}
