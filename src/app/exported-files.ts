// The files that the page exports, whose pieces go to a Blob, because one string cannot hold those of a large document.
import { blobWriter } from './download.ts';
import { DATA_END, dataStart, IMAGE_ID } from '../html/documents.ts';
import { pageStart, pageTail, type PageInput } from '../html/page.ts';
import { encoding, seedHashes, type Bytes, type Report } from '../kernel/index.ts';
import { usedTexts, type LicenseTexts } from '../model/license-texts.ts';
import { bytesBase64 } from './base64.ts';

export interface PackedKernel {
  // The module as gzip in base64, as the page contains it.
  packed: string;
  start(): Promise<WebAssembly.Instance>;
}

type Turn = (() => Promise<void>) | undefined;

export function* jsonBlob(json: Iterable<Bytes>): Generator<void, Blob> {
  const blob = blobWriter('application/ld+json');
  for (const piece of json) {
    blob.put(piece);
    yield;
  }
  return blob.end();
}

// A second instance reads the JSON, because the memory of WebAssembly never shrinks and the first one holds the open document.
export async function* imageOf(json: Iterable<Bytes>, kernel: PackedKernel, turn: Turn, onRead?: (reading: ReturnType<typeof encoding>) => Promise<void>): AsyncGenerator<Bytes, Report> {
  const instance = await kernel.start();
  seedHashes(instance);
  const reading = encoding(instance);
  for (const piece of json) {
    reading.add(piece);
    await turn?.();
  }
  let report;
  for (report of reading.end()) await turn?.();
  await onRead?.(reading);
  for (const piece of reading.image()) {
    yield piece;
    await turn?.();
  }
  return report!;
}

const streamOf = (pieces: AsyncGenerator<Bytes, unknown>): ReadableStream<Bytes> => new ReadableStream({
  async pull(controller) {
    const { done, value } = await pieces.next();
    if (done) controller.close();
    else controller.enqueue(value as Bytes);
  },
});

// `everyText` is the whole list of a page with an adapter. The new page contains only the texts that its document needs.
export async function pageBlob(input: PageInput, json: Iterable<Bytes>, kernel: PackedKernel, turn: Turn, everyText: LicenseTexts | null): Promise<Blob> {
  let texts: LicenseTexts | null = null;
  const findTexts = everyText === null ? undefined : async (reading: ReturnType<typeof encoding>): Promise<void> => {
    texts = await usedTexts(async function* (type, properties) {
      for (const found of reading.elements(type, properties)) {
        yield found;
        await turn?.();
      }
    }, () => everyText);
  };
  const blob = blobWriter('text/html'), reader = streamOf(imageOf(json, kernel, turn, findTexts)).pipeThrough(new CompressionStream('gzip')).getReader();
  blob.put(pageStart(input, kernel.packed) + dataStart(IMAGE_ID.main));
  // Base64 joins only after whole groups of three bytes.
  let rest = new Uint8Array(0);
  for (let read; !(read = await reader.read()).done;) {
    const bytes = new Uint8Array(rest.length + read.value.length), end = bytes.length - bytes.length % 3;
    bytes.set(rest);
    bytes.set(read.value, rest.length);
    blob.put(bytesBase64(bytes.subarray(0, end)));
    rest = bytes.slice(end);
  }
  blob.put(bytesBase64(rest) + DATA_END + pageTail(texts === null ? input : { ...input, licenseTexts: JSON.stringify(texts) }));
  return blob.end();
}
