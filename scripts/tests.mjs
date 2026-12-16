// Runs the light tier of the tests: every test file except the heavy ones, which are named *.heavy.test.ts.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const light = readdirSync(`${ROOT}test`).filter((name) => name.endsWith('.test.ts') && !name.endsWith('.heavy.test.ts')).map((name) => `test/${name}`);
const { status } = spawnSync(process.execPath, ['--import', './test/register-vue.mjs', '--test', ...process.argv.slice(2), ...light], { cwd: ROOT, stdio: 'inherit' });
process.exit(status ?? 1);
