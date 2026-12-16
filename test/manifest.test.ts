import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { smokeSteps } from '../scripts/ci-smoke.mjs';
import { isHeavy, localImports, readManifest, READS_BUILD, select, sourceCategories, testFiles } from '../scripts/tests.mjs';
import { repoPath } from './fixture.ts';

const manifest = readManifest();
const categoriesOf = (file: string) => manifest.tests[file]?.categories ?? sourceCategories(manifest, file);
const shares = (file: string, categories: string[]) => (categoriesOf(file) ?? []).some((category) => category === 'all' || categories.includes(category));
const lines = (list: string[]) => list.map((line) => `\n  ${line}`).join('');

describe('test/manifest.json', () => {
  it('lists every test file once, and no file that is gone', () => {
    const files = testFiles();
    const listed = Object.keys(manifest.tests);
    assert.deepEqual(files.filter((file) => !listed.includes(file)), [], 'add these test files to "tests"');
    assert.deepEqual(listed.filter((file) => !files.includes(file)), [], 'remove these entries of "tests", whose files are gone');
  });

  it('maps every file that git tracks to a category', () => {
    const tracked = spawnSync('git', ['ls-files'], { cwd: repoPath(), encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
    assert.ok(tracked.includes('package.json'), 'git ls-files listed no files');
    const unmapped = tracked.filter((file) => categoriesOf(file) === undefined);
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
      .map((file) => `${test} (${entry.categories.join(', ')}) imports ${file} (${(categoriesOf(file) ?? ['no rule']).join(', ')})`));
    assert.deepEqual(missing, [], `give each test a category of the file, or the file a category of the test:${lines(missing)}`);
  });

  it('gives a test that reads the build the category page or cli, and each bundled file the category of its bundle', () => {
    const readers = Object.entries(manifest.tests)
      .filter(([test, entry]) => READS_BUILD.test(readFileSync(repoPath(test), 'utf8')) && !entry.categories.some((category) => category === 'page' || category === 'cli'))
      .map(([test]) => test);
    assert.deepEqual(readers, [], 'these tests read the build, so give each the category page or cli');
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

  it('selects the tests of a category, every test for the category all, and a changed test itself, and names an unmapped file', () => {
    const light = Object.keys(manifest.tests).filter((test) => !isHeavy(test)).sort();
    assert.deepEqual(select(manifest, ['docs/cli.md'], false).tests, light.filter((test) => manifest.tests[test]?.categories.includes('docs')));
    assert.deepEqual(select(manifest, ['package.json'], false).tests, light);
    assert.deepEqual(select(manifest, ['package.json'], true).tests, Object.keys(manifest.tests).sort());
    assert.deepEqual(select(manifest, ['test/tsv.test.ts'], false), { reasons: [{ file: 'test/tsv.test.ts', category: 'itself', test: 'test/tsv.test.ts' }], unmapped: [], tests: ['test/tsv.test.ts'] });
    assert.deepEqual(select(manifest, ['notes.txt'], false).unmapped, ['notes.txt']);
  });

  it('gives each step of the CI browser smoke its categories', () => {
    const steps = smokeSteps(readFileSync(repoPath('.github', 'workflows', 'ci.yml'), 'utf8')).map((step) => step.name);
    const listed = Object.keys(manifest.smoke);
    assert.deepEqual(steps.filter((step) => !listed.includes(step)), [], 'add these steps of the job browser-smoke to "smoke"');
    assert.deepEqual(listed.filter((step) => !steps.includes(step)), [], 'remove these entries of "smoke", whose steps are gone');
  });
});
