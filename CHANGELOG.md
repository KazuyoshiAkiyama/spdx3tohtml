# Changelog

Each release has an entry here. The releases up to 0.6.0 have none. [CONTRIBUTING.md](CONTRIBUTING.md#release) says how an entry is written.

## 0.10.0 - 2026-12-15

A large document opens sooner in a much smaller page, and the page copies and pastes cells, elements, and parts of the graph.

### Breaking changes

- Every page stores its documents compressed with gzip, and the page decompresses them when it opens. A page needs a browser with `DecompressionStream`: Chrome or Edge 80, Firefox 113, or Safari 16.4 or later. An older browser shows a message in place of the document. The page of the AGL image SBOM, 107,566 elements, is 10.9 MiB instead of 93.8 MiB. **Save HTML** and **Save as** write compressed pages too. A script that reads `#spdx-data` from a page gets gzip in base64 now, not JSON, and has to decode it.

### Added

- The table shows before validation ends. Until it ends, the validation panel says **Validating** with moving dots, and it lists no issue and no count. The dots stand still when the system asks for reduced motion. A save before the end writes the document and says that the result was not known.
- The first opening of the graph says that the graph is being prepared.
- The details panel has a copy button on each property and one for the whole element. The whole element is copied as SPDX 3 JSON-LD. When the browser refuses the clipboard, the page selects the text for the system copy.
- The menu of a cell has **Copy cell** and, in edit mode, **Paste into cell**. A long press on a cell opens the menu on a touch screen. The menu of a column heading still has no touch gesture. A paste goes through the same checks as an edit of the cell and is one step of undo.
- The graph copies the selected elements and the relationships between them, and pastes them into another document. A paste gives each element a new identifier in the namespace of the target document and the CreationInfo of the target. It drops each reference to an element that the target does not have and says how many it dropped. An element that loses a required reference that way is left out, and so are the elements of the Security profile and the SpdxDocument. A paste is one step of undo.

### Fixed

- An element created in edit mode gets an identifier in the namespace of the document, like the other elements. Before, it got `urn:spdx:spdx3tohtml:<uuid>`, which is still used when the document has no namespace.
- On iOS, a tap on a field of the details panel zoomed the page, and the panel moved away from the finger. Fields are 16 px on a touch screen now, so the focus does not zoom.
- The graph of a document with many separate parts took a long time to open, because the depth of each node was computed again for each part. The AGL image SBOM opens its graph after 1.8 seconds instead of 8.0.
- A commit into a cell at the edge of the table scrolled the table back to its start. The table keeps its scroll now.
- Closing the chooser of a relationship type left the focus nowhere. The focus goes back to the graph.

### Changed

- The Packages table of the AGL image SBOM is usable after 4.2 seconds instead of 6.4, because the browser parses a smaller page and validation runs after the table. Validation ends after 6.8 seconds. 0.9.0 finished it before it showed the rows at 6.3 seconds. The command takes the same 2.3 seconds, because compression costs about what the smaller write saves.
- On a touch screen, the text of a table row cannot be selected, so that a long press opens the menu of the cell.
- The unpacked package is 22 kB larger than 0.9.0.

### Checks

- Tests of the edit screen cover the JSON of the details panel with undo and redo, a page saved and opened again, the long press, and the drop from the palette. The browser smoke checks where the focus goes after each dialog, a long press and paste on a phone, and the scroll after a commit into a cell.
- [docs/exploration-0100.md](docs/exploration-0100.md) records the measurements of the AGL image SBOM, the comparison of gzip, zstd, and brotli, the sorts before compression, and a prototype in WebAssembly.

## 0.9.0 - 2026-12-15

A page can show what changed since an older document, names the text of each listed license, and has time limits for large documents.

### Added

- `--diff <older document>` writes a page that marks what changed since the older document. A **Change** column marks each row as `Added`, `Removed`, `Changed`, or `Same`, and names the first change and the rule that matched the element. The buttons **Added**, **Removed**, and **Changed** filter the rows. A removed element is a struck-through row at the end of its table. The page is for reading only. [docs/cli.md](docs/cli.md#compare-with-an-older-document) gives the rules that match two elements and the changes that count.
- When a document names a license of the SPDX License List and holds no text for it, the details panel shows the text of the list, version 3.29.0, and names that source. **Save JSON-LD** does not write the text. `--license-texts off` leaves the texts out of the page. The command does not use the network for them.
- The Vulnerabilities cell of a package starts with the total and the number of vulnerabilities without a status.
- The [live demo](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/) has a page written with `--diff`, in English and in Japanese.

### Changed

- The default Packages table has no VEX column, because the Vulnerabilities column names each status. To show the VEX column again, add `vex: {}` to the columns of a column configuration.
- The unpacked package is 414 kB larger than 0.8.0. The texts of the SPDX License List take 387 kB of it.

### Checks

- CI measures a document of 10,000 elements, plain and as a diff page. It fails when the median time to write the page, or the median time until the Packages table is usable, passes its limit. Each limit is twice the time measured on the CI runner. [docs/measurements.tsv](docs/measurements.tsv) records the measurements, with the machine and the versions.
- Tests compare each sample with a copy that has new identifiers and another order, and the diff of a document with itself is empty.

## 0.8.0 - 2026-12-14

A package names its vulnerabilities, a validation issue leads to its element, and every task of the page works with the keyboard.

### Added

- The Packages table has a **Vulnerabilities** column. It names the vulnerabilities of each package with their statuses, the most severe first. Click one to go to its row in the **Vulnerabilities** tab. A column configuration can place it as `vulnerabilities`.
- A badge of the VEX column is a link. It shows the vulnerabilities of that package.
- A click on an entry of a validation list goes to the element, in the table and in the graph. If the entry names a property that the details panel shows, the focus goes to that property.
- The Document tab lists the properties of the JSON-LD root, such as `@context`.
- A `software_downloadLocation` that is an `http` or `https` URL is a link, which opens in a new tab.
- The arrow keys move between the tabs, the headings, and the cells. F2 edits a cell, and Shift+F10 opens the menu of a heading or of a row. On the Graph page, Enter in the search field goes from node to node. The [README](README.md#the-page) lists the keys.

### Changed

- In Edit, a click on the link of a download location selects the cell. Hold Ctrl, or Command on a Mac, to follow the link.
- The Tab key stops once at the headings, once at the cells, and once at the selected row. Before, it stopped at each row and each funnel button.
- A click in the **Vulnerabilities** tab marks one row. Before, it marked every row of the same vulnerability.

### Fixed

- The focus goes back to the control that opened a popup, a menu, or a dialog, and a change in the details panel no longer loses it.
- The fields of the details panel have names that a screen reader can read.

### Checks

- CI does the tasks of the header, the menu, the tables, the details panel, the dialogs, and the validation lists without a pointer. It fails on a serious or critical violation that axe-core finds.

## 0.7.0 - 2026-12-14

The page shows which vulnerabilities affect each package, from the SBOM itself and from OpenVEX files.

### Breaking changes

- A configuration file that sets `publishedTime`, `modifiedTime`, or `withdrawnTime` under `tables.other.columns` stops the command with exit code 2. Vulnerabilities have a table of their own. Write the property under `tables.vulnerabilities.columns`. The error message names the place.
- The page shows the elements of the Security profile, and you can no longer create, edit, or delete one. If you delete a package, the page still takes it out of the assessments that name it, and it removes an assessment that names no other product.

### Added

- `--vex <file>` reads OpenVEX 0.2.x statements and matches them to the packages of the document by package URL. Repeat the option to read several files. [docs/cli.md](docs/cli.md#add-openvex-statements) has the rules.
- The page has a **Vulnerabilities** tab. It lists each vulnerability with the product, the status, and the source of each statement, and it marks statements that disagree.
- The Packages table has a VEX column with the number of vulnerabilities in each status.
- [CONTRIBUTING.md](CONTRIBUTING.md) holds the rules and the procedures for a contribution, and this file records the changes of each release.

### Changed

- Elements of the Security profile moved out of the **Other** tab. The vulnerabilities are in the **Vulnerabilities** tab.
- `THIRD-PARTY.md` lists the licenses that the dependencies of the build may have.

### Checks

- The tests run on Node.js 22 and 24.
- The tests read the official SPDX 3.0.1 examples, real SBOMs of several tools, and broken inputs. They also apply random edits and compare the saved documents.
- CI runs the page in Chromium. It also fails on a page script or stylesheet that exceeds its size limit, and on a dependency with a license that is not accepted.
