import { execFileSync } from 'node:child_process';
import { changesOf, DERIVED_FILES, kindOf, LOCK_FILES, whyHeld } from './dependency-update.mjs';

// The gate of a release that nobody approves. It compares HEAD with the last release.
const [base] = process.argv.slice(2);
if (!/^v\d+\.\d+\.\d+$/.test(base ?? '')) {
  console.error('usage: node scripts/check-patch-release.mjs v<x.y.z of the last release>');
  process.exit(2);
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const before = (file) => git('show', `${base}:${file}`);
const after = (file) => git('show', `HEAD:${file}`);
const problems = [];

const old = base.slice(1);
const version = String(JSON.parse(after('package.json')).version);
if (kindOf(old, version) !== 'patch' || Number(version.split('.')[2]) !== Number(old.split('.')[2]) + 1) problems.push(`${version} is not the next patch version after ${old}`);

const VERSIONED = { 'package.json': `"version": "${old}"`, 'src/model/version.ts': `TOOL_VERSION = '${old}'` };
for (const [file, text] of Object.entries(VERSIONED)) {
  if (after(file) !== before(file).replace(text, () => text.replace(old, version))) problems.push(`${file} has a change other than the version`);
}

const [intro, entry = '', ...entries] = after('CHANGELOG.md').split(/^(?=## )/m);
if (!entry.startsWith(`## ${version} - `) || [intro, ...entries].join('') !== before('CHANGELOG.md')) problems.push(`CHANGELOG.md has a change other than one new entry for ${version}`);

const allowed = [...LOCK_FILES, ...DERIVED_FILES, ...Object.keys(VERSIONED), 'CHANGELOG.md'];
for (const file of git('diff', '--name-only', '--no-renames', '-z', base, 'HEAD').split('\0').filter(Boolean)) {
  if (!allowed.includes(file)) problems.push(`${file} changed since ${base}`);
}

const changes = LOCK_FILES.flatMap((file) => changesOf(file, before(file), after(file)));
if (changes.length === 0) problems.push('no locked dependency changed');
for (const change of changes) {
  // The plan of the update already asked for a fix when a shipped package gets a minor update.
  const reason = whyHeld({ ...change, shipped: true, fixes: ['known'] });
  if (reason) problems.push(`${change.name} in ${change.file} ${reason}`);
}

if (problems.length > 0) {
  console.error(`Nobody approved this release, so it must not go out:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
  process.exit(1);
}
console.log(`${version} changes only the locked dependencies since ${base}`);
