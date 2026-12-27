import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lastAnswer, questions } from '../src/app/questions.ts';

const turn = (): Promise<void> => new Promise((done) => setImmediate(done));

function busy(ms: number): void {
  const end = performance.now() + ms;
  while (performance.now() < end);
}

function* long(steps: number, answer: string): Generator<void, string> {
  for (let step = 0; step < steps; step += 1) {
    busy(15);
    yield;
  }
  return answer;
}

describe('the long questions of the page on the kernel', () => {
  it('answers a short question in the same task, and a long one later', async () => {
    const { ask } = questions(turn), answers: string[] = [];
    ask(long(0, 'short'), (answer) => answers.push(answer));
    assert.deepEqual(answers, ['short']);
    ask(long(3, 'long'), (answer) => answers.push(answer));
    assert.deepEqual(answers, ['short']);
    for (let at = 0; at < 5; at += 1) await turn();
    assert.deepEqual(answers, ['short', 'long']);
  });

  it('drops the older of two questions', async () => {
    const { ask } = questions(turn), answers: string[] = [];
    ask(long(3, 'older'), (answer) => answers.push(answer));
    ask(long(2, 'newer'), (answer) => answers.push(answer));
    for (let at = 0; at < 8; at += 1) await turn();
    assert.deepEqual(answers, ['newer']);
  });

  it('runs through where nothing ends the task', () => {
    const answers: string[] = [];
    questions().ask(long(3, 'long'), (answer) => answers.push(answer));
    assert.deepEqual(answers, ['long']);
  });

  it('asks again only for another question', () => {
    const answerOf = lastAnswer<number>();
    let asked = 0;
    const ask = (question: readonly unknown[]): unknown => answerOf(question, function* () { return (asked += 1); }).next().value;
    assert.deepEqual([ask([1, 'a']), ask([1, 'a']), ask([1, 'b']), ask([1, 'a'])], [1, 1, 2, 3]);
  });
});
