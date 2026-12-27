// Runs the light tests that reach a module of test/support/replaced.ts, also through the command or the API, with the module that replaces it. test/support/not-yet.txt names the cases that fail until a later step.
// usage: node scripts/kernel-tests.mjs [test files], after npm run build. --write writes the list again, and takes no test files.
import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { run } from 'node:test';
import { fileURLToPath } from 'node:url';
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
execFileSync(process.execPath, [resolve(root, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'warn'], { cwd: root, stdio: 'inherit', env: { ...process.env, PAGE: 'kernel' } });
await esbuild.build({ ...COMMAND, absWorkingDir: root, entryPoints: BUILT, outdir: 'dist-kernel', plugins: [replace] });
await esbuild.stop();

const manifest = readManifest();
function reached(test) {
  const source = testSources(manifest, test).map((file) => readFileSync(resolve(root, file), 'utf8')).join('\n');
  const built = Object.keys(BUILT).filter((name) => new RegExp(`dist\\W+${name}\\.js`).test(source));
  return built.reduce((found, name) => localImports(BUILT[name], found), new Set(localImports(test)));
}
const isWriting = process.argv[2] === '--write', named = isWriting ? [] : process.argv.slice(2).map(fromRoot);
const files = (named.length > 0 ? named : testFiles().filter((test) => !isHeavy(test))).filter((test) => Object.keys(REPLACED).some((path) => reached(test).has(path)));

const list = resolve(root, 'test/support/not-yet.txt'), failed = [];
let passed = 0;
process.env.PAGE = 'kernel';
for await (const { type, data } of run({ files: files.map((file) => resolve(root, file)), concurrency: CONCURRENCY, execArgv: NODE_ARGS })) {
  if (data.details?.type === 'suite') continue;
  if (type === 'test:pass') passed += 1;
  // A case with a todo fails on today's page too.
  if (type === 'test:fail' && data.todo === undefined) failed.push(`${fromRoot(data.file)}: ${resolve(root, data.name) === data.file ? 'stops before its cases' : data.name}`);
}
failed.sort();
if (isWriting) writeFileSync(list, `${failed.join('\n')}\n`);
// The cases of some test files are written in a file that they import.
const asked = new Set(files.flatMap((test) => [test, ...localImports(test)]));
const waiting = readFileSync(list, 'utf8').split('\n').filter((line) => line !== '' && (named.length === 0 || asked.has(line.split(': ', 1)[0])));
// Cases can have the same name, so each takes one of the others away.
function without(cases, others) {
  const left = [...others];
  return cases.filter((name) => {
    const at = left.indexOf(name);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
}
const problems = [...without(failed, waiting).map((name) => `fails now: ${name}`), ...without(waiting, failed).map((name) => `passes now, or is gone: ${name}`)];
console.log([...problems, `${files.length} test files on the kernel: ${passed} cases pass, ${failed.length} fail, ${problems.length} problems`].join('\n'));
// GitHub shows the log of a run only to a user who is signed in, and an annotation to everybody.
if (process.env.GITHUB_ACTIONS) for (const problem of problems) console.log(`::error::${problem}`);
process.exitCode = problems.length > 0 || passed === 0 ? 1 : 0;
