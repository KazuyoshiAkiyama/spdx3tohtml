import { brotliDecompressSync } from 'node:zlib';
import type { LicenseTexts } from '../src/model/license-texts.ts';
import { jsonInPage } from './support/page-json.ts';
import { IMAGE_ID } from '../src/html/documents.ts';
import type { SpdxDocument } from '../src/model/document.ts';
import { indentedPieces } from './today/document.ts';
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
  return readFileSync(repoPath('dist', 'notices.json'), 'utf8');
}

export function defaultConfigText(): string {
  return readFileSync(join(root, 'docs', 'command', 'config-reference.yaml'), 'utf8');
}

export function licenseTexts(): LicenseTexts {
  return JSON.parse(brotliDecompressSync(readFileSync(repoPath('src', 'cli', 'license-texts.json.br'))).toString());
}

export const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';

export const indented = (doc: SpdxDocument): string => [...indentedPieces(doc)].join('');

export const indentedByJsonParse = (bytes: Uint8Array): string => `${JSON.stringify(JSON.parse(new TextDecoder().decode(bytes).replace(/^\uFEFF/, '')), null, 2)}\n`;

export function embeddedJson(html: string, role: keyof typeof IMAGE_ID = 'main'): string {
  const json = jsonInPage(html, IMAGE_ID[role]);
  if (json === null) throw new Error(`the page has no script ${IMAGE_ID[role]}`);
  return json;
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
