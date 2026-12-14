# Page shell, validation, and saving

The generated page opens on the table in View mode. Its header switches between the Table and Graph pages, searches, switches between View and Edit, and saves. A details panel holds the inspector and the validation lists. Save JSON-LD downloads the edited document, and Save HTML downloads the whole page with that document inside. Save as writes that page to a file that the user chooses. An edited document is saved with a new identity.

## Sub-features

- `shell-start` opens on the Table page, on the Packages tab, in View mode, in the language of `<html lang>`. A page of `--view graph` opens on the Graph page, and `cli.md` holds the recipe of `--view`.
- `shell-pages` switches between Table and Graph and keeps the selection. The graph is drawn when its page is first shown.
- `shell-menu` opens a panel over the page. Its upper part is a navigation menu in five groups: the two pages, the seven sheets, the actions (Search, Create Element, Create Relationship, Validation), the two saves, and About (Licenses). An entry does what its control does, and the panel closes behind it. Escape closes the panel and returns the focus to Menu. Folding the header closes the panel too, and opening the panel closes the notice that offers Edit. Create Element and Create Relationship are shown in Edit only.
- `shell-licenses` opens a dialog from the Licenses entry of Menu. Every page has the entry, including a page of `--edit off`, a page of `--view table`, and a page of `--view graph`. The dialog has four sections: this tool, the bundled libraries, the color themes, and the data. Each library shows its name, its version, its license, how it reaches the page, its full license text, and the legal notices that its source holds. The dialog has no link, and its labels follow the language buttons. Its close button closes it, and so does Escape.
- `shell-menu-settings` keeps the settings in the lower part of the panel, which stays open while they change: the type filter, the layout, the language buttons, the switch for the details panel, About, and Shortcuts.
- `shell-title` shows the title of the page at the left of the header, which is `spdx3tohtml` or the text of `--title`, and before it the image of `--icon` when the page has one.
- `shell-header-fold` folds the toolbar of the header to a thin bar from the button at its right end. The bar keeps the control, the title, and the mark of unsaved changes. The fold holds across pages, selections, and a change of language, and it closes an open Menu panel. It is not a step of the history and is not saved.
- `shell-lang` switches every label between English and Japanese and leaves the document unchanged.
- `shell-panel` shows the details panel along the bottom on the Table page. On the Graph page it is a side column, shown in Edit mode or when the Menu switch is on. Below 720 pixels of width it sits under the page.
- `shell-panel-fold` folds the details panel to a thin bar along the bottom of either page. The bar holds the fold control and the name and the class of the selected element. A selection does not open a folded panel. A request that names the panel does: a double click on a cell that the inspector edits, Edit in the property card, the Validation entry of Menu, and turning the Menu switch on.
- `shell-search` filters 200 milliseconds after the last keystroke, by a case-insensitive partial match on string, number, and boolean properties.
- `validation-schema` lists what the bundled SPDX 3.0.1 JSON Schema rejects. A row that names `/@graph/<n>` selects that object. An issue at the root, such as an unknown root key, is listed beside the issues inside `@graph`.
- `validation-model` lists, under its own heading, each element that lacks a property the SPDX 3.0.1 model makes mandatory for its class, or holds more values than the model allows. An element written inline inside another object is checked too. A row selects its element, or the top-level object that encloses an inline one. A document with no such element shows one line that says so.
- `validation-nonblocking` lets a document with issues in either list be edited and saved.
- `save-json` downloads `<stem>.json`: the document as JSON indented by two spaces, with the root keys, the `@graph` order, and unknown properties kept.
- `save-html` downloads `<stem>.html`: the same page with the current document embedded, opening in the language that was on screen. With no edit and the language unchanged, the file is byte-identical to the one the command wrote.
- `save-as` writes the page with its edits to a file that the user chooses, from the disk button of the header and from Ctrl+S or Command+S. Each save opens the save picker of the browser, and a browser without one downloads the file. The proposed name is the name of the open file. An edited document takes `.edited`, and a stem that ends with `.edited` or `.edited-N` takes the next number. After the save a dialog offers to open the saved file, or to reopen it when the save went over the file that the page was opened from.
- `save-identity` writes an edited document with a new identity, in every save: a new CreationInfo with the time of the save and spdx3tohtml as its tool, an identifier of the SpdxDocument and of every Sbom that ends with `.edited` or the next number, and the former identifier in the comment of the CreationInfo. An element created in the page names the new CreationInfo. The document of the page is not changed, and a document that was not edited is written byte for byte.
- `save-notice` says after such a save, across the page, that the document was saved as an edited one, with its new identifier. When the document holds a `verifiedUsing` it adds that hashes and verification codes may no longer match and names `spdx3tohtml rehash`. It stays until it is closed or the document is edited again.
- `save-leave` asks before the tab closes or reloads while changes are unsaved.
- `save-stem` derives the file name from the page title: characters outside letters, digits, `.`, `_`, and `-` become `-`, the result is cut to 80 characters, and an empty result becomes `spdx3tohtml`.
- `save-unsaved` shows the unsaved mark while the document differs from the one last saved. Either save clears it, and so does an Undo back to the saved document.

