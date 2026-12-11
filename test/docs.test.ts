import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { describe, it } from 'node:test';
import { THEME_NAMES } from '../src/html/themes.ts';
import { repoPath } from './fixture.ts';

const read = (path: string): string => readFileSync(repoPath(path), 'utf8');

function filesUnder(dir: string, extension: string): string[] {
  return readdirSync(repoPath(dir), { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith(extension))
    .map((name) => join(dir, name))
    .sort();
}

const USER_DOCS = ['README.md', 'THIRD-PARTY.md', ...filesUnder('docs', '.md')];
const VERIFY_SKILL = '.claude/skills/verify';
const VERIFY_DOCS = filesUnder(VERIFY_SKILL, '.md');
const FEATURES = join(VERIFY_SKILL, 'features');
const FEATURE_INDEX = join(FEATURES, 'README.md');
const FEATURE_FILES = VERIFY_DOCS.filter((path) => dirname(path) === FEATURES && path !== FEATURE_INDEX);
const FEATURE_SECTIONS = [/^Sub-features$/, /^How to get to it \(user POV\)$/, /^Driving it with .+$/, /^Gotchas$/];

function matches(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(pattern)].map((match) => match[1] ?? '');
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
        .filter((target) => !existsSync(repoPath(join(dirname(doc), target))))
        .map((target) => `${doc} -> ${target}`));
    assert.deepEqual(broken, [], 'fix or remove each link');
  });

  it('show every theme of --theme, each with its picture', () => {
    const rows = matches(read('docs/themes.md'), /^\| `([a-z0-9-]+)` \|.*\(images\/themes\/\1\.png\)/gm);
    assert.deepEqual(rows, [...THEME_NAMES], 'docs/themes.md needs one row for each name of THEME_NAMES, in that order, and scripts/shoot-themes.mjs writes the pictures');
    assert.deepEqual(rows.filter((name) => !existsSync(repoPath(`docs/images/themes/${name}.png`))), []);
  });

  it('describe every option that the usage of the command lists', () => {
    const reference = read('docs/cli.md');
    for (const argv of [['--help'], ['rehash', '--help']]) {
      const usage = spawnSync(process.execPath, [repoPath('dist/cli.js'), ...argv], { encoding: 'utf8' }).stdout;
      const options = [...new Set(matches(usage, /(--[a-z]+)/g))];
      assert.ok(options.length > 0, `${argv.join(' ')} lists no option`);
      assert.deepEqual(options.filter((option) => !reference.includes(option)), [], 'add each option to docs/cli.md');
    }
  });
});

describe('README', () => {
  it('states why spdx3tohtml exists, before the first section', () => {
    const introduction = read('README.md').split(/^## /m)[0] ?? '';
    assert.match(introduction, /including people who are not engineers, share one view/, 'keep the motivation in the introduction of README.md');
  });
});

describe('verify skill', () => {
  it('names only paths of the repository that exist', () => {
    const missing = VERIFY_DOCS.flatMap((doc) =>
      matches(read(doc), /`((?:src|test|scripts|docs|fixtures|examples|schema)\/[\w./-]+)`/g)
        .filter((path) => !existsSync(repoPath(path)))
        .map((path) => `${doc} names ${path}`));
    assert.deepEqual(missing, [], 'name the file that holds the behavior now, or delete the sentence');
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
