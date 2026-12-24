# Diff of two documents

A user runs `spdx3tohtml <new> --diff <old>` and reads in one HTML file what was added, removed, and changed between two SPDX 3 documents. The marks are in the tables, and the page is read-only. `docs/cli.md` holds the rules of matching and of what counts as a change.

## Sub-features

- `diff-option` embeds the old document in parts with `data-doc="base"` and the root script `#diff-base`, with its base name in `data-name`. The new document can come from standard input. A page written without the option has no such tag, no Change column, and no switch.
- `diff-errors` exits 2 with one line that starts with the name of the old file when it cannot be read or is not SPDX 3, and 2 with `--view graph`. `--diff` without a value and `rehash --diff` exit 1. An output path that is the old file exits 1 and leaves the file as it was.
- `diff-marks` gives every grid tab a Change column after its first column. An element that is not compared, such as a CreationInfo, has an empty cell.
- `diff-basis` names the rule that matched a row after its state and a colon in `.change-mark`, for example `Changed: spdxId match` or `変更なし: 名前一致`. The rules are `spdxId match`, `package URL match`, `name match`, `content match`, and `root SBOM`. A row of the Relationships tab has none.
- `diff-details` shows the first change of a row with the number of the others, and all of them in a popup and in the details panel. Each change is one or two `.patch-line` elements with `data-sign` `+` or `-`: a changed value is a `-` line with the old value and a `+` line with the new one. The background of a line is `--diff-added` or `--diff-removed`, which every theme sets.
- `diff-switch` counts the changes of the tab and filters by them. Two pressed buttons show both sets. The funnel of the Change column offers the same values and `Same`.
- `diff-removed` puts the removed rows at the end, struck through and without links to what is not in the document. A click on one marks it and clears the details panel. The counts of the tabs include them.
- `diff-read-only` has no Edit mode and no control that exports, in the header and in the menu. Ctrl+S is left to the browser.

## How to get to it (user POV)

- Run `spdx3tohtml <new> --diff <old>`, and open the HTML.

## Driving it with Playwright

- Write `VERIFY_DIR/diff.html` with `node dist/cli.js fixtures/diff/after.spdx.json --diff fixtures/diff/before.spdx.json -o "$VERIFY_DIR/diff.html"`, and run `node scripts/browser-smoke.mjs "$VERIFY_DIR/diff.html" "$VERIFY_DIR/smoke-diff" diff`.

## Gotchas

- The other modes of `scripts/browser-smoke.mjs` need Edit mode, Export, or the VEX column, so they fail on this page.
