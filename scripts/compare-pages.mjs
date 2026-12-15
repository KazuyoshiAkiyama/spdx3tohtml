// Usage: node scripts/compare-pages.mjs <a.html> <b.html>
// Exit 0 when the pages are identical outside the program (<script id="app-script">) and the stylesheet (<style>), else 1.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const strip = (html) => html.replace(/(<script id="app-script">)[\s\S]*?(<\/script>)/, '$1$2').replace(/(<style>)[\s\S]*?(<\/style>)/, '$1$2');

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
