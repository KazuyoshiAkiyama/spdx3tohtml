# Diff of two documents

A user runs `spdx3tohtml <new> --diff <old>` and reads in one HTML file what was added, removed, and changed between two SPDX 3 documents. The marks are in the tables, and the page is read-only. `docs/cli.md` gives the rules of matching and of what counts as a change.

## Sub-features

- `diff-option` embeds the older document in parts with `data-doc="base"` and the root script `#diff-base`, with its base name in `data-name`. The new document can come from standard input. A page written without the option has no such tag, no Change column, and no switch.
- `diff-errors` exits 2 with one line that starts with the name of the older file when it cannot be read or is not SPDX 3, and 2 with `--view graph`. `--diff` without a value and `rehash --diff` exit 1. An output path that is the older file exits 1 and leaves the file as it was.
- `diff-marks` gives every grid tab a Change column after its first column. An element that is not compared, such as a CreationInfo, has an empty cell.
- `diff-match-rule` names the rule that matched a row after its state and a colon in `.change-mark`, for example `Changed: spdxId match` or `変更なし: 名前が一致`. The rules are `spdxId match`, `package URL match`, `name match`, `content match`, and `both are the root SBOM`. A row of the Relationships tab has none.
- `diff-details` shows the first change of a row with the number of the others, and all of them in a popup and in the details panel. Each change is one or two `.diff-line` elements with `data-sign` `+` or `-`: a changed value is a `-` line with the old value and a `+` line with the new one. The background of a line is `--diff-added` or `--diff-removed`, which every theme sets.
- `diff-switch` counts the changes of the tab and filters by them. Two pressed buttons show both sets. The funnel of the Change column offers the same values and `Same`.
- `diff-removed` puts the removed rows at the end, struck through and without links to what is not in the document. A click on one marks it and clears the details panel. The counts of the tabs include them.
- `diff-read-only` has no Edit mode and no control that exports, in the header and in the menu. Ctrl+S is left to the browser.

## How to get to it (user POV)

- Run `spdx3tohtml <new> --diff <old>`, and open the HTML.

## Driving it with Playwright

Handles: `.tabulator-row[data-change=added|removed|changed]`, `.change-mark` in `.tabulator-cell[tabulator-field="c-change"]`, the switch `[data-role="show-added"]`, `[data-role="show-removed"]`, and `[data-role="show-changed"]` with `aria-pressed`, `[data-role="column-filter"][data-filter-column="change"]`, `.diff-line[data-sign]`, and `#diff-base`.

- Write `VERIFY_DIR/diff.html` with `node dist/cli.js fixtures/diff/after.spdx.json --diff fixtures/diff/before.spdx.json -o "$VERIFY_DIR/diff.html"`, and run `node scripts/browser-smoke.mjs "$VERIFY_DIR/diff.html" "$VERIFY_DIR/smoke-diff" diff`. Its `diff` check fails on a control that edits or exports, presses each button of the switch on the first tab that has such rows, and fails on a row of another state, on a removed row with a link, and on changes that are not signed lines tinted by their sign. It ends with `SMOKE OK`. It does not reach the match rule, the click on a removed row, the funnel, Ctrl+S, or the errors of the command.
- **Marks and match rules.** On Packages the columns start with `c-name` and `c-change`. The `.change-mark` texts of `diff.html` are `Changed: spdxId match`, `Changed: package URL match`, `Changed: name match`, `Same: name match`, `Added`, and `Removed`, and on Relationships they are `Same`, `Added`, and `Removed`. In Japanese the first reads `変更あり: spdxId が一致`. The funnel of the Change column lists `Added`, `Changed`, `Removed`, and `Same`.
- **Removed row.** The last row of Packages has `data-change="removed"` and a name that is struck through. Click its type cell: the row has `aria-selected="true"`, and `#details-panel` says that no object is selected. Click the type cell of a changed row: `#details-panel` contains `.diff-line` elements.
- **Read-only.** The page contains no `[data-role="mode-edit"]`, `export-json`, `export-html`, `export-as`, `menu-export-json`, or `menu-export-html`. Press Ctrl+S: no download starts and no dialog of the page opens.
- **Errors.** Run `node dist/cli.js fixtures/diff/after.spdx.json --diff package.json -o d.html; echo $?`. Standard error reads `package.json: @graph must be an array`, then 2, and no `d.html` exists. With `--diff fixtures/diff/before.spdx.json --view graph` it reads `--diff needs a table, and --view graph writes none`, then 2. With a copy of the older file as both `--diff old.json` and `-o old.json` it reads `The output path is the file that --diff names`, then 1, and the copy is as it was.

## Gotchas

- The other modes of `scripts/browser-smoke.mjs` need Edit mode, Export, or the VEX column, so they fail on this page.
