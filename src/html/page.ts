import { escapeEmbeddedSource, escapeHtmlText, escapeJsonForScript } from './escape.ts';
import { PACKED_ENCODING, packText, PARTS_VERSION, writeChunks, type PackedChunk } from '../parts/index.ts';
import { graphOf, skeleton, type SpdxDocument } from '../model/document.ts';
import { gridTabFor } from '../model/tables.ts';
import type { JsonObject } from '../model/json.ts';

export const CONTENT_SECURITY_POLICY =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'";

export type Lang = 'en' | 'ja';

export type DocumentRole = 'main' | 'base';

export interface ChunkedData {
  chunks: readonly PackedChunk[];
  root: JsonObject;
  count: number;
}

export interface PageInput {
  title: string;
  css: string;
  js: string;
  notices: string;
  lang?: Lang;
  icon?: string;
  edit?: boolean;
  view?: 'both' | 'table' | 'graph';
  columns?: string;
  vex?: string;
  licenseTexts?: string;
  diff?: { name: string; document: ChunkedData };
}

const LOADING: Record<Lang, string> = { en: 'Loading the document…', ja: '文書を読み込んでいます…' };

export const ROOT_ID: Record<DocumentRole, string> = { main: 'spdx-root', base: 'diff-base' };

export const chunkSelector = (role: DocumentRole): string => `script.spdx-chunk[data-doc="${role}"]`;

export const chunkScript = (role: DocumentRole, chunk: PackedChunk): string =>
  `<script type="application/octet-stream" class="spdx-chunk" data-doc="${role}" data-group="${chunk.group}" data-count="${chunk.count}" data-json="${chunk.json}" data-encoding="${PACKED_ENCODING}">${chunk.data}</script>\n`;

export const rootScript = (role: DocumentRole, root: JsonObject, count: number, name = ''): string =>
  `<script type="application/json" id="${ROOT_ID[role]}"${role === 'base' ? ` data-name="${escapeHtmlText(name)}"` : ''} data-version="${PARTS_VERSION}" data-count="${count}">${escapeJsonForScript(JSON.stringify(skeleton(root, [])))}</script>`;

const chunkedScripts = (role: DocumentRole, data: ChunkedData, name?: string): string =>
  `${data.chunks.map((chunk) => chunkScript(role, chunk)).join('')}${rootScript(role, data.root, data.count, name)}`;

export function renderPageAround(input: PageInput): [string, string] {
  const lang = input.lang ?? 'en';
  const base = input.diff === undefined ? '' : `\n${chunkedScripts('base', input.diff.document, input.diff.name)}`;
  const head = `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtmlText(input.title)}</title>${input.icon ? `\n<link rel="icon" href="${escapeHtmlText(input.icon)}">` : ''}
<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">
<style>${escapeEmbeddedSource(input.css)}</style>
</head>
<body>
<div id="app"${input.edit === false ? ' data-edit="off"' : ''}${input.view === 'table' || input.view === 'graph' ? ` data-view="${input.view}"` : ''}><p role="status">${LOADING[lang]}</p></div>
`;
  const tail = `
<script type="application/json" id="license-notices">${escapeJsonForScript(input.notices)}</script>${input.columns === undefined ? '' : `\n<script type="application/json" id="column-config">${escapeJsonForScript(input.columns)}</script>`}${input.vex === undefined ? '' : `\n<script type="application/json" id="vex-statements">${escapeJsonForScript(input.vex)}</script>`}${input.licenseTexts === undefined ? '' : `\n<script type="application/json" id="license-texts">${escapeJsonForScript(input.licenseTexts)}</script>`}${base}
<script id="app-script">${escapeEmbeddedSource(input.js)}</script>
</body>
</html>
`;
  return [head, tail];
}

export async function savedPage(input: Omit<PageInput, 'diff'>, saved: SpdxDocument): Promise<string[]> {
  const [head, tail] = renderPageAround(input);
  const chunks: PackedChunk[] = [];
  const count = await writeChunks(graphOf(saved), gridTabFor, packText, (chunk) => chunks.push(chunk));
  return [head, chunkedScripts('main', { chunks, root: saved.root, count }), tail];
}
