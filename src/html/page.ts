import { escapeEmbeddedSource, escapeHtmlText, escapeJsonForScript } from './escape.ts';
import { gzipBase64, partScript, rootScript, writeParts, type PackedPart } from '../parts/index.ts';
import { graphOf, rootJson, type SpdxDocument } from '../model/document.ts';
import { gridTabFor } from '../model/tables.ts';
import { DOCUMENTS, type DocumentRole } from './documents.ts';
import type { JsonObject } from '../model/json.ts';

export const CONTENT_SECURITY_POLICY =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'";

export type Lang = 'en' | 'ja';

export interface ChunkedData {
  chunks: readonly PackedPart[];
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

// The policy of the groups of the parts: the table tab of an element.
export const partGroup = gridTabFor;

export const documentPart = (role: DocumentRole, part: PackedPart): string => partScript(DOCUMENTS[role].doc, part);

export const documentRoot = (role: DocumentRole, root: JsonObject, count: number, name?: string): string =>
  rootScript(DOCUMENTS[role].rootId, rootJson({ root }, []), count, name === undefined ? {} : { 'data-name': name });

const chunkedScripts = (role: DocumentRole, data: ChunkedData, name?: string): string =>
  `${data.chunks.map((chunk) => documentPart(role, chunk)).join('')}${documentRoot(role, data.root, data.count, name)}`;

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
  const scripts: string[] = [];
  const count = await writeParts(graphOf(saved), partGroup, gzipBase64, (part) => scripts.push(documentPart('main', part)));
  return [head, ...scripts, documentRoot('main', saved.root, count), tail];
}
