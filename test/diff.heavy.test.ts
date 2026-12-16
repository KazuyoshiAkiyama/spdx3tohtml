import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { diffDocuments } from '../src/model/diff.ts';
import { parseDocument } from '../src/model/document.ts';
import { NO_VEX } from '../src/model/vex.ts';
import { isFetched, presentOrSkip, SAMPLES, sampleText } from './corpus.ts';
import { marked, withNewIdsReversed } from './support/diff.ts';

describe('the diff of a document with itself', () => {
  for (const sample of SAMPLES.filter((item) => item.expect.exit === 0 && isFetched(item))) {
    it(`is empty: ${sample.file}`, (t) => {
      if (!presentOrSkip(sample, t)) return;
      const text = sampleText(sample);
      assert.equal(marked(diffDocuments(parseDocument(text), parseDocument(text), NO_VEX)), 0);
    });

    it(`is empty after every spdxId and the order changed: ${sample.file}`, (t) => {
      if (!presentOrSkip(sample, t)) return;
      const text = sampleText(sample);
      assert.equal(marked(diffDocuments(parseDocument(text), parseDocument(withNewIdsReversed(text)), NO_VEX)), 0);
    });
  }
});
