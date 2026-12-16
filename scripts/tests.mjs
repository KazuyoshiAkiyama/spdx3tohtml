// Runs the light tier of the tests, or the tests that the changed files select through test/manifest.json.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, matchesGlob, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));

export function readManifest() {
  return JSON.parse(readFileSync(join(ROOT, 'test', 'manifest.json'), 'utf8'));
}

export const isHeavy = (test) => test.endsWith('.heavy.test.ts');

export function testFiles() {
  return readdirSync(join(ROOT, 'test')).filter((name) => name.endsWith('.test.ts')).map((name) => `test/${name}`).sort();
}

// The first rule that matches decides.
export function sourceCategories(manifest, file) {
  return manifest.sources.find((rule) => matchesGlob(file, rule.match))?.categories;
}

// A changed test file selects itself. Any other file selects the tests that share a category with it, or every test for the category all.
export function select(manifest, files, heavy) {
  const reasons = [];
  const unmapped = [];
  for (const file of files) {
    if (manifest.tests[file]) {
      reasons.push({ file, category: 'itself', test: file });
      continue;
    }
    const categories = sourceCategories(manifest, file);
    if (!categories) unmapped.push(file);
    for (const category of categories ?? []) {
      for (const [test, entry] of Object.entries(manifest.tests)) {
        if (category === 'all' || entry.categories.includes(category)) reasons.push({ file, category, test });
      }
    }
  }
  const tests = [...new Set(reasons.map((reason) => reason.test))].filter((test) => heavy || !isHeavy(test)).sort();
  return { reasons, unmapped, tests };
}

// The CI smoke steps that share a category with the given ones. A step of the category all always runs, and the category all selects every step.
export function smokeSelected(manifest, categories) {
  return Object.keys(manifest.smoke).filter((step) => categories.includes('all') || manifest.smoke[step].some((category) => category === 'all' || categories.includes(category)));
}

const IMPORT = /(?:import|export)[^'"`;]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g;

// The local files that a file reaches through its imports. A type-only import is left out, because Node erases it.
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

// A test that reads the build: a path into dist, the built command, the notices that fixture.ts reads from dist, or a browser.
export const READS_BUILD = /['"`]dist['"`/]|cli\.js|noticesJson\(|from ['"]playwright['"]/;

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
  const { status } = spawnSync(process.execPath, ['--import', './test/register-vue.mjs', '--test', ...extra, ...files], { cwd: ROOT, stdio: 'inherit' });
  process.exit(status ?? 1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, ...args] = process.argv.slice(2);
  if (mode !== 'changed') runTests(testFiles().filter((test) => !isHeavy(test)), process.argv.slice(2));
  const flags = args.filter((arg) => arg.startsWith('--'));
  const heavy = flags.includes('--heavy');
  const manifest = readManifest();
  const files = changedFiles(args.find((arg) => !arg.startsWith('--')));
  const { reasons, unmapped, tests } = select(manifest, files, heavy);
  for (const { file, category, test } of reasons) console.log(`${file} → ${category} → ${test}${isHeavy(test) && !heavy ? ' (heavy: add --heavy to run it)' : ''}`);
  if (flags.includes('--smoke')) {
    const categories = files.flatMap((file) => manifest.tests[file]?.categories ?? sourceCategories(manifest, file) ?? []);
    for (const step of smokeSelected(manifest, categories)) console.log(`smoke: ${step}`);
  }
  if (unmapped.length > 0) {
    console.error(`No rule of "sources" in test/manifest.json matches these files, so they select no test. Add a rule:\n${unmapped.map((file) => `  ${file}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`${files.length} changed files select ${tests.length} test files.`);
  if (flags.includes('--list') || tests.length === 0) process.exit(0);
  const build = spawnSync('npm', ['run', 'pretest'], { cwd: ROOT, stdio: 'inherit' });
  if (build.status !== 0) process.exit(build.status ?? 1);
  runTests(tests, []);
}
