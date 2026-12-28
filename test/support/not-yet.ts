// The questions of expected.ts that the kernel cannot answer yet, and what they wait for. A question that it answers fails test/kernel-answers.test.ts.
export const WAITING_QUESTIONS: Readonly<Record<string, string>> = {
  // The answer also has the popup, the changes and the elements that refer to one. compareDetails of kernel-details.ts compares the rest.
  details: 'graph and edits',
  suggestions: 'graph and edits',
  // The parts about tables are in compareViews of kernel-views.ts, because the question also asks for the popup.
  searches: 'graph and edits',
  edits: 'edits',
};
