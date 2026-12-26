// The kernel in Node.js, for the tests and the scripts.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { encoding, exportPieces, opening, type Report } from './document.ts';
import { seedHashes, type Kernel } from './kernel.ts';

const compiled = new WebAssembly.Module(readFileSync(new URL('../../dist/kernel.wasm', import.meta.url)));

export function newInstance(): WebAssembly.Instance {
  const instance = new WebAssembly.Instance(compiled);
  seedHashes(instance);
  return instance;
}

export function runThrough<T>(steps: Generator<void, T>): T {
  let step;
  do step = steps.next(); while (!step.done);
  return step.value;
}

export function encode(chunks: Iterable<Uint8Array>): { image: Uint8Array; report: Report } {
  const reading = encoding(newInstance());
  for (const chunk of chunks) reading.add(chunk);
  const report = reading.end();
  return { report, image: Buffer.concat([...reading.image()]) };
}

export function openImage(image: Uint8Array, instance = newInstance()): Kernel {
  const document = opening(instance, image.length);
  document.add(image);
  return runThrough(document.steps());
}

export function openText(text: string): Kernel & { report: Report } {
  const { image, report } = encode([new TextEncoder().encode(text)]);
  return { ...openImage(image), report };
}

// The JSON of a document that a page on the kernel contains in the script with this id, or null if it has none.
export function jsonInPage(html: string, id: string): string | null {
  const packed = new RegExp(`<script type="text/plain" id="${id}"[^>]*>([^<]*)<`).exec(html)?.[1];
  return packed === undefined ? null : Buffer.concat([...exportPieces(openImage(gunzipSync(Buffer.from(packed, 'base64'))))]).toString();
}
