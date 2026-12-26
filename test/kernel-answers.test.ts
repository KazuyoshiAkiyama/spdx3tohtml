import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { differences, documents, questionsOf } from './support/expected.ts';
import { openKernel } from './support/kernel-answers.ts';
import { ONE_ELEMENT } from './support/kernel-documents.ts';
import { WAITING_EXTRAS, WAITING_QUESTIONS } from './support/not-yet.ts';

describe('the answers of the kernel', () => {
  const read = documents().filter(({ name }) => !ONE_ELEMENT.includes(name));
  const [asked, extras] = [read.filter(({ vex, before }) => !vex && !before), read.filter(({ vex, before }) => vex || before)];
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

  it(`wait for step ${WAITING_EXTRAS}: documents with --vex or --diff`, async () => {
    for (const document of extras) if ((await differences(openKernel, document, ['rows'])).length === 0) assert.fail('the kernel reads them now: take WAITING_EXTRAS out of test/support/not-yet.ts');
  });

  it('read a document that is itself its one element, which the code of today refuses', async () => {
    for (const { name, text } of documents().filter(({ name }) => ONE_ELEMENT.includes(name))) assert.notEqual(await openKernel(text), null, name);
  });
});
