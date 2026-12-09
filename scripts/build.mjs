import { chmodSync } from 'node:fs';
import * as esbuild from 'esbuild';

await esbuild.build({
  entryPoints: ['src/cli/main.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'es2022',
  outfile: 'dist/cli.js',
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
  logLevel: 'warning',
  logOverride: { 'duplicate-object-key': 'silent' },
});

chmodSync('dist/cli.js', 0o755);
