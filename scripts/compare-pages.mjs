import { readFileSync } from 'node:fs';
import { dataStart, IMAGE_ID, KERNEL_ID } from '../src/html/documents.ts';
import { jsonInPage } from '../test/support/page-json.ts';

// An empty script does not match, so a page that lost its code still differs.
const CODE = /(<script [^>]*?id="(?:app|graph|validator)-script">)(?!<\/script>)[\s\S]*?(<\/script>)/g;

const DATA = new RegExp(`(${dataStart(`(?:${[KERNEL_ID, ...Object.values(IMAGE_ID)].join('|')})`, '[^>]*')})[^<]*(</script>)`, 'g');

function comparable(html) {
  const page = html.replace(DATA, '$1$2').replace(CODE, '$1code$2').replace(/(<style>)[\s\S]*?(<\/style>)/, '$1$2');
  return [page, ...Object.values(IMAGE_ID).flatMap((id) => jsonInPage(html, id) ?? [])].join('\n');
}

if (process.argv.length !== 4) {
  console.error('usage: node scripts/compare-pages.mjs <a.html> <b.html>');
  process.exit(2);
}
const [x, y] = process.argv.slice(2).map((file) => comparable(readFileSync(file, 'utf8')));
if (x === y) process.exit(0);
let at = 0;
while (x[at] === y[at]) at += 1;
const around = (text) => JSON.stringify(text.slice(Math.max(0, at - 40), at + 80));
console.log(`the pages differ at offset ${at} of the page without program, style and data, followed by the JSON of each document:\n  a: ${around(x)}\n  b: ${around(y)}`);
process.exit(1);
