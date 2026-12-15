// Usage: node scripts/compare-pages.mjs <a.html> <b.html>
// Exit 0 when the pages are identical outside the program (<script id="app-script">) and the stylesheet (<style>), else 1.
// The embedded documents are compared decoded, so a page that holds a document as JSON and one that holds it as gzip in base64 compare equal.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const DATA = /<script type="application\/(?:ld\+json|octet-stream)" (id="(?:spdx-data|diff-base)"[^>]*?)( data-encoding="gzip\+base64")?>([^<]*)<\/script>/g;
// The escape of src/html/escape.ts, so a packed document reads as a JSON block of the same document.
const escapeJson = (text) => text.replace(/[<>&\u2028\u2029]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
const decoded = (html) => html.replace(DATA, (_, attributes, packed, data) => `<script ${attributes}>${packed ? escapeJson(gunzipSync(Buffer.from(data, 'base64')).toString()) : data}</script>`);
const strip = (html) => decoded(html).replace(/(<script id="app-script">)[\s\S]*?(<\/script>)/, '$1$2').replace(/(<style>)[\s\S]*?(<\/style>)/, '$1$2');

// Returns null when the pages are identical outside the program and the style, else a description of the first difference.
export function comparePages(a, b) {
  const [x, y] = [strip(a), strip(b)];
  if (x === y) return null;
  let at = 0;
  while (x[at] === y[at]) at += 1;
  const around = (text) => JSON.stringify(text.slice(Math.max(0, at - 40), at + 80));
  return `the pages differ at offset ${at} of the page without program and style:\n  a: ${around(x)}\n  b: ${around(y)}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 4) {
    console.error('usage: node scripts/compare-pages.mjs <a.html> <b.html>');
    process.exit(2);
  }
  const difference = comparePages(readFileSync(process.argv[2], 'utf8'), readFileSync(process.argv[3], 'utf8'));
  if (difference !== null) console.log(difference);
  process.exit(difference === null ? 0 : 1);
}
