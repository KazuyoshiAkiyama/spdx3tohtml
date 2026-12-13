import { readFileSync, writeFileSync } from 'node:fs';
import { parseNotices, parsePackageNotices, renderThirdPartyMarkdown } from '../src/notice/notices.ts';

function built(name) {
  try {
    return readFileSync(new URL(`../dist/${name}`, import.meta.url), 'utf8');
  } catch {
    console.error(`dist/${name} is missing: run npm run build first`);
    process.exit(1);
  }
}

writeFileSync(
  new URL('../THIRD-PARTY.md', import.meta.url),
  renderThirdPartyMarkdown(parseNotices(built('notices.json')), parsePackageNotices(built('command-notices.json'))),
);
console.log('wrote THIRD-PARTY.md');
