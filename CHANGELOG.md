# Changelog

Each release has an entry here. The releases up to 0.6.0 have none. [CONTRIBUTING.md](CONTRIBUTING.md#release) says how an entry is written.

## 0.11.0 - 2026-12-17

Every conversion streams its input, the browser Back and Forward buttons move between screens, and in Edit you can add and delete rows and move a node of the graph.

### Breaking changes

- The root of the input is strict. A root key that appears twice, a second `@graph` included, is an error with exit code 2 and no output. So is a root key that is a whole number from 0 to 4294967294 without a leading zero, such as `"5"`, unless it stands before the other keys in ascending order. The rule exists because JavaScript lists such a key first. The error names the key. Before, the last value of a repeated key counted, and such a whole-number key moved to the front without a message. The rule holds for the conversion, `rehash`, and both documents of `--diff`, at every size. A key inside an element or inside any other value still follows `JSON.parse`, so the last value counts. No document of `fixtures/`, the corpus, or the fetched samples has such a root key.
- The `--vex` warnings that a product matches no package come in a new order. The lines follow the files in the order given, each file in the order of its statements, and each statement in the order of its products. Each line names the product as its statement wrote it. Version 0.10.0 wrote the lines in the order of the rows of the Vulnerabilities tab. It also gave two spellings of one package URL within one vulnerability, such as `pkg:npm/Foo@1` and `pkg:npm/foo@1`, a single line with the first spelling. Now each spelling has its own line. The same holds for a package URL that cannot be decoded, such as `pkg:npm/f@1%x`, and a valid one that decodes to the same text. A script that reads these lines in order, or counts them, can see the change. The page does not change, and the Vulnerabilities tab still joins the two spellings in one row.

### Added

- Every conversion reads the input in parts and packs the document while it reads, so no step holds the document or the page as one string. This holds for a file and for standard input, with `--diff` and with `--serve`, at every size. The page is the same, byte for byte, as when the command read the whole input. An input of 2.5 GB with 3.3 million elements took 27.7 s and 306 MiB of memory from a file. The AGL SBOM of 83 MB takes 1.06 s and 288 MiB, where a whole read took 1.39 s and 822 MiB. A small input takes up to about 20 ms more. One element of `@graph` must still fit in one string. [Convert a large input](docs/cli.md#convert-a-large-input) gives the measurements and the limits.
- `rehash` and the older document of `--diff` are still read whole. They can be up to 536,870,888 bytes, the most that decodes to one string, from a file and from standard input. A larger one ends with exit code 2 and no output, and the error names the command or option, the size, and the limit. A whole read needs memory of about 10 times its input. When the heap limit of Node.js is lower, the process aborts with exit code 134, as in 0.10.0. `NODE_OPTIONS=--max-old-space-size=<MiB>` raises the limit.
- The Back and Forward buttons of the browser move between the screens that you opened: a tab, the Table or Graph page, a selected element, a filter, and a jump from the validation list. The Graph page comes back with its package scope and its drill trail. The address holds the screen, so a reload or a shared link opens the same screen, also from a file. An edit, a search, a sort, and the arrow keys add no step. Back and Forward never change the document and never lose an edit, and they are not Undo. One press of Back shows another screen, also after a delete or an undo. **Back to the table** of a package graph stays after a reload and after Back and Forward.
- A small square at the bottom-right corner of a selected block of cells extends the block when you drag it, with the mouse or a finger. It selects only and never changes a value.
- Right-click inside a selected block and choose **Copy selected cells** to copy the whole block. Before, the row menu copied only the cell under the pointer. The copy, by the menu or by Ctrl+C, is tab-separated text and, for two cells or more, also an HTML table. A paste of that table into an editable box in Chromium makes a table. A paste into Excel or Google Sheets was not tried.
- In Edit, on the Graph page, drag a node to move it. The node stays where you drop it until you reload the page, also after a new layout, a filter, or a drill-down. **Fit** brings a node that you dropped far away back into view. A move is not an edit. It adds no step to Undo, does not mark the document as unsaved, and is not saved.
- In Edit, every tab of the table has an **Add row** icon, a plus sign, in its status line. The icon is there when the tab has rows, when it has none, and when a search or a filter hides every row. Its tooltip and the name that a screen reader reads are both **Add row**. The row menu has **Add row** too, and **Delete row** on every tab but Vulnerabilities. **Add row** makes a package on Packages and a file on Files. Licenses and Other open the element dialog, and Relationships the relationship dialog. A search or a filter that would hide the new row is cleared. **Delete row** asks as the Delete key does, and Undo brings the row back. A relationship that shows as several rows reads **Delete all N rows** and removes them all.
- **Add row** on Vulnerabilities opens the element dialog on `security_Vulnerability`, so a document with no vulnerability can get one. Before, the page created no element of the Security profile. The dialog needs a name for the vulnerability, because the page cannot add one later. A new vulnerability is shown only, as every Security element is. You cannot change or delete it, and Undo takes it away. The dialog still refuses every other class of the Security profile.
- On the Graph page, a node that Expand opened has a **Collapse this node** icon, a minus sign, beside Expand in its card and in the details panel. The icon is there while the Human view draws what Expand opened, and not in the Graph view, under a search or a type filter, or in a drill-down. It hides again the nodes that the expansions of that node drew, also the ones limited to one relationship type and direction. So the graph looks as if you had never expanded that node. A node that only those expansions drew is hidden again, also when it has an arrow to another drawn node. A node that is drawn for another reason stays: it is within the depth, another node's Expand drew it, or it is pinned. A node is pinned when the Human view with no filter, at the depth limit, would not draw it and you select it some way other than a click on the graph. Such ways include the table, Enter in the search, Back, a jump from the validation list, and **Go to parent**. Collapse also takes the nodes that it hides out of the box selection. Collapse is one step of Undo. Back and Forward leave it as it is. The name that a screen reader reads is **Collapse this node**, and the tooltip says what it hides.
- On the Graph page, **Go to parent**, an arrow icon in the card and in the details panel, selects and centers a parent of the node. A parent is an element that points at the node through a relationship, or through `rootElement` or `subject`, as the arrows of the Human view show. For example, the SpdxDocument is the parent of a root package that it names. When the node has more than one parent, a list beside the icon names each one with its relationship, such as `← contains: aurora-kernel`, and the icon goes to the chosen one. The list holds at most 50 parents and says how many more there are. A parent that the Human view with no filter, at the depth limit, would not draw is pinned. Undo takes the pin away. A parent outside the package of a package graph ends the package scope, and Undo or Back brings the scope back with the node selected. On the Table page, the icon in the details panel selects the row of the parent. The name that a screen reader reads is **Go to parent**.

### Changed

- The command writes a file output to a temporary file in the folder of the output and then renames it over the output. So the folder must be writable, also when the output file exists and is writable. Otherwise the command ends with exit code 3 before it converts, and the error is `Cannot create a temporary file next to <output>`. A file that a container mounts on its own, such as with `docker run -v`, cannot be replaced either, and the command ends with exit code 3. Mount its folder instead. In both cases the old file stays as it was. Version 0.10.0 wrote over the file in place. A write-protected output file is still refused with exit code 3 and `Cannot write the output`.
- `-o -`, a device such as `/dev/null`, and a named pipe now get the page through a temporary file in the folder that `TMPDIR` sets. The command copies the page to them only when it is complete, so a failure writes nothing to them, as in 0.10.0. The reader of a named pipe waits for the whole conversion. That folder needs room for the page. When it is missing or cannot be written, the command ends with exit code 3 before it converts, and the error names the folder and `TMPDIR`. When it fills up, the command ends with exit code 3 and writes nothing. Version 0.10.0 held the page in memory and needed no temporary file.
- A diff page writes each change as patch lines. A changed value is a `-` line with the old value and a `+` line with the new one, and a relationship and a VEX status take the same form. An added line has a green background and a removed line a red one, in every theme. The Change column shows the lines of the first change and the number of the others, and its popup and the details panel list every line.
- The Change column names the matching rule after the state of the row, for example `Changed: package URL match` in place of `matched by package URL`.
- Copy and paste in the details panel and in the graph, and the delete of a property, show as icons. Each icon keeps its name for a screen reader and as a tooltip.
- Large documents convert and open faster. The table gives the medians of 7 runs of 0.10.0 and 0.11.0, measured on one machine in one session with `scripts/measure.mjs`. The embedded document has the same size. The program in each page is about 27 kB larger, because of the new features.

  | Measurement | AGL image SBOM, 107,566 elements | Generated document, 10,000 elements |
  | --- | --- | --- |
  | Command | 2.19 s, now 1.40 s | 227 ms, now 159 ms |
  | Peak memory of the command | 1,070 MiB, now 822 MiB | |
  | Packages table usable | 3.9 s, now 1.6 s | 408 ms, now 374 ms |
  | Validation done | 6.3 s, now 2.3 s | 543 ms, now 330 ms |

  The two rows of the command were measured before every conversion streamed its input. After that change, the command took 1.06 s and 288 MiB for the AGL image SBOM, and 180 ms for the generated document. These are medians of 8 runs, measured in another session without `scripts/measure.mjs`.

  Two changes of the command have their own measurement on the AGL image SBOM. The command parses without a reviver unless a number in the text can change in `JSON.parse`. That change cut the parse from 691 ms to 241 ms. Without `--vex`, it skips the check of unmatched products, which took about 0.48 s. The validator and the tables of the page also do less work, and the findings and the tables stay the same.

### Fixed

- A document whose indented JSON passes 536,870,888 characters ended with exit code 3 and the bare message `Invalid string length`. It now ends with exit code 2 and no output, and the error says that the indented JSON is too large for one string. For AGL input this happens between 461 and 466 MB.
- A page whose document passes the string limit of the browser said that the embedded data was not valid gzip+base64. It now says that the document is too large to open, with the size of the document and the length at which the browser stopped.
- Undo after a jump from the validation list could leave the element of the jump selected where the page no longer showed it. This happened when the jump ended a package scope on the Table or the Graph page, or a drill-down or a search or type filter on the Graph page, that hid the element. Undo brought the scope, the drill-down, or the filter back but kept the selection. Undo now also selects the element that was selected before the jump. A jump pins its node when the Human view with no filter, at the depth limit, would not draw it, whatever view the page shows. That jump is now one Undo step too. Versions 0.8.0 through 0.10.0 have this defect.
- The validation list of a page could leave out `must NOT have unevaluated properties` issues of a member. This happened when an earlier member had used the same part of the schema, in the same validation or in an earlier validation of the same page. Even the first validation of a page could miss some of these issues. The page validates again after each edit, so an edit made a miss likely. In one test document, a second validation dropped 3 issues. Versions 0.4.0 through 0.10.0 have this defect.
- The validation list of a page left out some `must NOT have unevaluated properties` issues of a member of `@graph` that fails the schema of its class, or whose type is not an SPDX class. Examples are a Relationship without `to` and a member with a misspelled type. The validator checked such a member against the properties of the last member before it that passed the schema of its class. So the list missed each property that the class of that earlier member defines. The validator now checks each member on its own, and the list names every property of such a member, as JSON Schema 2020-12 requires. The list gains these issues. For example, `fixtures/incomplete-sample.spdx.json` had 15 issues and now has 37. When such a member had only general issues, such as `must match a schema in anyOf`, its specific issues now replace them. So the count can also fall, as in `fixtures/corpus/synthetic/wrong-types.json`, from 279 to 141. The messages and the exit code of the command do not change. Versions 0.4.0 through 0.10.0 have this defect.

### Checks

- `npm test` runs the light tier. Each test that alone takes 2 s or more, uses 1 GiB or more, or reads a fetched sample moves to the heavy tier, `npm run test:heavy`. The release workflow runs the heavy tier with the corpus on Node.js 22 and 24, and a pull request no longer fetches the samples.
- `test/manifest.json` gives each test file its categories and maps each tracked file to categories. `npm run test:changed` runs the light tests that the changed files select and prints the reason for each. `node scripts/ci-smoke.mjs --only <category>` runs only the matching steps of the browser smoke. `test/manifest.test.ts` fails when the manifest no longer matches the code. [CONTRIBUTING.md](CONTRIBUTING.md#run-the-tests) describes the tiers and the selection.
- Tests compare the `--vex` warnings with the statements over 400 random documents. Other tests compare the count of changed numbers with a reviver that sees every number, also over 400 random documents.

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
