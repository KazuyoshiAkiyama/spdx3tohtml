import { chmodSync, copyFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as esbuild from 'esbuild';
import { COMMAND_NOT_BUNDLED } from '../src/notice/declared.ts';
import { collectNotices } from '../src/notice/collect.ts';

const { metafile } = await esbuild.build({
  entryPoints: ['src/cli/main.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'es2022',
  outfile: 'dist/cli.js',
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
  logLevel: 'warning',
  metafile: true,
});

chmodSync('dist/cli.js', 0o755);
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
  moduleIds: Object.keys(metafile.inputs).map((input) => `${root}/${input}`),
  root,
  source: { read, list },
  declared: { inlined: [], generated: [], notBundled: COMMAND_NOT_BUNDLED },
});
writeFileSync('dist/command-notices.json', JSON.stringify(commandNotices.packages));
