import { brotliDecompressSync } from 'node:zlib';
import type { LicenseTexts } from '../src/model/license-texts.ts';
import { partsInHtml, readParts } from '../src/parts/index.ts';
import { jsonInPage } from './support/page-json.ts';
import { IMAGE_ID, ROOT_ID, type DocumentRole } from '../src/html/documents.ts';
import { indentedPieces, parseDocument, rehydrateObject, withGraph, type SpdxDocument } from '../src/model/document.ts';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export function fixture(name: string): string {
  return readFileSync(join(root, 'fixtures', name), 'utf8');
}

// With PAGE=kernel, dist/ is the build that scripts/kernel-tests.mjs makes.
export function repoPath(...parts: string[]): string {
  return join(root, process.env['PAGE'] === 'kernel' ? join(...parts).replace(/^dist\b/, 'dist-kernel') : join(...parts));
}

export function noticesJson(): string {
  return readFileSync(repoPath('dist', 'notices.json'), 'utf8');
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

export async function embeddedJson(html: string, role: DocumentRole = 'main'): Promise<string> {
  const onKernel = jsonInPage(html, IMAGE_ID[role]);
  if (onKernel !== null) return onKernel;
  const read = await readParts(partsInHtml(html, role, ROOT_ID[role]), rehydrateObject);
  return indented(withGraph(parseDocument(read.root), read.elements));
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
  if (compressing > 0) throw new Error(`${compressing} compressions did not end in 20 s`);
  await new Promise((resolve) => setTimeout(resolve, 0));
}
