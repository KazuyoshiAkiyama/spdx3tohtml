import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { readRows, type MeasureLimit } from '../scripts/check-measure-limits.mjs';
import { repoPath } from './fixture.ts';

it('names the machine, the versions, the document and the number of runs of every recorded measurement', () => {
  const [header, ...rows] = readFileSync(repoPath('docs/measurements.tsv'), 'utf8').trimEnd().split('\n').map((line) => line.split('\t'));
  assert.deepEqual(header, ['measured', 'version', 'commit', 'machine', 'node', 'chromium', 'document', 'elements', 'metric', 'unit', 'median', 'min', 'max', 'runs']);
  assert.ok(rows.length > 0);
  for (const row of rows) {
    assert.equal(row.length, header.length, row.join(' '));
    assert.ok(row.every((field) => field !== ''), row.join(' '));
    const [median, min, max, runs] = row.slice(-4).map(Number) as [number, number, number, number];
    assert.ok(min <= median && median <= max && runs >= 5, `${row.join(' ')}: a recorded number needs at least 5 runs`);
  }
});

const limits: MeasureLimit[] = JSON.parse(readFileSync(repoPath('scripts/measure-limits.json'), 'utf8'));
const rows = readRows(readFileSync(repoPath('docs/measurements.tsv'), 'utf8'));

describe('the time ceilings of scripts/measure-limits.json', () => {
  for (const c of limits) {
    it(`${c.document}, ${c.metric}: is twice a baseline that docs/measurements.tsv holds from a CI runner`, () => {
      const row = rows.find((r) => r.document === c.document && r.metric === c.metric && r.measured === c.measured);
      if (!row?.machine?.startsWith('GitHub runner')) assert.fail(`${c.document}, ${c.metric}: no row from a GitHub runner measured at ${c.measured} in docs/measurements.tsv`);
      assert.equal(Number(row.median), c.baseline, `${c.document}, ${c.metric}: the baseline is not the median of that row`);
      assert.equal(c.limit, 2 * c.baseline, `${c.document}, ${c.metric}: the ceiling is not 2 x the baseline of ${c.baseline} ${c.unit}. Raising a ceiling needs the owner (open question 36 of docs/roadmap-v1.md).`);
    });
  }
});
