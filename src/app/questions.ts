const TASK_MS = 10;

// Runs one long question at a time: a new one drops the one before. A question that takes longer than a short task goes on after `turn`, and without `turn` it runs through.
export function questions(turn?: () => Promise<void>) {
  let last = 0;
  return {
    drop(): void { last += 1; },
    ask<T>(steps: Generator<void, T>, done: (answer: T) => void, failed: (error: unknown) => void = (error) => { throw error; }): void {
      const own = ++last;
      const go = (): void => {
        const start = performance.now();
        for (;;) {
          let step;
          try {
            step = steps.next();
          } catch (error) {
            return failed(error);
          }
          if (step.done) return done(step.value);
          if (turn && performance.now() - start > TASK_MS) return void turn().then(() => { if (own === last) go(); });
        }
      };
      go();
    },
  };
}

// Keeps the answer to the last question, and asks again when a part of the question is another one. `keep` gives what makes the present answer the last one again.
export function lastAnswer<T>() {
  let known: { question: readonly unknown[]; answer: T } | null = null;
  const answerTo = function* (question: readonly unknown[], ask: () => Generator<void, T>): Generator<void, T> {
    if (known?.question.every((part, at) => part === question[at])) return known.answer;
    const answer = yield* ask();
    known = { question, answer };
    return answer;
  };
  return Object.assign(answerTo, {
    keep: (): (() => void) => {
      const kept = known;
      return () => { known = kept; };
    },
  });
}
