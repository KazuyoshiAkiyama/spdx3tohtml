# Changelog

Each release has an entry here. The releases up to 0.6.0 have none. [CONTRIBUTING.md](CONTRIBUTING.md#release) says how an entry is written.

## 0.12.0 - 2026-12-24

Every page holds its document in parts and reads it part by part, so a page far larger than before opens. Each table shows 1,000 rows a page. The release fixes 13 of the 14 defects that a bug hunt found. The fourteenth stays as it is by the owner's decision: an edited text gets LF line breaks. It also has changes that came after 0.11.0 was tagged: every conversion streams its input, a node of the graph can collapse, and a jump goes to a parent or a child of a node. The entry of 0.11.0 listed some of these changes, but the package of 0.11.0 does not have them. That entry now lists only what 0.11.0 contains.

### Breaking changes

- Every page holds its documents in parts. A part holds elements of one tab of the table, compressed with gzip and written in base64, and the root script `#spdx-root` holds the rest of the document. [The parts format](docs/parts-format.md) describes them. `#spdx-data` is gone, so a script that read the document from it has to read the parts. The older document of `--diff` is in parts too, and its root script is `#diff-base`. The page removes each part once it has read it. So a copy that the browser saves on its own, such as with "Save page as, complete", has no parts and shows `Cannot read the input: The parts of the document are incomplete or damaged`. Use **Save HTML** or **Save as** instead.
- **Save HTML** and **Save as** no longer write the bytes that the command wrote. The browser compresses the parts again with its own gzip, so the saved page holds the same document in different bytes, even when you made no edit. **Save JSON-LD** writes the same bytes as in 0.11.0: the document with an indent of 2 spaces, which is not a copy of the input file.
- The Content Security Policy of every page also allows `worker-src blob:`. A page starts its background threads (Web Workers) from its own script, and it still makes no network request. A page that a server sends with a policy that does not allow `worker-src blob:` cannot open a document past the heap guard, which the section Added describes. The page then says that the Content Security Policy must allow `worker-src blob:`.
- The command writes every file output to a temporary file in the folder of the output and then renames it over the output. In 0.11.0 only an input of 256 MiB or more took this path, and the command wrote a smaller input over the output file in place. So the folder of the output must be writable, even when the output file exists and is writable. Otherwise the command ends with exit code 3 before it converts, and the error is `Cannot create a temporary file next to <output>`. A file that a container mounts on its own, such as with `docker run -v "$PWD/out.html:/out.html"`, cannot be replaced either, and the command ends with exit code 3 and `Cannot write the output`. Mount the folder of the file instead. In both cases the old file stays as it was. When the output file has other hard links, only the output path gets the new page. The other names keep the old content.
- `-o -`, a device such as `/dev/null`, and a named pipe get the page through a temporary file in the folder that `TMPDIR` sets. The command copies the page to them only when it is complete, so a failure writes nothing to them. In 0.11.0 the command wrote to them while it read, so a failure left the part that was written. The reader of a named pipe now waits for the whole conversion. The folder of `TMPDIR` needs room for the page. When the folder is missing or cannot be written, the command ends with exit code 3 before it converts, and the error is `Cannot create a temporary file in <folder>. Set TMPDIR to a folder that can be written`. When it fills up, the command ends with exit code 3 and `Cannot write the output`, and writes nothing.
- The output path cannot be a hard link to the input file. The command ends with exit code 1 and writes nothing. In 0.11.0 such a conversion replaced the link and left the input as it was.
- A value nested more than 2,000 levels deep, with the root object as level 1, is an error with exit code 2 and no output. The error is `A value in the input is nested more than 2000 levels deep. At most 2000 levels can be read`. The limit holds for the conversion, `rehash`, and the older document of `--diff`. Before, the command converted a deeper value, and the page of such a value could fail to open. In Chromium, the deepest page that opened had 2,613 to 2,903 levels, so the limit leaves a margin.

### Added

- Every conversion reads the input in parts and writes the parts of the page while it reads, so no step holds the document or the page as one string. This holds for a file and for standard input, also with `--diff` or `--serve`. The older document that `--diff` names is the exception, as the next item says. In 0.11.0 only an input of 256 MiB or more took this path. For the AGL SBOM of 83 MB, the command takes 1.73 s and 295 MiB, where 0.11.0 takes 1.61 s and 822 MiB. Both were measured in one session, and the table of [Convert a large input](docs/cli.md#convert-a-large-input) has the other inputs. `--serve` serves a page smaller than 2 GiB. With a page of 2 GiB or more, it writes the output file and ends with exit code 3 and `Serving failed`.
- `rehash` and the older document of `--diff` are still read whole. They can be up to 536,870,888 bytes, from a file and from standard input. A larger one ends with exit code 2 and no output, and the error names the command or option, the size, and the limit. The older document of `--diff` no longer needs its indented JSON to fit in one string. For the conversion, only the root without `@graph` and each element of `@graph` must fit in one string.
- The page reads its document part by part, so the longest string of the browser, 536,870,888 characters in Chromium, no longer limits the size of the document. In 0.11.0 the page of 466 MB of AGL input did not open. In Chromium 160, the page of the AGL SBOM repeated 14 times by `scripts/gen-agl-scale.mjs`, with 1,505,912 elements in a page of 125 MB, showed its first rows in 15 s, with a peak of 2.6 GB of JS heap. While it reads, the page says `Loading the document…` and then a count such as `Reading part 3 of 40…`.
- Before it reads the parts, the page estimates the memory of the whole document at 3 bytes for each character of JSON. The page compares the estimate with the JS heap that Chromium lets a page use, and this entry calls that check the heap guard. A document within the heap guard opens as before, with every view. A larger document is read in background threads, one fewer than the computer has cores and at most 8. Its tabs show their rows, except the Vulnerabilities tab, and the Document tab shows the document. A page of a table reads only the parts that hold its rows and the elements that they name. The columns that need the relationships of the whole document, such as the files of a package and its licenses, are left out. Sort, filter, search, the details of a row, the graph, and the comparison of `--diff` are not available for such a document yet, and the page says so. **Select column** and a copy cover only the rows of the shown page. In Chromium 160, the page of the AGL SBOM repeated 223 times, with 23,986,552 elements in a page of 1.9 GB, opened in 45 to 55 s, with a peak of 5.6 GB of memory for the tab. A computer without that much free memory cannot open such a page, because the tab crashes. Firefox and Safari tell a page no heap limit, so they open every document whole.
- On the Graph page, a node that Expand opened has a **Collapse this node** icon, a minus sign, beside Expand in its card and in the details panel. The icon is there while the Human view draws what Expand opened, and not in the Graph view, under a search or a type filter, or in a drill-down. It hides again the nodes that the expansions of that node drew, also the ones limited to one relationship type and direction. So the graph looks as if you had never expanded that node. A node that only those expansions drew is hidden again, also when it has an arrow to another drawn node. A node that is drawn for another reason stays: it is within the depth, another node's Expand drew it, or it is pinned. A node is pinned when the Human view with no filter, at the depth limit, would not draw it and you select it some way other than a click on the graph. Such ways include the table, Enter in the search, Back, a jump from the validation list, and the jump to a parent or a child. Collapse also takes the nodes that it hides out of the box selection. Collapse is one step of Undo, and Back and Forward leave it as it is. Its tooltip says what it hides.
- The card of a node and the details panel have one jump control for the parents and the children of the element: an icon and a list. A parent is an element that points at the element through a relationship, or through `rootElement` or `subject`, as the arrows of the Human view show. For example, the SpdxDocument is the parent of a root package that it names. A child is the mirror of a parent. The list has a group **Parents**, which names each one as `↖︎ <relationship type>: <name>`, and a group **Children**, which names each one as `↘︎ <relationship type>: <name>`. Each group lists at most 50 and says how many more there are. Choosing an entry in the list does not move the selection. The icon goes to the chosen element, or to the first one when you chose none. The control stays in one place between selections. An element with no parent and no child has no jump control. On the Graph page the icon selects and centers the element. An element that the Human view with no filter, at the depth limit, would not draw is pinned, and the pin is one step of Undo. When the package scope, the drill-down, or a filter hides the element, the jump ends it, and Undo brings it back. On the Table page, the icon of the details panel selects the row of the element. The name that a screen reader reads is **Go to the chosen parent or child**.
- In Edit, every tab of the table has an **Add row** icon, a plus sign, in its status line. The icon is there when the tab has rows, when it has none, and when a search or a filter hides every row. Its tooltip and the name that a screen reader reads are both **Add row**. A search or a filter that would hide the new row is cleared. In 0.11.0, only a tab with no rows showed **Add row**, at its center.
- **Add row** on Vulnerabilities, from the icon or from the row menu, opens the element dialog on `security_Vulnerability`, so a document with no vulnerability can get one. Before, the page created no element of the Security profile. The dialog needs a name for the vulnerability, because the page cannot add one later. Like every Security element, a new vulnerability is read-only. You cannot change or delete it, and Undo takes it away. The dialog still refuses every other class of the Security profile, and Vulnerabilities still has no **Delete row**.

### Changed

- Every tab of the table shows 1,000 rows a page. A tab with more rows has a page field and buttons for the previous and the next page, beside the count of rows. Before, a tab scrolled through all of its rows. A sort, a filter, a search, or a scope goes back to the first page, and when the page selects a row on another page, the table turns to that page. Down on the last row of a page and Up on the first row turn the page, so the arrow keys move through the rows as before. **Select column** and a copy of it cover every row of the tab, not only the shown page, except for a document past the heap guard.
- A browser without `DecompressionStream` or `CompressionStream` shows `This browser cannot open or save this page. Open it in a newer browser` in place of the page. In 0.11.0 the message was `Cannot read the input: This browser cannot decompress the embedded data. Open the page in a newer browser`. Every engine shipped both streams in the same release: Chrome or Edge 80, Firefox 113, and Safari 16.4. So the page needs no newer browser than 0.11.0 did, and a page that opens can also save.
- The page runs the code of the graph only when it first draws the graph, so less code runs when a page opens. [Size limits](docs/size-limits.md) gives the measurements.

### Fixed

- A change of the `spdxId` or `@id` of an element in the page left every reference on the former identifier. The references now move to the new identifier, unless another object still has the former one. The element keeps its CreationInfo, where before the save gave it a new one. The message after a save gives the number of references to a changed identifier.
- A save of an edited document gave the new identifier of the document to every value that equaled the identifier of the document or of an SBOM, such as a home page or a locator. Now only references take the new identifiers.
- A save of an edited document without an `SpdxDocument` element kept only the CreationInfo of the input, also for an element that the page created. Now an element that the page created takes a new CreationInfo, and no identifier changes. When the page created no element, the save adds no CreationInfo. The message after the save says which case applies.
- `rehash` replaced a correct verification code with a wrong one when a package contains a directory that holds files. A code now covers every file that the package contains, also a file inside a directory of the package. A file that contains files, such as a JAR file, counts as one file. A file of a nested package does not count.
- The output path could name the file of `--config`, `--vex`, or `--icon`, and the command replaced that file with the page. `rehash -o` through a hard link to its input changed the input. Each of these now ends with exit code 1, writes nothing, and names the option, as in `The output path is the file that --config names`.
- A dangling symbolic link as the output path was replaced with a regular file. The command now follows the link and creates the file that it names. A loop of symbolic links ends with exit code 3 and `Cannot write the output`.
- SIGINT (Ctrl+C) and SIGTERM did not stop a conversion. The command ran on until its input ended and wrote the page. They now stop a conversion and `rehash`, also while the command waits for standard input. The command writes no output, leaves no temporary file, and ends with exit code 130 for SIGINT or 143 for SIGTERM. `--serve` still stops the server with exit code 0 after the page is written.
- An option without its value, such as `-o` at the end, was reported as `Unknown option`. The error now names the option, as in `-o needs a value`. For a value that starts with `-`, it shows the form `--title=-x`. The exit code stays 1.
- Ctrl+C on one selected cell copied the text in the quotes of TSV, so `2.0 "beta"` became `"2.0 ""beta"""`, and **Paste into cell** stored the quotes. Ctrl+C on one cell now copies its text, as **Copy cell** does. A block of two cells or more is still quoted tab-separated text with an HTML table.
- The command warned only about whole numbers of 16 digits or more and numbers that overflow. A decimal such as `0.12345678901234567890123`, or `1e-400`, changed without a word. Now every number whose decimal value changes in `JSON.parse` counts in the warning of the conversion, such as `Warning: 2 numbers in the input cannot be carried exactly, and the page holds a different value`, and in the same warning of `rehash`. The page refuses such a number in a cell, in a field of the details panel, in a JSON field, and in a paste, and it keeps the old value. A number cell and a number field take only a decimal, so `0x10` is no longer read as 16.
- An `externalIdentifier` or a `verifiedUsing` that a package names by its `@id`, as an object of `@graph`, was ignored. So `--vex` said that such a package URL matches no package, and the columns of the package URL, the CPE, and the hashes were empty. The match, the columns, and the details panel now follow the reference. `rehash` reads a file hash that is written as a reference. It skips a verification code that is written as a reference, with a warning that names the package. Before, it passed over such a code without a word.
- An `externalIdentifier` of the type `purl` was not read as a package URL. It now is. The type is not an SPDX value, but some tools, such as sbom-tool, write it. Validation still reports `purl` as a value outside the SPDX vocabulary. The Package URL column, the match of `--vex`, and the package URL rule of `--diff` read it. Before, the Package URL column of every package of the sbom-tool sample was empty, and `--vex` warned that each of its products matches no package.
- A `verifiedUsing` cell with two or more hashes cut its `+N` count to a sliver at its right edge. The count now stays whole, also in a notice column and a property column of several values.
- When the toolbar was folded, the control that folds it moved from the right end of the header to the left end. It now stays at the right end. A long title in the folded header ends in an ellipsis.
- Undo after a jump from the validation list could leave the element of the jump selected where the page no longer showed it. This happened when the jump ended a package scope on the Table or the Graph page, or a drill-down or a search or type filter on the Graph page, that hid the element. Undo brought the scope, the drill-down, or the filter back but kept the selection. Undo now also selects the element that was selected before the jump. A jump pins its node when the Human view with no filter, at the depth limit, would not draw it, whatever view the page shows, and that jump is one step of Undo too. Versions 0.8.0 through 0.11.0 have this defect.

## 0.11.0 - 2026-12-17

An input of 256 MiB or more converts as a stream, the browser Back and Forward buttons move between screens, and in Edit you can add and delete rows and move a node of the graph.

### Breaking changes

- The root of the input is strict. A root key that appears twice, a second `@graph` included, is an error with exit code 2 and no output. So is a root key that is a whole number from 0 to 4294967294 without a leading zero, such as `"5"`, unless it stands before the other keys in ascending order. The rule exists because JavaScript lists such a key first. The error names the key. Before, the last value of a repeated key counted, and such a whole-number key moved to the front without a message. The rule holds for the conversion, `rehash`, and both documents of `--diff`, at every size. A key inside an element or inside any other value still follows `JSON.parse`, so the last value counts. No document of `fixtures/`, the corpus, or the fetched samples has such a root key.
- The `--vex` warnings that a product matches no package come in a new order. The lines follow the files in the order given, each file in the order of its statements, and each statement in the order of its products. The usual path and the stream path write the same lines. Each line names the product as its statement wrote it. Version 0.10.0 wrote the lines in the order of the rows of the Vulnerabilities tab. It also gave two spellings of one package URL within one vulnerability, such as `pkg:npm/Foo@1` and `pkg:npm/foo@1`, a single line with the first spelling. Now each spelling has its own line. The same holds for a package URL that cannot be decoded, such as `pkg:npm/f@1%x`, and a valid one that decodes to the same text. A script that reads these lines in order, or counts them, can see the change. The page does not change, and the Vulnerabilities tab still joins the two spellings in one row.

### Added

- An input of 256 MiB (268,435,456 bytes) or more is written as a stream. The command chooses this path by the size of the input, and there is no option. The stream path writes the same page, byte for byte, as the usual path. An input of 2.5 GB with 3.3 million elements took 27.7 s and 306 MiB of memory from a file, and 26.8 s and 655 MiB from standard input. One element of `@graph` must still fit in one string. [Convert a large input](docs/cli.md#convert-a-large-input) gives the measurements behind the threshold and the other limits of the stream path.
- `rehash`, `--diff`, and `--serve` have no stream path. They read an input of up to 536,870,888 bytes, the most that decodes to one string, from a file and from standard input. A larger input ends with exit code 2 and no output, and the error names the command, the size, and the limit. These three need memory of about 10 times the input. When the heap limit of Node.js is lower, the process aborts with exit code 134, as in 0.10.0. `NODE_OPTIONS=--max-old-space-size=<MiB>` raises the limit.
- The Back and Forward buttons of the browser move between the screens that you opened: a tab, the Table or Graph page, a selected element, a filter, and a jump from the validation list. The Graph page comes back with its package scope and its drill trail. The address holds the screen, so a reload or a shared link opens the same screen, also from a file. An edit, a search, a sort, and the arrow keys add no step. Back and Forward never change the document and never lose an edit, and they are not Undo. One press of Back shows another screen, also after a delete or an undo. **Back to the table** of a package graph stays after a reload and after Back and Forward.
- A small square at the bottom-right corner of a selected block of cells extends the block when you drag it, with the mouse or a finger. It selects only and never changes a value.
- Right-click inside a selected block and choose **Copy selected cells** to copy the whole block. Before, the row menu copied only the cell under the pointer. The copy, by the menu or by Ctrl+C, is tab-separated text and, for two cells or more, also an HTML table. A paste of that table into an editable box in Chromium makes a table. A paste into Excel or Google Sheets was not tried.
- In Edit, on the Graph page, drag a node to move it. The node stays where you drop it until you reload the page, also after a new layout, a filter, or a drill-down. **Fit** brings a node that you dropped far away back into view. A move is not an edit. It adds no step to Undo, does not mark the document as unsaved, and is not saved.
- In Edit, the row menu has **Add row** and **Delete row**, and a tab with no rows shows **Add row**. **Add row** makes a package on Packages and a file on Files. Licenses and Other open the element dialog, and Relationships the relationship dialog. **Delete row** asks as the Delete key does, and Undo brings the row back. A relationship that shows as several rows reads **Delete all N rows** and removes them all. The Vulnerabilities tab offers neither.

### Changed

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

  Two changes of the command have their own measurement on the AGL image SBOM. The command parses without a reviver unless a number in the text can change in `JSON.parse`. That change cut the parse from 691 ms to 241 ms. Without `--vex`, it skips the check of unmatched products, which took about 0.48 s. The validator and the tables of the page also do less work, and the findings and the tables stay the same.

### Fixed

- A document whose indented JSON passes 536,870,888 characters ended with exit code 3 and the bare message `Invalid string length`. It now ends with exit code 2 and no output, and the error says that the indented JSON is too large for one string. For AGL input this happens between 461 and 466 MB.
- A page whose document passes the string limit of the browser said that the embedded data was not valid gzip+base64. It now says that the document is too large to open, with the size of the document and the length at which the browser stopped.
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
