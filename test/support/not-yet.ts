// What the kernel, and the page on it, cannot do yet, by the step of the move that brings it. A number that is no longer true fails the tests.

// The questions of expected.ts.
export const WAITING_QUESTIONS: Readonly<Record<string, string>> = {
  details: '4',
  graph: '1a',
  issues: '6',
  suggestions: '5',
  // The parts about tables are in compareViews of kernel-views.ts until then.
  scopes: '1a',
  searches: '4',
  'graph-levels': '1a',
  'graph-expansions': '1a',
  'graph-filters': '1a',
  neighbors: '1a',
  'unmatched-products': '7',
  edits: '5',
};

// The answers about documents that were read with --vex or --diff.
export const WAITING_EXTRAS = '7';

// The functions of scripts/browser-smoke.mjs that PAGE=kernel leaves out.
export const WAITING_SMOKE: Readonly<Record<string, readonly string[]>> = {
  '4': ['largeDetails', 'detailsLayout'],
  '1b': ['tablePage', 'labels', 'graphPopup', 'goToRelated', 'labelPriority', 'backForward'],
  '5': ['palette', 'phonePaste', 'focusReturn', 'graphGestures', 'graphDrag', 'tableRows', 'rowsOnEmptyTabs', 'interactions'],
  '6': ['goToIssue', 'keyboard', 'packageFindings'],
  '7': ['diff'],
};
