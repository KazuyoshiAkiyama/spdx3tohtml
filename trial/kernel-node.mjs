import { readFileSync } from 'node:fs';
import * as kernel from './kernel.mjs';

const compiled = new WebAssembly.Module(readFileSync(new URL('../dist/trial/kernel.wasm', import.meta.url)));
export const instance = () => new WebAssembly.Instance(compiled);
export const openPacked = (packed) => kernel.open(instance(), packed);
export function encode(bytes, chunkSize = 60_001) {
  return kernel.encode(instance(), Array.from({ length: Math.ceil(bytes.length / chunkSize) }, (_, i) => bytes.subarray(i * chunkSize, (i + 1) * chunkSize)));
}
