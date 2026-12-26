// The questions of expected.ts that the kernel cannot answer yet, and what they wait for. A question that it answers fails test/kernel-answers.test.ts.
export const WAITING_QUESTIONS: Readonly<Record<string, string>> = {
  details: 'details',
  graph: 'graph',
  issues: 'validation',
  suggestions: 'edits',
  // The parts about tables are in compareViews of kernel-views.ts until the graph and the details are there.
  scopes: 'graph',
  searches: 'details',
  'graph-levels': 'graph',
  'graph-expansions': 'graph',
  'graph-filters': 'graph',
  neighbors: 'graph',
  'unmatched-products': 'VEX and diff',
  edits: 'edits',
};

// The answers about documents that were read with --vex or --diff.
export const WAITING_EXTRAS = 'VEX and diff';

// The functions of scripts/browser-smoke.mjs that PAGE=kernel leaves out, and what they wait for.
export const WAITING_SMOKE: Readonly<Record<string, readonly string[]>> = {
  details: ['largeDetails', 'detailsLayout', 'fieldSize'],
  graph: ['tablePage', 'labels', 'graphPopup', 'goToRelated', 'labelPriority', 'backForward'],
  edits: ['palette', 'phonePaste', 'focusReturn', 'graphGestures', 'graphDrag', 'tableRows', 'toolbar', 'dragOverLinks', 'menuAfterScroll', 'copyOfCutCopyright', 'cellCommitKeepsScroll', 'rowsOnEmptyTabs', 'interactions'],
  validation: ['goToIssue', 'keyboard', 'audit', 'language', 'packageFindings'],
  diff: ['diff'],
};
