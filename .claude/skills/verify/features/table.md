# Table page: tabs, rollups, headings, scope, column filters, table search, and cell editing

The page opens on a table. Six tabs split the document so that every object is in exactly one of them, and a Packages row rolls up what is attached to the package. A column is headed by the SPDX name of what it shows, and the heading is tinted by how much the column is expected to be filled. A user sorts by a heading, filters a column from its funnel, searches inside the shown table, hides columns, scopes the Files and Relationships tabs to one package, jumps from the name of a package, a file, or a license to its graph, and in Edit changes a cell by a double click.

## Sub-features

- `table-tabs` shows Packages, Files, Licenses, Relationships, Document, and Other, each with its row count. The counts add up to the number of objects, with a Relationships row for each pair of a `from` and a `to`.
- `table-packages` rolls up a package in the order of the package fields of SPDX 2.3. The column ids are `name`, `id`, `type`, `version`, `supplier`, `originator`, `download`, `hashes`, `homePage`, `concluded`, `declared`, `copyright`, `purl`, `cpe`, `notice`, `purpose`, `files`, `dependencyCount`, `dependencies`.
- `table-headings` heads a column that shows an SPDX property with the name of that property, such as `software_packageVersion`, `suppliedBy`, `spdxId`, or `type`, and a license column with `hasConcludedLicense` or `hasDeclaredLicense`. The heading is the same in English and in Japanese. A derived column keeps a label that follows the language: CPE, Notice, Files, Dependencies #, Depends on, Kind, Package, Text, Used by, Profile, Summary. The tooltip of a heading gives the label of the interface and the level.
- `table-levels` tints a heading by its level: light red for required, light yellow for recommended, grey for optional, and no tint for a derived column. On Packages required is `name`, `id`, `version`, `supplier`, `concluded`, `declared`, and `copyright`, and recommended is `originator`, `download`, `hashes`, `homePage`, and `purl`. On Licenses the `text` and the `id` column are required, and the first column, the kind, and the use count have no level.
- `table-columns` hides and shows the columns of a grid tab from the Columns icon button of the status line: Packages, Files, Licenses, Relationships, and Other. The Document tab is a panel and has no picker. The first column is always shown. Each tab keeps its own choice, hiding a column clears its filter, and the choice is not saved.
- `table-search` keeps the rows of the shown tab that hold the text of the field beside the Columns button in a cell. Each tab keeps its own text. The tab counts and the graph do not follow it, and it combines with the column filters and with the search of the header. Clearing the field or Escape brings every row back.
- `cell-edit` opens an editor in the cell on a double click in Edit, when the cell shows one single-valued string, number, boolean, or single reference. Enter and a lost focus commit as one history step, Escape cancels, and an unchanged value commits nothing.
- `cell-inspect` selects the row and puts the focus in the field of the inspector when the double-clicked cell holds a list, an object, or a text of several lines. A derived cell, the row menu, and a name that is the link to a graph open no editor: the name of a package, the name of a file, and the first cell of a license.
- `cell-candidates` makes the editor a combobox. An enum property lists the vocabulary of the schema, and any other text property lists the values that the document stores under it, the most frequent first with their counts. Typing narrows the list with prefix matches first. Text outside the list is stored.
- `cell-id-end` cuts the start of an identifier that does not fit its cell, with the ellipsis on the left, so that the end shows. It applies to the `spdxId` column of every grid tab, to a name cell that falls back to the identifier of an unnamed element, and to a chip whose label is the identifier of its element, in the grid and in the Document panel. An identifier that fits stays on the left, and the tooltip holds the whole value.
- `table-document` draws the first SpdxDocument as a panel of keys and values instead of a grid.
- `table-sort` sorts by a clicked heading, ascending first and then alternating. Each tab keeps its own sort, and empty cells sort last.
- `table-popup` opens every value of a notice cell or a hashes cell in a popup. Escape closes it.
- `table-row-menu` opens from the "…" button of a row, a right click, a long press, or the context-menu key.
- `table-scope` narrows Files and Relationships to one package, marks that package's row, and shows a chip that names the scope and clears it.
- `table-jump` opens the Graph page scoped to the package whose name was clicked. The first cell of a Files row and of a Licenses row is the same link, scoped to that file, snippet, or license. A press counts only on the text of the link, 3 CSS pixels in from each end, and a press beside it selects the row. A click from the keyboard always opens the graph. The jump draws the scope from its start: a drill of before the jump does not go on in it, also when the package is already the scope, and that drill comes back with the return.
- `table-return` shows Back to the table in the graph toolbar after such a jump or after Open graph of the row menu. One press opens the table page on the tab of the jump and brings back what the graph showed before the jump: its scope, its depth and drill, its selection, and its camera. The control goes when the scope of the jump is cleared or replaced.
- `table-jump-end` ends the scope of a jump on every other way to the table page: the page switch, a tab of the Sheets menu, and Show in table. The table then shows no chip and no narrowed tab of the jump, a scope of before the jump is the scope again, and the selection stays. Undo brings the scope of the jump back.
- `table-element-scope` is the scope that such a file or license gives. It narrows the graph alone: every tab keeps its rows and its count, the row of the element is marked, and the chip reads `Scope: <name>` in the place of `Package: <name>`.
- `filter-open` opens the filter of a column from its funnel button or from a right click on the heading.
- `filter-apply` keeps the rows whose cell contains the text and has one of the checked values. Filters of several columns combine with AND.
- `filter-mark` marks the funnel and the heading of a filtered column and shows "shown of total" in the status line.
- `filter-clear` clears one column from its popup, or every filter from one control in the status line.
- `table-inspector` fills the inspector along the bottom with the element of the selected row.
- `inspector-spdx2` writes under the SPDX 3 name of a property the SPDX 2.3 field it corresponds to, such as `SPDX 2.3: Package Name` under `name`, where SPDX 2.3 has one.
- `inspector-license` lists the license relationships that start at the selected element, one line for each `hasDeclaredLicense` and `hasConcludedLicense` relationship with the licenses it names and the comment of the relationship under it. The line selects the relationship.

