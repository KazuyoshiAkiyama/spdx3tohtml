import { escapeEmbeddedSource, escapeHtmlText, escapeJsonForScript } from './escape.ts';
import { DATA_END, dataStart, IMAGE_ID, KERNEL_ID } from './documents.ts';

export const CONTENT_SECURITY_POLICY =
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
}

// The last element, which a page that is cut off lacks.
export const END_ID = 'page-end';

export const UNREADABLE: Record<Lang, string> = {
  en: 'Cannot read the input. The file is damaged or cut off. Get it again',
  ja: '入力を読めません。ファイルが壊れているか、途中で切れています。もう一度入手してください',
};

const LOADING: Record<Lang, string> = { en: 'Loading the document…', ja: '文書を読み込んでいます…' };

// The page until the image of its document. The program comes before the data, so that it can say that a page is cut off. The first script says it when the style or the program is cut. `kernel` is the module as gzip in base64.
export function pageStart(input: PageInput, kernel: string): string {
  const lang = input.lang ?? 'en';
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtmlText(input.title)}</title>${input.icon ? `\n<link rel="icon" href="${escapeHtmlText(input.icon)}">` : ''}
<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">
<script>addEventListener('load', () => { if (!document.getElementById('${END_ID}')) document.body.textContent = '${UNREADABLE[lang]}'; });</script>
<style>${escapeEmbeddedSource(input.css)}</style>
</head>
<body>
<div id="app"${input.edit === false ? ' data-edit="off"' : ''}${input.view === 'table' || input.view === 'graph' ? ` data-view="${input.view}"` : ''}><p role="status">${LOADING[lang]}</p></div>
<script id="app-script">${escapeEmbeddedSource(input.js)}</script>
${dataStart(KERNEL_ID)}${kernel}${DATA_END}${dataStart(IMAGE_ID.main)}`;
}

export function pageTail(input: PageInput): string {
  return `
<script type="application/json" id="license-notices">${escapeJsonForScript(input.notices)}</script>${input.columns === undefined ? '' : `\n<script type="application/json" id="column-config">${escapeJsonForScript(input.columns)}</script>`}${input.vex === undefined ? '' : `\n<script type="application/json" id="vex-statements">${escapeJsonForScript(input.vex)}</script>`}${input.licenseTexts === undefined ? '' : `\n<script type="application/json" id="license-texts">${escapeJsonForScript(input.licenseTexts)}</script>`}
<script type="text/plain" id="${GRAPH_SCRIPT.id}">${escapeEmbeddedSource(input.graph)}</script>
<script type="text/plain" id="${VALIDATOR_SCRIPT.id}">${escapeEmbeddedSource(input.validator)}</script>
<i id="${END_ID}" hidden></i>
</body>
</html>
`;
}
