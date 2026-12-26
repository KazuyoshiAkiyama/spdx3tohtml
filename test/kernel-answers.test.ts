import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { differences, documents, questionsOf } from './support/expected.ts';
import { openKernel } from './support/kernel-answers.ts';
import { WAITING_QUESTIONS } from './support/not-yet.ts';

describe('the answers of the kernel', () => {
  const asked = documents();
  const questions = [...new Set(asked.flatMap(questionsOf))];

  for (const question of questions) {
    const having = asked.filter((document) => questionsOf(document).includes(question));
    if (Object.hasOwn(WAITING_QUESTIONS, question)) {
      it(`wait for step ${WAITING_QUESTIONS[question]}: ${question}`, async () => {
        for (const document of having) if ((await differences(openKernel, document, [question]).catch(() => ['not yet'])).length > 0) return;
        assert.fail(`the kernel answers "${question}" now: take it out of test/support/not-yet.ts`);
      });
    } else {
      it(`are those of test/expected/: ${question}`, async () => {
        for (const document of having) assert.deepEqual(await differences(openKernel, document, [question]), []);
      });
    }
  }
});
