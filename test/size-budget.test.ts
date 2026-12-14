import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { describe, it } from 'node:test';
import { repoPath } from './fixture.ts';

const MEASURED_AT_0_7_0 = { 'app.js': 1785055, 'app.css': 58370 };
const MARGIN = 0.05;

describe('the size of the embedded files', () => {
  for (const [file, measured] of Object.entries(MEASURED_AT_0_7_0)) {
    const limit = Math.floor(measured * (1 + MARGIN));
    it(`keeps dist/${file} within ${limit} bytes`, () => {
      const { size } = statSync(repoPath('dist', file));
      assert.ok(size <= limit, `dist/${file} is ${size} bytes, ${size - limit} over the limit of ${limit}. The limit is the size at 0.7.0 with a margin of 5%. Make the file smaller, or ask the owner (open question 23 of docs/roadmap-v1.md).`);
    });
  }
});
