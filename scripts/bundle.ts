import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import type * as Esbuild from 'esbuild';
import type { FileSource } from '../src/notice/collect.ts';

// esbuild keeps a service process that outlives a caller which exits without waiting, and a
// PID 1 that reaps nothing keeps it as a zombie. With this set before esbuild loads, buildSync
// runs one process to its end instead.
process.env.ESBUILD_WORKER_THREADS = '0';
export const esbuild = createRequire(import.meta.url)('esbuild') as typeof Esbuild;

export const bundle = esbuild.buildSync;

// The options of dist/cli.js and dist/index.js.
export const COMMAND = { bundle: true, format: 'esm', platform: 'node', target: 'es2022', legalComments: 'none', logLevel: 'warning', metafile: true } as const;

export const slashed = (path: string): string => resolve(path).replaceAll('\\', '/');

export const noticeFiles: FileSource = {
  read: (path) => {
    try {
      return readFileSync(path, 'utf8');
    } catch {
      return undefined;
    }
  },
  list: (dir) => {
    try {
      return readdirSync(dir);
    } catch {
      return [];
    }
  },
};
