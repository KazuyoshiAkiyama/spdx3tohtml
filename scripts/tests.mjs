import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, matchesGlob, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const MANIFEST_TEST = 'test/manifest.test.ts';

export function readManifest() {
  return JSON.parse(readFileSync(join(ROOT, 'test', 'manifest.json'), 'utf8'));
}

export const isHeavy = (test) => test.endsWith('.heavy.test.ts');

export function testFiles() {
  return readdirSync(join(ROOT, 'test')).filter((name) => name.endsWith('.test.ts')).map((name) => `test/${name}`).sort();
}

export function categoriesOf(manifest, file) {
  return manifest.tests[file]?.categories ?? manifest.sources.find((rule) => matchesGlob(file, rule.match))?.categories;
}

export const overlaps = (a, b) => a.includes('all') || b.includes('all') || a.some((category) => b.includes(category));

// A deleted or renamed file selects the tests of docs, because they check that each path the documents name exists.
export function select(manifest, files, heavy, exists = (file) => existsSync(join(ROOT, file))) {
  const reasons = [];
  const unmapped = [];
  for (const file of files) {
    const categories = categoriesOf(manifest, file);
    const gone = !exists(file);
    if (!categories && !gone) unmapped.push(file);
    for (const [test, entry] of Object.entries(manifest.tests)) {
      const why = test === file ? ['itself'] : [
        ...(manifest.tests[file] ? [] : (categories ?? []).filter((category) => overlaps([category], entry.categories))),
        ...(entry.reads?.some((glob) => matchesGlob(file, glob)) ? ['reads'] : []),
        ...(gone && entry.categories.includes('docs') ? ['gone'] : []),
      ];
      for (const category of why) reasons.push({ file, category, test });
    }
  }
  if (files.length > 0) reasons.push({ file: 'any change', category: 'drift', test: MANIFEST_TEST });
  const tests = [...new Set(reasons.map((reason) => reason.test))].filter((test) => heavy || !isHeavy(test)).sort();
  return { reasons, unmapped, tests };
}

export function smokeSelected(manifest, categories) {
  return Object.keys(manifest.smoke).filter((step) => overlaps(manifest.smoke[step], categories));
}

