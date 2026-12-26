// The kernel in Node.js.
import { readFileSync } from 'node:fs';
import { encoding, opening, type Report } from './document.ts';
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

export function encode(chunks: Iterable<Uint8Array>): ReturnType<ReturnType<typeof encoding>['end']> {
  const reading = encoding(newInstance());
  for (const chunk of chunks) reading.add(chunk);
  return reading.end();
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
