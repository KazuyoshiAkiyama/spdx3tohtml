import { readFileSync } from 'node:fs';
import * as kernel from './kernel.ts';

const compiled = new WebAssembly.Module(readFileSync(new URL('../dist/trial/kernel.wasm', import.meta.url)));
export const instance = () => new WebAssembly.Instance(compiled);
export function encode(bytes, chunkSize = 60_001) {
  const encoding = kernel.encoding(instance());
  for (let at = 0; at < bytes.length; at += chunkSize) encoding.add(bytes.subarray(at, at + chunkSize));
  return encoding.end();
}
export const openText = (text) => kernel.open(instance(), new Blob([encode(new TextEncoder().encode(text))]).stream());
