# Table page: tabs, rollups, scope, and column filters

The page opens on a table. Six tabs split the document so that every object is in exactly one of them, and a Packages row rolls up what is attached to the package. A user sorts by a heading, filters a column from its funnel, scopes the Files and Relationships tabs to one package, and jumps from a package name to its graph.

## Sub-features

- `table-tabs` shows Packages, Files, Licenses, Relationships, Document, and Other, each with its row count. The counts add up to the number of objects, with a Relationships row for each pair of a `from` and a `to`.
- `table-packages` rolls up a package in this column order: name, purpose, version, supplier, originator, declared license, concluded license, package URL, CPE, notice, download location, hashes, file count, dependency count, dependencies, identifier.
- `table-document` draws the first SpdxDocument as a panel of keys and values instead of a grid.
- `table-sort` sorts by a clicked heading, ascending first and then alternating. Each tab keeps its own sort, and empty cells sort last.
- `table-popup` opens every value of a notice cell or a hashes cell in a popup. Escape closes it.
- `table-row-menu` opens from the "…" button of a row, a right click, a long press, or the context-menu key.
- `table-scope` narrows Files and Relationships to one package, marks that package's row, and shows a chip that names the scope and clears it.
- `table-jump` opens the Graph page scoped to the package whose name was clicked.
- `filter-open` opens the filter of a column from its funnel button or from a right click on the heading.
- `filter-apply` keeps the rows whose cell contains the text and has one of the checked values. Filters of several columns combine with AND.
- `filter-mark` marks the funnel and the heading of a filtered column and shows "shown of total" in the status line.
- `filter-clear` clears one column from its popup, or every filter from one control in the status line.
- `table-inspector` fills the inspector along the bottom with the element of the selected row.

## How to get to it (user POV)

- Open the generated HTML. The Table page is the first screen.
- From the Graph page, choose Table in the header, or Show in table in the property card.

## Driving it with Playwright

Preconditions:

- `.claude/skills/verify/doctor.sh` exits 0.
- `VERIFY_DIR/rich.html` is freshly loaded in Chromium at 1280 by 800.

Handles: `[data-role="tab"][data-tab=packages|files|licenses|relationships|document|other]` with `aria-selected` and `.tab-count`, `.tabulator-row`, `[data-role="package-graph"]`, `[data-role="row-menu-open"]`, `[data-role="row-menu"]` with `menu-package-graph`, `menu-scope`, `menu-details`, `menu-show-graph`, `.table-status [data-role="scope-chip"]`, `[data-role="scope-clear"]`, `[data-role="cell-overflow"]`, `[data-role="cell-popup"]`, `[data-role="document-panel"]`, `[data-role="column-filter"][data-filter-column=<column>]`, `form[data-role="filter-popup"]` with `filter-contains`, `filter-all`, `filter-value`, `filter-apply`, `filter-clear`, and in the status line `[data-role="table-shown"]` and `[data-role="filters-clear"]`.

- **The whole recipe in one command.** Run `node scripts/browser-smoke.mjs "$VERIFY_DIR/rich.html" "$VERIFY_DIR/smoke-rich"`. Its `tablePage` and `columnFilter` checks cover the tabs and their rows, a filter that narrows and clears, the bottom inspector, the row menu, the scope chip, and the jump to a scoped graph, at both viewports. It ends with `SMOKE OK`.
- **Tabs.** Click each `[data-role="tab"]`. The clicked tab has `aria-selected="true"`, and the grid shows as many rows as its `.tab-count`, or the first screenful of them.
- **Filter a column.** On Packages click `[data-role="column-filter"][data-filter-column="purpose"]`. One `[data-role="filter-popup"]` opens. Uncheck `[data-role="filter-all"]`, check the first `[data-role="filter-value"]`, and click `[data-role="filter-apply"]`. `[data-role="table-shown"]` shows fewer rows than the total, and the funnel has `aria-pressed="true"`.
- **Clear the filters.** Click `[data-role="filters-clear"]`. Every row is back, and the control is gone.
- **Scope.** Click `[data-role="row-menu-open"]` in the first Packages row, then `[data-role="menu-scope"]`. `.table-status [data-role="scope-chip"]` names the package, and the count of the Files tab equals the file count of that row. Click `[data-role="scope-clear"]`: the chip is gone.
- **Jump.** Click `[data-role="package-graph"]` in a row. `.shell` has `data-page="graph"`, and `#graph-pane [data-role="scope-chip"]` names that package.
- **Popup.** Click a `[data-role="cell-overflow"]` in the notice column. `[data-role="cell-popup"]` lists each value in full. Press Escape: it closes.

`test/tables.test.ts`, `test/table-view.test.ts`, and `test/table-cell.test.ts` cover the derivation of the rows, the filters, and the cells in Node.

## Gotchas

- In a browser the grid is Tabulator with virtual rows, so the DOM holds only the rows near the viewport. Count rows from `.tab-count` or `[data-role="table-shown"]`, not from `.tabulator-row`.
- The Node tests render the same rows as a plain HTML table, because their DOM has no layout. A selector that works there can miss in the browser.
- A dataset package is in the Other tab, not in Packages.
- Only the notice and hashes columns open a popup. Any other long cell is cut short and carries its full text as a tooltip.
- The long or nearly unique columns offer the text filter only: package URL, CPE, download location, identifier, copyright, comment, summary, notice, and hashes.
- The value list of a filter shows the first 300 values. The text narrows it.
- Filters are kept for each tab and are not part of Undo. A scope is part of Undo.
- A press outside the filter popup closes it without moving the focus back to the funnel. `docs/design-070.md` says the focus returns in that case too. The difference is reported and not yet decided.
