import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'node:test';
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
