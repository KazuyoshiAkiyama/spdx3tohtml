import assert from 'node:assert/strict';
import { it } from 'node:test';
import { aglDocument, differences, keptDocuments } from './support/expected.ts';
import { openToday } from './support/today.ts';

it('the answers of test/expected/ are given for the AGL image', async (t) => {
  const document = aglDocument();
  if (!document) return t.skip('fixtures/external/agl holds no image. scripts/measure-samples.json says where it comes from');
  assert.deepEqual(keptDocuments(true), [document.name]);
  assert.deepEqual(await differences(openToday, document), []);
});
