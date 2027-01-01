import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { describe, it } from 'node:test';
import { THEME_NAMES } from '../src/html/themes.ts';
import { repoPath } from './fixture.ts';

const read = (path: string): string => readFileSync(repoPath(path), 'utf8');

// A file that only a build or a script writes is on one machine and missing on a clean checkout, so a path counts when git tracks it.
const listed = spawnSync('git', ['ls-files', '-z'], { cwd: repoPath(), encoding: 'utf8' });
assert.equal(listed.status, 0, `git ls-files failed: ${listed.stderr ?? listed.error}`);
const GIT_FILES = listed.stdout.split('\0').filter(Boolean);
assert.ok(GIT_FILES.includes('package.json'), 'git ls-files listed no files');
const tracked = (path: string): boolean => {
  const at = normalize(path).replace(/\/$/, '');
  return GIT_FILES.some((file) => file === at || file.startsWith(`${at}/`));
};

function filesUnder(dir: string, extension: string): string[] {
  return readdirSync(repoPath(dir), { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith(extension))
    .map((name) => join(dir, name))
    .sort();
}

const CONTRIBUTING = 'CONTRIBUTING.md';
const ROADMAP = 'docs/project/roadmap-v1.md';
const USER_DOCS = ['README.md', CONTRIBUTING, 'CHANGELOG.md', 'THIRD-PARTY.md', ...filesUnder('docs', '.md')];
const VERIFY_SKILL = '.claude/skills/verify';
const VERIFY_DOCS = filesUnder(VERIFY_SKILL, '.md');
const FEATURES = join(VERIFY_SKILL, 'features');
const FEATURE_INDEX = join(FEATURES, 'README.md');
const FEATURE_FILES = VERIFY_DOCS.filter((path) => dirname(path) === FEATURES && path !== FEATURE_INDEX);
const FEATURE_SECTIONS = [/^Sub-features$/, /^How to get to it \(user POV\)$/, /^Driving it with .+$/, /^Gotchas$/];

function matches(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(pattern)].map((match) => match[1] ?? '');
}

function section(doc: string, heading: string): string {
  const [, text] = read(doc).split(`\n## ${heading}\n`);
  assert.ok(text, `${doc} has no section ${heading}`);
  return text.split('\n## ')[0] ?? '';
}

function anchors(doc: string): string[] {
  return matches(read(doc).replace(/^```[\s\S]*?^```/gm, ''), /^#+ (.+)$/gm)
    .map((heading) => heading.replace(/\]\([^)]*\)/g, '').toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replaceAll(' ', '-'));
}

