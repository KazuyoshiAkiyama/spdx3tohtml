// Usage: node scripts/compare-pages.mjs <a.html> <b.html>
// Exit 0 when the pages are identical outside the program (<script id="app-script">) and the stylesheet (<style>), else 1.
// The documents are compared as the elements that their parts hold, so parts that two compressors wrote compare equal.
import { readFileSync } from 'node:fs';
import { PART_SCRIPT, pageParts, readParts } from '../src/parts/index.ts';
import { DOCUMENTS } from '../src/html/documents.ts';

async function comparable(html) {
  const documents = [];
  for (const { doc, rootId } of Object.values(DOCUMENTS)) {
    const { root, parts } = pageParts(html, doc, rootId);
    if (root !== null) documents.push(JSON.stringify((await readParts(root, parts, (value) => value)).elements));
  }
  const page = html.replace(PART_SCRIPT, '').replace(/(<script id="app-script">)[\s\S]*?(<\/script>)/, '$1$2').replace(/(<style>)[\s\S]*?(<\/style>)/, '$1$2');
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
