# Vulnerabilities and OpenVEX statements

A user runs `spdx3tohtml` with one or more `--vex <file>` options and reads, in the same HTML file as the SBOM, which vulnerabilities affect each package and which do not. The Vulnerabilities tab lists one row for each pair of a vulnerability and a product, and the Packages tab shows a status badge for each package. The statements come from the Security elements of the document and from the OpenVEX files. `docs/cli.md` is the reference for a user.

## Sub-features

- `vex-option` reads each `--vex <file>` as OpenVEX 0.2.x and writes the statements into the page as JSON in `#vex-statements`, with the base name of the file as their source. A page written without the option has no such tag.
- `vex-errors` exits 2 with one line and writes no page for a file that cannot be read, is not JSON, is not OpenVEX, has the version 0.0.1, or contains a status that OpenVEX does not have. `--view graph` with `--vex` exits 2. `--vex` without a value and `rehash --vex` exit 1.
- `vex-tab` shows the Vulnerabilities tab right after Packages, with its row count. The tab is there when the page has no vulnerability. Its Japanese name is 脆弱性. The count is the number of rows, and a row is one pair of a vulnerability and a product.
- `vex-rows` gives each row the vulnerability, the product, the status of the last claim, the claims that it overrides with a warning mark on the first, the justification, the details, the assessments, the source, and the identifier. The status is always written out, and a badge colors it.
- `vex-last-claim` makes the last claim win. The claims of the document come first, then the files in the order given, each in the order of its statements. A judgment of the page comes after all of them. A saved judgment comes after the statements that are not newer than its `security_modifiedTime`.
- `vex-aliases` joins statements and vulnerabilities through the aliases of every file, in any order. An alias never joins two CVE identifiers.
- `vex-withdrawn` leaves out an assessment of the document that has a `security_withdrawnTime`. Its vulnerability keeps a row.
- `vex-status-filter` filters the Status column from its funnel, with the same popup as every other column.
- `vex-badges` shows, in the VEX column of a Packages row, which is there only when a configuration names `vex`, one badge for each status of the package with its number of vulnerabilities, the most severe first: `affected`, `under_investigation`, `fixed`, `not_affected`. The column filters like any other. A badge is a link: it makes the package the scope of the tables and marks the first row with that status.
- `vex-package-findings` lists, in the Vulnerabilities column of a Packages row, the vulnerabilities of the package with their statuses, the most severe first. The first line, `[data-role="package-findings-total"]`, gives the total and the number without a status, also when that number is 0. Each entry is a link to its row of the Vulnerabilities tab, which is marked, in view, and focused. The cell shows three entries, and `+N` opens the tab narrowed to the package. An entry that is only in an OpenVEX file marks its row and clears the details panel.
- `vex-follow` opens the graph of a package from the product of a row, and on a page of `--view table` selects the package in the details panel.
- `vex-unmatched` writes a product that matches no package as text with an Unmatched mark, and writes one warning line for each such product on standard error, in the order of the files, their statements, and their products: `Warning: <file>: <product> matches no package`. Each line names the product as its statement wrote it, so two spellings of one package URL get two lines. A product that has no package URL and no `@id` has no name, and its line reads `a product without a package URL matches no package`.
- `vex-no-element` gives a row that is only in an OpenVEX file no element to select. A click marks the row, with `aria-selected="true"` and its `row` in the hash, and clears the details panel, and a right click opens no row menu. The search finds the row, and a type filter hides it.
- `vex-judge` sets the status of a vulnerability in a package, in Edit mode. `card-judge` and `card-add-judgment` of the package tree, and `details-judge` and `details-add-judgment` of the details panel of a vulnerability, open `dialog[data-role="judgment-dialog"]`. It shows only the fields of the chosen status, and refuses `affected` without an action statement and `not_affected` without a reason. Saving without a change is no edit. A judgment is one step of the history, changes the colors at once, and Export JSON-LD writes it as an assessment of the class of the status. In View mode the buttons show the notice about Edit mode. A page of `--edit off` or `--diff` has no such buttons.
- `vex-packages` lists in the details panel of a vulnerability its packages with their statuses, under `[data-role="details-packages"]`.
- `vex-no-edit` has no editor in the tab: a double click on a cell opens none, in Edit mode as in View mode.
- `vex-export` keeps the statements that nobody judged out of the document. Export JSON-LD writes the document as the command read it, with no OpenVEX data and no new identity, and the page is not marked as edited. Export HTML keeps `#vex-statements`.

## How to get to it (user POV)

- Run `spdx3tohtml <sbom> --vex <file>`, and open the HTML.
- Choose the Vulnerabilities tab next to Packages, or the Vulnerabilities entry of Menu.

## Driving it with Playwright

These are the preconditions.

- `.claude/skills/verify/doctor.sh` exits 0.
- `VERIFY_DIR/vex.html` is written with `node "$REPO/dist/cli.js" "$REPO/fixtures/vex/sbom.spdx.json" --vex "$REPO/fixtures/vex/vendor.openvex.json" --vex "$REPO/fixtures/vex/distributor.openvex.json" -o "$VERIFY_DIR/vex.html"`. The command writes three `Warning:` lines on standard error and exits 0.
- The page is loaded in Chromium at 1280 by 800.

