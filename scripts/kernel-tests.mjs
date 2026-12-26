// Runs the light tests that reach a module of test/support/replaced.ts, also through the command or the API, with the module that replaces it. test/support/not-yet.ts says how many cases of a file fail.
// usage: node scripts/kernel-tests.mjs [test files], after npm run build
import { cpSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { run } from 'node:test';
import { fileURLToPath } from 'node:url';
import { WAITING_FILES } from '../test/support/not-yet.ts';
import { REPLACED } from '../test/support/replaced.ts';
import { COMMAND, esbuild } from './bundle.ts';
import { CONCURRENCY, isHeavy, localImports, NODE_ARGS, readManifest, testFiles, testSources } from './tests.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const fromRoot = (path) => relative(root, resolve(root, path)).replaceAll('\\', '/');
const BUILT = { cli: 'src/cli/main.ts', index: 'src/index.ts' };

const replace = {
  name: 'replace',
  setup: ({ onResolve }) => onResolve({ filter: /\.ts$/ }, ({ path, resolveDir }) => {
    const by = REPLACED[fromRoot(resolve(resolveDir, path))];
    return by && { path: resolve(root, by) };
  }),
};
cpSync(resolve(root, 'dist'), resolve(root, 'dist-kernel'), { recursive: true });
await esbuild.build({ ...COMMAND, absWorkingDir: root, entryPoints: BUILT, outdir: 'dist-kernel', plugins: [replace] });
await esbuild.stop();

const manifest = readManifest();
function reached(test) {
  const source = testSources(manifest, test).map((file) => readFileSync(resolve(root, file), 'utf8')).join('\n');
  const built = Object.keys(BUILT).filter((name) => new RegExp(`dist\\W+${name}\\.js`).test(source));
  return built.reduce((found, name) => localImports(BUILT[name], found), new Set(localImports(test)));
}
const named = process.argv.slice(2).map(fromRoot);
const files = (named.length > 0 ? named : testFiles().filter((test) => !isHeavy(test))).filter((test) => Object.keys(REPLACED).some((path) => reached(test).has(path)));

const failed = new Map();
let passed = 0;
process.env.PAGE = 'kernel';
for await (const { type, data } of run({ files: files.map((file) => resolve(root, file)), concurrency: CONCURRENCY, execArgv: NODE_ARGS })) {
  if (data.details?.type === 'suite') continue;
  if (type === 'test:pass') passed += 1;
  if (type === 'test:fail') failed.set(fromRoot(data.file), [...failed.get(fromRoot(data.file)) ?? [], data.name]);
}
// The cases of some test files are written in a file that they import.
const asked = new Set(files.flatMap((test) => [test, ...localImports(test)]));
const waiting = Object.keys(WAITING_FILES).filter((file) => asked.has(file) || named.length === 0);
const problems = [...new Set([...waiting, ...failed.keys()])].flatMap((file) => {
  const names = failed.get(file) ?? [], expected = WAITING_FILES[file]?.fails ?? 0;
  return names.length === expected ? [] : [`${file}: ${names.length} cases fail, and test/support/not-yet.ts says ${expected}${names.map((name) => `\n    ${name}`).join('')}`];
});
console.log([...problems, `${files.length} test files on the kernel: ${passed} cases pass, ${[...failed.values()].flat().length} fail, ${problems.length} problems`].join('\n'));
process.exitCode = problems.length > 0 || passed === 0 ? 1 : 0;
