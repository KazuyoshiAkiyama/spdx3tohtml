// The files that the page on the kernel exports, whose pieces go to a Blob, because one string cannot hold those of a large document.
import { blobWriter } from './download.ts';
import { DATA_END } from '../html/documents.ts';
import { kernelPageStart, pageTail, type PageInput } from '../html/page.ts';
import { encoding, seedHashes, type Bytes } from '../kernel/index.ts';
import { bytesBase64 } from '../parts/index.ts';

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

// Another instance reads the exported JSON, because the one of the page holds the document with its undo steps.
async function* imageOf(json: Iterable<Bytes>, kernel: PackedKernel, turn: Turn): AsyncGenerator<Bytes> {
  const instance = await kernel.start();
  seedHashes(instance);
  const reading = encoding(instance);
  for (const piece of json) {
    reading.add(piece);
    await turn?.();
  }
  for (const _ of reading.end()) await turn?.();
  for (const piece of reading.image()) {
    yield piece;
    await turn?.();
  }
}

const streamOf = (pieces: AsyncGenerator<Bytes>): ReadableStream<Bytes> => new ReadableStream({
  async pull(controller) {
    const { done, value } = await pieces.next();
    if (done) controller.close();
    else controller.enqueue(value);
  },
});

export async function kernelPageBlob(input: PageInput, json: Iterable<Bytes>, kernel: PackedKernel, turn: Turn): Promise<Blob> {
  const blob = blobWriter('text/html'), reader = streamOf(imageOf(json, kernel, turn)).pipeThrough(new CompressionStream('gzip')).getReader();
  blob.put(kernelPageStart(input, kernel.packed));
  // Base64 joins only after whole groups of three bytes.
  let rest = new Uint8Array(0);
  for (let read; !(read = await reader.read()).done;) {
    const bytes = new Uint8Array(rest.length + read.value.length), end = bytes.length - bytes.length % 3;
    bytes.set(rest);
    bytes.set(read.value, rest.length);
    blob.put(bytesBase64(bytes.subarray(0, end)));
    rest = bytes.slice(end);
  }
  blob.put(bytesBase64(rest) + DATA_END + pageTail(input));
  return blob.end();
}
