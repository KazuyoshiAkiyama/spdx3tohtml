import { execFileSync } from 'node:child_process';
import { changesOf, DERIVED_FILES, kindOf, LOCK_FILES, RELEASE_FILES, whyHeld } from './dependency-update.mjs';

// The gate of a release that nobody approves: HEAD must be one commit that only updates locked dependencies and makes the next patch version.
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const before = (file) => git('show', `HEAD^:${file}`);
const after = (file) => git('show', `HEAD:${file}`);
const versionOf = (text) => String(JSON.parse(text).version);
const problems = [];

if (git('rev-list', '--parents', '--max-count=1', 'HEAD').trim().split(' ').length !== 2) problems.push('the commit is a merge');

const last = git('describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*', 'HEAD^').trim().slice(1);
const old = versionOf(before('package.json'));
const version = versionOf(after('package.json'));
if (old !== last) problems.push(`package.json had the version ${old} before the update, and the last release is ${last}`);
if (kindOf(old, version) !== 'patch' || Number(version.split('.')[2]) !== Number(old.split('.')[2]) + 1) problems.push(`${version} is not the next patch version after ${old}`);

for (const [file, text] of Object.entries({ 'package.json': `"version": "${old}"`, 'src/model/version.ts': `TOOL_VERSION = '${old}'` })) {
  if (after(file) !== before(file).replace(text, () => text.replace(old, version))) problems.push(`${file} has a change other than the version`);
}

const entriesOf = (text) => text.split(/^(?=## )/m);
const [intro, ...released] = entriesOf(before('CHANGELOG.md'));
const waiting = released[0]?.startsWith('## Unreleased\n') ? released.shift().slice('## Unreleased\n'.length).trim() : '';
const [newIntro, entry = '', ...rest] = entriesOf(after('CHANGELOG.md'));
const [heading, ...lines] = entry.split('\n');
const body = lines.join('\n').trim();
const isNew = new RegExp(`^## ${version.replaceAll('.', '\\.')} - \\d{4}-\\d{2}-\\d{2}$`).test(heading);
if (!isNew || !body.startsWith(waiting) || !/^\s*(### Security\n\n)?(- .+(\n|$))+$/.test(body.slice(waiting.length)) || [newIntro, ...rest].join('') !== [intro, ...released].join('')) {
  problems.push(`CHANGELOG.md has a change other than the entry for ${version}`);
}

for (const file of git('diff', '--name-only', '--no-renames', '-z', 'HEAD^', 'HEAD').split('\0').filter(Boolean)) {
  if (![...LOCK_FILES, ...DERIVED_FILES, ...RELEASE_FILES].includes(file)) problems.push(`${file} changed`);
}

const changes = LOCK_FILES.flatMap((file) => changesOf(file, before(file), after(file)));
if (changes.length === 0) problems.push('no locked dependency changed');
for (const change of changes) {
  // The plan of the update already asked for a fix when a shipped package gets a minor update.
  const reason = whyHeld({ ...change, shipped: true, fixes: ['known'] });
  if (reason) problems.push(`${change.name} in ${change.file} ${reason}`);
}

for (const file of LOCK_FILES.filter((name) => name.endsWith('.json'))) {
  for (const { resolved } of Object.values(JSON.parse(after(file)).packages)) {
    if (resolved !== undefined && !resolved.startsWith('https://registry.npmjs.org/')) problems.push(`${file} gets a package from ${resolved}`);
  }
}

if (problems.length > 0) {
  console.error(`Nobody approved this release, so it must not go out:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
  process.exit(1);
}
console.log(`${version} follows ${old}, and its commit changes only locked dependencies`);