## How to get to it (user POV)

- Open the generated HTML. The Table page is the first screen.
- From the Graph page, choose Table in the header, or Show in table in the property card.

## Driving it with Playwright

Preconditions:

- `.claude/skills/verify/doctor.sh` exits 0.
- `VERIFY_DIR/rich.html` is freshly loaded in Chromium at 1280 by 800.

Handles: `[data-role="tab"][data-tab=packages|files|licenses|relationships|document|other]` with `aria-selected` and `.tab-count`, `.tabulator-row`, `[data-role="package-graph"]`, `[data-role="row-menu-open"]`, `[data-role="row-menu"]` with `menu-package-graph`, `menu-scope`, `menu-details`, `menu-show-graph`, `.table-status [data-role="scope-chip"]`, `[data-role="scope-clear"]`, `[data-role="cell-overflow"]`, `[data-role="cell-popup"]`, `[data-role="document-panel"]`, `[data-role="column-filter"][data-filter-column=<column>]`, `form[data-role="filter-popup"]` with `filter-contains`, `filter-all`, `filter-value`, `filter-apply`, `filter-clear`, in the status line `[data-role="table-shown"]`, `[data-role="filters-clear"]`, `[data-role="columns-open"]`, `[data-role="columns-hidden"]`, and `input[data-role="table-search"]`, the picker `[data-role="column-picker"]` with `input[data-role="column-toggle"][data-column=<column>]`, in the graph toolbar `[data-role="graph-return"]`, and in the inspector `[data-role="spdx2-field"]` and `[data-role="license-relationship"]`., `column-legend`, `columns-all`, and `columns-close`, a heading `.tabulator-col[data-level=required|recommended|optional]` with `.column-title[data-column=<column>]`, a cell `.tabulator-cell[tabulator-field="c-<column>"]`, the editor `input[data-role="cell-editor"]`, and the list `[data-role="combobox-list"]` with `combobox-option`.

