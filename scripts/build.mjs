import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { COMMAND_NOT_BUNDLED } from '../src/notice/declared.ts';
import { collectNotices } from '../src/notice/collect.ts';
import { bundle, noticeFiles, slashed } from './bundle.ts';

const node = { bundle: true, format: 'esm', platform: 'node', target: 'es2022', legalComments: 'none', logLevel: 'warning', metafile: true };
const { metafile } = bundle({ ...node, entryPoints: ['src/cli/main.ts'], outfile: 'dist/cli.js', banner: { js: '#!/usr/bin/env node' } });
const api = bundle({ ...node, entryPoints: ['src/index.ts'], outfile: 'dist/index.js' }).metafile;

chmodSync('dist/cli.js', 0o755);
const declarations = mkdtempSync(join(tmpdir(), 'spdx3tohtml-d-ts-'));
try {
  execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '--ignoreConfig', 'src/index.ts', '--declaration', '--emitDeclarationOnly', '--outDir', declarations, '--target', 'es2022', '--module', 'nodenext', '--strict', '--skipLibCheck', '--allowImportingTsExtensions', '--types', 'node'], { stdio: 'inherit' });
  copyFileSync(join(declarations, 'index.d.ts'), 'dist/index.d.ts');
} finally {
  rmSync(declarations, { recursive: true, force: true });
}
copyFileSync('docs/config-reference.yaml', 'dist/default-columns.yaml');
copyFileSync('src/cli/license-texts.json.br', 'dist/license-texts.json.br');

const root = slashed('.');
const commandNotices = collectNotices({
  moduleIds: [...new Set([...Object.keys(metafile.inputs), ...Object.keys(api.inputs)])].map((input) => `${root}/${input}`),
  root,
  source: noticeFiles,
  declared: { inlined: [], generated: [], notBundled: COMMAND_NOT_BUNDLED, compiled: [] },
});
writeFileSync('dist/command-notices.json', JSON.stringify(commandNotices.packages));
