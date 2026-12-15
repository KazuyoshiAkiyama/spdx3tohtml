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

// The document that a page embeds in #spdx-data, or in #diff-base, as gzip in base64.
export function embeddedJson(html: string, id = 'spdx-data'): string {
  const found = new RegExp(`<script type="application/octet-stream" id="${id}"[^>]* data-encoding="gzip\\+base64">([^<]*)</script>`).exec(html);
  if (!found) throw new Error(`the page has no packed #${id}`);
  return gunzipSync(Buffer.from(found[1] ?? '', 'base64')).toString();
}

// Counts the gzip streams in flight, so that a test can wait for a save of the page, which compresses the document.
let packing = 0;
const Compression = globalThis.CompressionStream;
globalThis.CompressionStream = class {
  readonly writable: WritableStream<BufferSource>;
  readonly readable: ReadableStream<Uint8Array>;
  constructor(format: CompressionFormat) {
    const inner = new Compression(format);
    packing += 1;
    this.writable = inner.writable;
    this.readable = inner.readable.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ flush: () => { packing -= 1; } }));
  }
} as typeof CompressionStream;

// Resolves once every compression that the page started has ended and what followed it has run.
export async function packed(): Promise<void> {
  const end = Date.now() + 20_000;
  do await new Promise((resolve) => setTimeout(resolve, 1)); while (packing > 0 && Date.now() < end);
  await new Promise((resolve) => setTimeout(resolve, 0));
}
