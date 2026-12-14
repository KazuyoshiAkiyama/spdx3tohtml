import { execFileSync } from 'node:child_process';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const since = process.argv[2] ?? git('describe', '--tags', '--abbrev=0');

const SECTION_OF = { feat: 'Added', fix: 'Fixed', perf: 'Changed' };
const ORDER = ['Breaking changes', 'Added', 'Changed', 'Fixed', 'Not sorted'];

const sections = new Map(ORDER.map((name) => [name, []]));
const skipped = new Map();
for (const line of git('log', '--no-merges', '--reverse', '--format=%h %s', `${since}..HEAD`).split('\n').filter(Boolean)) {
  const [, hash, subject] = /^(\S+) (.*)$/.exec(line);
  const [, type, breaking, text] = /^(\w+)(?:\([^)]*\))?(!)?: (.+)$/.exec(subject) ?? [];
  const section = breaking ? 'Breaking changes' : type === undefined ? 'Not sorted' : SECTION_OF[type];
  if (section === undefined) skipped.set(type, (skipped.get(type) ?? 0) + 1);
  else sections.get(section).push(`- ${text ?? subject} (${hash})`);
}

console.log('## <version> - <yyyy-mm-dd>');
for (const [name, lines] of sections) if (lines.length > 0) console.log(`\n### ${name}\n\n${lines.join('\n')}`);
console.error(`Commits since ${since} that the draft leaves out: ${[...skipped].map(([type, count]) => `${count} ${type}`).join(', ') || 'none'}`);
