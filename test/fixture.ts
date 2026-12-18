import { brotliDecompressSync, gunzipSync, gzipSync } from 'node:zlib';
import type { Packed } from '../src/html/packed.ts';
import type { LicenseTexts } from '../src/model/license-texts.ts';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export function fixture(name: string): string {
  return readFileSync(join(root, 'fixtures', name), 'utf8');
}

export function repoPath(...parts: string[]): string {
  return join(root, ...parts);
}

export function noticesJson(): string {
  return readFileSync(join(root, 'dist', 'notices.json'), 'utf8');
}

export function defaultConfigText(): string {
  return readFileSync(join(root, 'docs', 'config-reference.yaml'), 'utf8');
}

export function licenseTexts(): LicenseTexts {
  return JSON.parse(brotliDecompressSync(readFileSync(repoPath('src', 'cli', 'license-texts.json.br'))).toString());
}

export function packedSync(json: string): Packed {
  return gzipSync(json).toString('base64') as Packed;
}

export const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';

export const indentedByJsonParse = (bytes: Uint8Array): string => `${JSON.stringify(JSON.parse(new TextDecoder().decode(bytes).replace(/^\uFEFF/, '')), null, 2)}\n`;

export function embeddedJson(html: string, id = 'spdx-data'): string {
  const found = new RegExp(`<script type="application/octet-stream" id="${id}"[^>]* data-encoding="gzip\\+base64">([^<]*)</script>`).exec(html);
  if (!found) throw new Error(`the page has no packed #${id}`);
  return gunzipSync(Buffer.from(found[1] ?? '', 'base64')).toString();
}

let compressing = 0;
const Compression = globalThis.CompressionStream;
globalThis.CompressionStream = class {
  readonly writable: WritableStream<BufferSource>;
  readonly readable: ReadableStream<Uint8Array>;
  constructor(format: CompressionFormat) {
    const inner = new Compression(format);
    compressing += 1;
    this.writable = inner.writable;
    this.readable = inner.readable.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ flush: () => { compressing -= 1; } }));
  }
} as typeof CompressionStream;

export async function compressionsSettled(): Promise<void> {
  const end = Date.now() + 20_000;
  do await new Promise((resolve) => setTimeout(resolve, 1)); while (compressing > 0 && Date.now() < end);
  await new Promise((resolve) => setTimeout(resolve, 0));
}
