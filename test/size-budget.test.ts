import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import packageJson from '../package.json' with { type: 'json' };
import { repoPath } from './fixture.ts';

const PROVISIONAL_BUDGET = { 'app.js': 1785050, 'app.css': 58370 };

describe('the size of the embedded files', () => {
  for (const [file, limit] of Object.entries(PROVISIONAL_BUDGET)) {
    it(`keeps dist/${file} within ${limit} bytes, not counting the version number`, () => {
      const size = Buffer.byteLength(readFileSync(repoPath('dist', file), 'utf8').replaceAll(packageJson.version, ''));
      assert.ok(size <= limit, `dist/${file} is ${size} bytes, ${size - limit} over the limit of ${limit}. The limit is provisional: the size measured on 2026-12-14, with no margin. The owner sets the final budget at the end of 0.7.0 (open question 23 of docs/roadmap-v1.md).`);
    });
  }
});
