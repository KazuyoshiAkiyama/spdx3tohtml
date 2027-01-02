# Roadmap to 1.0

This document plans the work between spdx3tohtml 0.5.4 and 1.0. The owner made the decisions in it on 2026-12-12. On 2026-12-13 the customization of the tables became 0.6.0, and each later release before 1.0.0 took the next number. On 2026-12-15 the owner decided that 0.10.0 measures and compares ways to load large documents, so optimization, fuzzing, and the audit moved to 0.11.0. On 2026-12-17 the owner decided to release 0.11.0 with the work that was done by then. That work is not the whole plan of 0.11.0.

On 2026-12-23 the owner decided to release 0.12.0 once the tables show their rows in pages. 0.12.0 had no plan of its own before that decision.

On 2026-12-24 the owner decided to release 0.13.0 once this work was done: the Export names, the speed of a very large page, the fixes for a page in a frame, refactoring, and optimization. 0.13.0 had no plan of its own before that decision either.

A point that the owner did not decide is listed under [Open questions](#open-questions) and is not settled here.

| Release | Content |
| --- | --- |
| [0.6.0](#060-customization-of-the-tables) | Complete. The license notices, the column configuration file, hiding a column from its heading, and copying a range of cells. |
| [0.7.0](#070-vex-and-the-checks) | Complete. VEX, the deterministic checks and CI, `CONTRIBUTING.md`, and the release automation. |
| [0.8.0](#080-validation-jump-and-accessibility) | Complete. The jump from a validation issue to its element, accessibility, and the path from a package to its vulnerabilities. |
| [0.9.0](#090-diff-view-and-large-sboms) | Complete except one exit criterion of the diff view, which is [open question 42](#open-questions). The SBOM diff view, the license texts, the default columns, and support for large SBOMs. |
| [0.10.0](#0100-exploration-of-large-documents) | Complete. The measurement of a real large SBOM, a comparison of ways to load it, pages that are always compressed, validation after the table is shown, and copy and paste. |
| [0.11.0](#0110-optimization-fixes-and-the-audit) | Released with a part of its plan. The stream conversion of large inputs, the browser history, adding and deleting rows and moving a node in Edit mode, the strict root, the light and heavy tests, and some optimizations. The fuzz testing and the compatibility audit did not run, and [open question 46](#open-questions) asks where the rest of the plan goes. |
| [0.12.0](#0120-the-page-in-parts-and-the-fixes-of-the-bug-hunt) | The page in parts, the tables in pages, the conversion that always streams, and the fixes of the defect search of 2026-12-21. The features that a document over the heap limit still lacks are not in it. |
| [0.13.0](#0130-export-the-javascript-api-and-a-very-large-page) | The Export names, the JavaScript API, the page in a frame, `rehash` through a temporary file, and a faster page for a very large document. The features that a document over the heap limit still lacks are not in it. |
| [0.14.0](#0140-the-kernel-in-webassembly) | The page and the command on a kernel in WebAssembly, every feature for a document over the heap limit, and the menu of a column heading. |
| [0.15.0](#0150-the-package-tree) | The package tree, and fixes of the browser history and of the menus on a touch screen. |
| [0.16.0](#0160-the-impact-of-vulnerabilities) | The package tree shows which packages the vulnerabilities affect, and where the impact comes from. |
| [0.17.0](#0170-judgments-and-the-adapter) | Judgments about vulnerabilities can be edited, and an adapter loads and saves the document. |
| [0.18.0](#0180-the-dependencies-of-the-package-tree) | The package tree follows every type of dependency, also between files and for the build, and the conversion refuses a ring. |
| [1.0.0](#100-the-compatibility-declaration) | The compatibility declaration and nothing else. |

Each release has parts. 0.6.0 is complete, so its parts say what it contains and which checks hold it. 0.7.0, 0.8.0, 0.9.0, and 0.10.0 are complete too, apart from open question 42, and each of their parts keeps its plan and starts with its status. 0.11.0 is released with no part complete. Each of its parts also keeps its plan and starts with its status.

0.12.0 to 0.18.0 have no parts. Each section says what the release delivers and what remains.

Each part of a later release has a goal, a scope, exit criteria, and risks. An exit criterion is a check that a machine runs. A release ships when every part meets its exit criteria.

## The compatibility promise of 1.0

From 1.0, a minor or patch release does not break the items in the first table.

| Promised | What the promise covers |
| --- | --- |
| The command line | The options, their defaults, and the exit codes that [docs/command/cli.md](../command/cli.md) lists. `rehash`, `--serve`, and the default port are included, and so are the 18 theme names of `--theme`. A release can add a theme, and it does not remove or rename one. |
| The meaning of exported JSON-LD | A document that the page exports means the same when spdx3tohtml or another SPDX 3 tool reads it again. |
| Reproducible pages | One version of the command writes the same bytes for the same input and the same options, on every operating system and on Node.js 22 and 24. |
| SPDX 3.0.1 | The command reads SPDX 3.0.1 JSON-LD and the page validates against it. |
| The adapter | The interface of version 1 that [docs/integration/adapter.md](../integration/adapter.md) describes, and what the page does with it. A new optional member can come in any release. |
| Node.js 22 or later | The command runs on Node.js 22 and on every later release line. |

| Not promised | What can change in any release |
| --- | --- |
| The DOM and the internals of the generated HTML | Element structure, `data-` attributes, class names, the embedded script, and the embedded stylesheet. |
| The exact look | The look and the features of the page stay broadly the same. No release note treats a visual change as a break. |
| The JavaScript API | `convert`, `InputError`, their options and types, and the `exports` of `package.json`, which [docs/integration/api.md](../integration/api.md) describes. They are experimental in 0.x and are not promised before 1.0. |

The generated HTML is a deliverable. A person edits the SBOM through the page and exports it. No person or tool is expected to edit or parse the HTML source, so its internals can change between versions.

**Deprecation.** A promised item is removed only in a major release. Before the removal, at least one minor release warns about it. The warning is one line on standard error, and the changelog entry of that release names the item.

## 0.6.0: customization of the tables

This release is complete. A page can show the columns that a job needs, and a reader can copy a part of a table to a spreadsheet.

### License notices

**Contents.**

- Every page that the command writes holds the license text of every library that the page bundles. **Menu** > **Licenses** shows the texts, and a saved page keeps them.
- `THIRD-PARTY.md` is generated from the notices of the build by `npm run generate-third-party`. It also lists the packages that the command bundles.

**Checks.** The build fails when a bundled package has no license file. `test/notices.test.ts` fails when `THIRD-PARTY.md` differs from the notices of the build.

### Column configuration file

**Contents.**

- `--config <file>` reads a YAML file that sets the columns of each table and their order. `--print-default-config` prints the default layout.
- A column takes `level`, `width`, `minWidth`, `maxWidth`, `align`, `help`, `monospace`, and `wrap`. A table takes `pinned`, which keeps its first column in view.
- A column can show any SPDX 3.0.1 property that an element of the table can carry.
- [config-reference.yaml](../command/config-reference.yaml) is the generated reference, with a comment on every setting. [config.md](../command/config.md) holds the rules.
- [examples/licence-review.yaml](../../examples/licence-review.yaml) is a configuration for a license review.

**Checks.** `test/column-config.test.ts`, `test/column-layout.test.ts` and `test/property-column.test.ts` cover the settings, the errors, the layout of a table page, and the property columns. `test/config-reference.test.ts` compares the reference and the default layout with the committed files, so a change of a default shows in the diff of a commit.

### Hiding a column from its heading

**Contents.**

- A right click on a heading opens a menu with **Hide column**. A hidden column stays as a thin strip, and a click on the strip shows the column again.
- The first column cannot be hidden.

**Checks.** `test/table-view.test.ts` covers the menu, the strip, and the first column. The browser smoke hides a column and shows it again.

### Copying a range of cells

**Contents.**

- A drag selects a rectangle of cells. A press on a cell of the `…` column selects a row, and **Select column** in the menu of a heading selects a column.
- Ctrl+C copies the range as tab-separated text, without the headings and without the hidden columns. The copy holds the full value of a cell that shows only a part of it.

**Checks.** `test/tsv.test.ts` covers the text of a copy, and `test/clipboard.test.ts` the full value of a cell that shows only a part of it. The browser smoke selects, copies, and pastes ranges in Chromium.

**Limits.** A drag on a touch screen selects nothing. Cmd+C on macOS, Firefox, Safari, and a paste into Excel are not tested.

## 0.7.0: VEX and the checks

The parts run in this order.

1. **Check foundation** goes first. Every later part relies on its gates, and the browser smoke must stop failing at random before a new tab is added to it.
2. **Corpus and round trip** follows. The round-trip tests and the edit property tests must exist before VEX changes what the page saves.
3. **VEX** is the largest part.
4. **CONTRIBUTING.md** is written when the first three parts have fixed the procedures that it describes.
5. **Release automation** goes last and ends with a dry run.

### Check foundation

**Status.** Complete. The size budget is final. It is the size at 0.7.0 with a margin of 5%.

**Goal.** A green CI run means the same thing on every run.

These items are in scope.

- Make `scripts/browser-smoke.mjs` deterministic. Replace each fixed `waitForTimeout` with a wait on a state of the page. The property card check on the Yocto-like sample fails under load today, and `docs/project/decisions.tsv` records that the cause is not found. Find the cause and remove it.
- Run the browser smoke in CI. `.github/workflows/ci.yml` runs only the build and `npm test` today.
- CLI contract tests. A table drives every combination of `--edit`, `--view`, and `--lang` with each theme. Each invalid value exits with a code other than 0. A snapshot pins the text of `--help` and of `rehash --help`.
- Reproducibility test. The same input with the same options gives a byte-identical HTML file.
- A size budget for the files that the command embeds, `dist/app.js` and `dist/app.css`. At 0.6.0, `app.js` is about 1.8 MB. The budget is the size at 0.7.0 with a margin of 5%, because VEX adds code. `test/size-limit.test.ts` holds it.

These items are out of scope.

- Visual regression, which is a set of screenshots for each theme and tab. It is welcome and does not block 1.0.
- Time ceilings for large documents. They belong to [0.9.0](#large-sbom-support).

These are the exit criteria.

- The browser smoke contains no fixed-time wait and passes 20 consecutive runs on the Yocto-like sample while the machine is loaded.
- CI runs the browser smoke, the contract table, the `--help` snapshots, the reproducibility test, and the size budget on every pull request.
- The row of `docs/project/decisions.tsv` about the property card failure is closed with the cause.

These are the risks.

- The cause of the property card failure can be in the graph renderer and not in the smoke script. Then the fix is a product change, and it needs its own regression test.
- The contract table has 3 × 2 × 2 × 18 = 216 combinations before `--vex`. Keep it in Node without a browser so that it stays fast.

### Corpus and round trip

**Status.** Complete. `test/corpus.test.ts`, `test/corpus.heavy.test.ts`, `test/edit-property.test.ts`, and `test/edit-property.heavy.test.ts` hold it.

**Goal.** The command and the page handle documents that this project did not write, and an edit never damages a document.

These items are in scope.

- A corpus of valid documents: every official SPDX 3.0.1 example and a set of real-world SBOMs. Each one generates, and the page validation gives the expected result.
- A corpus of broken inputs. Each one produces an error message or a validation issue. None crashes the command or the page.
- Round-trip meaning tests. A document that is read, saved as JSON-LD, and read again means the same.
- Edit property tests. A seeded generator applies random edits. After a save and a reload, validation passes and every reference still resolves.

These items are out of scope.

- SPDX 2.3 inputs. See [Not doing](#not-doing).

These are the exit criteria.

- Every corpus entry has a recorded source and license, and a test fails when an entry has none.
- All valid entries generate with exit code 0. All broken entries end with a documented exit code or with validation issues, and none ends with an uncaught exception.
- The property test runs a fixed list of seeds in CI and prints the seed of a failure.

These are the risks.

- The license of a real SBOM can forbid redistribution. Such a file cannot be committed. `fixtures/external/` is ignored by git today, and `scripts/fetch-samples.mjs` fetches into it.
- The validation lists exist only in the page. `docs/project/decisions.tsv` records that the CLI prints neither list. The corpus test must call the validator from the test code and must not add a CLI option for it.
- Random edits can produce documents that are invalid by design, for example an element with a mandatory property removed. The generator must apply only edits that the page allows and that keep the document valid, or the test must state which issues it accepts.

### VEX

**Status.** Complete. [cli.md](../command/cli.md#add-openvex-statements) describes the result, and `test/vex.test.ts`, `test/vex-cli.test.ts`, and `test/read-only.test.ts` hold it.

**Goal.** A reader sees, for each package, which vulnerabilities affect it and which do not, in the same HTML file as the SBOM.

VEX is part of the page and not a separate command. The value of a VEX statement is its binding to a product or a package. A separate tool leaves the reader to make that binding from memory.

These items are in scope.

- Display of the SPDX 3 Security profile: `security_Vulnerability` and the vulnerability assessment relationships, with the four VEX relationship classes first. Question 13 left editing out until 2026-12-30.
- OpenVEX ingestion. `--vex <file>` can be given more than once beside the SPDX 3 input. The command matches each OpenVEX product to SPDX packages by package URL.
- A **Vulnerabilities** tab in the table, with a filter on the four statuses `affected`, `not_affected`, `fixed`, and `under_investigation`.
- A jump from a row of the Vulnerabilities tab to the package that it names. The jump reuses the link on a package name.
- A status badge on each package that a statement names.
- `--vex` in [docs/command/cli.md](../command/cli.md) and in the README. `test/docs.test.ts` fails until `docs/command/cli.md` names the option.

These items are out of scope.

- CSAF. See [Not doing](#not-doing).
- A graph view of VEX. The table comes first, and the graph is not needed.
- Fetching a VEX document from a URL. `--vex` takes local files. `docs/project/decisions.tsv` records that the page fetches no resource.
- Writing OpenVEX.

These are the exit criteria.

- A fixture pair of one SPDX 3 document and one OpenVEX document covers all four statuses, a product that matches no package, and two `--vex` files.
- Node tests prove the matching, the status filter, and the badge data from that pair.
- The browser smoke opens the Vulnerabilities tab, filters by one status, and follows a row to its package.
- The round-trip tests and the edit property tests pass with Security profile elements in the document.
- The CLI contract table includes `--vex`, with a missing file and a file that is not OpenVEX.
- The verify skill under `.claude/skills/verify/` has a feature file for VEX.

These are the risks.

- The matching rule decides whether the feature can be trusted. A rule that is too loose shows a status on the wrong package. A rule that is too strict shows nothing. Question 6 holds the rule.
- How ingested statements are stored decides what Save JSON-LD writes, and that is part of the compatibility promise. Question 7 holds the decision.
- The table has seven tabs. Six are modeled on the SPDX 2.3 spreadsheet of spdx/tools-java, by an earlier decision, and the Vulnerabilities tab extends that model. The README and the verify skill name the number of tabs.

### CONTRIBUTING.md

**Status.** Complete. `test/docs.test.ts` holds it.

**Goal.** A contributor, human or agent, learns the rules of the project from one file.

`CONTRIBUTING.md` holds these parts.

- The working method: the pstack flow, the rule that a behavior is verified in the real artifact before it is claimed, and the recording of decisions in `docs/project/decisions.tsv`.
- The compatibility policy and the deprecation procedure of this roadmap.
- How to add a theme. A theme is a palette and nothing else, and it passes the contrast check.
- How to add support for an SPDX profile.
- How to add a corpus entry, with the license check for a real SBOM.
- The [Not doing](#not-doing) list.

These items are out of scope.

- A rule that a test or a lint can enforce. Such a rule goes into the test or the lint, and `CONTRIBUTING.md` names the check in one line.

These are the exit criteria.

- `CONTRIBUTING.md` exists and the README links to it.
- `test/docs.test.ts` checks the links of `CONTRIBUTING.md` as it checks the other documents.
- Each procedure names the command or the test that proves a contribution followed it.

These are the risks.

- The file can drift from the checks. Keep procedures short and point to the checks.
- The compatibility policy would then live in two places, in this roadmap and in `CONTRIBUTING.md`. After 1.0 the policy lives in one document, and the other links to it.

### Release automation

**Status.** Built in 0.7.0 and enabled for 0.8.0. The owner published 0.7.0 by hand, and then configured the trusted publisher on npm. The first and the last exit criterion are met when the workflow has published 0.8.0. The check of the versions and the license check are in use.

**Goal.** A release is one action, and the git tag, the npm package, and the GitHub release never disagree.

These items are in scope.

- A workflow that starts from a version tag, publishes to npm, and creates the GitHub release for the same commit.
- A `CHANGELOG.md` that a person writes, and a script that drafts its entries from the git log.
- A CI check of the dependencies for known vulnerabilities and for licenses. `.github/workflows/dependency-update.yml` scans the dependencies each day. The license check is new and is compared with `THIRD-PARTY.md`.
- A dry run of the whole workflow that publishes nothing.

These items are out of scope.

- Automatic version bumps. A person chooses the version number.

These are the exit criteria.

- The dry run passes from a tag on a test branch and shows the package contents, the changelog entry, and the release notes that a real run would publish.
- A check fails when the version in `package.json`, the tag, and the changelog entry differ.
- The license check fails on a dependency whose license `THIRD-PARTY.md` does not list.
- 0.8.0 is published by the workflow and not by hand. The publish itself needs the approval of the owner.

These are the risks.

- A publish to npm cannot be undone. The workflow must stop before the publish when any check fails, and the dry run must use the same steps as the real run.
- The commit messages are the likely source of the changelog. Messages before 0.7.0 do not all follow one form.

## 0.8.0: validation jump and accessibility

The parts are independent and can run side by side.

### Jump from a validation issue to its element

**Status.** Complete. `test/go-to-issue.test.ts` and the mode `jump` of the browser smoke hold it.

**Goal.** A person who reads a validation issue reaches the element that causes it in one click.

A row of either validation list already selects its object. The selection does not bring the element into view. The table can be on another tab or scrolled elsewhere, and the graph can show another region.

These items are in scope.

- A click on a validation row shows the element on the page that is open. The table moves to the tab and the row of the element, or the graph centers its node.
- The same behavior for both lists, the JSON Schema list and the model list.
- An element written inline inside another object. The jump goes to the top-level object that encloses it, as the selection does today.

These items are out of scope.

- An automatic fix of the issue.
- A change to what the two lists report.

These are the exit criteria.

- A Node test proves, for each list, that a row yields the tab and the row of its element.
- The browser smoke clicks one row of each list on `incomplete-sample` and finds the element inside the viewport.
- A page written with `--view table` and a page written with `--view graph` both pass the same check in the view that they have.

These are the risks.

- An issue at the root of the document has no element. The behavior of such a row is an open question.
- Above the scene budget the graph draws a reduced set of nodes, so the element can be absent from the scene. The jump must add it to the scene or say why it cannot.

### Accessibility

**Status.** Complete. `scripts/browser-smoke.mjs` holds it with its mode `keyboard`.

**Goal.** A person who uses only the keyboard can do every task of the page.

The owner decided that 0.8.0 covers accessibility. The scope is keyboard operation, a visible focus, and basic labels and roles that a screen reader can read. No conformance to a standard is claimed.

These items are in scope.

- Keyboard operation of the header, the menu, the tables, the details panel, the dialogs, the validation lists, and the Vulnerabilities tab.
- A visible focus on every control.
- The focus returns to the control that opened a dialog or a popup. `docs/project/decisions.tsv` has an open row about the focus after the column filter closes. This part closes it.

These items are out of scope.

- A claim of conformance to an accessibility standard.
- Keyboard movement from node to node on the canvas along the edges. The table holds every object, and Enter in the search field goes through the nodes that match.

These are the exit criteria.

- The browser smoke completes one run without a pointer event. The run opens the menu, changes the tab, filters a column, selects a row, edits a cell, opens the validation lists, follows a validation row, and saves.
- After each dialog or popup closes in that run, the focus is on the control that opened it.
- The open row of `docs/project/decisions.tsv` about the column filter is closed.
- axe-core finds no serious and no critical violation in the states that the run opens, and CI fails on one.

These are the risks.

- Sigma draws the graph on a canvas, so a node is not a DOM element and cannot take the focus. The search field and the table are the keyboard path to a node.
- Tabulator owns the keyboard behavior inside a table. A conflict with it can force a change in how the page builds the table.
- A keyboard-only run of the smoke is long. It must use the state-based waits of 0.7.0 so that it does not fail at random.

### From a package to its vulnerabilities

**Status.** Complete. `test/vex-page.test.ts` and the browser smoke hold it.

**Goal.** A person who sees that a package is affected reaches the vulnerability in one click.

The owner added this part on 2026-12-14. The reason is the path of a reader. The Packages table says that a package is affected, and the next question is which vulnerability it is. Until 0.7.0 the table answered with a count for each status, and the reader had to open the Vulnerabilities tab and search for the package.

These items are in scope.

- A Vulnerabilities column in the Packages table, next to the columns of the dependencies. It names each vulnerability of the package with the status of its last claim, the most severe status first. A column configuration can move, resize, or leave out the column like any other.
- Each entry is a link to its row of the Vulnerabilities tab. The jump takes away a scope, a search, or a filter that hides the row. The details panel shows the vulnerability when the document has an element for it.
- The badges of the VEX column are links too. They stand beside the name of the package, where the reader sees the status first. A badge narrows the tables to the package and goes to its first vulnerability with that status.
- A cell shows three vulnerabilities, so that a package with hundreds of them keeps a low row. A `+N` link narrows the tables to the package and goes to the first one that the cell leaves out.

These are the exit criteria.

- A Node test proves that each entry leads to the row of its own vulnerability and package, also for a vulnerability that only an OpenVEX file names.
- The browser smoke follows an entry and finds its row marked and inside the viewport.

### Download location as a link

**Status.** Complete. `test/download-link.test.ts` holds it.

The owner added this part on 2026-12-14, and `software_homePage` on 2026-12-30. A `software_downloadLocation` or a `software_homePage` that is an absolute `http` or `https` URL is a link in the table and in the details panel. Any other value, such as `NOASSERTION` or a `git+ssh` location, stays plain text.

Since 2026-12-30, a `git+https` or `git+http` location is a link too. It leads to the page of the commit if it has the hash of one, and otherwise to the repository. `src/model/web-address.ts` lists the hosts whose addresses were checked. A host whose name starts with `gitlab.` gets the address of GitLab. For any other host the address is a guess, `/commit/` and the hash.

The link opens in a new tab, and the target page gets neither a referrer nor access to this page.

## 0.9.0: diff view and large SBOMs

Large-SBOM support measures its baseline first. The diff view follows. The ceilings are set last, because the diff view adds code and data to the page. The owner added two smaller parts on 2026-12-14, the default columns and the license texts. They come before the ceilings for the same reason.

### Default columns

**Goal.** The default Packages table says each fact once.

**Status.** Complete. `test/vulnerabilities.test.ts` and `test/vex-page.test.ts` hold the first exit criterion, and `test/vex-page.test.ts` holds the second.

These items are in scope.

- The VEX column leaves the default columns, because the Vulnerabilities column shows the identifier and the status of each vulnerability. A column configuration can still place it as `vex`.
- The Vulnerabilities cell of a package gives the total and the number without a status, so a reader does not count the entries. The owner added this on 2026-12-15.

These are the exit criteria.

- The VEX column is absent by default, and present when a configuration names it.
- The cell of a package with more than three vulnerabilities gives the right total and the right number without a status.

### License texts

**Goal.** A reader sees the text of a listed license that the document only names.

**Status.** Complete. [cli.md](../command/cli.md#read-the-texts-of-listed-licenses) describes the result, and `test/license-texts.test.ts` and `test/size-limit.test.ts` hold it.

These items are in scope.

- When a license is one identifier of the SPDX License List and the element that names it holds no text, the page shows the text of the list. `--license-texts off` turns it off.
- The page marks such a text with its source and the version of the list. Save JSON-LD does not write it.
- The package holds the texts of one pinned version of the list, compressed, and a page embeds only the texts that it uses. The command does not use the network.

These items are out of scope.

- A text for a compound expression, a `LicenseRef`, or a license with an exception.

These are the exit criteria.

- Tests cover a filled text, its mark, a save without it, the off switch, and an expression that gets no text.
- The size budget is measured again, and it counts the bundled texts.

### SBOM diff view

**Goal.** A reader sees what changed between two versions of an SBOM in one HTML file.

**Status.** Complete. [cli.md](../command/cli.md#compare-with-an-older-document) describes the result, and `test/diff.test.ts`, `test/diff-page.test.ts`, and `test/diff-cli.test.ts` hold it. The owner decided the open questions 31 to 35 on 2026-12-14. The exit criterion of a byte-identical page is not met as written. A page without a second document differs from the page before this part in the embedded program and stylesheet, which hold the code of the diff view. The rest of the page is identical, and no test holds this. See open question 42.

These items are in scope.

- A view of the page that shows the elements that were added, removed, and changed between two SPDX 3 documents.
- The command-line input for the second document, in [docs/command/cli.md](../command/cli.md) and in the README.

These items are out of scope.

- A merge of two documents.
- A diff of an SPDX 2.3 document. See [Not doing](#not-doing).

These are the exit criteria.

- A fixture pair has known sets of added, removed, and changed elements, and a Node test proves that the computed diff equals those sets.
- The diff of a document with itself is empty.
- The browser smoke opens the diff view and finds one element of each set.
- The CLI contract table includes the new input, with a missing file and a file that is not SPDX 3.
- A page that is generated without a second document is byte-identical to the page that the same command wrote before this part.
- The verify skill under `.claude/skills/verify/` has a feature file for the diff view.

These are the risks.

- Two builds of one product often give the same package different identifiers, and an edited document is saved with a new identity. A rule that matches only by `spdxId` would then show every element as removed and added.
- A page with two documents embeds about twice the data. This part and large-SBOM support share the release, and the ceilings must be measured with a diff page too.
- The new command-line input becomes a promised item at 1.0. After 0.9.0, only 0.10.0 and 0.11.0 can still change it.

### Large-SBOM support

**Goal.** A 10,000-element document generates and opens within a stated time, and a change that breaks the limit fails CI.

These items are in scope.

- A ceiling on the time that the command takes to generate the HTML for a 10,000-element document.
- A ceiling on the time from opening that HTML to a usable Packages table.
- The changes that the measurements show are needed to meet the ceilings, for example more virtualization. The table already draws virtual rows through Tabulator.
- `scripts/gen-large-fixture.mjs` writes the 10,000-element document, so the fixture is generated and not committed.
- Measurements of performance and of resource use on large documents, such as the AGL SBOM and the generated 10,000-element document. The owner asked for them on 2026-12-14. They cover the conversion time, the peak memory of the command, the size of the generated HTML, the load time and the render time in the browser, and the memory of the page.
- A record of these measurements in the repository, with the machine, the versions, and the command that reproduces each number.

These items are out of scope.

- Documents far above 10,000 elements. `docs/project/decisions.tsv` records that a page of 53,755 elements did not load in 30 seconds, measured before the fallback to depth columns. That size stays outside the scope of 0.9.0.
- A ceiling on the layout time of the whole graph. Above 2,000 drawn nodes the page already falls back to depth columns.

**Status.** Complete. The baseline is measured on the development machine, and [measurements.tsv](measurements.tsv) records it. The baseline on the CI runner comes from the job `measure` of the CI run 49421184093 on 2026-12-14, and measurements.tsv records it too. The four time ceilings are in [scripts/measure-limits.json](../../scripts/measure-limits.json), and the job `measure` fails when a median passes one of them. The first CI run with this check, 49438046795 at 891a7a6, passed on a runner with another processor, and measurements.tsv records it too. [CONTRIBUTING.md](../../CONTRIBUTING.md#measure-large-documents) gives the steps.

**What the baseline shows.** A document of 10,000 elements converts in 0.2 seconds, and its Packages table is usable after 0.6 seconds. The AGL image has 107,566 elements, which is more than this part covers. It converts in 2.3 seconds and is usable after 6.7 seconds. The same code differs by 8 to 22% between two sessions on one machine, so compare two versions in one session. A CPU profile puts most of the load time into the validation against the JSON Schema, and for the AGL image also into the index of the tables.

**On the CI runner.** The runner is slower than the development machine. The 10,000-element document converts in 0.37 seconds there and is usable after 0.97 seconds. As a diff page, it converts in 0.51 seconds and is usable after 1.40 seconds.

**The home PC.** The owner chose their home PC for the reference measurements. The development environment has no connection to it, so the owner runs the same commands there.

These are the exit criteria.

- Before any ceiling is set, a baseline is measured on the CI runner and recorded in `docs/project/decisions.tsv` with the command that reproduces it.
- Each ceiling is a number in the repository, and a CI job fails when a measurement passes it.
- Each ceiling and each budget names the recorded measurement that it is based on. A limit without a measurement is not accepted.
- Each measurement states what it timed. A generation time that excludes the write to disk, or a startup time that stops before the first row is drawn, is not accepted.

These are the risks.

- A shared CI runner varies in speed. A ceiling that is close to the baseline fails at random, and such a check would undo the check foundation of 0.7.0. The margin over the baseline is an open question.
- "Virtualization as needed" has no fixed size. Measure first, and change only what the measurement names as the cost.

## 0.10.0: exploration of large documents

**Goal.** The cost of a large document is measured on a real one, the ways to cut it are compared on the same measurements, and only a way that clearly pays ships.

The measurements, the candidates, and the recommendation for 0.11.0 are in [the exploration report of 0.10.0](exploration-0100.md).

**Status.** Complete. Every ceiling of 0.9.0 passed on the development machine for the source of the release commit, and CI judges them again. The pages of yocto-like-sample, incomplete-sample, and a diff page of 10,000 elements are identical to those of 0.9.0 outside the program, the stylesheet, the encoding of the documents, and the version in the notices. The report gives the command of each number that `scripts/measure.mjs` measured. The comparisons of the compression formats, of the sorts, and of WebAssembly ran scripts that are not in the repository, so the report names the measurements but not a command that repeats them.

0.10.0 also ships work that came in during the round, ahead of its plan: the fixes of two defects that users reported, copy and paste of cells, properties, and parts of the graph, and more tests of the edit screen. [CHANGELOG.md](../../CHANGELOG.md) lists them.

These items are in scope.

- The shape of the AGL image document: the share of relationships, the size of package subtrees, and the shares by profile, tab, and class.
- Candidates that compress the embedded document, that validate after the table is shown, and that load the document in chunks.
- Every page stores its documents compressed with gzip. **Decided on 2026-12-15:** compression has no option and one format, because the measurements found it faster than a plain page on large documents and no slower on small ones. This replaces the earlier decision of an explicit option that is off by default.
- Validation and the graph after the first view, always on, with a state that never reads as "no problems" while validation runs.

These items are out of scope.

- Chunked loading, unless its comparison is decisive. It was not, so it does not ship.

These are the exit criteria.

- Every ceiling of 0.9.0 passes.
- A page is byte-identical to the page of 0.9.0 outside the program, the stylesheet, and the encoding of its documents, by the `scripts/compare-pages.mjs` of 0.10.0. Since pages hold their documents in parts, the root scripts differ from those of 0.9.0, and `compare-pages.mjs` compares two pages of the parts format: the page without its parts, and each document as the elements of its parts.
- The report records each number with the command that measured it.

## 0.11.0: optimization, fixes, and the audit

Optimization and the fuzz-and-fix period come first, in either order. The compatibility audit goes last, because a fix can change what the audit checks.

**Status.** Released on 2026-12-17 with a part of the plan. The owner decided to release the work that was done by then. No part meets all of its exit criteria, and [open question 46](#open-questions) asks where the unfinished parts go. [CHANGELOG.md](../../CHANGELOG.md) lists what 0.11.0 contains.

0.11.0 also ships work that the plan did not name. An input of 256 MiB or more converts as a stream, and `rehash`, `--diff`, and `--serve` read an input of up to 536,870,888 bytes. The browser Back and Forward buttons move between screens. In Edit, you can add and delete rows and move a node of the graph. A handle extends a selected block of cells, and the row menu copies the block. The diff view writes changes as patch lines.

The strict root and the new order of the `--vex` warnings are breaking changes, and the changelog names both. The tests have a light and a heavy tier, and `npm run test:changed` selects tests through `test/manifest.json`.

### Optimization

**Status.** Partly done. Five changes do less work for the same result.

The parse runs its reviver only when a number can change. The command skips the check of unmatched `--vex` products when no `--vex` is given. The generated validator tries first the class that the type of a member names, and it appends errors in place. The tables dedupe relationship targets with sets.

The commit messages give a number before and after for the first two changes only, and they give no command. [measurements.tsv](measurements.tsv) records the numbers of 0.11.0 from `scripts/measure.mjs`, and [CHANGELOG.md](../../CHANGELOG.md) compares them with 0.10.0 measured in the same session. Both sets of rows are in measurements.tsv.

The CI job `measure` checks the ceilings of 0.9.0 on each pull request and on `main`, and `npm test` checks the size budget. No ceiling and no budget changed in 0.11.0. The edit property tests and `test/reproducibility.test.ts` did not change. The round-trip cases moved to `test/support/corpus-documents.ts` with their names. One test of `test/lazy-validation.test.ts` got a clock that advances on each reading, because the faster validator ended the check in one slice.

The split of the graph preparation into slices, which [open question 44](#open-questions) decided for 0.11.0, was not done. The list of targets, [open question 39](#open-questions), is still open.

**Goal.** The page and the command get faster or smaller where the measurements of 0.9.0 show a cost, and their behavior does not change.

These items are in scope.

- Optimizations whose target comes from a measurement. The list of targets is an open question until 0.9.0 has produced its numbers.

These items are out of scope.

- A new feature, and a change to a promised item.

These are the exit criteria.

- Each optimization records the number before and after, with the command that measures it.
- Every ceiling of 0.9.0 and the size budget of 0.7.0 still pass, and no ceiling is raised to make a change fit.
- The round-trip tests, the edit property tests, and the browser smoke pass unchanged.

These are the risks.

- An optimization can change saved JSON-LD or the order of output. The reproducibility test and the round-trip tests catch both, so no optimization changes those tests.

### Fuzz and fix

**Status.** Done on 2027-01-01, after 0.17.0. The first 20,000 damaged documents found one defect, the percentile of an EPSS assessment as an object, which is fixed. After the fix, 40,000 damaged documents and 250 seeds of random edits found no defect. [Open question 40](#open-questions) set the amounts. `test/support/fuzz.ts` makes each damaged document from its seed, gives it to the command, and uses it as the page does. `npm test` runs the seeds 1 to 60 and the heavy tests those up to 1,000. This command runs all of them:

```sh
FUZZ_SEEDS=1-20000 node scripts/tests.mjs test/fuzz.heavy.test.ts
```

**Goal.** The defects that random input and random use can find are found before the compatibility audit, and none of them returns.

These items are in scope.

- Fuzzing of the command input: truncated JSON, wrong types, cyclic and dangling references, very long strings, and broken OpenVEX files.
- Fuzzing of the page through the edit property tests of 0.7.0, with more seeds and longer edit sequences than CI runs.
- A fix for each defect, with a regression test that holds the input or the seed that found it.

These items are out of scope.

- New features. A defect that needs a design change gets an issue and a row in `docs/project/decisions.tsv`, and the owner decides.

These are the exit criteria.

- Every defect that the period found has a fix and a pinned regression test, or an issue that says why it is deferred.
- Each failing input joins the broken-input corpus of 0.7.0.
- The stop condition of the period is met. The condition itself is an open question.

These are the risks.

- Fuzzing has no natural end. Without a stop condition this part delays the release without limit.
- A fix late in the period can change saved JSON-LD. Run the round-trip tests on every fix.

### Compatibility audit

**Status.** Done on 2027-01-01, after 0.17.0. `test/promise.test.ts` holds the table that maps each promised item to its tests, and it fails when an option of `--help`, an exit code of [cli.md](../command/cli.md#exit-codes), or a row of [the promise](#the-compatibility-promise-of-10) has none. The audit found these gaps, and all are closed:

- A page had other bytes on Windows and on macOS than on Linux. CI now compares the pages of the three.
- No test held exit code 134, the short forms of the options, or all defaults together.
- CI did not run on Node.js 26.

**Goal.** Every row of the compatibility promise is backed by a test before 1.0.0 declares it.

These items are in scope.

- A comparison of every option, default, and exit code of [docs/command/cli.md](../command/cli.md) with the contract tests.
- A check that the round-trip tests cover every class that the page can edit, including the Security profile classes.
- A check that CI runs on Node.js 22.
- A fix, with a test, for each gap that the audit finds. A change to the command line that the audit requires is made in 0.11.0, because the promise starts at 1.0.0.

These items are out of scope.

- The internals of the generated HTML. They are not promised.

These are the exit criteria.

- A table in the repository maps each promised item to the test that pins it, and a check fails when an option of `--help` has no row.
- Every gap that the audit found is closed.
- The command line does not change after the audit. A later change means the next 0.x release and a new audit of the changed item.

These are the risks.

- The audit is the last point at which a mistake in the command line can be corrected without a major release. The diff input of 0.9.0 is the newest option and has had the least use.

## 0.12.0: the page in parts and the fixes of the bug hunt

**Status.** Released on 2026-12-24. The owner decided on 2026-12-23 to release 0.12.0 once the tables show their rows in pages. 0.12.0 contains none of the unfinished parts of 0.11.0, so [open question 46](#open-questions) stays open. [CHANGELOG.md](../../CHANGELOG.md) lists what 0.12.0 contains.

**Goal of the page in parts.** The owner set this goal on 2026-12-23. A page opens an SPDX 3 document of at least 1.5 GB of gzip in Chromium. Slow is acceptable, and there is no size cap. A small document never gets slower. The code has one path for every size of document, unless a strong reason needs two.

0.12.0 delivers these parts of that goal:

- Every page holds its documents in parts and every conversion streams its input.
- The page reads a document within the heap guard as before, with every view. It reads a larger document in background threads and shows its tables and the Document tab. [Convert a large input](../command/cli.md#convert-a-large-input) gives the limits and the measurements.
- Every table shows 1,000 rows a page.
- 13 of the 14 defects of the bug hunt of 2026-12-21 have fixes. The owner accepted the last one, an edited text that gets LF line breaks, as it is.
- The page runs the code of the graph only when it first draws the graph. [Size limits](size-limits.md) derives the limits of the page bundles, and over a limit means cutting code.

0.14.0 replaces the page in parts with the page on the kernel, which has every feature on a document of any size that fits the 4 GB of memory of WebAssembly.

One question is for later and not for 0.14.0. It is whether to document the form in which a page stores its document, so that other programs can read it. In 0.14.0 that form is internal, and Export JSON-LD gives the JSON. **Decided on 2026-12-28:** consider it when somebody needs it.

1.0.0 is a separate, later release.

## 0.13.0: Export, the JavaScript API, and a very large page

**Status.** The owner decided on 2026-12-24 to release 0.13.0 once the round of 2026-12-24 was done. 0.13.0 contains none of the later units of the page in parts, so [open question 46](#open-questions) stays open. [CHANGELOG.md](../../CHANGELOG.md) lists what 0.13.0 contains.

0.13.0 delivers these parts:

- The commands that write a copy of the document are called Export.
- The package exports `convert` and `InputError` from [the JavaScript API](../integration/api.md), which is experimental in 0.x. [Embedding in a web page](../integration/api.md#embedding-in-a-web-page) shows the page in a sandboxed frame.
- A page in a frame asks before a delete in a dialog of its own, and it keeps the **Not exported** mark after a download until the person confirms that the file arrived.
- `rehash` and the older document of `--diff` are read in parts, and `rehash` writes through a temporary file as the conversion does.
- The page of the AGL SBOM 17 times, 1.4 GB, opens its large tabs without a crash, and a large page searches, switches tabs, and validates faster.

The section of 0.12.0 lists more work on the page in parts. 0.14.0 replaced that page with the kernel, so the work is no longer needed.

## 0.14.0: The kernel in WebAssembly

**Status.** Released on 2026-12-28. The page and the command run on the kernel alone. [CHANGELOG.md](../../CHANGELOG.md) lists what 0.14.0 contains.

0.14.0 delivers these parts:

- One kernel, written in Rust and compiled to WebAssembly, reads the document for the page, the command, and `convert`. The code in TypeScript that it replaced is only in the tests.
- A document that needs up to the 4 GB of memory of WebAssembly opens with every feature. A larger one does not open.
- The menu of a column heading sorts, copies, and clears a column.

## 0.15.0: The package tree

**Status.** Released on 2026-12-29. [CHANGELOG.md](../../CHANGELOG.md) lists what 0.15.0 contains.

0.15.0 delivers these parts:

- The package tree shows the packages that one recipe or build produced as one card, and the cards that it depends on. It is for reading. The table edits the packages.
- The defects of the browser history and of the menus that were known when 0.14.0 was released have fixes.
- The kernel takes spdx3-rs from crates.io.

## 0.16.0: The impact of vulnerabilities

**Status.** Released on 2026-12-30. [CHANGELOG.md](../../CHANGELOG.md) lists what 0.16.0 contains.

0.16.0 delivers these parts:

- A card of the package tree has the color of its most severe vulnerability, and of the justification if the package is not affected.
- A card says which vulnerabilities reach it from its dependencies, and its details show the way there.
- The page shows how far one chosen vulnerability reaches.

## 0.17.0: Judgments and the adapter

**Status.** Released on 2026-12-31. [CHANGELOG.md](../../CHANGELOG.md) lists what 0.17.0 contains.

0.17.0 delivers these parts:

- The page edits and makes judgments about vulnerabilities, and saves them as elements of the document.
- An adapter, which the operator of a server writes, loads the document of a page and saves it. [adapter-design.md](adapter-design.md) is its design. The owner decided on 2026-12-30 that it is part of the compatibility promise and is not experimental.

## 0.18.0: The dependencies of the package tree

**Status.** Prepared on 2027-01-03. [CHANGELOG.md](../../CHANGELOG.md) lists what 0.18.0 contains.

0.18.0 delivers these parts:

- The package tree, the graph of a package, and the impact of a vulnerability follow the same dependencies: each type of dependency, between packages and between files, in the product and for the build.
- The conversion refuses a document in which relationships or unnamed elements form a ring, because a comparison cannot always tell them apart.
- The rules of the kernel are in modules that depend on each other in one direction.

## 1.0.0: the compatibility declaration

1.0.0 declares compatibility and adds nothing else. It contains no feature and no fix. A defect that is found before 1.0.0 is fixed in the next 0.x release first.

1.0.0 requires these steps.

1. 0.11.0 is released, and every exit criterion of every release still passes on `main`.
2. The compatibility policy and the deprecation procedure are published in the user documentation.
3. 1.0.0 is released by the release workflow of 0.7.0.

## Not doing

| Item | Reason |
| --- | --- |
| Conversion from SPDX 2.3 | bomsmith does that job. |
| CSAF | It waits until demand is visible. |
| The Functional Safety profile | It waits until SPDX 3.1 is final. |
| Backward compatibility of the internals of the generated HTML | The HTML is a deliverable and not an edit target. |

## Open questions

The owner has not decided these points, except the ones that say "Decided". Each one must be decided before the brief of its part is written. The numbers stay the same, because other files name them.

### Questions of the compatibility promise

1. Are the theme names part of the promised command line? `--theme` takes one of 18 names today. **Decided on 2026-12-14:** yes. A new theme is not a break. Removing or renaming one is a break.
2. Does the promise cover `rehash`, `--serve`, and the default port in the same way as the conversion options? **Decided on 2026-12-14:** yes, all three.
3. Which equality defines "means the same" for saved JSON-LD? Candidates are equality of the parsed JSON, and equality that ignores the order of keys and of `@graph`. **Decided on 2026-12-14:** the second one. Every other array keeps its order. `test/normalized.ts` implements it.
4. How does a deprecation warning reach the user? Candidates are a line on standard error and an entry in the changelog. **Decided on 2026-12-14:** both. The warning is one line on standard error, and the changelog has an entry.
5. `docs/project/decisions.tsv` had five open rows when this question was written: the SHACL engine, the inline allowance of the Content Security Policy, the commit of an inspector field on blur, the move to SPDX 3.1, and the focus after the column filter closes. Does any of them block 1.0? **Decided on 2026-12-14:** no, none of the five. **Extended on 2026-12-14:** the rows that were added later do not block 1.0 either.

### Questions of VEX

6. Which rule matches an OpenVEX product to a package? The points to decide are exact or normalized comparison of the package URL, a product without a version, qualifiers and subpaths, and which properties of a package supply its package URL. **Decided on 2026-12-14:** an exact match of the normalized package URL. The type, the namespace, and the name are compared in lower case, and the version must be the same. Qualifiers and the subpath are ignored. A product without a version does not match. The package URL of a package comes from its `software_packageUrl` and from each `externalIdentifier` of the type `packageUrl`. The owner added the first source later on the same day, because SBOMs of syft and cdxgen carry the package URL only there.
7. How are ingested OpenVEX statements stored? They can become Security profile elements of the document, or they can stay beside the document as data of the page only. The first choice changes what Save JSON-LD writes. **Decided on 2026-12-14:** beside the document, as data of the page only. Save JSON-LD does not write them, and ingestion never changes the SBOM. **Changed on 2026-12-30:** a judgment that a person edits or makes on the page becomes a Security profile element of the document, and Export JSON-LD writes it. If the judgment came from an OpenVEX statement, the element wins over that statement for this one vulnerability and package. A statement that nobody edits stays data of the page, and Export JSON-LD still leaves it out. The page does not write OpenVEX.
8. If the statements become elements, does the document count as edited and get a new identity, and does `profileConformance` gain `security`? **Decided on 2026-12-14:** no to both, because the statements do not become elements.
9. What happens to an OpenVEX product that matches no package? Candidates are a row marked as unmatched, a warning on standard error, and a failure. **Decided on 2026-12-14:** a row marked as unmatched and a warning on standard error. It is never a failure.
10. Are OpenVEX product identifiers other than package URLs used, such as CPE names and hashes? Are subcomponents used? **Decided on 2026-12-14:** no. Only package URLs are used.
11. Which statement wins when two statements give one vulnerability and one package different statuses? The statements can come from two `--vex` files, or from OpenVEX and from the SPDX document. **Decided on 2026-12-14:** the last one. A later `--vex` file wins over an earlier one, and OpenVEX wins over a statement of the SPDX document. The row shows a conflict mark. **Changed on 2026-12-30:** a judgment that was edited or made on the page wins over the last OpenVEX statement about its pair if that statement is not newer. The same `--vex` file can therefore be given again with the saved document. A newer statement wins over the judgment. The times are `security_modifiedTime` and the time of the statement. For every other statement of the document, the rule of 2026-12-14 stays.
12. Which versions of the OpenVEX specification does the command read? **Decided on 2026-12-14:** 0.2.x only.
13. Which Security profile classes and properties can be edited, and which are shown only? The CVSS, EPSS, SSVC, and exploit catalog relationships need an answer. **Decided on 2026-12-14:** every Security profile element is shown only in 0.7.0, these relationships included. The rule holds in the whole page: the details panel, the tables, the palette, the dialogs, and the Delete key. No Security profile element can be created either. A delete of a package still takes the package out of the assessments that name it, and it removes an assessment that names no other product. **Changed on 2026-12-17:** the owner asked that every table take a row, Vulnerabilities included, so the element dialog now creates `security_Vulnerability`. It is shown only from then on. The other Security classes still cannot be created. The cost is that a new vulnerability has only its name. It has no external identifier, and the page gives no way to add one later. **Changed on 2026-12-30:** the four VEX relationship classes and `security_Vulnerability` can be edited. A vulnerability can get an external identifier at any time. A person can also make a judgment for a vulnerability and a package that have none. The package tree and the details of a vulnerability are the places to do this. The CVSS, EPSS, SSVC, and exploit catalog relationships are still shown only. A judgment has no expiry date and no approver, because SPDX 3.0.1 has no property for them. If a vulnerability and a package have several judgments with one status, an edit changes them all. If their statuses differ, an edit changes only the last one, which the page shows. An edited judgment gets the creation information of the edit when the document is saved because it is no longer the statement of its former author.
14. Which badge does a package show when its statements have different statuses? **Decided on 2026-12-14:** the most severe status that is present, with the counts. The order is `affected`, `under_investigation`, `fixed`, `not_affected`. The package shows one badge with a count for each status that is present, in this order.
15. Where does the Vulnerabilities tab stand among the tabs? Is it shown when the document has no vulnerability? Do Security profile elements leave the Other tab? **Decided on 2026-12-14:** right after Packages, and it is shown when it is empty. Security profile elements leave the Other tab.
16. What does `--vex` do with `--view graph`, whose page has no table? **Decided on 2026-12-14:** the two together are an error with exit code 2.
17. Which exit code does an unreadable or invalid `--vex` file give? Code 2, for wrong input, fits the present table of exit codes. **Decided on 2026-12-14:** code 2.

### Questions of the checks

18. On which Node.js versions does CI run? The promise names Node.js 22. **Decided on 2026-12-14:** Node.js 22 and 24.
19. Does the reproducibility promise hold across operating systems and Node.js versions, or only on one machine? **Decided on 2026-12-14:** across operating systems, and across Node.js 22 and 24. CI runs on Linux only, and the owner decided on 2026-12-14 that no job for macOS or Windows is added. **Changed on 2026-12-18:** the owner approved a smaller test suite, so `test/examples.test.ts` compares only the page `yocto-like-sample.en.html` with a committed checksum. The other example pages are no longer compared byte for byte across the two Node.js versions.
20. Which real-world SBOMs enter the corpus? Are they committed or fetched, and which licenses are accepted? **Decided on 2026-12-14:** a small document whose license permits redistribution is committed, and any other one is fetched by URL and SHA-256. [sample-sources.md](sample-sources.md) lists them.
21. Which revision of the official SPDX examples is pinned? **Decided on 2026-12-14:** commit `08a3552c7a53` of spdx-examples, which has no tag, and tag `3.0.1` of spdx-spec and spdx-3-model. A revision changes only by a decision.
22. Is the generator of random edits written by hand or taken from a library? A library would be a new development dependency. **Decided on 2026-12-14:** by hand, in `test/random-edits.ts`. The question opens again only if the fuzzing of 0.11.0 outgrows it.
23. What is the number of the size budget, and what margin over the measured size does it keep? **Decided on 2026-12-14:** the size at 0.7.0 with a margin of 5%. The limits are 1,874,307 bytes for `app.js` and 61,288 bytes for `app.css`. At 0.8.0 the files have 1,801,159 and 59,062 bytes, and at 0.9.0, before the ceilings, 1,821,627 and 60,688 bytes. The limits stay. The license texts of 0.9.0 are a third file with a limit of their own, 406,050 bytes. **Changed on 2026-12-22:** the fixes of the bug hunt need more room than the 1,230 bytes left, so the owner set the limit for `app.js` to 1,880,000 bytes. **Changed again on 2026-12-22:** the reader and the writer of the page in parts need about 3.6 KB, so the owner set the limit for `app.js` to 1,884,000 bytes. **Changed on 2026-12-23:** the owner replaced every limit that follows a measured size with fixed limits derived from cited thresholds and measured costs. Over a limit means cutting code. [Size limits](size-limits.md) holds the derivation.

### Questions of the release automation

24. Which tool generates the changelog, and from which source? **Decided on 2026-12-14:** no new tool. A person writes `CHANGELOG.md`, and `scripts/draft-changelog.mjs` drafts entries from the git log for the editor of the release.
25. How does the workflow authenticate to npm? **Decided on 2026-12-14:** by Trusted Publishing with the OIDC token of GitHub Actions, without an npm token and with provenance. The owner published 0.7.0 by hand. **Enabled on 2026-12-14:** from 0.8.0 on, a pushed version tag starts the workflow, and it publishes after the owner approves the environment `npm`. **Changed on 2026-12-31:** the environment asks nobody. The tag of the owner is the approval, and a gate decides about the patch release that fixes a vulnerability. The trusted publisher must publish once before 2026-12-16 12:09 UTC, or it expires. [CONTRIBUTING.md](../../CONTRIBUTING.md#release) has the steps.
26. Which tool checks the licenses of the dependencies, and which licenses are accepted? **Decided on 2026-12-14:** a script, `scripts/check-licenses.mjs`, compares the licenses with `THIRD-PARTY.md`. The accepted licenses are fixed to the set of the present dependencies, and a new license fails CI. The decision names the MIT, Apache-2.0, BSD, and ISC families. MPL-2.0 (`lightningcss`, through `vite`) and PSF-2.0 (`argparse`, through `js-yaml`) are accepted too, on the condition that the documents say clearly that both are for development only. `THIRD-PARTY.md` says so, and `test/notices.test.ts` checks it.

### Questions of 0.8.0

27. Where does a jump from a validation issue go when the issue is at the root of the document? Does the jump also focus the property that the issue names? **Decided on 2026-12-14:** the jump goes to the Document tab, and when the issue names a property, the jump focuses that property.
28. What does accessibility cover beyond keyboard operation? Candidates are screen reader support and a named standard with a conformance level. **Decided on 2026-12-14:** keyboard operation, visible focus, and basic labels and roles that a screen reader can read. The project claims no conformance to a standard.
29. How does a person reach the tasks of the graph by keyboard? Candidates are keyboard navigation between nodes and an equivalent path through the table. **Decided on 2026-12-14:** no keyboard navigation between nodes. The path is the table together with a search for a node.
30. Does an automated accessibility checker run in CI, and which one? **Decided on 2026-12-14:** axe-core runs in the browser smoke, and CI fails on a finding of the impact serious or critical.

### Questions of 0.9.0

31. How does the command take the second document of a diff? The option becomes part of the promised command line. **Decided on 2026-12-14:** the positional input is the new document, and `--diff <old-file>` gives the old one.
32. Which rule decides that two elements of two documents are the same element? Candidates are the `spdxId`, the package URL, and the name with the version. **Decided on 2026-12-14:** in layers. The exact `spdxId` comes first, then the package URL without its version, and then the name. The page shows which of them matched. An element without a match is added or removed. **Changed on 2026-12-15:** the `spdxId` counts first only if the type and the name agree. An element that has no partner after the name matches by its `spdxId` alone, except a license expression. An element without a name matches by identical content first, and then by its `spdxId` alone.
33. Which change counts as "changed"? The points to decide are properties, relationships, and VEX statuses. **Decided on 2026-12-14:** a change of a property, an added or removed relationship, and a change of a VEX status. The creation information and the identity of the document do not count.
34. Where does the page show the diff? Candidates are marks in the present tables, a new tab, and marks in the graph. **Decided on 2026-12-14:** marks in the present tables, with a filter. A removed element is a ghost row. There is no new tab.
35. Can a diff page be edited and saved, and which of the two documents does a save write? **Decided on 2026-12-14:** no. A diff page is read-only.
36. What are the numbers of the two time ceilings, and what margin over the baseline do they keep? **Decided on 2026-12-14:** the baseline on the CI runner comes first, and each ceiling is about twice its baseline, because the runner varies. **Set on 2026-12-14:** twice the median of 9 runs on the runner of the CI run 49421184093. A 10,000-element document converts within 740 ms and is usable within 1,940 ms. As a diff page, it converts within 1,020 ms and is usable within 2,802 ms.
37. Does a diff page of two 10,000-element documents have its own ceiling? **Decided on 2026-12-14:** yes, a looser one that is based on its own measurement.
38. Which work runs on the home PC? The exit criteria take the baseline and the ceilings from the CI runner, and the owner did not say whether a measurement on the home PC counts. **Decided on 2026-12-14:** the reference measurements, such as the AGL image. The ceilings are judged on the CI runner. Both are recorded with the machine and the versions.

42. The page embeds the program of the viewer, so any change of the program changes every page. Does the exit criterion of a byte-identical page mean the parts of the page outside the program and the stylesheet? A comparison of the commits before and after ee1c685 found those parts identical for the three samples of the repository.

### Questions of 0.10.0

43. What does a save do while validation still runs? [The exploration report](exploration-0100.md#a-save-before-validation-ends) compares four behaviors. 0.10.0 ships the recommended one. The save writes the document and the page says that the result of validation was not known. **Decided on 2026-12-15:** as recommended.
44. Is the preparation of the graph split into slices in 0.11.0? On the AGL image it blocks the page for about 7 seconds behind its notice. The recommendation is yes, because it is the largest block that is left. **Decided on 2026-12-15:** as recommended. The owner decided before a fix of `depthOf` in 0.10.0 cut the graph opening on the AGL image from about 8 to about 2 seconds, so the gain of the split is smaller than the question assumed.
45. Is chunked loading dropped, or kept as a question for later? No candidate was decisive. The recommendation is to drop it for 0.11.0. **Decided on 2026-12-15:** as recommended.

### Questions of 0.11.0

39. Which targets does the optimization part take, and is there a goal beyond the ceilings of 0.9.0?
40. What ends the fuzz-and-fix period? Candidates are a fixed length and a number of fuzz hours without a new defect. **Decided on 2027-01-01:** a fixed amount, 20,000 damaged inputs and 250 seeds of random edits without a new defect.
41. Does 1.0.0 wait for a period of use after 0.11.0, and how long? **Decided on 2027-01-01:** no, there is no waiting period.

This question came after the release of 0.11.0.

46. 0.11.0 was released on 2026-12-17 with a part of its plan. The fuzz-and-fix period and the compatibility audit did not run. The optimizations do not record each number before and after with its command, and the split of the graph preparation that question 44 decided was not done. Do these parts go into 0.11.x releases or into a 0.12.0? 0.12.0 holds none of them. Step 1 of 1.0.0 asks that every exit criterion of every release passes on `main`, so the answer decides which release holds these exit criteria. **Decided on 2027-01-01:** the fuzzing and the audit are done after 0.17.0, and go into the release that follows it.
