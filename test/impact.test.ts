import assert from 'node:assert/strict';
import { it } from 'node:test';
import { impactOf, mostSevere } from '../src/model/impact.ts';

it('puts the justifications of SPDX and of OpenVEX into the same groups', () => {
  const groups = {
    absent: ['componentNotPresent', 'component_not_present', 'vulnerableCodeNotPresent', 'vulnerable_code_not_present'],
    unreachable: ['vulnerableCodeNotInExecutePath', 'vulnerable_code_not_in_execute_path', 'vulnerableCodeCannotBeControlledByAdversary', 'vulnerable_code_cannot_be_controlled_by_adversary'],
    mitigated: ['inlineMitigationsAlreadyExist', 'inline_mitigations_already_exist'],
    unexplained: ['', 'something else'],
  };
  for (const [impact, justifications] of Object.entries(groups)) for (const one of justifications) assert.equal(impactOf('not_affected', one), impact, one);
});

it('has the most severe impact first, also before a vulnerability without a status', () => {
  assert.deepEqual([impactOf('affected', ''), impactOf('under_investigation', ''), impactOf(undefined, ''), impactOf('fixed', '')], ['affected', 'investigated', 'unassessed', 'fixed']);
  assert.equal(mostSevere(['absent', 'fixed', 'unassessed']), 'unassessed');
  assert.equal(mostSevere([]), undefined);
});
