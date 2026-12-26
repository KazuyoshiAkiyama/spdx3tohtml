import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packKernel } from './pack-kernel.mjs';

const cwd = fileURLToPath(new URL('../kernel', import.meta.url));

function rustc(...args) {
  try {
    return execFileSync('rustc', args, { cwd, encoding: 'utf8' }).trim();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    console.error('The kernel needs Rust, and rustc is not installed. "Build the kernel" in CONTRIBUTING.md says how to install it, and how to build without it.');
    process.exit(1);
  }
}

const sysroot = rustc('--print', 'sysroot'), [, commit] = /^commit-hash: (.*)$/m.exec(rustc('-vV'));
// The module names its sources in its messages, and must not depend on the folders of a machine. The last name that fits a path counts. With the component rust-src, rustc finds its library in the sysroot.
const names = { [process.env.CARGO_HOME ?? join(homedir(), '.cargo')]: 'cargo', [sysroot]: 'rust', [join(sysroot, 'lib/rustlib/src/rust')]: `/rustc/${commit}` };
const flags = ['-Ctarget-feature=+simd128,+bulk-memory', ...Object.entries(names).map(([folder, name]) => `--remap-path-prefix=${folder}=${name}`)];
// The folder of the build is named, because the settings of a machine can name another one.
execFileSync('cargo', ['build', '--release', '--locked', '--quiet', '--target', 'wasm32-unknown-unknown', '--target-dir', 'target'], { cwd, stdio: 'inherit', env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f') } });
// The tests read the module in dist/, which scripts/build.mjs makes.
const folders = [cwd, join(cwd, '../dist')].filter(existsSync);
for (const folder of folders) copyFileSync(join(cwd, 'target/wasm32-unknown-unknown/release/spdx3tohtml_kernel.wasm'), join(folder, 'kernel.wasm'));
if (folders.length > 1) packKernel();