Handles: `[data-role="tab"][data-tab=vulnerabilities]` with `.tab-count`, a cell `.tabulator-cell[tabulator-field="c-<column>"]` with the columns `vulnerability`, `status`, `conflict`, `product`, `justification`, `details`, `comment`, `assessments`, `source`, and `id`, `.vex-badge[data-status]`, `.mark-unmatched`, `[data-role="column-filter"][data-filter-column=status]`, `[data-role="filter-popup"]`, `dialog[data-role="judgment-dialog"]` with `judgment-search`, `judgment-choice`, `judgment-status`, `judgment-justification`, `judgment-impact`, `judgment-action`, `judgment-notes`, `judgment-error`, `judgment-cancel`, and `judgment-save`, `[data-role="card-judge"]`, `[data-role="card-add-judgment"]`, `[data-role="details-packages"]`, `[data-role="details-judge"]`, `[data-role="details-add-judgment"]`, `[data-role="package-graph"]` in the product cell, `[data-role="package-finding"]`, `[data-role="package-findings-more"]` and `[data-role="package-findings"]` (a badge) in a Packages row, and `#vex-statements`.

- **Tab.** The tab list is `packages`, `vulnerabilities`, `files`, `licenses`, `relationships`, `document`, `other`. `.tab-count` of the tab reads 13, and the grid has 13 rows.
- **Last claim.** The row of `CVE-2026-1001` and `alpha` shows `not_affected`, and its Conflict cell starts with the warning mark and `affected · vendor.openvex.json`. Give the files in the other order and the row shows `affected`.
- **Filter.** Click the funnel of Status, uncheck All, check `affected`, and click Apply. Every remaining row has a `.vex-badge` with `data-status="affected"`, and two rows remain.
- **From a package.** In Packages scroll to the Vulnerabilities column. The row of `alpha` has three entries, `CVE-2026-2001 under_investigation`, `CVE-2026-1002 fixed`, and `CVE-2026-1001 not_affected`, and none is cut off. Its first line reads `Total 3 · No status 0`, and the line of `epsilon` reads `Total 1 · No status 1`. Click the first. The Vulnerabilities tab opens, one row has `aria-selected="true"`, its product is `alpha`, and it lies inside the grid.
- **Unmatched.** The row of `CVE-2026-1002` and `pkg:npm/zeta` has `.mark-unmatched` and no `[data-role="package-graph"]`.
- **A row that is only in an OpenVEX file.** Click the Status cell of the row of `CVE-2026-2001`. The row has `aria-selected="true"`, `location.hash` contains `row=`, and `#details-panel` says that no object is selected. Right-click the cell: no `[data-role="row-menu"]` opens. In Edit mode, a double click on a cell of the tab opens no `input[data-role="cell-editor"]`. Type `CVE-2026-2001` into `[data-role="search"]` and press Enter: `[data-role="table-shown"]` reads `Showing 1 of 13`.
- **Follow.** Click `[data-role="package-graph"]` in the product cell of a matched row. `.shell` has `data-shown-view="graph"`. The Table switch of the header returns to the grid. On a page written with `--view table`, which has no `[data-role="graph-view"]`, the click keeps the Vulnerabilities tab and shows the package in `#details-panel`.
- **Judgment.** In the package tree, choose the card of a package with an `affected` vulnerability, switch to Edit mode, and click `card-judge` of its row. Choose `not_affected`, and click `judgment-save`: `judgment-error` has a text. Choose a justification and save again: the dialog closes, the focus is on the button of the row, and the card has another `data-impact`. Undo and Redo switch between the two. Export JSON-LD: the assessment has the class `security_VexNotAffectedVulnAssessmentRelationship`, and its CreationInfo has a comment that starts with `Edited with spdx3tohtml`. Export HTML, open the file, and the row shows the same.
- **Exported data.** On a page without an edit, click Export JSON-LD and read the file: it contains no `CVE-2026-2001`, which is only in an OpenVEX file, and neither `[data-role="not-exported"]` nor `[data-role="export-notice"]` is visible. Click Export HTML and read `#vex-statements` of the file: it contains the statements.

`test/judgment-page.test.ts`, `test/judging.test.ts`, `test/vulnerabilities.test.ts`, `test/vex-page.test.ts`, and `test/vex-cli.test.ts` cover the same behavior in Node. `scripts/browser-smoke.mjs` filters the Status column of any page that has vulnerability rows, follows a product to its package, and follows an entry of a package to a row.

When the page has the VEX column, the smoke test also follows a badge to a row. After the badge, the scope chip must name the package. The count of the Vulnerabilities tab must be lower than after the entry, which sets no scope. The marked row must be a row of the package. `test/vex-page.test.ts` asserts which rows the badge leaves.

The smoke test misses a scope that adds or drops rows when the count stays lower than the count without a scope. It fails on a correct page where the scope of the first badge contains every row of the Vulnerabilities tab, such as a document with one package.

The mode `vex` of the smoke test first runs the checks that every mode runs. Then it runs only these checks, at both viewports: the Vulnerabilities column and the VEX badges of the Packages table, a row of `CVE-2026-1001` on the Vulnerabilities tab, and the text of the license `Apache-2.0` in the details panel. It fails when the page has no VEX column. CI runs that mode on the Yocto-like sample written with a configuration that names `vex` and with an OpenVEX file.

## Gotchas

- `scripts/browser-smoke.mjs` cannot run on `vex.html` in its default mode, because the page has no file and the smoke test operates the Files tab. Run it on `sample.html`, which has vulnerability rows of its own. The mode `vex` does not operate the Files tab, but it fails on `vex.html` too, because the document has no license `Apache-2.0`. Run it on the page that the VEX step of `.github/workflows/ci.yml` writes.
- A match needs a package URL with a version. A product without a version matches nothing, and the package URL of a package comes from `software_packageUrl` and from `externalIdentifier` of the type `packageUrl`. The package `eta` of the fixture has only the first, and the row of `CVE-2026-1001` and `eta` shows `not_affected`.
- The Vulnerabilities count is the number of rows, not the number of Security elements.
- A file that cannot be read is named as typed in its error, and a parse error names the base name of the file.
- The statements are data of the page, not of the document. Edit mode never changes them, and Export JSON-LD never writes them.
