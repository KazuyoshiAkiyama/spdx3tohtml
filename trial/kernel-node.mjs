import { readFileSync } from 'node:fs';
import * as kernel from './kernel.ts';

const compiled = new WebAssembly.Module(readFileSync(new URL('../dist/trial/kernel.wasm', import.meta.url)));
export const instance = () => new WebAssembly.Instance(compiled);
export function encode(bytes, chunkSize = 60_001, from = instance()) {
  const encoding = kernel.encoding(from);
  for (let at = 0; at < bytes.length; at += chunkSize) encoding.add(bytes.subarray(at, at + chunkSize));
  return encoding.end();
}
export async function openText(text) {
  const { image, report } = encode(new TextEncoder().encode(text));
  return { ...await kernel.open(instance(), new Blob([image]).stream(), image.length), report };
}
