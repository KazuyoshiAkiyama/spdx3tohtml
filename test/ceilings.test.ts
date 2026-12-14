import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { overCeilings, readRows, type Ceiling } from '../scripts/check-ceilings.mjs';
import { repoPath } from './fixture.ts';

const ceilings: Ceiling[] = JSON.parse(readFileSync(repoPath('scripts/measure-ceilings.json'), 'utf8'));
const rows = readRows(readFileSync(repoPath('docs/measurements.tsv'), 'utf8'));

describe('the time ceilings of scripts/measure-ceilings.json', () => {
  for (const c of ceilings) {
    it(`${c.document}, ${c.metric}: is twice a baseline that docs/measurements.tsv holds from a CI runner`, () => {
      const row = rows.find((r) => r.document === c.document && r.metric === c.metric && r.measured === c.measured);
      if (!row?.machine?.startsWith('GitHub runner')) assert.fail(`${c.document}, ${c.metric}: no row from a GitHub runner measured at ${c.measured} in docs/measurements.tsv`);
      assert.equal(Number(row.median), c.baseline, `${c.document}, ${c.metric}: the baseline is not the median of that row`);
      assert.equal(c.ceiling, 2 * c.baseline, `${c.document}, ${c.metric}: the ceiling is not 2 x the baseline of ${c.baseline} ${c.unit}. Raising a ceiling needs the owner (open question 36 of docs/roadmap-v1.md).`);
    });
  }

  it('reports a median above its ceiling and a ceiling without a measurement, and passes a median at its ceiling', () => {
    const c = { document: 'a.json', metric: 'command', unit: 'ms', baseline: 100, ceiling: 200 };
    const row = (median: string) => ({ document: 'a.json', metric: 'command', median });
    assert.equal(overCeilings([row('201')], [c]).length, 1);
    assert.equal(overCeilings([row('200')], [c]).length, 0);
    assert.equal(overCeilings([{ ...row('1'), document: 'b.json' }], [c]).length, 1);
  });
});
