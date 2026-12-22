// Usage: node scripts/compare-pages.mjs <a.html> <b.html>
// Exit 0 when the pages are identical outside the program (<script id="app-script">) and the stylesheet (<style>), else 1.
// The embedded documents and their parts are compared decoded, so a page that holds a document as JSON and one that holds it as gzip in base64 compare equal,
// and so do two pages whose parts hold the same JSON compressed by different compressors.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { escapeJsonForScript } from '../src/html/escape.ts';

const DATA = /<script type="application\/(?:ld\+json|octet-stream)" ([^>]*?)( data-encoding="gzip\+base64")?>([^<]*)<\/script>/g;
const decoded = (html) => html.replace(DATA, (_, attributes, packed, data) => `<script ${attributes}>${packed ? escapeJsonForScript(gunzipSync(Buffer.from(data, 'base64')).toString()) : data}</script>`);
const strip = (html) => decoded(html).replace(/(<script id="app-script">)[\s\S]*?(<\/script>)/, '$1$2').replace(/(<style>)[\s\S]*?(<\/style>)/, '$1$2');

if (process.argv.length !== 4) {
  console.error('usage: node scripts/compare-pages.mjs <a.html> <b.html>');
  process.exit(2);
}
const [x, y] = process.argv.slice(2).map((file) => strip(readFileSync(file, 'utf8')));
if (x === y) process.exit(0);
let at = 0;
while (x[at] === y[at]) at += 1;
const around = (text) => JSON.stringify(text.slice(Math.max(0, at - 40), at + 80));
console.log(`the pages differ at offset ${at} of the page without program and style:\n  a: ${around(x)}\n  b: ${around(y)}`);
process.exit(1);