## How to get to it (user POV)

- Open the generated HTML file in a browser.
- Use the header: Menu, Table, Graph, the search field, View, Edit, Undo, Redo, Save as, Save JSON-LD, Save HTML, and the fold of the header at its right end.
- Press Ctrl+S, or Command+S on a Mac, for Save as.
- Open Menu and choose an entry to reach a page, a sheet, the search field, a dialog, the validation lists, the licenses, or a save.
- Use the control at the start of the details panel to fold it and to open it.
- Read the validation lists in the details panel, below the inspector on the Graph page and beside it on the Table page.

## Driving it with Playwright

Preconditions:

- `.claude/skills/verify/doctor.sh` exits 0.
- `VERIFY_DIR/titled.html` was written by `node dist/cli.js fixtures/example13.spdx3.json -o "$VERIFY_DIR/titled.html" -t "My SBOM/v1"`.
- The page is freshly loaded in Chromium at 1280 by 800.

Handles: `.shell[data-page]`, `.shell[data-mode]`, `.shell[data-side=on|off]`, `#side`, `#inspector`, `#validation`, and the `data-role` values `menu`, `page-table`, `page-graph`, `search`, `mode-view`, `mode-edit`, `undo`, `redo`, `save-json`, `save-html`, `unsaved`, `side-toggle`, `lang` (with `button[data-lang=en|ja]`), `schema-issues`, `issue`, `model-issues`, `model-issue`, the panel `menu-panel` with `menu-nav`, `menu-settings`, `menu-page-table`, `menu-page-graph`, `menu-tab` (with `data-sheet=packages|files|licenses|relationships|document|other`), `menu-search`, `menu-open-element`, `menu-open-relationship`, `menu-validation`, `menu-save-json`, `menu-save-html`, `menu-licenses`, `license-dialog` (a `dialog[data-role="license-dialog"]`) with `license-close`, and for the fold `.shell[data-collapsed=on|off]`, `side-bar`, `side-collapse` with `aria-expanded`, and `side-label`, for the header `.shell[data-header=open|folded]`, `header-collapse` with `aria-expanded`, `app-title`, and `app-icon`, and for Save as `save-as`, `dialog[data-role="saved-dialog"]` with `saved-text`, `saved-open`, and `saved-decline`, and `save-notice` with `save-notice-text` and `save-notice-close`.

