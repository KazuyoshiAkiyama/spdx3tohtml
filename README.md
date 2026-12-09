# spdx3tohtml

[![npm version](https://img.shields.io/npm/v/spdx3tohtml.svg)](https://www.npmjs.com/package/spdx3tohtml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js >= 22](https://img.shields.io/badge/Node.js-%3E%3D22-green.svg)](package.json)
[![Live demo](https://img.shields.io/badge/Live_demo-GitHub_Pages-brightgreen.svg)](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/rich-sample.ja.html)

spdx3tohtml is a command that turns an SPDX 3 JSON-LD document into one self-contained HTML file, and it is the viewer embedded in that file. The file holds the input document and the viewer together. Opening it in a browser shows the tables, the graph, and the detail inspector with no network connection.

## What it reads and what you can change

The command reads SPDX 3 JSON-LD whose `@graph` is an array. Each object in `@graph` keeps unknown properties and extension-profile keys. Validation uses the SPDX 3.0.1 JSON Schema shipped with the tool. A document that does not match the schema can still be saved as JSON-LD and as HTML.

Version 0.1.0 can search, filter by type, change a property, create an Element, add a Relationship, assign one relationship to many selected elements, delete an object, and write the result as JSON-LD or HTML. The page opens on a table of the packages, with the license, the package URL, the CPE, and the notice text of each package in its row. The graph opens in the human view, as a left-to-right hierarchy. A contains relationship is an ordinary edge. Selecting a node opens its properties in the graph, and drill-down shows that element with the elements one hop away. Undo and Redo cover edits and view changes. SHACL validation, license analysis, and vulnerability analysis are outside this version.

The page can show its controls in English or Japanese. The language control changes only those controls. It does not change the SPDX document.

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

Pass an input file. The command writes a file in the current directory, replacing a `.json` or `.jsonld` suffix with `.html`. Omit the file name to read standard input. That path writes `spdx3tohtml.html`.

```sh
spdx3tohtml fixtures/example13.spdx3.json
spdx3tohtml fixtures/agl-base-files.spdx.json -o ./base-files.html -t "base-files"
```

`-o -` writes the HTML to standard output. `--serve` serves that HTML on `127.0.0.1` only. After the server starts, the command writes the URL as one line on standard output.

`-p` sets the port. The default port is 4173. `0` asks the operating system for a free port. `-h` prints usage. `-v` prints version `0.1.0`. `--serve` and `-o -` cannot be used together.

`--lang ja` or `--lang en` sets the language shown when the page opens. The default is `en`. The language control in the page can switch to the other language later.

Exit code 0 means success. Exit code 1 means the arguments are wrong. Exit code 2 means the input is wrong. Exit code 3 means writing or serving failed. Input that is not JSON, and input whose `@graph` is not an array, produce no HTML and exit 2.

The page opens on the table. Table and Graph are separate pages. The header shows both, the search field, and the save buttons. The header and the graph toolbar draw their actions as icons, and the tooltip of an icon names its action. View is the starting mode. Edit is the other control in that header. Menu holds the layout, the language, and short notes. An edit in View mode asks for a switch to Edit and does not change the document. In Edit mode, click a type in the palette to create an element, and drag from the handle of the selected node to another node to connect them. The palette lists every element class of the Core, Software, Simple Licensing, Expanded Licensing, AI, Dataset, Build, and Security profiles that a document can instantiate, grouped by profile, and a new element starts with the required properties of its class, so it is schema-valid at once. The inspector offers the other fields that the schema gives the class. The page offers only the relationship types that SPDX allows between those two types, and the chooser can create a `LifecycleScopedRelationship` or a vulnerability assessment relationship in place of a plain `Relationship`. Deleting an element also removes the relationships that would dangle, and Undo brings them back. Unsaved stays visible until the document is saved.

In the graph, use the wheel to zoom and drag the background to pan. The layout places every node, so a node cannot be dragged. The layout control starts on the hierarchy and can switch to a radial layout. Human is the readable view, and Graph draws every element, including each Relationship, as a node.

An edge carries no text: its color names the relationship type, the legend lists the colors, and the inspector shows the type of a selected edge. A selected node opens a property card with the name, the type, the core fields, and the relationship counts. Drill-down replaces the graph with that element's neighbors, and back returns to the previous layout. Box select lets a drag choose several nodes, and Relate adds one relationship from each of them to a chosen target.

The SpdxDocument element, a software package, and an SBOM are the largest round rectangles. A file is a rectangle, a license element is a tag, an agent is an ellipse, a build is a hexagon, and CreationInfo is the smallest diamond. In the pure graph view a relationship element is a rhomboid. Every SPDX 3.0.1 relationship type has its own edge color, and a legend lists the types in the current view. The SpdxDocument's `creationInfo` is an edge to its CreationInfo element, and the hierarchy places the SpdxDocument at the top left.

The table page has six tabs: Packages, Files, Licenses, Relationships, Document, and Other. Each tab button shows the number of its rows, and every object of the document is in exactly one tab. A Packages row rolls up what is attached to the package: the supplier, the declared and the concluded license, the package URL, the CPE, the notice text of the package and its files, the hashes, the number of files, and the direct dependencies. A Files row names the package that owns the file. The inspector is a panel along the bottom of the table page, and it shows the element of the selected row. A cell whose content does not fit on one line, such as the notice text, opens the full content in a popup.

Click a package name to open the graph of that package: the package, its contents, the packages it depends on, and its direct neighbors. The "…" button of a row, a right click, or a long press opens a menu with the same jump and with a scope that narrows the Files and the Relationships tabs to the package. A chip names the scope on both pages and clears it.

Click a table heading to switch that column between ascending and descending order. The funnel button of a heading, or a right click on the heading, opens the filter of that column: a text that the cell must contain, and the distinct values of the column with a count and a box each. The filters of several columns combine, the heading of a filtered column is marked, and one control above the grid clears them all. In a browser the table draws the visible rows, and a cell shows its value as text. The detail inspector edits a string, a number, or a boolean directly. An array or an object is edited as JSON. While that JSON is invalid, the property is left unchanged.

## Examples

[examples/rich-sample.ja.html](examples/rich-sample.ja.html) is the main demo, generated with `--lang ja`, and it is published as a [live demo on GitHub Pages](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/rich-sample.ja.html). [examples/rich-sample.en.html](examples/rich-sample.en.html) is the same document generated with `--lang en`. The document is synthetic: `scripts/gen-rich-sample.mjs` writes it, and every name, hash, and vulnerability in it is invented. It describes a fictional firmware product in about 650 objects, and it holds at least one element of every class that the edit screen creates: packages, files, snippets, an AI package and its datasets, builds, license elements of both licensing profiles, agents, vulnerabilities with their assessment relationships, and annotations.

[examples/agl-base-files.en.html](examples/agl-base-files.en.html) is the AGL base-files document generated with `--lang en`. The page opens in English.

[examples/agl-base-files.ja.html](examples/agl-base-files.ja.html) is the same AGL document generated with `--lang ja`. The page opens in Japanese.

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