function sourceText(): string {
  return readdirSync(repoPath('src'), { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.(ts|vue|css)$/.test(name))
    .map((name) => read(join('src', name)))
    .join('\n');
}

describe('documents', () => {
  it('link only to files that exist', () => {
    const broken = [...USER_DOCS, ...VERIFY_DOCS].flatMap((doc) =>
      matches(read(doc), /\]\((?!https?:|#|mailto:)([^)#\s]+)[^)]*\)/g)
        .filter((target) => !tracked(join(dirname(doc), target)))
        .map((target) => `${doc} -> ${target}`));
    assert.deepEqual(broken, [], 'fix or remove each link, or git add the file it names');
  });

  it('link only to headings that exist', () => {
    const broken = [...USER_DOCS, ...VERIFY_DOCS].flatMap((doc) =>
      [...read(doc).matchAll(/\]\((?!https?:)([^)#\s]*)#([^)\s]+)\)/g)]
        .filter(([, target, anchor]) => /^$|\.md$/.test(target ?? '') && !anchors(target ? join(dirname(doc), target) : doc).includes(anchor ?? ''))
        .map(([, target, anchor]) => `${doc} -> ${target}#${anchor}`));
    assert.deepEqual(broken, [], 'fix or remove each link');
  });

  it('show every theme of --theme, each with its picture', () => {
    const rows = matches(read('docs/command/themes.md'), /^\| `([a-z0-9-]+)` \|.*\(images\/themes\/\1\.png\)/gm);
    assert.deepEqual(rows, [...THEME_NAMES], 'docs/command/themes.md needs one row for each name of THEME_NAMES, in that order, and scripts/shoot-themes.mjs writes the pictures');
    assert.deepEqual(rows.filter((name) => !tracked(`docs/command/images/themes/${name}.png`)), [], 'git add the picture of each theme');
  });

  it('describe every option that the usage of the command lists', () => {
    const reference = read('docs/command/cli.md');
    for (const argv of [['--help'], ['rehash', '--help']]) {
      const usage = spawnSync(process.execPath, [repoPath('dist/cli.js'), ...argv], { encoding: 'utf8' }).stdout;
      const options = [...new Set(matches(usage, /(--[a-z][a-z-]*)/g))];
      assert.ok(options.length > 0, `${argv.join(' ')} lists no option`);
      assert.deepEqual(options.filter((option) => !reference.includes(option)), [], 'add each option to docs/command/cli.md');
    }
  });
});

// The glossary of CONTRIBUTING.md defines the words that stay.
const REPLACED_WORDS: readonly (readonly [RegExp, string])[] = [
  [/\binspectors?\b|\bside[ -]panels?\b|詳細欄/i, 'details panel, 詳細パネル'],
  [/\b(table|graph) pages?\b/i, 'Table view, Graph view'],
  [/(?<!Google )\bsheets?\b|シート/i, 'tab, タブ'],
  [/\bdrill|\bdetail graph\b|詳細グラフ/i, 'show neighbors, neighbor graph, 隣接ノード'],
  [/\btrail\b/i, 'breadcrumb'],
  [/\bjump(s|ed|ing)?\b/i, 'go to'],
  [/\bRelate\b/, 'create a relationship'],
  [/\bmint(s|ed)?\b/i, 'create'],
  [/\bshown only\b/i, 'read-only'],
  [/\bunowned\b|未所属/i, 'No package, パッケージなし'],
  [/\bknown columns?\b/i, 'built-in column'],
  [/\bheap guard\b/i, 'heap limit'],
  [/\bceilings?\b|\bsize budget\b/i, 'limit'],
  [/\bcreation information\b/i, 'CreationInfo'],
  [/\bcarr(y|ies|ied)\b/i, 'have, contain'],
  [/\bghosts?\b/i, 'fading node'],
  [/\beditions?\b/i, 'version'],
  [/\bproofs?\b|\bprove[sd]?\b/i, 'check, evidence'],
  [/\bharness(es)?\b/i, 'test script'],
  [/\b(heavy|light) tier\b/i, 'heavy tests, light tests'],
  [/\bbug hunt\b/i, 'the defect search, with its date'],
  [/\bbare names?\b/i, 'the name without the profile prefix'],
  [/\bunsaved mark\b/i, 'Not exported mark'],
  [/ドキュメント/, '文書'],
  [/\brich[- ]sample\b/i, 'Yocto-like sample'],
  [/部品/, 'パレット'],
  [/供給者/, 'サプライヤー'],
];

// These files keep the words of their time, or the text of others.
const HISTORY = ['CHANGELOG.md', 'THIRD-PARTY.md', ROADMAP, 'docs/project/exploration-0100.md'];
const MESSAGES = 'src/app/i18n.ts';

const prose = (doc: string): string => read(doc).replace(/^( *)```[\s\S]*?^\1```/gm, '').replace(/`[^`\n]*`/g, '').replace(/\]\([^)]*\)/g, ']');

describe('the words of the project', () => {
  it('are used in the documents and the messages of the page, not the words they replaced', () => {
    const lines = [
      ...[...USER_DOCS, ...VERIFY_DOCS].filter((doc) => !HISTORY.includes(doc)).flatMap((doc) => prose(doc).split('\n').map((text) => ({ from: doc, text }))),
      ...[...read(MESSAGES).matchAll(/^ {2}(\S+): (['"].*['"]),$/gm)].map(([, key, text = '']) => ({ from: `${MESSAGES} ${key}`, text })),
    ];
    assert.ok(lines.filter(({ from }) => from.startsWith(MESSAGES)).length > 600, `the messages of ${MESSAGES} are not read`);
    const found = lines.flatMap(({ from, text }) => REPLACED_WORDS.flatMap(([word, use]) => {
      const match = word.exec(text);
      return match ? [`${from}: "${match[0]}" in "${text.slice(Math.max(0, match.index - 30), match.index + 40)}", write ${use}`] : [];
    }));
    assert.deepEqual(found, []);
  });
});

describe('CONTRIBUTING.md', () => {
  it('has a link in the README', () => {
    assert.match(read('README.md'), /\]\(CONTRIBUTING\.md\)/);
  });

  it('names only npm scripts that exist', () => {
    const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    const named = matches(read(CONTRIBUTING), /npm run ([a-z-]+)/g);
    assert.ok(named.length > 0);
    assert.deepEqual(named.filter((name) => scripts[name] === undefined), []);
  });

  it('names a command or a test in the check of every procedure', () => {
    for (const heading of matches(read(CONTRIBUTING), /^## (.+)$/gm).filter((name) => name !== 'Not doing')) {
      assert.match(section(CONTRIBUTING, heading), /^\*\*Check\.\*\* .*`(npm |node |test\/)/m, heading);
    }
  });

  it('repeats the deprecation procedure and the Not doing list of the roadmap without a difference', () => {
    const deprecation = (text: string): string[] => matches(text, /^(\*\*Deprecation\.\*\* .+)$/gm);
    const source = deprecation(section(ROADMAP, 'The compatibility promise of 1.0'));
    assert.equal(source.length, 1);
    assert.deepEqual(deprecation(section(CONTRIBUTING, 'Compatibility')), source);
    const table = (doc: string): string[] => section(doc, 'Not doing').split('\n').filter((line) => line.startsWith('|'));
    assert.deepEqual(table(CONTRIBUTING), table(ROADMAP));
  });
});

