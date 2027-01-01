import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { COMMAND_NOT_BUNDLED } from '../src/notice/declared.ts';
import { collectNotices } from '../src/notice/collect.ts';
import { bundle, COMMAND, noticeFiles, slashed } from './bundle.ts';

const { metafile } = bundle({ ...COMMAND, entryPoints: ['src/cli/main.ts'], outfile: 'dist/cli.js', banner: { js: '#!/usr/bin/env node' } });
const api = bundle({ ...COMMAND, entryPoints: ['src/index.ts'], outfile: 'dist/index.js' }).metafile;

chmodSync('dist/cli.js', 0o755);
const declarations = mkdtempSync(join(tmpdir(), 'spdx3tohtml-d-ts-'));
try {
  execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '--ignoreConfig', 'src/index.ts', '--declaration', '--emitDeclarationOnly', '--outDir', declarations, '--target', 'es2022', '--module', 'nodenext', '--strict', '--skipLibCheck', '--allowImportingTsExtensions', '--types', 'node'], { stdio: 'inherit' });
  copyFileSync(join(declarations, 'index.d.ts'), 'dist/index.d.ts');
} finally {
  rmSync(declarations, { recursive: true, force: true });
}
copyFileSync('docs/command/config-reference.yaml', 'dist/default-columns.yaml');
copyFileSync('src/cli/license-texts.json.br', 'dist/license-texts.json.br');
if (!existsSync('kernel/kernel.wasm')) throw new Error('kernel/kernel.wasm is missing: run npm run build:kernel. "Build the kernel" in CONTRIBUTING.md says where to get it without Rust');
writeFileSync('dist/kernel.wasm.gz', gzipSync(readFileSync('kernel/kernel.wasm'), { level: 9 }));

const root = slashed('.');
const commandNotices = collectNotices({
  moduleIds: [...new Set([...Object.keys(metafile.inputs), ...Object.keys(api.inputs)])].map((input) => `${root}/${input}`),
  root,
  source: noticeFiles,
  declared: { inlined: [], generated: [], notBundled: COMMAND_NOT_BUNDLED, compiled: [] },
});
writeFileSync('dist/command-notices.json', JSON.stringify(commandNotices.packages));
