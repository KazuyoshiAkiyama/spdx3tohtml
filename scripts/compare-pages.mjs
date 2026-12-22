// Usage: node scripts/compare-pages.mjs <a.html> <b.html>
import { readFileSync } from 'node:fs';
import { partsInHtml, readParts } from '../src/parts/index.ts';
import { ROOT_ID } from '../src/html/documents.ts';

async function comparable(html) {
  const documents = [];
  for (const [doc, rootId] of Object.entries(ROOT_ID)) {
    const { root, parts } = partsInHtml(html, doc, rootId);
    if (root !== null) documents.push(JSON.stringify((await readParts(root, parts, (value) => value)).elements));
  }
  const page = html.replace(/<script type="application\/octet-stream" class="jsonld-part"[^>]*>[^<]*<\/script>\n/g, '').replace(/(<script id="app-script">)[\s\S]*?(<\/script>)/, '$1$2').replace(/(<style>)[\s\S]*?(<\/style>)/, '$1$2');
  return [page, ...documents].join('\n');
}

if (process.argv.length !== 4) {
  console.error('usage: node scripts/compare-pages.mjs <a.html> <b.html>');
  process.exit(2);
}
const [x, y] = await Promise.all(process.argv.slice(2).map((file) => comparable(readFileSync(file, 'utf8'))));
if (x === y) process.exit(0);
let at = 0;
while (x[at] === y[at]) at += 1;
const around = (text) => JSON.stringify(text.slice(Math.max(0, at - 40), at + 80));
console.log(`the pages differ at offset ${at} of the page without program, style and parts, followed by the elements of each document:\n  a: ${around(x)}\n  b: ${around(y)}`);
process.exit(1);
