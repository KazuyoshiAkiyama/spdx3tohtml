// Reads the documents with the kernel, and writes the page that opens them with it. No step is long, so that a server can answer between them.
import { StringDecoder } from 'node:string_decoder';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import type { Assets, KernelAsset } from '../assets.ts';
import { escapeHtmlText } from '../html/escape.ts';
import { IMAGE_ID, KERNEL_ID } from '../html/documents.ts';
import { KERNEL_SECURITY_POLICY, pageHead, pageTail, type PageInput } from '../html/page.ts';
import { encoding, Refused, seedHashes } from '../kernel/index.ts';
import { ELEMENT_NOT_OBJECT, NOT_ARRAY, NOT_JSON, ROOT_NOT_OBJECT } from '../model/document.ts';
import { textCollector } from '../model/license-texts.ts';
import { oneLine } from '../model/one-line.ts';
import { unmatchedProducts, type UnmatchedProduct, type VexStatement } from '../model/vex.ts';
import { inputWarnings, StreamError, type ChunkSource, type InputProblems, type Put } from './input.ts';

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

// The kinds of reason() in kernel/src/document.rs.
const MESSAGES: Readonly<Record<string, string>> = { syntax: NOT_JSON, root: ROOT_NOT_OBJECT, graph: NOT_ARRAY, node: ELEMENT_NOT_OBJECT };
const ADVICE: Readonly<Record<string, string>> = {
  repeated: 'Keep only one of the two',
  properties: 'If the object is the @context, write the URL of the context in its place. Else check the program that wrote the input, because an SBOM needs fewer',
  part: 'Check the program that wrote the input, because an SBOM needs less',
  document: 'Divide the document into smaller ones',
};

function refusal(error: unknown): unknown {
  if (error instanceof WebAssembly.RuntimeError) return new StreamError('The conversion stopped. The document needs more than the 4 GB of memory that WebAssembly has, or spdx3tohtml has a fault. Divide a large document into smaller ones, and report the fault for a small one');
  if (!(error instanceof Refused)) return error;
  const [kind = '', ...text] = error.message.split(': ');
  return new StreamError(MESSAGES[kind] ?? `The input is refused: ${text.join(': ')}. ${ADVICE[kind] ?? 'Check the input there'}`);
}

// Lets the other work of the program run when the last pause is some time ago.
function pauses(): () => Promise<void> {
  let last = performance.now();
  return async () => {
    if (performance.now() - last < TURN_MS) return;
    await new Promise((resolve) => setImmediate(resolve));
    last = performance.now();
  };
}

function* bytesOf(chunk: Uint8Array | string): Generator<Uint8Array> {
  for (let at = 0; at < chunk.length;) {
    let end = at + CHUNK;
    if (typeof chunk === 'string') {
      // A character of two halves stays whole.
      if ((chunk.codePointAt(end - 1) ?? 0) > 0xffff) end += 1;
      yield Buffer.from(chunk.slice(at, end));
    } else yield chunk.subarray(at, end);
    at = end;
  }
}

async function* chunksOf(source: ChunkSource): AsyncGenerator<Uint8Array> {
  try {
    for await (const chunk of source) yield* bytesOf(chunk);
  } catch {
    throw new StreamError('Cannot read the input');
  }
}

async function read(source: ChunkSource, { module }: KernelAsset): Promise<{ reading: Reading; problems: InputProblems }> {
  const instance = new WebAssembly.Instance(module);
  seedHashes(instance);
  const reading = encoding(instance), pause = pauses();
  for await (const chunk of chunksOf(source)) {
    reading.add(chunk);
    await pause();
  }
  const problems = reading.end();
  if (problems.isOneElement) throw new StreamError(NOT_ARRAY);
  return { reading, problems };
}

async function* imageSteps(reading: Reading): AsyncGenerator<Uint8Array> {
  const pause = pauses();
  for (const piece of reading.image()) {
    if (piece.length > 0) yield piece;
    await pause();
  }
}

async function writeImage(reading: Reading, put: Put, after = ''): Promise<void> {
  const base64 = new StringDecoder('base64');
  await pipeline(imageSteps(reading), createGzip({ level: 9, chunkSize: 1 << 18 }), async (packed: AsyncIterable<Buffer>) => {
    for await (const bytes of packed) await put(base64.write(bytes));
  });
  await put(base64.end() + after);
}

const script = (id: string, packed: string, attributes = ''): string => `<script type="text/plain" id="${id}"${attributes}>${packed}</script>\n`;

export async function readBase(name: string, source: ChunkSource, assets: StreamAssets): Promise<{ base: Base; warnings: string[] }> {
  const prefix = `${oneLine(name)}: `;
  try {
    const { reading, problems } = await read(source, assets.kernel());
    let packed = '';
    await writeImage(reading, (text) => { packed += text; });
    return { base: { name, packed }, warnings: inputWarnings(problems, 'the page', prefix) };
  } catch (error) {
    const refused = refusal(error);
    throw refused instanceof StreamError ? new StreamError(`${prefix}${refused.message}`) : refused;
  }
}

export async function streamPage(input: PageStream): Promise<{ problems: InputProblems; unmatched: UnmatchedProduct[] }> {
  try {
    return await streamWith(input, input.assets.kernel());
  } catch (error) {
    throw refusal(error);
  }
}

async function streamWith({ source, page, diff, assets, licenseTexts, vex, put }: PageStream, kernel: KernelAsset): Promise<{ problems: InputProblems; unmatched: UnmatchedProduct[] }> {
  const { reading, problems } = await read(source, kernel), pause = pauses();
  const collector = textCollector(assets.licenseTexts), unmatched = unmatchedProducts(vex);
  const wanted = [
    ...(licenseTexts ? ['simplelicensing_LicenseExpression', 'expandedlicensing_ListedLicense'].map((type) => [type, collector] as const) : []),
    ...(vex.length > 0 ? ['ExternalIdentifier', 'software_Package'].map((type) => [type, unmatched] as const) : []),
  ];
  for (const [type, { add }] of wanted) {
    for (const elements of reading.elements(type)) {
      elements.forEach(add);
      await pause();
    }
  }
  const texts = collector.texts();
  // Nothing is written before this line, because the input can still be refused.
  await put(pageHead({ ...page, policy: KERNEL_SECURITY_POLICY }));
  await put(script(KERNEL_ID, kernel.packed));
  await put(`<script type="text/plain" id="${IMAGE_ID.main}">`);
  await writeImage(reading, put, '</script>\n');
  if (diff !== undefined) await put(script(IMAGE_ID.base, diff.packed, ` data-name="${escapeHtmlText(diff.name)}"`));
  await put(pageTail(texts === null ? page : { ...page, licenseTexts: JSON.stringify(texts) }));
  return { problems, unmatched: unmatched.products() };
}
