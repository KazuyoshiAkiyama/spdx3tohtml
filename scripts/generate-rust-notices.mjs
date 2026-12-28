// Writes src/notice/rust-notices.generated.ts: the notices of the code that Rust puts into the kernel, from the documents of the toolchain.
// Cargo.lock does not name the crates of the standard library. The module names them, in the messages of its panics.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const toolchain = `${execFileSync('rustc', ['--print', 'sysroot'], { cwd: fileURLToPath(new URL('kernel', root)), encoding: 'utf8' }).trim()}/share/doc/rust`;
const document = (name) => readFileSync(`${toolchain}/${name}`, 'utf8');
const [, rust] = /^channel = "(.*)"$/m.exec(read('kernel/rust-toolchain.toml'));
const [, library] = /name = "spdx3-rs"\nversion = "(.*)"/.exec(read('kernel/Cargo.lock'));

const DEVELOPERS = 'The Rust Project Developers (see https://thanks.rust-lang.org)';
const mit = (holder) => document('licenses/MIT.txt').replace('<year> <copyright holders>', holder);
const notice = (name, version, license, text) => ({ name, version, license, basis: { kind: 'compiled' }, text: text.trim(), preserved: [] });

const characters = { lt: '<', gt: '>', amp: '&', quot: '"' };
const plain = (html) => html.replace(/&(?:#(\d+)|(\w+));/g, (_, code, name) => (code ? String.fromCodePoint(Number(code)) : characters[name]));
const crates = document('COPYRIGHT-library.html').split('<h3>');
function ofCrate(id) {
  const section = crates.find((part) => part.startsWith(`📦 ${id}</h3>`));
  const license = /<b>License:<\/b> ([^<]+)</.exec(section)?.[1], text = /<code>LICENSE-MIT<\/code><\/summary>\s*<pre>([^]*?)<\/pre>/.exec(section)?.[1];
  if (!license || !text) throw new Error(`COPYRIGHT-library.html has no MIT license of ${id}`);
  const at = id.search(/-\d/);
  return notice(id.slice(0, at), id.slice(at + 1), plain(license), plain(text));
}
const named = new Set([...readFileSync(new URL('kernel/kernel.wasm', root), 'latin1').matchAll(/\/([\w-]+-\d+\.\d+\.\d+)\/src\//g)].map(([, id]) => id));
named.delete(`spdx3-rs-${library}`); // It has its own notice below.

const notices = [
  notice('spdx3-rs', library, 'MIT OR Apache-2.0', mit('2026 Kazuyoshi Akiyama')),
  notice('Rust standard library', rust, 'MIT OR Apache-2.0', mit(DEVELOPERS)),
  notice('Rust compiler-builtins', rust, 'Apache-2.0 WITH LLVM-exception AND (MIT OR Apache-2.0)', `Copyright (c) 2003-2019 University of Illinois at Urbana-Champaign\nCopyright (c) ${DEVELOPERS}\n\nhttps://www.apache.org/licenses/LICENSE-2.0\n\n${document('licenses/LLVM-exception.txt')}`),
  notice('Unicode data of the Rust standard library', rust, 'Unicode-3.0', document('licenses/Unicode-3.0.txt')),
  ...[...named].sort().map(ofCrate),
];
writeFileSync(new URL('src/notice/rust-notices.generated.ts', root), `// Written by scripts/generate-rust-notices.mjs.\nimport type { PackageNotice } from './notices.ts';\n\nexport const RUST_NOTICES: readonly PackageNotice[] = ${JSON.stringify(notices, null, 2)};\n`);
console.log(notices.map(({ name, version, license }) => `${name} ${version}: ${license}`).join('\n'));
