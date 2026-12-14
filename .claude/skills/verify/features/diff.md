# Diff of two documents

A user runs `spdx3tohtml <new> --diff <old>` and reads in one HTML file what was added, removed, and changed between two SPDX 3 documents. The marks are in the tables, and the page is read-only. `docs/cli.md` holds the rules of matching and of what counts as a change.

## Sub-features

- `diff-option` embeds the old document in `#diff-base` with its base name in `data-name`. The new document can come from standard input. A page written without the option has no such tag, no Change column, and no switch.
- `diff-errors` exits 2 with one line that starts with the name of the old file when it cannot be read or is not SPDX 3, and 2 with `--view graph`. `--diff` without a value and `rehash --diff` exit 1. An output path that is the old file exits 1 and leaves the file as it was.
- `diff-marks` gives every grid tab a Change column after its first column. An element that is not compared, such as a CreationInfo, has an empty cell.
- `diff-basis` names the rule that matched a row: `spdxId`, package URL, name, or root SBOM. A row of the Relationships tab has none.
- `diff-details` shows the first change of a row with the number of the others, and all of them in a popup and in the details panel.
- `diff-switch` counts the changes of the tab and filters by them. Two pressed buttons show both sets. The funnel of the Change column offers the same values and `Same`.
- `diff-removed` puts the removed rows at the end, struck through and without links to what is not in the document. A click on one marks it and clears the details panel. The counts of the tabs include them.
- `diff-read-only` has no Edit mode and no control that saves, in the header and in the menu. Ctrl+S is left to the browser.

## How to get to it (user POV)

- Run `spdx3tohtml <new> --diff <old>`, and open the HTML.
- Choose a tab, then **Added**, **Removed**, or **Changed** above the table.

## Driving it with Playwright

Preconditions:

- `.claude/skills/verify/doctor.sh` exits 0.
- `VERIFY_DIR/diff.html` is written with `node dist/cli.js fixtures/diff/after.spdx.json --diff fixtures/diff/before.spdx.json -o "$VERIFY_DIR/diff.html"`.

Handles: `[data-role="change-switch"]` with `[data-role="show-added"]`, `[data-role="show-removed"]`, and `[data-role="show-changed"]`, `[data-role="diff-base"]`, `.tabulator-row[data-change]`, `.tabulator-cell[tabulator-field="c-change"]` with `.change-mark[data-change]` and `.change-basis`, `[data-role="cell-popup"]`, and `[data-role="inspector-changes"]`.

- **Every set.** Run `node scripts/browser-smoke.mjs "$VERIFY_DIR/diff.html" "$VERIFY_DIR/smoke-diff" diff`. It chooses each change with the keyboard in every tab, checks the rows, opens the popup of a changed row, and runs axe-core, on the desktop and on the phone viewport.
- **Known sets.** Packages reads `Added 1`, `Removed 1`, and `Changed 5`. `old-lib` is removed, `new-lib` is added, and `gamma` is the same and matched by name.
- **Control.** Write a page of `after.spdx.json` with itself as `--diff`. Every switch of every tab reads 0.

`test/diff.test.ts`, `test/diff-page.test.ts`, and `test/diff-cli.test.ts` cover the same behavior in Node. They include the diff of every document of the corpus with itself.

## Gotchas

- The other modes of `scripts/browser-smoke.mjs` need Edit mode or Save, so run only the mode `diff` on this page.
- The name of the old document is cut off in the status line when it is long. The tooltip holds the whole name.
- The type filter of the header lists the types of the new document only.
