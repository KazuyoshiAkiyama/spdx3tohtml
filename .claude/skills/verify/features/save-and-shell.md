# Page shell, validation, and saving

The generated page opens on the table in View mode. Its header switches between the Table and Graph pages, searches, switches between View and Edit, and saves. A details panel holds the inspector and the validation lists. Save JSON-LD downloads the edited document, and Save HTML downloads the whole page with that document inside.

## Sub-features

- `shell-start` opens on the Table page, on the Packages tab, in View mode, in the language of `<html lang>`.
- `shell-pages` switches between Table and Graph and keeps the selection. The graph is drawn when its page is first shown.
- `shell-menu` opens a panel over the page. Its upper part is a navigation menu in four groups: the two pages, the six sheets, the actions (Search, Create Element, Create Relationship, Validation), and the two saves. An entry does what its control does, and the panel closes behind it. Escape closes the panel and returns the focus to Menu. Create Element and Create Relationship are shown in Edit only.
- `shell-menu-settings` keeps the settings in the lower part of the panel, which stays open while they change: the type filter, the layout, the language buttons, the switch for the details panel, About, and Shortcuts.
- `shell-lang` switches every label between English and Japanese and leaves the document unchanged.
- `shell-panel` shows the details panel along the bottom on the Table page. On the Graph page it is a side column, shown in Edit mode or when the Menu switch is on. Below 720 pixels of width it sits under the page.
- `shell-panel-fold` folds the details panel to a thin bar along the bottom of either page. The bar holds the fold control and the name and the class of the selected element. A selection does not open a folded panel. A request that names the panel does: a double click on a cell that the inspector edits, Edit in the property card, the Validation entry of Menu, and turning the Menu switch on.
- `shell-search` filters 200 milliseconds after the last keystroke, by a case-insensitive partial match on string, number, and boolean properties.
- `validation-schema` lists what the bundled SPDX 3.0.1 JSON Schema rejects. A row that names `/@graph/<n>` selects that object. An issue at the root, such as an unknown root key, is listed beside the issues inside `@graph`.
- `validation-model` lists, under its own heading, each element that lacks a property the SPDX 3.0.1 model makes mandatory for its class, or holds more values than the model allows. An element written inline inside another object is checked too. A row selects its element, or the top-level object that encloses an inline one. A document with no such element shows one line that says so.
- `validation-nonblocking` lets a document with issues in either list be edited and saved.
- `save-json` downloads `<stem>.json`: the document as JSON indented by two spaces, with the root keys, the `@graph` order, and unknown properties kept.
- `save-html` downloads `<stem>.html`: the same page with the current document embedded, opening in the language that was on screen. With no edit and the language unchanged, the file is byte-identical to the one the command wrote.
- `save-stem` derives the file name from the page title: characters outside letters, digits, `.`, `_`, and `-` become `-`, the result is cut to 80 characters, and an empty result becomes `spdx3tohtml`.
- `save-unsaved` shows the unsaved mark while the document differs from the one last saved. Either save clears it, and so does an Undo back to the saved document.

## How to get to it (user POV)

- Open the generated HTML file in a browser.
- Use the header: Menu, Table, Graph, the search field, View, Edit, Undo, Redo, Save JSON-LD, Save HTML.
- Open Menu and choose an entry to reach a page, a sheet, the search field, a dialog, the validation lists, or a save.
- Use the control at the start of the details panel to fold it and to open it.
- Read the validation lists in the details panel, below the inspector on the Graph page and beside it on the Table page.

## Driving it with Playwright

Preconditions:

- `.claude/skills/verify/doctor.sh` exits 0.
- `VERIFY_DIR/titled.html` was written by `node dist/cli.js fixtures/example13.spdx3.json -o "$VERIFY_DIR/titled.html" -t "My SBOM/v1"`.
- The page is freshly loaded in Chromium at 1280 by 800.

Handles: `.shell[data-page]`, `.shell[data-mode]`, `.shell[data-side=on|off]`, `#side`, `#inspector`, `#validation`, and the `data-role` values `menu`, `page-table`, `page-graph`, `search`, `mode-view`, `mode-edit`, `undo`, `redo`, `save-json`, `save-html`, `unsaved`, `side-toggle`, `lang` (with `button[data-lang=en|ja]`), `schema-issues`, `issue`, `model-issues`, `model-issue`, the panel `menu-panel` with `menu-nav`, `menu-settings`, `menu-page-table`, `menu-page-graph`, `menu-tab` (with `data-sheet=packages|files|licenses|relationships|document|other`), `menu-search`, `menu-open-element`, `menu-open-relationship`, `menu-validation`, `menu-save-json`, `menu-save-html`, and for the fold `.shell[data-collapsed=on|off]`, `side-bar`, `side-collapse` with `aria-expanded`, and `side-label`.

