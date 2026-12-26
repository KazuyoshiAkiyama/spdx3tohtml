import { readFileSync } from 'node:fs';
import { partsInHtml, readParts, withoutParts } from '../src/parts/index.ts';
import { dataStart, IMAGE_ID, KERNEL_ID, ROOT_ID } from '../src/html/documents.ts';
import { jsonInPage } from '../test/support/page-json.ts';

// An empty script does not match, so a page that lost its code still differs.
const CODE = /(<script [^>]*?id="(?:app|graph|validator)-script">)(?!<\/script>)[\s\S]*?(<\/script>)/g;

const KERNEL_DATA = new RegExp(`(${dataStart(`(?:${[KERNEL_ID, ...Object.values(IMAGE_ID)].join('|')})`, '[^>]*')})[^<]*(</script>)`, 'g');

async function comparable(html) {
  const documents = Object.values(IMAGE_ID).flatMap((id) => jsonInPage(html, id) ?? []), isOnKernel = documents.length > 0;
  if (!isOnKernel) for (const [doc, rootId] of Object.entries(ROOT_ID)) {
    const found = partsInHtml(html, doc, rootId);
    if (found.root !== null) documents.push(JSON.stringify((await readParts(found, (value) => value)).elements));
  }
  const page = withoutParts(html).replace(KERNEL_DATA, '$1$2').replace(CODE, '$1code$2').replace(/(<style>)[\s\S]*?(<\/style>)/, '$1$2');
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