- **Start.** Load the file. `.shell` has `data-page="table"` and `data-mode="view"`, and `#side` lies below the grid.
- **Validation lists.** Read `#validation`. It holds exactly one `[data-role="schema-issues"]` and one `[data-role="model-issues"]`. On `rich.html` and `agl.html` neither holds a button.
- **Model issue appears and selects.** In Edit mode select a package row, remove its `name` with the remove button of that property, and read `#validation`. One `button[data-role="model-issue"]` names the class, the identifier, and `name`. Click it: the inspector shows that package. Undo restores the name and the button disappears.
- **Jump from an issue.** Write `incomplete.html` from `fixtures/incomplete-sample.spdx.json` and run `node scripts/browser-smoke.mjs "$VERIFY_DIR/incomplete.html" "$VERIFY_DIR/smoke-jump" jump`. Repeat with a page written with `--view table` and with one written with `--view graph`. A click on a row of either list selects the row of its element on the table, or centers its node on the graph. An object that the graph does not draw gets a line in `[data-role="bulk-status"]`. An issue at the root opens the Document tab and focuses `[data-root-field]` of the property that it names.
- **Unsaved mark.** In Edit mode change `#inspector textarea[data-key="name"]` and leave the field. `[data-role="unsaved"]` is visible. Click `[data-role="undo"]`: it is hidden. Click `[data-role="redo"]`: it is visible again.
- **Menu navigates and closes.** Click `[data-role="menu"]`: `[data-role="menu-panel"]` is visible, the grid below keeps its place, and the focus is on the first entry. Click `[data-role="menu-tab"][data-sheet="files"]`: the panel is hidden and the Files tab has `aria-selected="true"`. Open Menu and click `[data-role="menu-page-graph"]`: `.shell` has `data-page="graph"`. Open Menu and click `[data-role="menu-search"]`: the focus is in `[data-role="search"]`. Open Menu and click `[data-role="menu-validation"]`: `.shell` has `data-side="on"`. Open Menu and press Escape: the panel is hidden and the focus is on `[data-role="menu"]`.
- **Licenses.** Click `[data-role="menu"]` and `[data-role="menu-licenses"]`: `dialog[data-role="license-dialog"]` is open, `[data-role="menu-panel"]` is hidden, and the text of the dialog holds `Permission is hereby granted, free of charge`, `Yuxi (Evan) You`, and `Kazuyoshi Akiyama`. The dialog holds no `a` element. Read its `h2`. Click `[data-role="license-close"]`: the dialog is closed. Open Menu, click `button[data-lang="ja"]`, and click `[data-role="menu-licenses"]`: the `h2` differs from the one read before, and the text still holds `Permission is hereby granted, free of charge`. Press Escape: the dialog is closed. Repeat on a page written with `--edit off`, on one written with `--view table`, and on one written with `--view graph`.
- **Menu in Edit.** In View `[data-role="menu-open-relationship"]` is not visible. Click `[data-role="mode-edit"]`, open Menu, and click it: `dialog[data-role="relationship-dialog"]` is open and the panel is hidden.
- **Fold the panel.** On the Table page click `[data-role="side-collapse"]`. `.shell` has `data-collapsed="on"`, `#side` is about 40 pixels high, `#inspector` is not visible, and the grid is taller. Click a row: `data-collapsed` stays `on`, and `[data-role="side-label"]` names the row and its class. Click `[data-role="page-graph"]` and `[data-role="mode-edit"]`: the panel is still the bar along the bottom, and the canvas has the whole width. Click `[data-role="side-collapse"]`: `#inspector` is visible in the side column.
- **Fold the header.** Click `[data-role="header-collapse"]`. `.shell` has `data-header="folded"`, the control has `aria-expanded="false"`, the header is about 30 pixels high, `[data-role="search"]` is not visible, and the title is. Click it again: `data-header` is `open`.
- **Title and icon.** Write a page with `-t "S-BOMB" --icon examples/s-bomb-icon.png`. `[data-role="app-title"]` reads `S-BOMB`, `document.title` is `S-BOMB`, and `header h1 img[data-role="app-icon"]` has a `naturalWidth` of 256 and a `src` that starts with `data:image/png`. A page without `--icon` has no `[data-role="app-icon"]`.
- **Save as.** In Edit change a name, then press Ctrl+S. Chromium under Playwright has no user to answer the save picker, so drive the download path: before the page loads, delete `window.showSaveFilePicker` with `page.addInitScript`. The download is named after the open file with `.edited` before `.html`, `dialog[data-role="saved-dialog"]` opens, and `[data-role="save-notice-text"]` names the new identifier, which ends with `.edited`. The downloaded file holds an SpdxDocument with that identifier and a CreationInfo whose comment names the former one.
- **Language.** Click `[data-role="menu"]`, then `[data-role="lang"] button[data-lang="ja"]`. `<html lang>` is `ja`, the labels are Japanese, and `#spdx-data` is unchanged.
- **Save JSON-LD.** Wait for the download event and click `[data-role="save-json"]`. The suggested file name is `My-SBOM-v1.json`, the file parses as JSON with the edited name in `@graph`, and the unsaved mark is hidden.
- **Save HTML.** Wait for the download event and click `[data-role="save-html"]`. The file name is `My-SBOM-v1.html`. Open the downloaded file: it starts on the Table page, in Japanese, and `#spdx-data` holds the edited name.
- **Save HTML reproduces the file.** Load a page, click `[data-role="save-html"]` without any other action, and compare the download with the loaded file byte by byte. They are equal.
- **Details panel on the graph.** In View mode click `[data-role="page-graph"]`. `.shell` has `data-side="off"`. Open Menu and check `[data-role="side-toggle"]`: it becomes `on`.
- **Narrow screen.** Repeat the start at 390 by 844. `#side` sits under the page.

