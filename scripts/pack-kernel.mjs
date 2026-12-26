import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const file = new URL('../dist/kernel.wasm', import.meta.url);

// Each page contains the module like this. The command does not pack it itself, because that takes longer than a small document.
export const packKernel = () => writeFileSync(new URL(`${file}.gz`), gzipSync(readFileSync(file), { level: 9 }));