describe('docs/project/decisions.tsv', () => {
  it('has a UTC time, an area, a decision, a reason, evidence, and a result in every row', () => {
    const [header, ...rows] = read('docs/project/decisions.tsv').trimEnd().split('\n');
    assert.equal(header, 'ts\tphase\tdecision\twhy\tevidence\tresult');
    const wrong = rows.filter((row) => !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ(\t[^\t]+){4}\t(decided|open|closed)$/.test(row));
    assert.deepEqual(wrong, [], 'write six fields, the time as 2026-01-31T00:00:00Z, and the result decided, open, or closed');
  });
});

describe('verify skill', () => {
  it('and CONTRIBUTING.md name only paths of the repository that exist', () => {
    const missing = [CONTRIBUTING, ...VERIFY_DOCS].flatMap((doc) =>
      matches(read(doc), /(?:^|[\s`(])((?:src|test|scripts|docs|fixtures|examples|schema)\/[\w./-]*\w)(?![\w./-]*[<*{])/gm)
        .filter((path) => !tracked(path))
        .map((path) => `${doc} names ${path}`));
    assert.deepEqual(missing, [], 'name the file that holds the behavior now, git add it, or delete the sentence');
  });

  it('names only data-role handles that the page has', () => {
    const source = sourceText();
    const unknown = VERIFY_DOCS.flatMap((doc) =>
      [...new Set(matches(read(doc), /data-role="([a-z0-9-]+)"/g))]
        .filter((role) => !new RegExp(`['"\`]${role}['"\`]`).test(source))
        .map((role) => `${doc} names ${role}`));
    assert.deepEqual(unknown, [], 'use the data-role that src/app gives the control now');
  });

  it('gives every feature file the four sections, in order', () => {
    for (const file of FEATURE_FILES) {
      const text = read(file);
      assert.equal(matches(text, /^# (.+)$/gm).length, 1, `${file} needs exactly one H1 title`);
      const sections = matches(text, /^## (.+)$/gm);
      const fits = sections.length === FEATURE_SECTIONS.length && FEATURE_SECTIONS.every((pattern, at) => pattern.test(sections[at] ?? ''));
      assert.ok(fits, `${file} needs exactly these H2 sections in this order: Sub-features, How to get to it (user POV), Driving it with <harness>, Gotchas. It has: ${sections.join(', ')}`);
    }
  });

  it('lists every feature file in the index', () => {
    const linked = matches(read(FEATURE_INDEX), /\]\(\.\/([a-z-]+\.md)\)/g).sort();
    assert.deepEqual(linked, FEATURE_FILES.map((file) => relative(FEATURES, file)), `${FEATURE_INDEX} needs one link for each feature file`);
  });
});
