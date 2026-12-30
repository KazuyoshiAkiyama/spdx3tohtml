import { escapeEmbeddedSource, escapeHtmlText, escapeJsonForScript } from './escape.ts';
import { ALL_TEXTS_ID, DATA_END, dataStart, KERNEL_ID } from './documents.ts';

// `connect` is a list of sources that the command checked.
export const pagePolicy = (connect = "'none'"): string =>
  `default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; connect-src ${connect}; base-uri 'none'; form-action 'none'`;

export const GRAPH_SCRIPT = { file: 'graph.js', global: 'Spdx3ToHtmlGraph', id: 'graph-script' } as const;
export const VALIDATOR_SCRIPT = { file: 'validator.js', global: 'Spdx3ToHtmlValidator', id: 'validator-script' } as const;

export type Lang = 'en' | 'ja';

export type Views = 'both' | 'table' | 'graph';

// An adapter whose text can stand in a script element as it is.
export interface EmbeddedAdapter {
  js: string;
  connect?: string;
}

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
  // Every text of the list, as gzip in base64, for documents that the command does not see.
  allLicenseTexts?: string;
  adapter?: EmbeddedAdapter;
}

// The last element, which a page that is cut off lacks.
export const END_ID = 'page-end';
export const ADAPTER_ID = 'adapter-script';

export const UNREADABLE: Record<Lang, string> = {
  en: 'Cannot read the input. The file is damaged or cut off. Get it again',
  ja: '入力を読めません。ファイルが壊れているか、途中で切れています。もう一度入手してください',
};

const LOADING: Record<Lang, string> = { en: 'Loading the document…', ja: '文書を読み込んでいます…' };

// The program comes before the data, so that it can say that a page is cut off. The first script says it when the style or the program is cut.
export function pageStart(input: PageInput, packedKernel: string): string {
  const lang = input.lang ?? 'en';
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtmlText(input.title)}</title>${input.icon ? `\n<link rel="icon" href="${escapeHtmlText(input.icon)}">` : ''}
<meta http-equiv="Content-Security-Policy" content="${pagePolicy(input.adapter?.connect)}">
<script>addEventListener('load', () => { if (!document.getElementById('${END_ID}')) document.body.textContent = '${UNREADABLE[lang]}'; });</script>
<style>${escapeEmbeddedSource(input.css)}</style>
</head>
<body>
<div id="app"${input.edit === false ? ' data-edit="off"' : ''}${input.view === 'table' || input.view === 'graph' ? ` data-view="${input.view}"` : ''}${input.adapter ? ' data-adapter="on"' : ''}><p role="status">${LOADING[lang]}</p></div>
${input.adapter ? `<script id="${ADAPTER_ID}">${input.adapter.js}</script>\n` : ''}<script id="app-script">${escapeEmbeddedSource(input.js)}</script>
${dataStart(KERNEL_ID)}${packedKernel}${DATA_END}`;
}

export function pageTail(input: PageInput): string {
  return `
<script type="application/json" id="license-notices">${escapeJsonForScript(input.notices)}</script>${input.columns === undefined ? '' : `\n<script type="application/json" id="column-config">${escapeJsonForScript(input.columns)}</script>`}${input.vex === undefined ? '' : `\n<script type="application/json" id="vex-statements">${escapeJsonForScript(input.vex)}</script>`}${input.licenseTexts === undefined ? '' : `\n<script type="application/json" id="license-texts">${escapeJsonForScript(input.licenseTexts)}</script>`}${input.allLicenseTexts === undefined ? '' : `\n${dataStart(ALL_TEXTS_ID)}${input.allLicenseTexts}</script>`}
<script type="text/plain" id="${GRAPH_SCRIPT.id}">${escapeEmbeddedSource(input.graph)}</script>
<script type="text/plain" id="${VALIDATOR_SCRIPT.id}">${escapeEmbeddedSource(input.validator)}</script>
<i id="${END_ID}" hidden></i>
</body>
</html>
`;
}
