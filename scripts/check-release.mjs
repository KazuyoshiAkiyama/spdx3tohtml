import { readFileSync } from 'node:fs';

const [tag] = process.argv.slice(2);
if (!tag) {
  console.error('Usage: node scripts/check-release.mjs <tag>');
  process.exit(1);
}

const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const { version } = json('package.json');
const lock = json('package-lock.json');
const [, entry = ''] = readFileSync('CHANGELOG.md', 'utf8').split(/^## /m);
const heading = entry.split('\n', 1)[0];
const notes = entry.slice(heading.length).trim();

const problems = [];
if (tag !== `v${version}`) problems.push(`the tag is ${tag}, and package.json has the version ${version}`);
const constant = /TOOL_VERSION = '([^']*)'/.exec(readFileSync('src/model/version.ts', 'utf8'))?.[1];
if (constant !== version) problems.push(`TOOL_VERSION in src/model/version.ts is ${constant}, and package.json has the version ${version}`);
for (const locked of new Set([lock.version, lock.packages[''].version])) {
  if (locked !== version) problems.push(`package-lock.json has the version ${locked}, and package.json has ${version}`);
}
const [, named, date] = /^(\S+) - (\d{4}-\d{2}-\d{2})$/.exec(heading) ?? [];
if (date === undefined) problems.push(`the first entry of CHANGELOG.md is "${heading}", and it must be "${version} - <yyyy-mm-dd>"`);
else if (named !== version) problems.push(`the first entry of CHANGELOG.md is ${named}, and package.json has the version ${version}`);
if (notes === '') problems.push('the first entry of CHANGELOG.md is empty');

if (problems.length > 0) {
  console.error(`The release is not consistent:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
  process.exit(1);
}
console.log(notes);