- **The whole recipe in one command.** Run `node scripts/browser-smoke.mjs "$VERIFY_DIR/rich.html" "$VERIFY_DIR/smoke-rich"`. Its `tablePage`, `columnFilter`, and `cellEdit` checks cover the tabs and their rows, the end of every cut `spdxId` cell, a filter that narrows and clears, a purpose cell edited through its candidate list and undone, the bottom inspector, the row menu, the scope chip, and the jump to a scoped graph from a package, from a file, and from a license, at both viewports. It ends with `SMOKE OK`. The smoke does not reach the headings, the tints, the column picker, the table search, or the return from a jump.
- **Tabs.** Click each `[data-role="tab"]`. The clicked tab has `aria-selected="true"`, and the grid shows as many rows as its `.tab-count`, or the first screenful of them.
- **Filter a column.** On Packages click `[data-role="column-filter"][data-filter-column="purpose"]`. One `[data-role="filter-popup"]` opens. Uncheck `[data-role="filter-all"]`, check the first `[data-role="filter-value"]`, and click `[data-role="filter-apply"]`. `[data-role="table-shown"]` shows fewer rows than the total, and the funnel has `aria-pressed="true"`.
- **Clear the filters.** Click `[data-role="filters-clear"]`. Every row is back, and the control is gone.
- **Scope.** Click `[data-role="row-menu-open"]` in the first Packages row, then `[data-role="menu-scope"]`. `.table-status [data-role="scope-chip"]` names the package, and the count of the Files tab equals the file count of that row. Click `[data-role="scope-clear"]`: the chip is gone.
- **Jump.** Click `[data-role="package-graph"]` in a row. `.shell` has `data-page="graph"`, and `#graph-pane [data-role="scope-chip"]` names that package.
- **Jump from a file or a license.** On Files, and then on Licenses, click `[data-role="package-graph"]` in the first row. `.shell` has `data-page="graph"`, the chip reads `Scope:` and the text of the clicked cell, and `[data-role="counts"]` shows a few nodes and not the whole document. Go back to Table: the chip is in the status line, the tab counts are those of the whole document, and the row has the class `row-marked`.
- **End of an identifier.** On each grid tab read `.tabulator-cell[tabulator-field="c-id"] .cell-text`. Where `scrollWidth` is larger than `clientWidth`, the right edge of its `bdi` child is inside the cell, the screenshot shows `…` on the left, and `title` equals `textContent`. `fixtures/incomplete-sample.spdx.json` has the unnamed elements: its Packages and Files tabs show such a name link, and its Relationships tab such a chip.
- **Popup.** Click a `[data-role="cell-overflow"]` in the notice column. `[data-role="cell-popup"]` lists each value in full. Press Escape: it closes.
- **Headings.** On Packages read `.column-title` of each `.tabulator-col`. The first five are `name`, `spdxId`, `type`, `software_packageVersion`, `suppliedBy`. Switch to Japanese from Menu: those five are unchanged, and the last three headings are ファイル数, 依存数, 依存先.
- **Levels.** Read `data-level` and the computed background color of `.tabulator-col`. `name` is `required` with `rgb(248, 203, 173)`, `originatedBy` is `recommended` with `rgb(255, 230, 153)`, `type` is `optional` with `rgb(217, 217, 217)`, and the CPE heading has no `data-level`. The colors are those of the light scheme.
- **Column picker.** Click `[data-role="columns-open"]` and uncheck `input[data-role="column-toggle"][data-column="id"]`. The picker stays open, the `spdxId` heading is gone, and `[data-role="columns-hidden"]` says that one column is hidden. Click `[data-role="columns-all"]`: the heading is back. The Licenses tab has a `[data-role="columns-open"]` of its own, and the Document tab shows none.
- **Search in the table.** On Packages type `crypto` into `[data-role="table-search"]`. `[data-role="table-shown"]` reads `Showing 2 of 34` on `rich.html`, and the count of the Packages tab stays 34. Press Escape in the field: it reads `Showing 34 of 34`.
- **Levels on Licenses.** On Licenses read `data-level` of `.tabulator-col`. `c-text` and `c-id` are `required`, and `c-name`, `c-kind`, and `c-usedBy` have none.
- **Return from a jump.** Click `[data-role="package-graph"]` in a Packages row. `[data-role="graph-return"]` is visible before the scope chip. Click it: the control and the chip are gone, and `[data-role="counts"]` shows the whole document again.
- **Jump during a drill.** Set the scope with `menu-scope` of a Packages row, select another row, and click `#inspector [data-role="drill-down"]`: `[data-role="trail-step"]` names that row. Go back to Table and click `[data-role="package-graph"]` of the scope package: no `trail-step` is left, `[data-role="counts"]` is that of the scoped graph, and `[data-role="graph-return"]` is visible. Click it, and then Graph: the `trail-step` is back. `menu-package-graph` of the row menu and the name link of another package do the same.
- **Inspector lines.** Click the `c-type` cell of the first Packages row of `rich.html`. The first `#inspector [data-role="spdx2-field"]` reads `SPDX 2.3: SPDX Identifier`, and `#inspector [data-role="license-relationship"]` reads `hasDeclaredLicense: GPL-2.0-only`. Click that line: the inspector shows the relationship, where the comment is a property.
- **Edit a cell.** In Edit double-click `.tabulator-cell[tabulator-field="c-homePage"]` of the first row. The focus is in `input[data-role="cell-editor"]`, whose `aria-label` is `Edit: software_homePage`. Type a URL and press Enter. The cell shows it, `[data-role="unsaved"]` is visible, and Save HTML writes it to `#spdx-data`. Press Escape in a second editor: the cell keeps its value.
- **Candidates.** In Edit double-click a `c-purpose` cell. `[data-role="combobox-option"]` lists the purposes of the schema. Type `ins`: the first option is `install`. Click it: the cell and `#inspector [data-key="software_primaryPurpose"]` hold `install`.
- **A cell of the inspector.** In Edit double-click a `c-hashes` cell. No editor opens in the cell, the row is selected, and the focus is in `#inspector [data-key="verifiedUsing"]`.

