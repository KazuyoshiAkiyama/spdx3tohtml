// The questions of expected.ts that the kernel cannot answer yet, by the step of the move that brings the answer. A question that it answers fails test/kernel-answers.test.ts.
export const WAITING_QUESTIONS: Readonly<Record<string, string>> = {
  rows: '2',
  'document-tab': '2',
  details: '4',
  issues: '6',
  'property-columns': '2',
  suggestions: '5',
  scopes: '2',
  sorts: '2',
  'property-views': '2',
  searches: '2',
  filters: '2',
  // It asks for the rows of each tab, to choose the scopes.
  'graph-filters': '2',
  'unmatched-products': '7',
  edits: '5',
};
