import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { differences, documents, questionsOf } from './support/expected.ts';
import { openKernel } from './support/kernel-answers.ts';

// compareDetails, compareViews and the runs of edits compare the kernel in these, see kernel-details.ts, kernel-views.ts and kernel-edits.ts of test/support/.
const COMPARED_ELSEWHERE = ['details', 'suggestions', 'searches', 'edits'];

describe('the answers of the kernel', () => {
  const asked = documents();
  const questions = [...new Set(asked.flatMap(questionsOf))].filter((question) => !COMPARED_ELSEWHERE.includes(question));

  for (const question of questions) {
    const having = asked.filter((document) => questionsOf(document).includes(question));
    it(`are those of test/expected/: ${question}`, async () => {
      for (const document of having) assert.deepEqual(await differences(openKernel, document, [question]), []);
    });
  }
});
