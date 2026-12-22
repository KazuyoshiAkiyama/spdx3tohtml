import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import type { LicenseTexts } from '../src/model/license-texts.ts';
import { assembleChunks, parseChunk } from '../src/parts/index.ts';
import { indentedPieces, parseDocument, rehydrateObject, withGraph, type SpdxDocument } from '../src/model/document.ts';
import { isNode, type Json, type JsonObject } from '../src/model/json.ts';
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

export const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';

export const indented = (doc: SpdxDocument): string => [...indentedPieces(doc)].join('');

export const indentedByJsonParse = (bytes: Uint8Array): string => `${JSON.stringify(JSON.parse(new TextDecoder().decode(bytes).replace(/^\uFEFF/, '')), null, 2)}\n`;

// The ids of src/html/page.ts, which this helper does not import, so that a test of the model does not import the page.
const ROOT_ID = { main: 'spdx-root', base: 'diff-base' };

export function embeddedJson(html: string, role: 'main' | 'base' = 'main'): string {
  const root = new RegExp(`<script type="application/json" id="${ROOT_ID[role]}"[^>]* data-version="(\\d+)" data-count="(\\d+)">([^<]*)</script>`).exec(html);
  if (!root) throw new Error(`the page has no #${ROOT_ID[role]}`);
  const element = (value: unknown): JsonObject | undefined => (isNode(value as Json) ? rehydrateObject(value as JsonObject) : undefined);
  const chunks = [...html.matchAll(new RegExp(`<script type="application/octet-stream" class="spdx-chunk" data-doc="${role}" data-group="([^"]*)"[^>]*>([^<]*)</script>`, 'g'))]
    .map(([, group = '', data = '']) => ({ group, chunk: parseChunk(gunzipSync(Buffer.from(data, 'base64')).toString(), element) }));
  const graph = assembleChunks(chunks, { version: Number(root[1]), count: Number(root[2]) });
  return [...indentedPieces(withGraph(parseDocument(root[3] ?? ''), graph))].join('');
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
