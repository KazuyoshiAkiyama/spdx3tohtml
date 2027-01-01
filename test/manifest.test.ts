import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { matchesGlob, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { smokeSteps } from '../scripts/ci-smoke.mjs';
import { categoriesOf, isHeavy, literalReads, localImports, MANIFEST_TEST, overlaps, readManifest, READS_BUILD, select, testFileArgs, testFiles, testSources, WALKS } from '../scripts/tests.mjs';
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

  it('selects the tests of a category, every test for the category all, a changed test itself, the readers of a file, the tests of docs for a gone file, and always the manifest test', () => {
    const light = Object.keys(manifest.tests).filter((test) => !isHeavy(test)).sort();
    const docs = light.filter((test) => manifest.tests[test]?.categories.includes('docs'));
    const exists = () => true;
    assert.deepEqual(select(manifest, ['docs/command/cli.md'], false, exists).tests, [...new Set([...docs, MANIFEST_TEST])].sort());
    assert.deepEqual(select(manifest, ['package.json'], false, exists).tests, light);
    assert.deepEqual(select(manifest, ['package.json'], true, exists).tests, Object.keys(manifest.tests).sort());
    assert.deepEqual(select(manifest, ['test/tsv.test.ts'], false, exists), {
      reasons: [{ file: 'test/tsv.test.ts', category: 'reads', test: 'test/bundle.test.ts' }, { file: 'test/tsv.test.ts', category: 'itself', test: 'test/tsv.test.ts' }, { file: 'any change', category: 'drift', test: MANIFEST_TEST }],
      unmapped: [],
      tests: ['test/bundle.test.ts', MANIFEST_TEST, 'test/tsv.test.ts'],
    });
    assert.ok(select(manifest, ['src/convert/input.ts'], false, exists).tests.includes('test/view.test.ts'), 'view.test.ts reads every file of src');
    assert.ok(select(manifest, ['src/cli/args.ts'], false, exists).tests.includes('test/examples.test.ts'), 'examples.test.ts runs the command');
    assert.deepEqual(select(manifest, ['scripts/gone.mjs'], false, () => false).reasons.filter(({ category }) => category === 'gone').map(({ test }) => test).sort(), Object.keys(manifest.tests).filter((test) => manifest.tests[test]?.categories.includes('docs')).sort());
    assert.deepEqual(select(manifest, ['notes.txt'], false, exists).unmapped, ['notes.txt']);
    assert.deepEqual(select(manifest, ['notes.txt'], false, () => false).unmapped, []);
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
