import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { COMMAND_NOT_BUNDLED } from '../src/notice/declared.ts';
import { collectNotices } from '../src/notice/collect.ts';
import { bundle } from './bundle.ts';

const node = { bundle: true, format: 'esm', platform: 'node', target: 'es2022', legalComments: 'none', logLevel: 'warning', metafile: true };
const { metafile } = bundle({ ...node, entryPoints: ['src/cli/main.ts'], outfile: 'dist/cli.js', banner: { js: '#!/usr/bin/env node' } });
const api = bundle({ ...node, entryPoints: ['src/index.ts'], outfile: 'dist/index.js' }).metafile;

chmodSync('dist/cli.js', 0o755);
// src/index.ts declares every type of its signatures, so its declaration file imports nothing and is copied alone.
const declarations = mkdtempSync(join(tmpdir(), 'spdx3tohtml-d-ts-'));
try {
  execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '--ignoreConfig', 'src/index.ts', '--declaration', '--emitDeclarationOnly', '--outDir', declarations, '--target', 'es2022', '--module', 'nodenext', '--strict', '--skipLibCheck', '--allowImportingTsExtensions', '--types', 'node'], { stdio: 'inherit' });
  copyFileSync(join(declarations, 'index.d.ts'), 'dist/index.d.ts');
} finally {
  rmSync(declarations, { recursive: true, force: true });
}
copyFileSync('docs/config-reference.yaml', 'dist/default-columns.yaml');
copyFileSync('src/cli/license-texts.json.br', 'dist/license-texts.json.br');

const root = resolve('.').replaceAll('\\', '/');
const read = (path) => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
};
const list = (dir) => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};
const commandNotices = collectNotices({
  moduleIds: [...new Set([...Object.keys(metafile.inputs), ...Object.keys(api.inputs)])].map((input) => `${root}/${input}`),
  root,
  source: { read, list },
  declared: { inlined: [], generated: [], notBundled: COMMAND_NOT_BUNDLED },
});
writeFileSync('dist/command-notices.json', JSON.stringify(commandNotices.packages));