- **Start.** Load the file. `.shell` has `data-page="table"` and `data-mode="view"`, and `#side` lies below the grid.
- **Validation lists.** Read `#validation`. It holds exactly one `[data-role="schema-issues"]` and one `[data-role="model-issues"]`. On `rich.html` and `agl.html` neither holds a button.
- **Model issue appears and selects.** In Edit mode select a package row, remove its `name` with the remove button of that property, and read `#validation`. One `button[data-role="model-issue"]` names the class, the identifier, and `name`. Click it: the inspector shows that package. Undo restores the name and the button disappears.
- **Unsaved mark.** In Edit mode change `#inspector textarea[data-key="name"]` and leave the field. `[data-role="unsaved"]` is visible. Click `[data-role="undo"]`: it is hidden. Click `[data-role="redo"]`: it is visible again.
- **Menu navigates and closes.** Click `[data-role="menu"]`: `[data-role="menu-panel"]` is visible, the grid below keeps its place, and the focus is on the first entry. Click `[data-role="menu-tab"][data-sheet="files"]`: the panel is hidden and the Files tab has `aria-selected="true"`. Open Menu and click `[data-role="menu-page-graph"]`: `.shell` has `data-page="graph"`. Open Menu and click `[data-role="menu-search"]`: the focus is in `[data-role="search"]`. Open Menu and click `[data-role="menu-validation"]`: `.shell` has `data-side="on"`. Open Menu and press Escape: the panel is hidden and the focus is on `[data-role="menu"]`.
- **Menu in Edit.** In View `[data-role="menu-open-relationship"]` is not visible. Click `[data-role="mode-edit"]`, open Menu, and click it: `dialog[data-role="relationship-dialog"]` is open and the panel is hidden.
- **Fold the panel.** On the Table page click `[data-role="side-collapse"]`. `.shell` has `data-collapsed="on"`, `#side` is about 40 pixels high, `#inspector` is not visible, and the grid is taller. Click a row: `data-collapsed` stays `on`, and `[data-role="side-label"]` names the row and its class. Click `[data-role="page-graph"]` and `[data-role="mode-edit"]`: the panel is still the bar along the bottom, and the canvas has the whole width. Click `[data-role="side-collapse"]`: `#inspector` is visible in the side column.
- **Language.** Click `[data-role="menu"]`, then `[data-role="lang"] button[data-lang="ja"]`. `<html lang>` is `ja`, the labels are Japanese, and `#spdx-data` is unchanged.
- **Save JSON-LD.** Wait for the download event and click `[data-role="save-json"]`. The suggested file name is `My-SBOM-v1.json`, the file parses as JSON with the edited name in `@graph`, and the unsaved mark is hidden.
- **Save HTML.** Wait for the download event and click `[data-role="save-html"]`. The file name is `My-SBOM-v1.html`. Open the downloaded file: it starts on the Table page, in Japanese, and `#spdx-data` holds the edited name.
- **Save HTML reproduces the file.** Load a page, click `[data-role="save-html"]` without any other action, and compare the download with the loaded file byte by byte. They are equal.
- **Details panel on the graph.** In View mode click `[data-role="page-graph"]`. `.shell` has `data-side="off"`. Open Menu and check `[data-role="side-toggle"]`: it becomes `on`.
- **Narrow screen.** Repeat the start at 390 by 844. `#side` sits under the page.

`scripts/browser-smoke.mjs` checks the two validation lists, the start page, and the layout of the open inspector at both viewports. It does not reach the navigation entries of Menu or the fold. `test/view.test.ts`, `test/review-view.test.ts`, `test/history.test.ts`, `test/validate.test.ts`, and `test/conformance.test.ts` cover the logic in Node.

## Gotchas

- Save JSON-LD writes a `.json` name, not `.jsonld`.
- A sheet entry of Menu carries `data-sheet`, and a tab button of the table carries `data-tab`. The row menu of the table uses other `menu-` roles: `menu-package-graph`, `menu-scope`, `menu-details`, and `menu-show-graph`.
- A language button and the other settings leave the Menu panel open. Close it with Menu or Escape before a click on the page under it.
- The fold and the hidden columns belong to the screen. A reload or a saved HTML file starts with the panel open and every column shown.
- On the Graph page in View the details panel is off, so the folded bar is not shown either until Edit or the Menu switch turns the panel on.
- A number written as `1.0` in the input is saved as `1`. That is JSON, not a lost edit.
- The buttons show icons. Their names are in `title` and `aria-label`, and they follow the language, so select by `data-role`.
- The two validation lists never repeat each other: a property that the schema already requires is reported only in the schema list.
- The model list judges cardinality, not content. A created element carries placeholders such as `TODO`, and it raises no issue.
- The messages of the schema list are the validator's English text in both languages.
- A document from another tool can raise many model issues, one button each. That is the purpose of the list.
