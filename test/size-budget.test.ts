import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { describe, it } from 'node:test';
import * as esbuild from 'esbuild';
import { PART_WORKER_FILE } from '../src/app/part-worker-asset.ts';
import { repoPath } from './fixture.ts';

const MARGIN = 0.05;
const LIMITS = [
  { file: 'app.js', limit: 1908449, why: 'the measured size of app.js at U3, with tables in pages, which the owner set on 2026-12-23' },
  { file: PART_WORKER_FILE, limit: 60000, why: 'set by the owner on 2026-12-23 for the worker bundle' },
  { file: 'app.css', limit: 61395, why: 'the measured size of app.css at U3, with the pager, which the owner set on 2026-12-23' },
  { file: 'license-texts.json.br', limit: Math.floor(386715 * (1 + MARGIN)), why: 'the size at 0.9.0 with a margin of 5%' },
];

describe('the size of the largest files of the package', () => {
  for (const { file, limit, why } of LIMITS) {
    it(`keeps dist/${file} within ${limit} bytes`, () => {
      const { size } = statSync(repoPath('dist', file));
      assert.ok(size <= limit, `dist/${file} is ${size} bytes, ${size - limit} over the limit of ${limit}. The limit is ${why}. Make the file smaller, or ask the owner (open question 23 of docs/roadmap-v1.md).`);
    });
  }
});

describe('the bundle of the part workers', () => {
  it('leaves out the table, catalog and validator modules', async () => {
    const { metafile } = await esbuild.build({ entryPoints: [repoPath('src', 'app', 'worker-entry.ts')], bundle: true, write: false, metafile: true, format: 'iife', logLevel: 'silent' });
    assert.deepEqual(Object.keys(metafile.inputs).filter((input) => /^src\/model\/(tables|catalog|validate)/.test(input)), []);
  });
});
