import { createRequire } from 'node:module';
import type * as Esbuild from 'esbuild';

// esbuild keeps a service process that outlives a caller which exits without waiting, and a
// PID 1 that reaps nothing keeps it as a zombie. With this set before esbuild loads, buildSync
// runs one process to its end instead.
process.env.ESBUILD_WORKER_THREADS = '0';
const esbuild = createRequire(import.meta.url)('esbuild') as typeof Esbuild;

export const bundle = esbuild.buildSync;
