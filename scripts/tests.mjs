import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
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

// The local imports of each file that a run has read: every test reaches most of src, so one run asks for the same file again and again.
const imported = new Map();

// A type-only import is left out, because Node erases it.
function importsOf(file) {
  const known = imported.get(file);
  if (known) return known;
  const targets = [];
  for (const match of readFileSync(join(ROOT, file), 'utf8').matchAll(IMPORT)) {
    const spec = match[1] ?? match[2] ?? match[3] ?? '';
    if (!spec.startsWith('.') || /^(?:import|export)\s+type\s/.test(match[0])) continue;
    const target = relative(ROOT, resolve(ROOT, dirname(file), spec)).replaceAll('\\', '/');
    if (existsSync(join(ROOT, target))) targets.push(target);
  }
  imported.set(file, targets);
  return targets;
}

export function localImports(file, seen = new Set()) {
  for (const target of importsOf(file)) {
    if (seen.has(target)) continue;
    seen.add(target);
    if (/\.(?:[cm]?[jt]s|vue)$/.test(target)) localImports(target, seen);
  }
  return seen;
}

export const READS_BUILD = {
  command: { pattern: /cli\.js/, from: ['src/cli/main.ts', 'src/app/main.ts'] },
  dist: { pattern: /['"`]dist['"`/]/, from: ['src/app/main.ts'] },
  notices: { pattern: /noticesJson\(/, from: ['src/app/main.ts'] },
  defaults: { pattern: /default-columns\.yaml|defaultConfigText\(/, from: ['docs/config-reference.yaml'] },
  browser: { pattern: /from ['"]playwright['"]/, from: ['src/app/main.ts'] },
};

export const WALKS = /\b(?:readdirSync|readdir|opendirSync|opendir|globSync|glob)\(/;

const LITERAL = /\brepoPath\(((?:\s*'[^'\n]*'\s*,?)+)\)|'([^'\n]+)'/g;

const SELF = relative(ROOT, fileURLToPath(import.meta.url)).replaceAll('\\', '/');

export const testSources = (manifest, test) => [test, ...[...localImports(test)].filter((file) => /^(?:test|scripts)\/.*\.[cm]?[jt]s$/.test(file) && file !== SELF && !categoriesOf(manifest, file)?.includes('all'))];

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

// The arguments of the default mode that name test files, and those of them that do not exist.
// A bare value that ends in .test.ts names a file, so a test name pattern takes the = form, --test-name-pattern=x.
export function testFileArgs(args) {
  const files = args.filter((arg) => !arg.startsWith('-') && arg.endsWith('.test.ts'));
  return { files, missing: files.filter((file) => !existsSync(resolve(ROOT, file))) };
}

// node --test runs one process per core but one, each with a V8 heap of about 4 GiB. These limits hold the processes and their heaps.
// The heap limit does not bound the diff of node:assert, which test/assert-dom.mjs keeps small.
const MAX_PROCESSES = 4;
const HEAP_MB = 2048;

// args go to node after the limits, and node takes the last of a repeated flag, so a --test-concurrency in args overrides the limit.
function runTests(files, args) {
  const concurrency = Math.max(1, Math.min(MAX_PROCESSES, availableParallelism() - 1));
  return spawnSync(process.execPath, [`--max-old-space-size=${HEAP_MB}`, '--import', './test/register-vue.mjs', '--test', `--test-concurrency=${concurrency}`, ...args, ...files], { cwd: ROOT, stdio: 'inherit' }).status ?? 1;
}

function runChanged(args) {
  const flags = args.filter((arg) => arg.startsWith('--'));
  const heavy = flags.includes('--heavy');
  const manifest = readManifest();
  const files = changedFiles(args.find((arg) => !arg.startsWith('--')));
  const { reasons, unmapped, tests } = select(manifest, files, heavy);
  for (const { file, category, test } of reasons) console.log(`${file} → ${category} → ${test}${isHeavy(test) && !heavy ? ' (heavy: add --heavy to run it)' : ''}`);
  const categories = [...new Set(files.flatMap((file) => categoriesOf(manifest, file) ?? []))];
  const buildsOnly = (step) => manifest.smoke[step].includes('all');
  const smoke = smokeSelected(manifest, categories).filter((step) => !buildsOnly(step));
  for (const step of smoke) console.log(`smoke: ${step}`);
  if (smoke.length > 0) console.log(`These files also select ${smoke.length} steps of the CI job browser-smoke, which no test above runs: node scripts/ci-smoke.mjs --only ${categories.join(' ')}`);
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
  const args = process.argv.slice(2);
  const [mode, ...rest] = args;
  if (mode === 'changed') process.exit(runChanged(rest));
  if (mode === 'heavy') process.exit(runTests(testFiles().filter(isHeavy), rest));
  if (mode === 'all') process.exit(runTests(testFiles(), rest));
  const { files, missing } = testFileArgs(args);
  if (missing.length > 0) {
    console.error(`No such test file: ${missing.join(', ')}`);
    process.exit(2);
  }
  // Named test files replace the light tests; node gets them in args, in their order.
  process.exit(runTests(files.length > 0 ? [] : testFiles().filter((test) => !isHeavy(test)), args));
}
