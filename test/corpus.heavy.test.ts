import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { repoPath } from './fixture.ts';
import { SAMPLES, isFetched, presentOrSkip } from './corpus.ts';
import { describeDocuments, sha } from './support/corpus-documents.ts';

describe('the records of the corpus', () => {
  for (const sample of SAMPLES.filter((item) => item.url !== undefined && isFetched(item))) {
    it(`match the sha256 of ${sample.file}`, (t) => {
      if (!presentOrSkip(sample, t)) return;
      assert.equal(sha(readFileSync(repoPath(sample.file))), sample.sha256);
    });
  }
});

describeDocuments(SAMPLES.filter(isFetched));
