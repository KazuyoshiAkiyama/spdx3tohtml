// Writes dist/kernel.wasm from kernel/.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../kernel', import.meta.url));
const sysroot = execFileSync('rustc', ['--print', 'sysroot'], { cwd, encoding: 'utf8' }).trim();
// The module names its sources in its messages, and must not depend on the folders of a machine.
const names = { [process.env.CARGO_HOME ?? join(homedir(), '.cargo')]: 'cargo', [sysroot]: 'rust' };
const flags = ['-Ctarget-feature=+simd128,+bulk-memory', ...Object.entries(names).map(([folder, name]) => `--remap-path-prefix=${folder}=${name}`)];
execFileSync('cargo', ['build', '--release', '--locked', '--quiet', '--target', 'wasm32-unknown-unknown'], { cwd, stdio: 'inherit', env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f') } });
mkdirSync(join(cwd, '../dist'), { recursive: true });
copyFileSync(join(cwd, 'target/wasm32-unknown-unknown/release/spdx3tohtml_kernel.wasm'), join(cwd, '../dist/kernel.wasm'));
