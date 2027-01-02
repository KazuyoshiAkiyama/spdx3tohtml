# spdx3tohtml

<img src="https://raw.githubusercontent.com/KazuyoshiAkiyama/spdx3tohtml/main/examples/logo.svg" alt="The spdx3tohtml logo: SPDX3 at the top, to between a curly brace and an angle bracket, and html at the bottom" width="160">

[![CI](https://github.com/KazuyoshiAkiyama/spdx3tohtml/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/KazuyoshiAkiyama/spdx3tohtml/actions/workflows/ci.yml?query=branch%3Amain)
[![GitHub Pages](https://github.com/KazuyoshiAkiyama/spdx3tohtml/actions/workflows/pages.yml/badge.svg?branch=main)](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/)
[![npm version](https://img.shields.io/npm/v/spdx3tohtml)](https://www.npmjs.com/package/spdx3tohtml)
[![License](https://img.shields.io/npm/l/spdx3tohtml)](LICENSE)
[![Node.js version](https://img.shields.io/node/v/spdx3tohtml)](package.json)

spdx3tohtml turns an SPDX 3 JSON-LD document into one self-contained HTML file. Anyone who receives the file opens it in a browser and reads the SBOM as a table, as a graph, and as a tree of packages, edits it, and exports it again. The file needs no server, no installation, and no network connection.

spdx3tohtml exists so that the different people who work with an SBOM, including people who are not engineers, share one view of it.

Try the [live demo](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/).

## Install

The command needs Node.js 22 or later, with WebAssembly, so it does not run with `--jitless`.

The page needs Chrome 100, Edge 100, Firefox 113, Safari 16.4, or newer, with WebAssembly. If a server sends the page with a `Content-Security-Policy` header of its own, that header must allow `'wasm-unsafe-eval'`. See [The page is compressed](docs/command/cli.md#the-page-is-compressed).

The page and the command read the document with a kernel that is written in Rust and compiled to WebAssembly. Each page contains it. A document can use up to 4 GB of the memory of the kernel. See [Convert a large input](docs/command/cli.md#convert-a-large-input).

```sh
npx spdx3tohtml input.spdx3.json     # run without installing
npm install -g spdx3tohtml           # or install
```

## Use

```sh
spdx3tohtml input.spdx3.json                          # writes input.spdx3.html
spdx3tohtml input.spdx3.json -o sbom.html -t "My SBOM"
cat input.spdx3.json | spdx3tohtml -o sbom.html
```

| Option | What it does |
| --- | --- |
| `-o, --output <path>` | Output path. `-` writes to standard output when the page is complete. |
| `-t, --title <text>` | Title of the page. |
| `--icon <file>` | Image for the favicon and the header. |
| `--theme <name>` | Colors of the page. See [the themes](docs/command/themes.md). |
| `--lang <ja\|en>` | Language the page opens in. |
| `--edit <on\|off>` | `off` writes a page without Edit mode. |
| `--view <both\|table\|graph>` | `table` or `graph` writes a page with that view only, for example to embed it. |
| `--config <file>` | YAML file that sets which columns the tables have and how they look. Any SPDX property of a table's elements can be a column. `--print-default-config` prints the default with a comment on every setting. See [the reference](docs/command/config-reference.yaml) and [the rules](docs/command/config.md). |
| `--vex <file>` | OpenVEX 0.2.x file whose statements the page shows. Give it again for more files. See [Add OpenVEX statements](docs/command/cli.md#add-openvex-statements). |
| `--license-texts <on\|off>` | `off` leaves out the texts of the SPDX License List. By default the page shows the text of a license when the document gives its identifier on the list but not its text. See [Read the texts of listed licenses](docs/command/cli.md#read-the-texts-of-listed-licenses). |
| `--diff <file>` | Older SPDX 3 document. The page marks what was added, removed, and changed since then. See [Compare with an older document](docs/command/cli.md#compare-with-an-older-document). |
| `--adapter <file>` | JavaScript file that loads the document from your server and saves it there. See [Load and save through an adapter](docs/integration/adapter.md). |
| `--serve` | Serve the HTML on `127.0.0.1`. |

[docs/README.md](docs/README.md) lists all documents. [docs/command/cli.md](docs/command/cli.md) lists every option, the `rehash` subcommand, and the exit codes.

## Input

The command reads SPDX 3 JSON-LD whose `@graph` is an array. It keeps unknown properties and extension-profile keys as they are. It does not read SPDX 2.x. The command refuses input that no real SBOM has, such as more than 64 levels of nesting or a property that an object has twice. See [the limits](docs/command/cli.md#convert-a-large-input).

Each element must be an object of `@graph`. The page does not show elements that are written inside another element, as in the SBOM that CMake 4.5 writes. See [the form of the elements](docs/command/cli.md#the-form-of-the-elements).

## The page

| Task | How |
| --- | --- |
| Read the packages | The page opens on the Packages table. Each row shows the supplier, licenses, package URL, CPE, copyright and attribution texts, comment, hashes, file count, dependencies, and vulnerabilities of one package. A table shows one page of rows at a time, which is 1,000 rows. A tab with more rows has a page field and buttons for the previous and the next page, beside the count of rows. A sort, a filter, or a search goes back to the first page of rows. A download location that is a web address is a link, which opens in a new tab. In Edit mode, hold Ctrl to open it from the table. |
| Read the vulnerabilities | The Vulnerabilities tab follows Packages. It lists each vulnerability with the package that it concerns and the status of the last claim. A claim is the status that one source gives for one vulnerability in one product. The sources are the Security elements of the document and the files of `--vex`. The Vulnerabilities column of the Packages tab lists the vulnerabilities of each package with their statuses. Click one to go to its row. |
| Read the rest | Five more tabs contain the rest: Files, Licenses, Relationships, Document, and Other. |
| Find something | Type in the search field of the header. The search starts when you pause, or at once when you press Enter or empty the field. The search field of a table works the same way. Click a column heading to sort by it. Click the funnel of a heading to filter by it. |
| Copy cells | Drag across cells to select a cell range. Press a cell of the `…` column to select a row. Right-click a heading, or touch and hold it for half a second, and choose **Copy column** to copy a column, or **Select column** to select it. Shift+click and Shift+arrow extend the range. So does a drag, with the mouse or a finger, of the small square at the bottom-right corner of the range. Press Ctrl+C, or right-click inside the range and choose **Copy selected cells**, to copy the range. Ctrl+C on one cell copies its text, as **Copy cell** does. Two cells or more are copied as tab-separated text and an HTML table. A paste of that table into an editable box in Chromium makes a table. A paste into Excel or Google Sheets was not tried. A right-click outside the range makes that cell the range. The copy contains the full value of each cell, without the headings and without the hidden columns. A sort, a filter, or a search moves the range back to the first cell. |
| Copy one cell | Right-click a cell, or touch and hold it for half a second, and choose **Copy cell**. In Edit mode, **Paste into cell** puts the text of the clipboard into an editable cell with the checks of the cell editor, and **Undo** reverts it in one step. If the browser does not let the page read the clipboard, a dialog takes the pasted text. |
| Copy from the details panel | Each property in the details panel has a copy icon. A text is copied as it is, and any other value as JSON. The copy icon at the top of the panel copies the whole element as a JSON-LD fragment. Both work in View mode and in Edit mode. |
| Copy and paste in the graph | Select nodes (turn on **Box select** for several) and choose the copy icon, or press Ctrl+C. The copy contains the nodes, the relationships between them, and the blank nodes that they use. To paste, open another page in Edit mode, and choose the paste icon or press Ctrl+V. The paste creates a new `spdxId` for each object, uses the CreationInfo of the target, and is one step of **Undo**. A reference to an element that is not in the copy is kept if the target has that element, and removed otherwise. An element that cannot do without such a reference, such as an Annotation without its subject, is left out, and the status line counts it. Assessments of the Security profile and the SpdxDocument are not copied and not pasted. Text that is not a copy from this tool is refused. |
| See what changed | Write the page with `--diff <older document>`. The **Change** column marks each row, and the buttons **Added**, **Removed**, and **Changed** filter by it. Click a change to read all changes of that row. This page is for reading, so it has no Edit mode and does not export. |
| Follow relationships | Click a package name to open the graph with that package as the scope. The scope is the package, file, or license that the graph is limited to. The graph of a package shows all that is below its card in the package tree. **Use this package as the scope** in the row menu limits the Vulnerabilities, Files, and Relationships tabs to a package too. The Graph view without a scope shows the whole document. **Simplified** draws a relationship as an edge, and **Full** draws it as a node. While a large graph is drawn, its nodes appear little by little, except on a computer that paints slowly. **Cancel** goes back to the graph before. **Neighbors** in the popup of a node opens its neighbor graph, which shows one element and the elements next to it. The breadcrumb above the graph lists the neighbor graphs that you opened. |
| See what a package is made of | Choose **Package tree** in the header or in **Menu**. A card stands for the packages that one recipe or build produced, and for the variants of a package. [What a card of the package tree bundles](docs/page/package-tree/cards.md) explains it with diagrams. The tree shows on which other cards it depends, also through the files of the packages. Open a card with the triangle beside it. Click a card to read what the document says about its package, such as the description, the supplier, the licenses, and the package URL. Below that are the cards that it depends on and those that need it, without those that it only contains, with **Go to card** beside each of them, its vulnerabilities with their VEX status, and a list of what is installed, its build, its sources, and its distribution files. **Go to row** beside each of them goes to its row in the table. The number of files below a package opens the list of their names, which you can search. The color of a card shows its most severe vulnerability, and a package that is not affected has a color for the kind of justification. If `appA` depends on `libB` and `libB` is affected, the card of `appA` says `from dependencies` and names `libB`, and its details show the way there. To see how far one vulnerability reaches, choose it in the field **Vulnerabilities** above the tree. Each card that needs or contains a package with this vulnerability then says `in the range` and where it comes from. A package that is fixed or not affected passes nothing on, but its own card still says what comes from its dependencies. The search field of the header searches the cards and the names of the elements in them. To come from the table or the graph, choose **Show in package tree** for a package. A dashed border marks a match that the page guessed from the name and version or from the package URL. The tree itself edits nothing. In Edit mode, the details panel edits the element of the chosen card. |
| Edit | Switch from View mode to Edit mode with **Edit** in the header. Double-click a cell, or use the details panel. In the Graph view, create an element from the palette, which is the list of element types beside the graph. To create a relationship, select a node, click its handle, and then click the other node. To change the VEX status of a vulnerability in a package, choose **Edit judgment** or **Add judgment** in the package tree or in the details of the vulnerability. The other assessments of the Security profile, such as CVSS, are read-only. In the Table view, click the **Add row** icon, a plus sign in the status line of each tab, or right-click a row and choose **Add row** or **Delete row**. The menu of a column heading, which a right-click on the heading opens, has **Add row** too. The icon is there also when the tab has no rows or a search hides them all. **Add row** creates an element of the type that the tab lists, a package on Packages and a file on Files, and selects it. Licenses and Other open the element dialog, and Relationships the relationship dialog. Vulnerabilities opens the element dialog on `security_Vulnerability`. Type its name there. Vulnerabilities has no **Delete row**. To delete a vulnerability, use its details panel. **Delete row** asks as the Delete key does, and **Undo** brings the row back. A relationship that points to several elements shows as several rows. It is one element, so **Delete row** on any of them reads **Delete all N rows**, says how many rows it deletes, and asks before it deletes them all. The Delete key on such a row of the table asks the same question. |
| Move a node | In Edit mode, in the Graph view, press a node and drag it with the mouse or a finger. The node stays where you drop it until you reload the page, also after a new layout, a filter, or a neighbor graph and the way back. **Fit** brings a node that you dropped far away back into view. If you change the `spdxId` of an element, its node loses its place and goes back to the layout, and **Undo** brings the place back. A click that does not move still selects the node. In View mode a drag on a node pans the graph. A move is not an edit. It is not a step of **Undo** and does not mark the document as not exported, and an exported file does not contain it. |
| Undo | Press Ctrl+Z to undo and Ctrl+Shift+Z to redo. |
| Go back to a screen | The Back and Forward buttons of the browser move between the screens that you opened. A new screen starts when you open a tab, switch between the Table view, the Graph view, and the package tree, select an element, set a filter, or go to an element from the validation list. The Graph view comes back with its scope and its breadcrumb. The address contains the screen, so a reload or a shared link opens the same one, also from a file. The two buttons never change the document and never lose an edit, and they are not Undo. |
| Validate | Open **Menu** and choose the validation entry. The page checks the SPDX 3.0.1 JSON Schema and the properties that the SPDX 3.0.1 model requires. A failure does not block exporting. Click an entry of a list to go to its element. |
| Export | Press Ctrl+S to export the page with its edits as HTML. **Export JSON-LD** writes the document alone. The header shows **Not exported** while the document has changes that no export contains. |
| Work with the keyboard | The Tab key goes through the header, the tabs, the table, and the details panel. The arrow keys move between the tabs, between the headings, and between the cells. Enter on a heading sorts, and Shift+F10 opens its menu or the menu of a row. In the cells, Enter selects the row, Tab then goes to its links and buttons, and F2 edits a cell. In the Graph view, Enter in the search field goes from node to node. In the package tree, the up and down arrow keys move between the cards, the right and left arrow keys open and close a card, and Enter shows its details. Escape closes a popup, and the focus goes back to the control that opened it. |
| Change the language | Open **Menu** and choose English or Japanese. |
| Read the licenses | Open **Menu** and choose Licenses. The page contains the license text of every library that it bundles. An exported page contains the same text. |

A page written with `--edit off` has no Edit mode and no undo. A reader can still browse, validate, and export the document.

An edited document is exported with a new identity: a new CreationInfo, and a document identifier that ends with `.edited`. Only references to the document and its SBOMs take the new identifiers. Other values stay as they are, even when they equal an identifier. An element created in the page takes the new CreationInfo. In a document without an `SpdxDocument` element, no identifier changes, and the export adds a new CreationInfo only when the page created an element.

When you change the `spdxId` or `@id` of an element, every reference to the former value moves to the new value, unless another object still has the former value. The element keeps its CreationInfo. The message after the export gives the number of references to a changed identifier.

Hashes and verification codes are exported as they were read. `spdx3tohtml rehash` computes the package verification codes again.

## Examples

The [live demo](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/) has a page for each sample below. The workflow [Pages](.github/workflows/pages.yml) writes the pages from `main` and publishes them.

[examples/licence-review.yaml](examples/licence-review.yaml) is a column configuration for a license review. It keeps the columns that a reviewer reads, in the order of the review. The copyright statement wraps, the identifiers are in monospace, and `software_sourceInfo` is a column, although the default table does not show that property. [One page of the demo](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/yocto-like-sample.licence-review.en.html) is the Yocto-like sample written with it. Compare it with [the page without it](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/yocto-like-sample.en.html).

| Sample | Content |
| --- | --- |
| `yocto-like-sample` | A synthetic firmware product of about 1,000 objects, with every class that the page creates. Every name in it is invented. |
| `incomplete-sample` | A synthetic document that fails validation. |
| `yocto-like-large-sample` | Four synthetic products of 400 recipes in about 10,000 objects, which `scripts/gen-yocto-like-large-sample.mjs` writes. The products are the roots of the document. They share packages, and one is inside another. Every name in it is invented. Without a GPU, its **Full** graph takes a long time to draw, and the page is slow when you move that graph. |
| `diff-sample` | The Yocto-like sample written with `--diff`, compared with an older version that `scripts/gen-yocto-like-sample-old.mjs` derives from it. |

The demo also opens [original documents of other projects and tools](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/): Zephyr, Xen, Kubernetes, Bazel, Syft, Trivy, FOSSology, cdxgen, Microsoft sbom-tool, spdx-maven-plugin and Pitloom. Your browser loads each one from its publisher, and the front page of the demo says its publisher, its size, and its license. Some publishers, such as the one of the Xen document, are not the project itself.

The adapter sample, [in English](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/adapter-sample.en.html) and [in Japanese](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/adapter-sample.ja.html), loads a large document from a file beside the page: the SBOM of an image of Automotive Grade Linux 22.0.1, with about 109,000 objects. Neither the document nor the download server states a license for it.

The Android sample, [in English](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/android-sample.en.html) and [in Japanese](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/android-sample.ja.html), shows the SBOM of a phone image from the latest build of the Android Open Source Project, with about 79,000 objects on 2026-12-31. Google publishes it as SPDX 2.3 under CC0-1.0, and bomsmith converts it to SPDX 3.

The SBOM of spdx3tohtml itself is on the same site, [in English](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/spdx3tohtml-sbom.en.html), [in Japanese](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/spdx3tohtml-sbom.ja.html), and as an [SPDX 3 file](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/spdx3tohtml-sbom.spdx.json). Trivy lists the npm packages, cargo-sbom lists the Rust crates, and bomsmith merges the two lists after each push to `main`. Trivy also looks for known vulnerabilities. The document lists each one that it finds as under investigation, and records the scan when it finds none. The package `spdx3tohtml` contains the packages that the npm package ships. The document also lists each file of the source with its hashes, and with its license if the tool reuse reads one.

[docs/project/sample-sources.md](docs/project/sample-sources.md) gives the source and the license of the sample data and of the bundled schema.

## Use from JavaScript

A Node.js server or a build script can call `convert` from the package in place of the command. It writes the same page and returns the warnings. The API is experimental in 0.x. [docs/integration/api.md](docs/integration/api.md) describes it, and [Embedding in a web page](docs/integration/api.md#embedding-in-a-web-page) shows the page in an `<iframe>` of a web application.

```js
import { convert } from 'spdx3tohtml';
```

## Develop

[CONTRIBUTING.md](CONTRIBUTING.md) contains the working method, the compatibility policy, the procedures for a theme, an SPDX profile, and a corpus entry, and a [glossary](CONTRIBUTING.md#glossary) of the project's own terms.

```sh
npm ci                           # the build also needs rustup, or the file that "Build the kernel" in CONTRIBUTING.md names
npm test                         # builds, then runs the light tests and the check of test/manifest.json
npm run test:changed             # runs only the tests that the changed files select
npm run test:heavy               # runs the slow tests, which the release workflow runs
npm run build                    # builds and typechecks
npm run dev                      # serves the interface through Vite
npm run build && node scripts/gen-examples.mjs    # writes the example pages to examples/, which git ignores
```

## License

MIT. Copyright (c) 2026 Kazuyoshi Akiyama. See [LICENSE](LICENSE).