const IMPORT = /(?:import|export)[^'"`;]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g;

// A type-only import is left out, because Node erases it.
export function localImports(file, seen = new Set()) {
  for (const match of readFileSync(join(ROOT, file), 'utf8').matchAll(IMPORT)) {
    const spec = match[1] ?? match[2] ?? match[3] ?? '';
    if (!spec.startsWith('.') || /^(?:import|export)\s+type\s/.test(match[0])) continue;
    const target = relative(ROOT, resolve(ROOT, dirname(file), spec)).replaceAll('\\', '/');
    if (seen.has(target) || !existsSync(join(ROOT, target))) continue;
    seen.add(target);
    if (/\.(?:[cm]?[jt]s|vue)$/.test(target)) localImports(target, seen);
  }
  return seen;
}

// What a test reads of the build, found in its source, and the files that the build makes it from.
export const READS_BUILD = {
  // The command writes a page that embeds dist/app.js and dist/app.css.
  command: { pattern: /cli\.js/, from: ['src/cli/main.ts', 'src/app/main.ts'] },
  dist: { pattern: /['"`]dist['"`/]/, from: ['src/app/main.ts'] },
  notices: { pattern: /noticesJson\(/, from: ['src/app/main.ts'] },
  defaults: { pattern: /default-columns\.yaml|defaultConfigText\(/, from: ['docs/config-reference.yaml'] },
  browser: { pattern: /from ['"]playwright['"]/, from: ['src/app/main.ts'] },
};

export const WALKS = /\b(?:readdirSync|readdir|opendirSync|opendir|globSync|glob)\(/;

const LITERAL = /\brepoPath\(((?:\s*'[^'\n]*'\s*,?)+)\)|'([^'\n]+)'/g;

const SELF = relative(ROOT, fileURLToPath(import.meta.url)).replaceAll('\\', '/');

// The test and the helpers that it imports from test/ and scripts/, whose source tells what the test reads. Left out are this file, whose patterns name paths that it does not read, and a helper of the category all, such as test/fixture.ts: it defines accessors, and the calls in the test show which it uses.
export const testSources = (manifest, test) => [test, ...[...localImports(test)].filter((file) => /^(?:test|scripts)\/.*\.[cm]?[jt]s$/.test(file) && file !== SELF && !categoriesOf(manifest, file)?.includes('all'))];

// The files that a test names by a literal path: repoPath('a', 'b'), a path from the root with a folder in it, a path under fixtures/, or a path relative to the file.
export function literalReads(manifest, test) {
  const found = new Set();
  for (const file of testSources(manifest, test)) {
    for (const match of readFileSync(join(ROOT, file), 'utf8').replace(/^import .*$/gm, '').matchAll(LITERAL)) {
      const text = match[2];
      const candidates = text === undefined
        ? [match[1].match(/'[^']*'/g).map((part) => part.slice(1, -1)).join('/')]
        : [`fixtures/${text}`, ...(text.includes('/') ? [text] : []), ...(text.startsWith('.') ? [relative(ROOT, resolve(ROOT, dirname(file), text))] : [])];
      for (const candidate of candidates) {
        const path = relative(ROOT, resolve(ROOT, candidate)).replaceAll('\\', '/');
        if (path.startsWith('..') || /^(?:dist|fixtures\/external|node_modules)\//.test(path) || !existsSync(join(ROOT, path)) || !statSync(join(ROOT, path)).isFile()) continue;
        found.add(path);
      }
    }
  }
  return found;
}

function git(...args) {
  const result = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`);
  return result.stdout.split('\n').filter(Boolean);
}

function changedFiles(base) {
  const from = base ?? ['main', 'origin/main'].map((ref) => spawnSync('git', ['merge-base', 'HEAD', ref], { cwd: ROOT, encoding: 'utf8' }).stdout.trim()).find(Boolean);
  if (!from) throw new Error('found no merge base with main or origin/main. Name the base: npm run test:changed -- <base>');
  return [...new Set([...git('diff', '--name-only', '--no-renames', from), ...git('ls-files', '--others', '--exclude-standard')])].sort();
}

function runTests(files, extra) {
  return spawnSync(process.execPath, ['--import', './test/register-vue.mjs', '--test', ...extra, ...files], { cwd: ROOT, stdio: 'inherit' }).status ?? 1;
}

function runChanged(args) {
  const flags = args.filter((arg) => arg.startsWith('--'));
  const heavy = flags.includes('--heavy');
  const manifest = readManifest();
  const files = changedFiles(args.find((arg) => !arg.startsWith('--')));
  const { reasons, unmapped, tests } = select(manifest, files, heavy);
  for (const { file, category, test } of reasons) console.log(`${file} → ${category} → ${test}${isHeavy(test) && !heavy ? ' (heavy: add --heavy to run it)' : ''}`);
  if (flags.includes('--smoke')) {
    for (const step of smokeSelected(manifest, files.flatMap((file) => categoriesOf(manifest, file) ?? []))) console.log(`smoke: ${step}`);
  }
  if (unmapped.length > 0) {
    console.error(`No entry of "tests" and no rule of "sources" in test/manifest.json matches these files, so they select no test. Add one:\n${unmapped.map((file) => `  ${file}`).join('\n')}`);
    return 1;
  }
  console.log(`${files.length} changed files select ${tests.length} test files.`);
  if (flags.includes('--list') || tests.length === 0) return 0;
  const build = spawnSync('npm', ['run', 'pretest'], { cwd: ROOT, stdio: 'inherit' });
  if (build.status !== 0) return build.status ?? 1;
  return runTests(tests, []);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, ...args] = process.argv.slice(2);
  process.exit(mode === 'changed' ? runChanged(args) : runTests(testFiles().filter((test) => !isHeavy(test)), process.argv.slice(2)));
}
