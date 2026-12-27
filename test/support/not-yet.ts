// The questions of expected.ts that the kernel cannot answer yet, and what they wait for. A question that it answers fails test/kernel-answers.test.ts.
export const WAITING_QUESTIONS: Readonly<Record<string, string>> = {
  // The answer also has the popup, the changes and the elements that refer to one. compareDetails of kernel-details.ts compares the rest.
  details: 'graph and edits',
  issues: 'validation',
  suggestions: 'graph and edits',
  // The parts about tables are in compareViews of kernel-views.ts, because the question also asks for the popup.
  searches: 'graph and edits',
  'unmatched-products': 'VEX and diff',
  edits: 'edits',
};

// The answers about documents that were read with --vex or --diff.
export const WAITING_EXTRAS = 'VEX and diff';

// The functions of scripts/browser-smoke.mjs that PAGE=kernel leaves out, and what they wait for. Of `language` only the export of the HTML is left out.
export const WAITING_SMOKE: Readonly<Record<string, readonly string[]>> = {
  validation: ['goToIssue', 'keyboard', 'audit'],
  'VEX and diff': ['packageFindings', 'diff'],
  'export HTML': ['language'],
};