`test/tables.test.ts`, `test/table-view.test.ts`, and `test/table-cell.test.ts` cover the derivation of the rows, the headings, the levels, the picker, the filters, and the cells in Node. `test/cell-edit.test.ts` and `test/suggest.test.ts` cover the cell editor and the candidates.

## Gotchas

- In a browser the grid is Tabulator with virtual rows, so the DOM holds only the rows near the viewport. Count rows from `.tab-count` or `[data-role="table-shown"]`, not from `.tabulator-row`.
- The Node tests render the same rows as a plain HTML table, because their DOM has no layout. A selector that works there can miss in the browser.
- A dataset package is in the Other tab, not in Packages.
- Only the notice and hashes columns open a popup. Any other long cell is cut short and carries its full text as a tooltip. An identifier is cut at its start, and every other text at its end.
- The long or nearly unique columns offer the text filter only: package URL, CPE, download location, home page, identifier, copyright, comment, summary, notice, and hashes.
- A column is addressed by its id, not by its heading: the `spdxId` column is `data-column="id"` and `tabulator-field="c-id"`, and the `software_packageVersion` column is `version`.
- The tint says which columns to fill. It checks nothing: the validation lists judge the document.
- The link in the first cell keeps the role `package-graph` on all three tabs. On Files and Licenses it names a file or a license.
- The name of a file and the expression of a license are edited in the inspector. A double click on the link opens no editor.
- The comment on a license is not a column. It is the `comment` of the license relationship: read it in the inspector of the package, and edit it on the relationship.
- The search of the table reads the cells of the shown tab. The search of the header reads the whole document and changes the tab counts and the graph.
- Back to the table is not Back. Back leaves one level of a drill, and the return undoes the jump from the table.
- A scope chip on the table page after a jump is a bug. Only Show only this package in the tables of the row menu, or Undo, puts a scope on the table.
- `#spdx-data` holds the document as the file was written. An edit reaches it through Save HTML, so check an edit on the screen in the cell or the inspector, or in the saved file.
- The first of two quick clicks selects the row, and Tabulator may draw the row again. Use the `dblclick` of Playwright on the cell, not two clicks.
- The value list of a filter shows the first 300 values. The text narrows it.
- Filters are kept for each tab and are not part of Undo. A scope is part of Undo.
- The value list of a column filter cuts an identifier at its end. `docs/decisions.tsv` holds this as an open row.
- A press outside the filter popup closes it without moving the focus back to the funnel. `docs/decisions.tsv` holds this as an open row.
