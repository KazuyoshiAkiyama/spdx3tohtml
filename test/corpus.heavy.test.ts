import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { repoPath } from './fixture.ts';
import { ORIGINALS } from '../scripts/gen-examples.mjs';
import { SAMPLES, isFetched, presentOrSkip, sampleText } from './corpus.ts';
import { describeDocuments, sha } from './support/corpus-documents.ts';

describe('the records of the corpus', () => {
  for (const sample of SAMPLES.filter((item) => item.url !== undefined && isFetched(item))) {
    it(`match the sha256 of ${sample.file}`, (t) => {
      if (!presentOrSkip(sample, t)) return;
      assert.equal(sha(readFileSync(repoPath(sample.file))), sample.sha256);
    });
  }
});

describe('the original documents of the demo', () => {
  for (const { file, objects } of ORIGINALS.documents) {
    it(`have the number of objects that the front page says: ${file}`, (t) => {
      const sample = SAMPLES.find((item) => item.file === file);
      assert.ok(sample);
      if (!presentOrSkip(sample, t)) return;
      assert.equal(JSON.parse(sampleText(sample))['@graph'].length, objects);
    });
  }
});

describeDocuments(SAMPLES.filter(isFetched));
