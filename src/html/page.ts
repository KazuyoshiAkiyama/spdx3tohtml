import { escapeEmbeddedSource, escapeHtmlText, escapeJsonForScript } from './escape.ts';
import { documentWriter, gzipBase64Pack, type DocumentWriter, type Pack } from '../parts/index.ts';
import { graphOf, type SpdxDocument } from '../model/document.ts';
import { gridTabFor } from '../model/tabs.ts';
import { DATA_END, dataStart, IMAGE_ID, KERNEL_ID, ROOT_ID, type DocumentRole } from './documents.ts';

export const CONTENT_SECURITY_POLICY =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'";

// The page on the kernel compiles a module, and has no workers.
export const KERNEL_SECURITY_POLICY =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; connect-src 'none'; base-uri 'none'; form-action 'none'";

export const GRAPH_SCRIPT = { file: 'graph.js', global: 'Spdx3ToHtmlGraph', id: 'graph-script' } as const;
export const VALIDATOR_SCRIPT = { file: 'validator.js', global: 'Spdx3ToHtmlValidator', id: 'validator-script' } as const;

export type Lang = 'en' | 'ja';

export type Views = 'both' | 'table' | 'graph';

export interface PageInput {
  title: string;
  css: string;
  js: string;
  graph: string;
  validator: string;
  notices: string;
  lang?: Lang;
  icon?: string;
  edit?: boolean;
  view?: Views;
  columns?: string;
  vex?: string;
  licenseTexts?: string;
  policy?: string;
}

const LOADING: Record<Lang, string> = { en: 'Loading the document…', ja: '文書を読み込んでいます…' };

export const spdxWriter = (role: DocumentRole, pack: Pack, put: (text: string) => unknown, partCharacters?: number): DocumentWriter =>
  documentWriter({ doc: role, rootId: ROOT_ID[role], groupOf: gridTabFor, pack, put, partCharacters });

export function pageHead(input: PageInput): string {
  const lang = input.lang ?? 'en';
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtmlText(input.title)}</title>${input.icon ? `\n<link rel="icon" href="${escapeHtmlText(input.icon)}">` : ''}
<meta http-equiv="Content-Security-Policy" content="${input.policy ?? CONTENT_SECURITY_POLICY}">
<style>${escapeEmbeddedSource(input.css)}</style>
</head>
<body>
<div id="app"${input.edit === false ? ' data-edit="off"' : ''}${input.view === 'table' || input.view === 'graph' ? ` data-view="${input.view}"` : ''}><p role="status">${LOADING[lang]}</p></div>
`;
}

export function pageTail(input: PageInput): string {
  return `
<script type="application/json" id="license-notices">${escapeJsonForScript(input.notices)}</script>${input.columns === undefined ? '' : `\n<script type="application/json" id="column-config">${escapeJsonForScript(input.columns)}</script>`}${input.vex === undefined ? '' : `\n<script type="application/json" id="vex-statements">${escapeJsonForScript(input.vex)}</script>`}${input.licenseTexts === undefined ? '' : `\n<script type="application/json" id="license-texts">${escapeJsonForScript(input.licenseTexts)}</script>`}
<script type="text/plain" id="${GRAPH_SCRIPT.id}">${escapeEmbeddedSource(input.graph)}</script>
<script type="text/plain" id="${VALIDATOR_SCRIPT.id}">${escapeEmbeddedSource(input.validator)}</script>
<script id="app-script">${escapeEmbeddedSource(input.js)}</script>
</body>
</html>
`;
}

// The page on the kernel until its image. `kernel` is the module as gzip in base64.
export const kernelPageStart = (input: PageInput, kernel: string): string =>
  pageHead({ ...input, policy: KERNEL_SECURITY_POLICY }) + dataStart(KERNEL_ID) + kernel + DATA_END + dataStart(IMAGE_ID.main);

export async function exportedPage(input: PageInput, exported: SpdxDocument): Promise<string[]> {
  const scripts: string[] = [];
  const writer = spdxWriter('main', gzipBase64Pack, (text) => scripts.push(text));
  for (const element of graphOf(exported)) await writer.add(element);
  await writer.end(exported.root);
  return [pageHead(input), ...scripts, pageTail(input)];
}
