import { readFileSync, writeFileSync } from 'node:fs';
import { parseNotices, renderThirdPartyMarkdown } from '../src/notice/notices.ts';

const source = new URL('../dist/notices.json', import.meta.url);
let json;
try {
  json = readFileSync(source, 'utf8');
} catch {
  console.error('dist/notices.json is missing: run npm run build first');
  process.exit(1);
}
writeFileSync(new URL('../THIRD-PARTY.md', import.meta.url), renderThirdPartyMarkdown(parseNotices(json)));
console.log('wrote THIRD-PARTY.md');