`scripts/browser-smoke.mjs` checks the two validation lists, the start page, and the layout of the open inspector at both viewports. It does not reach the navigation entries of Menu, the folds, or Save as. Its `tablePage` check fails on any `img` in the page except the icon of `--icon` in the header. `test/notices.test.ts` covers in Node the notices in the page of each mode, and the Licenses entry with its dialog. `test/save-as.test.ts`, `test/stamp.test.ts`, and `test/theme.test.ts` cover Save as, the new identity, and the title and the icon in Node. `test/view.test.ts`, `test/review-view.test.ts`, `test/history.test.ts`, `test/validate.test.ts`, and `test/conformance.test.ts` cover the logic in Node.

## Gotchas

- The license dialog is modal. Close it before a click on Menu or on the page.
- Save JSON-LD writes a `.json` name, not `.jsonld`.
- A sheet entry of Menu carries `data-sheet`, and a tab button of the table carries `data-tab`. The row menu of the table uses other `menu-` roles: `menu-package-graph`, `menu-scope`, `menu-details`, and `menu-show-graph`.
- A language button and the other settings leave the Menu panel open. Close it with Menu or Escape before a click on the page under it.
- The folds and the hidden columns belong to the screen. A reload or a saved HTML file starts with the header and the panel open and every column shown.
- Save JSON-LD and Save HTML of an edited document also write the new identity, so the `spdxId` of the SpdxDocument in the saved file differs from the one on the screen. Undo back to the document that was read gives the original bytes again.
- No save changes a hash or a verification code. `spdx3tohtml rehash` computes the package verification codes again, and `cli.md` has its recipe.
- A saved page keeps the theme and the icon of the page, because both are in the HTML that the page writes again.
- On the Graph page in View the details panel is off, so the folded bar is not shown either until Edit or the Menu switch turns the panel on.
- A number written as `1.0` in the input is saved as `1`. That is JSON, not a lost edit.
- The buttons show icons. Their names are in `title` and `aria-label`, and they follow the language, so select by `data-role`.
- The two validation lists never repeat each other: a property that the schema already requires is reported only in the schema list.
- The model list judges cardinality, not content. A created element carries placeholders such as `TODO`, and it raises no issue.
- The messages of the schema list are the validator's English text in both languages.
- A document from another tool can raise many model issues, one button each. That is the purpose of the list.
