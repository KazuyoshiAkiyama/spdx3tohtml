import { escapeEmbeddedSource, escapeHtmlText, escapeJsonForScript } from './escape.ts';
import { gzipBase64, partScript, partWriter, rootScript, type Codec } from '../parts/index.ts';
import { graphOf, rootJson, type SpdxDocument } from '../model/document.ts';
import type { JsonObject } from '../model/json.ts';
import { gridTabFor } from '../model/tables.ts';
import { ROOT_ID, type DocumentRole } from './documents.ts';

export const CONTENT_SECURITY_POLICY =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'";

export type Lang = 'en' | 'ja';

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
}

const LOADING: Record<Lang, string> = { en: 'Loading the document…', ja: '文書を読み込んでいます…' };

export function documentWriter(role: DocumentRole, codec: Codec, put: (text: string) => unknown, partCharacters?: number): { add(element: JsonObject): Promise<void>; end(document: SpdxDocument, name?: string): Promise<void> } {
  const writer = partWriter(gridTabFor, codec, (part) => put(partScript(role, part)), partCharacters);
  return {
    add: (element) => writer.add(element),
    async end(document, name) {
      await put(rootScript(ROOT_ID[role], rootJson(document, []), await writer.end(), name === undefined ? {} : { 'data-name': name }));
    },
  };
}

export function pageHead(input: PageInput): string {
  const lang = input.lang ?? 'en';
  return `<!DOCTYPE html>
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
}

export function pageTail(input: PageInput): string {
  return `
<script type="application/json" id="license-notices">${escapeJsonForScript(input.notices)}</script>${input.columns === undefined ? '' : `\n<script type="application/json" id="column-config">${escapeJsonForScript(input.columns)}</script>`}${input.vex === undefined ? '' : `\n<script type="application/json" id="vex-statements">${escapeJsonForScript(input.vex)}</script>`}${input.licenseTexts === undefined ? '' : `\n<script type="application/json" id="license-texts">${escapeJsonForScript(input.licenseTexts)}</script>`}
<script id="app-script">${escapeEmbeddedSource(input.js)}</script>
</body>
</html>
`;
}

export async function savedPage(input: PageInput, saved: SpdxDocument): Promise<string[]> {
  const scripts: string[] = [];
  const writer = documentWriter('main', gzipBase64, (text) => scripts.push(text));
  for (const element of graphOf(saved)) await writer.add(element);
  await writer.end(saved);
  return [pageHead(input), ...scripts, pageTail(input)];
}
