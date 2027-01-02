import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { matchesGlob, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { smokeSteps } from '../scripts/ci-smoke.mjs';
import { categoriesOf, literalReads, localImports, MANIFEST_TEST, overlaps, readManifest, READS_BUILD, select, testFileArgs, testFiles, testSources, WALKS } from '../scripts/tests.mjs';
import { repoPath } from './fixture.ts';

const manifest = readManifest();
// path.matchesGlob compiles its pattern on each call, and one run asks for the same file from every test that imports it.
const known = new Map<string, string[] | undefined>();
function categoriesIn(file: string): string[] | undefined {
  if (!known.has(file)) known.set(file, categoriesOf(manifest, file));
  return known.get(file);
}
const shares = (file: string, categories: string[]) => overlaps(categoriesIn(file) ?? [], categories);
const lines = (list: string[]) => list.map((line) => `\n  ${line}`).join('');
const readers = Object.entries(manifest.tests).filter(([test]) => test !== MANIFEST_TEST);

describe('test/manifest.json', () => {
  it('lists every test file once, and no file that is gone', () => {
    const files = testFiles();
    const listed = Object.keys(manifest.tests);
    assert.deepEqual(files.filter((file) => !listed.includes(file)), [], 'add these test files to "tests"');
    assert.deepEqual(listed.filter((file) => !files.includes(file)), [], 'remove these entries of "tests", whose files are gone');
  });

  it('maps every file that git tracks to a category', (t) => {
    const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: repoPath(), encoding: 'utf8' });
    if (top.status !== 0 || resolve(top.stdout.trim()) !== resolve(repoPath())) return t.skip(`${repoPath()} is not the root of a git work tree, so git cannot list the files that it tracks`);
    const tracked = spawnSync('git', ['ls-files'], { cwd: repoPath(), encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
    assert.ok(tracked.includes('package.json'), 'git ls-files listed no files');
    const unmapped = tracked.filter((file) => categoriesOf(manifest, file) === undefined);
    assert.deepEqual(select(manifest, ['notes.txt'], false, () => true).unmapped, ['notes.txt'], 'a rule that matches every file hides the missing ones');
    assert.deepEqual(unmapped, [], `no rule of "sources" matches these files, so a change to one selects no test. Add a rule:${lines(unmapped)}`);
  });

  it('defines each category it uses, and uses each one it defines in a test', () => {
    const defined = Object.keys(manifest.categories);
    const inTests = Object.values(manifest.tests).flatMap((entry) => entry.categories);
    const used = [...manifest.sources.flatMap((rule) => rule.categories), ...inTests, ...Object.values(manifest.smoke).flat()];
    assert.deepEqual([...new Set(used.filter((category) => !defined.includes(category)))], [], 'define these categories in "categories"');
    assert.deepEqual(defined.filter((category) => category !== 'all' && !inTests.includes(category)), [], 'no test has these categories: give one to a test, or remove it');
  });

  it('gives each test a category', () => {
    assert.deepEqual(Object.entries(manifest.tests).filter(([, entry]) => entry.categories.length === 0).map(([file]) => file), [], 'give each of these tests one or more categories');
  });

  it('gives each test a category of each local file that it imports, so a change to the file selects the test', () => {
    const missing = Object.entries(manifest.tests).flatMap(([test, entry]) => [...localImports(test)]
      .filter((file) => !shares(file, entry.categories))
      .map((file) => `${test} (${entry.categories.join(', ')}) imports ${file} (${(categoriesOf(manifest, file) ?? ['no rule']).join(', ')})`));
    assert.deepEqual(missing, [], `give each test a category of the file, or the file a category of the test:${lines(missing)}`);
  });

  it('gives each test a category of each file that it reads, so a change to the file selects the test', () => {
    const missing = readers.flatMap(([test, entry]) => {
      const text = testSources(manifest, test).map((file) => readFileSync(repoPath(file), 'utf8')).join('\n');
      const built = Object.entries(READS_BUILD).flatMap(([name, { pattern, from }]) => (pattern.test(text) ? from.map((file) => ({ file, how: `reads the build (${name}) made from` })) : []));
      return [...[...literalReads(manifest, test)].map((file) => ({ file, how: 'reads' })), ...built]
        .filter(({ file }) => !shares(file, entry.categories) && !entry.reads?.some((glob) => matchesGlob(file, glob)))
        .map(({ file, how }) => `${test} (${entry.categories.join(', ')}) ${how} ${file} (${(categoriesOf(manifest, file) ?? ['no rule']).join(', ')})`);
    });
    assert.deepEqual(missing, [], `give each test a category of the file, or a glob of "reads" that matches it:${lines(missing)}`);
  });

  it('gives each bundled file the category of its bundle', () => {
    const bundles = [
      { entry: 'src/app/main.ts', builder: 'vite.config.ts', category: 'page' },
      { entry: 'src/cli/main.ts', builder: 'scripts/build.mjs', category: 'cli' },
    ];
    for (const { entry, builder, category } of bundles) {
      assert.ok(readFileSync(repoPath(builder), 'utf8').includes(entry), `${builder} no longer builds ${entry}`);
      const outside = [entry, ...localImports(entry)].filter((file) => !shares(file, [category]));
      assert.deepEqual(outside, [], `the bundle of ${entry} holds these files, so give each the category ${category}:${lines(outside)}`);
    }
  });

  it('gives "reads" to each test that lists a folder, so a change in the folder selects the test', () => {
    const walkers = readers
      .filter(([test, entry]) => entry.reads === undefined && testSources(manifest, test).some((file) => WALKS.test(readFileSync(repoPath(file), 'utf8'))))
      .map(([test]) => test);
    assert.deepEqual(walkers, [], `these tests list a folder, so give each "reads": the globs of the files that it can see, or [] for a temporary folder:${lines(walkers)}`);
  });

  it('selects every test that reads src for a file of src', () => {
    assert.ok(select(manifest, ['src/convert/input.ts'], false, () => true).tests.includes('test/view.test.ts'), 'view.test.ts reads every file of src');
  });

  it('tells a named test file from a flag and a pattern, and refuses a missing one', () => {
    assert.deepEqual(testFileArgs([]), { files: [], missing: [] });
    assert.deepEqual(testFileArgs(['--test-only', '--test-name-pattern=x.test.ts']), { files: [], missing: [] });
    assert.deepEqual(testFileArgs(['--test-only', 'test/manifest.test.ts']), { files: ['test/manifest.test.ts'], missing: [] });
    assert.deepEqual(testFileArgs(['test/manifest.test.ts', 'test/conect.test.ts']), { files: ['test/manifest.test.ts', 'test/conect.test.ts'], missing: ['test/conect.test.ts'] });
    assert.deepEqual(testFileArgs(['test/*.test.ts']).missing, ['test/*.test.ts']);
    const refused = spawnSync(process.execPath, [repoPath('scripts', 'tests.mjs'), 'test/conect.test.ts'], { encoding: 'utf8' });
    assert.equal(refused.status, 2);
    assert.equal(refused.stderr, 'No such test file: test/conect.test.ts\n');
  });

  it('gives each step of the CI browser smoke its categories', () => {
    const steps = smokeSteps(readFileSync(repoPath('.github', 'workflows', 'ci.yml'), 'utf8')).map((step) => step.name);
    const listed = Object.keys(manifest.smoke);
    assert.deepEqual(steps.filter((step) => !listed.includes(step)), [], 'add these steps of the job browser-smoke to "smoke"');
    assert.deepEqual(listed.filter((step) => !steps.includes(step)), [], 'remove these entries of "smoke", whose steps are gone');
  });
});

describe('the selection of tests for changed files', () => {
  const small: typeof manifest = {
    categories: {},
    sources: [{ match: 'package.json', categories: ['all'] }, { match: 'src/table.ts', categories: ['table'] }, { match: 'src/**', categories: ['page'] }],
    tests: {
      'test/table.test.ts': { categories: ['table'] },
      'test/table.heavy.test.ts': { categories: ['table'] },
      'test/page.test.ts': { categories: ['page'] },
      'test/docs.test.ts': { categories: ['docs'] },
      'test/reader.test.ts': { categories: ['config'], reads: ['src/*.ts', 'test/page*'] },
      [MANIFEST_TEST]: { categories: ['release'] },
    },
    smoke: {},
  };
  const selected = (file: string, { heavy = false, gone = false } = {}) => select(small, [file], heavy, () => !gone).tests;
  const LIGHT = ['test/docs.test.ts', MANIFEST_TEST, 'test/page.test.ts', 'test/reader.test.ts', 'test/table.test.ts'];

  it('takes the tests of the category of the first rule that matches, the readers of the file, and the manifest test', () => {
    assert.deepEqual(selected('src/table.ts'), [MANIFEST_TEST, 'test/reader.test.ts', 'test/table.test.ts']);
    assert.deepEqual(selected('src/app/page.ts'), [MANIFEST_TEST, 'test/page.test.ts']);
  });

  it('takes the heavy tests only when asked', () => {
    assert.deepEqual(selected('src/table.ts', { heavy: true }), [MANIFEST_TEST, 'test/reader.test.ts', 'test/table.heavy.test.ts', 'test/table.test.ts']);
  });

  it('takes every test for a file of the category all', () => {
    assert.deepEqual(selected('package.json'), LIGHT);
    assert.deepEqual(selected('package.json', { heavy: true }), Object.keys(small.tests).sort());
  });

  it('takes a changed test itself and its readers, not the other tests of its category', () => {
    assert.deepEqual(selected('test/table.test.ts', { heavy: true }), [MANIFEST_TEST, 'test/table.test.ts']);
    assert.deepEqual(selected('test/page.test.ts'), [MANIFEST_TEST, 'test/page.test.ts', 'test/reader.test.ts']);
  });

  it('adds the tests of docs for a file that is gone, and reports only an unmapped file that is there', () => {
    assert.deepEqual(selected('src/app/page.ts', { gone: true }), ['test/docs.test.ts', MANIFEST_TEST, 'test/page.test.ts']);
    assert.deepEqual(select(small, ['notes.txt'], false, () => true).unmapped, ['notes.txt']);
    assert.deepEqual(select(small, ['notes.txt'], false, () => false).unmapped, []);
  });

  it('gives the reason for each test that it takes', () => {
    assert.deepEqual(select(small, ['test/page.test.ts'], false, () => true).reasons, [
      { file: 'test/page.test.ts', category: 'itself', test: 'test/page.test.ts' },
      { file: 'test/page.test.ts', category: 'reads', test: 'test/reader.test.ts' },
      { file: 'any change', category: 'drift', test: MANIFEST_TEST },
    ]);
  });

  it('takes nothing when no file changed', () => {
    assert.deepEqual(select(small, [], false).tests, []);
  });
});
