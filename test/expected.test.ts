import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { differences, documents, keptDocuments } from './support/expected.ts';
import { openToday } from './support/today.ts';

describe('the answers of test/expected/', () => {
  const asked = documents();

  it('are asked for each document that the files hold', () => {
    assert.deepEqual(asked.map(({ name }) => name).sort(), keptDocuments());
  });

  it('take only a refused document for a refusal, and no other failure', async () => {
    const refused = asked.find(({ name }) => name === 'corpus/synthetic/truncated.json') ?? assert.fail();
    await assert.rejects(differences(() => Promise.reject(new Error('unreachable')), refused), /unreachable/);
  });

  for (const document of asked) {
    it(`are given for ${document.name}`, async () => {
      const found = await differences(openToday, document);
      if (found.length > 0) assert.fail(`${found.join('\n')}\nCONTRIBUTING.md says how to see the former answer and how to write the files again. Sorting depends on ICU, here ${process.versions.icu}.`);
    });
  }
});
