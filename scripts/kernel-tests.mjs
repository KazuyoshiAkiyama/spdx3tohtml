// Runs the light tests that mount the page with the page on the kernel. Each entry of test/support/not-yet.ts must fail, and nothing else.
import { relative, resolve } from 'node:path';
import { run } from 'node:test';
import { fileURLToPath } from 'node:url';
import { NOT_YET } from '../test/support/not-yet.ts';
import { CONCURRENCY, isHeavy, localImports, NODE_ARGS, testFiles } from './tests.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const fromRoot = (path) => relative(root, resolve(root, path));
process.env.PAGE = 'kernel';

const files = testFiles().filter((test) => !isHeavy(test) && localImports(test).has('src/app/mount.ts'));
const failed = new Set();
let passed = 0;
for await (const { type, data } of run({ files: files.map((file) => resolve(root, file)), concurrency: CONCURRENCY, execArgv: NODE_ARGS })) {
  if (data.details?.type === 'suite') continue;
  if (type === 'test:pass') passed += 1;
  // A file that stops before its cases fails by its own path.
  if (type === 'test:fail') failed.add(resolve(root, data.name) === data.file ? fromRoot(data.name) : `${fromRoot(data.file)}: ${data.name}`);
}
const waiting = Object.keys(NOT_YET).filter((entry) => entry.startsWith('test/'));
const covers = (entry, name) => name === entry || name.startsWith(`${entry}: `);
const names = [...failed];
const problems = [
  ...names.filter((name) => !waiting.some((entry) => covers(entry, name))).map((name) => `fails: ${name}`),
  ...waiting.filter((entry) => !names.some((name) => covers(entry, name))).map((entry) => `passes, or is gone, so take it out of test/support/not-yet.ts: ${entry}`),
];
console.log([...problems, `${files.length} test files on the kernel: ${passed} cases pass, ${names.length} fail, ${problems.length} problems`].join('\n'));
process.exitCode = problems.length > 0 || passed === 0 ? 1 : 0;
