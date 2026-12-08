import { chmodSync } from 'node:fs';
import * as esbuild from 'esbuild';

await esbuild.build({
  entryPoints: ['src/app/main.ts'],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  outfile: 'dist/app.js',
  legalComments: 'none',
  logLevel: 'warning',
  logOverride: { 'duplicate-object-key': 'silent' },
});

await esbuild.build({
  entryPoints: ['src/app/style.css'],
  bundle: true,
  outfile: 'dist/app.css',
  legalComments: 'none',
  logLevel: 'warning',
});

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
});

chmodSync('dist/cli.js', 0o755);
