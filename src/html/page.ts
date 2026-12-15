import { escapeEmbeddedSource, escapeHtmlText, escapeJsonForScript } from './escape.ts';
import { PACKED_ENCODING } from './packed.ts';

export const CONTENT_SECURITY_POLICY =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'";

export type Lang = 'en' | 'ja';

export function renderPage(input: {
  title: string;
  css: string;
  js: string;
  documentJson: string;
  notices: string;
  lang?: Lang;
  icon?: string;
  edit?: boolean;
  view?: 'both' | 'table' | 'graph';
  columns?: string;
  vex?: string;
  licenseTexts?: string;
  diff?: { name: string; documentJson: string };
  packed?: boolean;
}): string {
  const lang = input.lang ?? 'en';
  // packed: each documentJson is already the output of packText, which holds only base64 characters
  const data = (attributes: string, json: string): string => (input.packed
    ? `<script type="application/octet-stream" ${attributes} data-encoding="${PACKED_ENCODING}">${json}</script>`
    : `<script type="application/ld+json" ${attributes}>${escapeJsonForScript(json)}</script>`);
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
<div id="app"${input.edit === false ? ' data-edit="off"' : ''}${input.view === 'table' || input.view === 'graph' ? ` data-view="${input.view}"` : ''}></div>
${data('id="spdx-data"', input.documentJson)}
<script type="application/json" id="license-notices">${escapeJsonForScript(input.notices)}</script>${input.columns === undefined ? '' : `\n<script type="application/json" id="column-config">${escapeJsonForScript(input.columns)}</script>`}${input.vex === undefined ? '' : `\n<script type="application/json" id="vex-statements">${escapeJsonForScript(input.vex)}</script>`}${input.licenseTexts === undefined ? '' : `\n<script type="application/json" id="license-texts">${escapeJsonForScript(input.licenseTexts)}</script>`}${input.diff === undefined ? '' : `\n${data(`id="diff-base" data-name="${escapeHtmlText(input.diff.name)}"`, input.diff.documentJson)}`}
<script id="app-script">${escapeEmbeddedSource(input.js)}</script>
</body>
</html>
`;
}
