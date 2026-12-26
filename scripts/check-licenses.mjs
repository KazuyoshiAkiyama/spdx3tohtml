import { readFileSync } from 'node:fs';

const LOCKFILES = ['package-lock.json', 'scripts/browser/package-lock.json'];

const section = readFileSync('THIRD-PARTY.md', 'utf8').split('\n## Licenses of the dependencies\n')[1]?.split('\n## ')[0] ?? '';
const accepted = [...section.matchAll(/^- ([\w.+-]+(?: WITH [\w.+-]+)?)(?:: `([^`]+)`)?/gm)].map(([, license, only]) => ({ license, only }));
const accepts = (license, name) => accepted.some((entry) => entry.license === license && (entry.only === undefined || name === entry.only || name.startsWith(`${entry.only}-`)));
if (accepted.length === 0) {
  console.error('THIRD-PARTY.md lists no license under "Licenses of the dependencies"');
  process.exit(1);
}

const problems = new Set();
let checked = 0;
for (const file of LOCKFILES) {
  for (const [path, { version, license }] of Object.entries(JSON.parse(readFileSync(file, 'utf8')).packages)) {
    if (path === '') continue;
    checked += 1;
    const name = path.split('node_modules/').at(-1);
    if (!accepts(license, name)) problems.add(`${file}: ${name} ${version}: ${license ?? 'no license'}`);
  }
}

if (problems.size > 0) {
  console.error(`These dependencies have a license that THIRD-PARTY.md does not list for them:\n${[...problems].join('\n')}\nReplace the dependency, or ask a maintainer to accept the license in src/notice/declared.ts and run npm run generate-third-party.`);
  process.exit(1);
}
console.log(`${checked} dependencies have a license that THIRD-PARTY.md lists: ${[...new Set(accepted.map(({ license }) => license))].join(', ')}`);
