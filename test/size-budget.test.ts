import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { describe, it } from 'node:test';
import { repoPath } from './fixture.ts';

const MEASURED = [
  { file: 'app.js', measured: 1785055, at: '0.7.0' },
  { file: 'app.css', measured: 58370, at: '0.7.0' },
  { file: 'license-texts.json.br', measured: 386715, at: '0.9.0' },
];
const MARGIN = 0.05;

describe('the size of the largest files of the package', () => {
  for (const { file, measured, at } of MEASURED) {
    const limit = Math.floor(measured * (1 + MARGIN));
    it(`keeps dist/${file} within ${limit} bytes`, () => {
      const { size } = statSync(repoPath('dist', file));
      assert.ok(size <= limit, `dist/${file} is ${size} bytes, ${size - limit} over the limit of ${limit}. The limit is the size at ${at} with a margin of 5%. Make the file smaller, or ask the owner (open question 23 of docs/roadmap-v1.md).`);
    });
  }
});
