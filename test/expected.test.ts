import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { differences, documents, keptDocuments } from './support/expected.ts';
import { openToday } from './support/today.ts';

describe('the answers of test/expected/', () => {
  const asked = documents();

  it('are asked for each document that the files hold', () => {
    assert.deepEqual(asked.map(({ name }) => name).sort(), keptDocuments());
  });

  for (const document of asked) {
    it(`are given for ${document.name}`, () => {
      const found = differences(openToday, document);
      if (found.length > 0) assert.fail(`${found.join('\n')}\nCONTRIBUTING.md says how to see the former answer and how to write the files again. ICU ${process.versions.icu}`);
    });
  }
});
