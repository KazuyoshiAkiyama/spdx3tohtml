# spdx3tohtml

[![npm version](https://img.shields.io/npm/v/spdx3tohtml.svg)](https://www.npmjs.com/package/spdx3tohtml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js >= 22](https://img.shields.io/badge/Node.js-%3E%3D22-green.svg)](package.json)
[![Live demo](https://img.shields.io/badge/Live_demo-GitHub_Pages-brightgreen.svg)](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/rich-sample.ja.html)

An SPDX 3 SBOM needs to be readable by non-engineers too. The information attached to a package — its licenses, PURL, CPE, NOTICE text — is best checked in a table, while a large number of relationships is much easier to follow in a graph. Excel is strong for tables but becomes inefficient and unwieldy with many relationships. Server-side rendering will likely become the mainstream approach, but when an SBOM is distributed, not every stakeholder has access to that server.

So spdx3tohtml wraps the SPDX 3 document in HTML instead. It is a command that turns an SPDX 3 JSON-LD document into one self-contained HTML file, with the viewer embedded in that file. Anyone who receives the file opens the same view in a browser — no server, no installation, no network connection. The page is not read-only: you can edit in place and save back to JSON-LD or HTML.

## What it does

- The page opens on a **table of the packages**, each row rolling up what is attached to the package: supplier, declared and concluded license, package URL, CPE, notice text, hashes, file count, and direct dependencies. Five more tabs — Files, Licenses, Relationships, Document, Other — hold the rest of the document.
- The **graph** shows the same document as a hierarchy flowing from the top left. Clicking a package name in the table opens the graph scoped to that package.
- **Editing**: search, filter by type or by column, change a property, create an element of the instantiable classes of the major profiles (Core, Software, Simple Licensing, Expanded Licensing, AI, Dataset, Build, Security), add relationships — including one relationship assigned to many selected elements at once — and delete objects. Undo and Redo cover edits and view changes.
- The controls are in English or Japanese, switchable in the page. The switch changes only the controls, never the document.

The command reads SPDX 3 JSON-LD whose `@graph` is an array. Unknown properties and extension-profile keys are kept as they are. Validation uses the SPDX 3.0.1 JSON Schema shipped with the tool. The SPDX 3.0.1 model is stricter than that schema: a class can make a property that it inherits mandatory, such as the name of a package or the primary purpose of an AI package. The page lists the elements that lack such a property under Model conformance, apart from the schema result. Neither list blocks saving, so a document that fails either check can still be saved. SHACL validation, license analysis, and vulnerability analysis are outside this version.

## Install

The command needs Node.js 22 or later. The published package is prebuilt, so installing it is all there is to do.

Run it without installing:

```sh
npx spdx3tohtml input.spdx3.json -o output.html
```

Or install it:

```sh
npm install -g spdx3tohtml
```

## Use

```sh
spdx3tohtml fixtures/example13.spdx3.json
spdx3tohtml fixtures/agl-base-files.spdx.json -o ./base-files.html -t "base-files"
```

Pass an input file and the command writes an HTML file in the current directory, replacing a `.json` or `.jsonld` suffix with `.html`. Omit the file name to read standard input; that path writes `spdx3tohtml.html`.

### Options

| Option | What it does | Default |
| --- | --- | --- |
| `-o, --output <path>` | Output path. `-` writes the HTML to standard output. | The input name with `.json` or `.jsonld` replaced by `.html`, in the current directory |
| `-t, --title <text>` | Title of the generated page. | `spdx3tohtml` |
| `--lang <ja\|en>` | Language the page opens in. The page can switch later. | `en` |
| `--serve` | Serve the HTML on `127.0.0.1` only, and print the URL as one line on standard output. Cannot be combined with `-o -`. | Off |
| `-p, --port <number>` | Port for `--serve`. `0` asks the operating system for a free port. | `4173` |
| `-h, --help` | Print usage and exit. | |
| `-v, --version` | Print the version (`0.4.1`) and exit. | |

### Recompute the package verification codes

```sh
spdx3tohtml recompute-verification-code input.spdx.json -o output.spdx.json
```

A first argument that is `recompute-verification-code` selects this subcommand. Every other call converts to HTML as before. The subcommand reads an SPDX 3 JSON-LD document and computes again every `PackageVerificationCode` that a package carries in `verifiedUsing`: the SHA-1 of the SHA-1 hashes of the files that the package `contains`, in lower case, sorted, and joined, without the files listed in `packageVerificationCodeExcludedFile`. The new value is the `hashValue` of the code. The document is written as JSON to the path of `-o`, or to standard output without `-o` and with `-o -`, and the input file is never changed. A package is left as it is, with a warning on standard error, when one of its files has no SHA-1 hash, when it contains no file, or when its code is not a `sha1` code. The command then still exits with 0, and the last line on standard error counts the codes that were computed, changed, and skipped. Use it after an edit in the page changed the files of a package.

### Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | The arguments are wrong |
| 2 | The input is wrong — it cannot be read, it is not JSON, or `@graph` is not an array of objects. No HTML is produced |
| 3 | Writing or serving failed |

### The generated page

**Table page** (the page the file opens on)

- Six tabs — Packages, Files, Licenses, Relationships, Document, Other — each showing its row count. Every object of the document is in exactly one tab.
- A Files row names the package that owns the file. A notice cell and a hashes cell hold one line and open every value in full in a popup. Any other long cell is cut short and shows its full text as a tooltip.
- A column that shows an SPDX property is headed by the name of that property, such as `software_packageVersion` or `suppliedBy`, in English and in Japanese alike. The Packages columns follow the order of the package fields of SPDX 2.3. A heading is tinted by how much the column is expected to be filled: light red for what the SPDX 3.0.1 Lite profile or the model requires, light yellow for what Lite recommends, and grey for the rest. The columns button of the status line, an icon of a sheet in three columns, hides and shows the columns of every tab but Document. The field beside it searches in this table: it keeps the rows of the shown tab with the text in a cell, while the search of the header reads the whole document.
- Click a column heading to sort by it. The funnel button of a heading, or a right click on the heading, opens that column's filter: a text the cell must contain, plus the distinct values of the column, each with a count and a checkbox. Filters of several columns combine, a filtered heading is marked, and one control above the grid clears them all.
- In Edit, double-click a cell that shows one single-valued property, such as a version, a purpose, a supplier, or a download location, to edit it in the cell. Enter or a click elsewhere commits, and Escape cancels. A cell that holds a list, such as the originators or the hashes, is edited in the inspector, and a double click puts the focus in its field there. A count, a rolled-up license, or a notice is derived from other elements and has no editor.
- A property that takes its value from a vocabulary of the schema, such as the primary purpose or the relationship type, is edited in a combobox, in the cell and in the inspector. The list shows the vocabulary, and typing narrows it: `ins` leaves `install`. Up and Down move the highlight, Enter or a click chooses a candidate, and Escape closes the list. The list is an aid: text outside it is stored, and the validation reports it.
- Any other text property offers the values that the document already stores under the same property, the most frequent first, each with the number of times it occurs. A supplier, a version, or a copyright text that the document uses once is one choice away for the next element.
- The details panel folds to a thin bar that names the selected element, on the table page and on the graph page, and gives its space to the table or the graph. It stays folded while you select rows or nodes, until its control opens it again.
- The toolbar of the header folds to a thin bar in the same way, from the button at the right end of the header, so that the table or the graph has the whole screen.
- The inspector along the bottom shows the element of the selected row. A string, a number, or a boolean is edited directly; an array or an object is edited as JSON, and while that JSON is invalid the property is left unchanged.
- Under the SPDX 3 name of a property the inspector gives the SPDX 2.3 field it corresponds to, such as Package Version under `software_packageVersion`, where SPDX 2.3 has one.
- Click a package name to open its graph. The "…" button of a row, a right click, or a long press opens a menu with the same jump, and with a scope that narrows the Files and Relationships tabs to that package. A chip names the active scope and clears it.
- The name of a file and the first cell of a license are the same link: a click opens the graph of that element with the elements one relationship away. Such a scope narrows the graph and leaves the tabs whole. After any of these jumps, Back to the previous graph in the graph toolbar returns in one press to the graph that was shown before.

**Graph page**

- Two views: Human, the readable view, and Graph, which draws every element — including each Relationship — as a node. The layout starts as a hierarchy and can switch to radial. The wheel zooms, dragging the background pans; the layout places every node, so a node cannot be dragged.
- An edge carries no text: its color names the relationship type, the legend lists the colors, and the inspector shows the type of a selected edge. Node shapes separate the kinds at a glance: the SpdxDocument, a package, and an SBOM are the largest round rectangles; a file is a rectangle, a license element a tag, an agent an ellipse, a build a hexagon, CreationInfo the smallest diamond.
- Selecting a node opens a property card with its name, type, core fields, and relationship counts. Drill-down replaces the graph with that element's neighbors; Back returns to the previous layout. In Edit, with Box select turned on, a drag selects several nodes, and Relate adds one relationship from each of them to a chosen target.

**View and Edit modes**

- Menu, the first button of the header, is a navigation menu: it opens either page, any sheet of the table, the search field, the validation lists, both saves, and in Edit also Create Element and Create Relationship, and it closes behind the chosen entry. The settings sit below the entries: the type filter, the layout, the language, and the switch for the details panel.
- The page starts in View. An edit attempted in View asks for a switch to Edit and does not change the document. The header shows the current mode, the search field, and the save buttons; the header and the graph toolbar draw their actions as icons whose tooltips name the action.
- In Edit, the palette lists the instantiable element classes of the major profiles, grouped by profile. Two instantiable classes are left out, `IndividualElement` and `expandedlicensing_IndividualLicensingInfo`, because SPDX gives them meaning only through its named individuals such as `NoneElement` and `NoAssertionLicense`. Click a type to create an element. It starts with the properties that the JSON Schema requires of its class and with those that the SPDX 3.0.1 model makes mandatory for it, each filled with a placeholder such as `TODO`. It therefore passes the schema and the model cardinality check at once, but the placeholders are yours to replace. The inspector offers the other fields the schema gives the class.
- Drag from the handle of the selected node to another node to connect them. Only the relationship types SPDX allows between those two types are offered, and the chooser can create a `LifecycleScopedRelationship` or a vulnerability assessment relationship in place of a plain `Relationship`.
- Deleting an element also removes the relationships that would dangle; Undo brings them back. An unsaved-changes marker stays visible until the document is saved, or until Undo brings back the document that was last saved.
- Save as, the disk button of the header or Ctrl+S, writes the page with its edits to a file that you choose each time. It proposes the name of the open file, with `.edited`, `.edited-2`, and so on once the document is edited. A browser without the File System Access API downloads the file under that name. After the save the page offers to open the saved file, and after a save over the open file it asks you to reopen it. Closing the tab with unsaved changes asks first.
- A document that was edited is saved with a new identity, by every save: a new CreationInfo with the time of the save and spdx3tohtml as its tool, a document identifier that ends with `.edited`, and the former identifier in the comment of the CreationInfo. Elements created in the page name the new CreationInfo. Hashes and verification codes are written as they were read, and a notice says that they may no longer match. A document that was not edited, or that Undo brought back, is saved exactly as it was read.

## Examples

[examples/rich-sample.ja.html](examples/rich-sample.ja.html) is the main demo, generated with `--lang ja`, and it is published as a [live demo on GitHub Pages](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/rich-sample.ja.html). [examples/rich-sample.en.html](examples/rich-sample.en.html) is the same document generated with `--lang en`. The document is synthetic: `scripts/gen-rich-sample.mjs` writes it, and every name, hash, and vulnerability in it is invented. It describes a fictional firmware product in about 650 objects, and it holds at least one element of every class that the edit screen creates: packages, files, snippets, an AI package and its datasets, builds, license elements of both licensing profiles, agents, vulnerabilities with their assessment relationships, and annotations.

[examples/agl-base-files.en.html](examples/agl-base-files.en.html) is the AGL base-files document generated with `--lang en`. The page opens in English.

[examples/agl-base-files.ja.html](examples/agl-base-files.ja.html) is the same AGL document generated with `--lang ja`. The page opens in Japanese.

[examples/incomplete-sample.en.html](examples/incomplete-sample.en.html) and [examples/incomplete-sample.ja.html](examples/incomplete-sample.ja.html) show what the page does with a document that is not complete. `fixtures/incomplete-sample.spdx.json` is a synthetic document of 22 objects that the tool opens although it fails both checks: a CreationInfo without `createdBy`, packages without a version, a supplier, a name, or a license, an AI package without what its profile makes mandatory, a file that no package owns, a snippet without its file, and relationships without a type or with a target that is not in the document. The Validation lists name each gap, and the empty cells show where to fill it in.

The two files of a pair embed the same SPDX graph. The language control changes the interface text and leaves the graph as it was.

## Develop

The tests run on the TypeScript sources through the test runner built into Node.js. `npm test` builds the bundles before it runs them. `npm run build` builds those bundles and then typechecks the sources. `npm run dev` serves the interface through Vite. The page it serves is for editing. The file the command writes is still the self-contained HTML.

```sh
npm test
npm run build
node dist/cli.js fixtures/example13.spdx3.json -o /tmp/example13.html
```

The Node tests use a DOM without browser form behavior and a stand-in for the graph renderer. `scripts/browser-smoke.mjs` opens a generated file in Chromium through Playwright, which is installed outside this repository and found through `PLAYWRIGHT_PATH`. It checks that the page opens on the Packages tab, that each tab shows its rows, that a column filter narrows the rows and clears, that a selected package fills the bottom inspector, that no text or box of the open inspector overlaps another, and that a package name opens a scoped graph. With `interact` as the third argument it also box-selects, runs Relate, and edits a multi-line string.

```sh
PLAYWRIGHT_PATH=/path/to/node_modules/playwright node scripts/browser-smoke.mjs /tmp/example13.html /tmp/smoke interact
```

`docs/spec.md` is the specification. `docs/implementation-plan.md` records what this version builds and what it leaves out. `docs/sample-sources.md` records where the real sample came from. `fixtures/example13.spdx3.json` is the official example. `fixtures/agl-base-files.spdx.json` is the AGL package document.

## License

This software is distributed under the MIT License. The copyright notice is Copyright (c) 2026 Kazuyoshi Akiyama <akiyama.kazuyoshi.64w@kyoto-u.jp>. The full text is in `LICENSE`.
