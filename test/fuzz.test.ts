import assert from 'node:assert/strict';
import { it } from 'node:test';
import { damaged, fuzz } from './support/fuzz.ts';

it('damaged documents: the command ends with 0 or 2, and the page opens exactly those of 0', async () => {
  const { opened, refused } = await fuzz(1, 60);
  assert.ok(opened > 10 && refused > 10, `${opened} opened, ${refused} refused`);
});

it('a seed gives one document', () => assert.equal(damaged(7), damaged(7)));
