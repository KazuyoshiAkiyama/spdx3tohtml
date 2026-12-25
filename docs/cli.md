# The spdx3tohtml command

```text
spdx3tohtml [input file] [options]
spdx3tohtml rehash [input file] [-o <path>]
```

## Convert a document to HTML

```sh
spdx3tohtml input.spdx3.json
spdx3tohtml input.spdx3.json -o sbom.html -t "My SBOM" --icon logo.png --theme nord
```

Without an input file the command reads standard input.

The input is a JSON object, the root, with an array `@graph` of objects. Each key of the root appears once. A root key that is a whole number from 0 to 4294967294 without a leading zero, such as `"5"`, must come before the other keys, in ascending order, because JavaScript lists such a key there. A repeated root key, a second `@graph` included, or such a key in another place is an error with exit code 2. The error names the key. Inside an element and inside any other value, a key can repeat, and the last value counts, as in `JSON.parse`.

| Option | What it does | Default |
| --- | --- | --- |
| `-o, --output <path>` | Output path. `-` writes the HTML to standard output when the page is complete. | The input name with `.json` or `.jsonld` replaced by `.html`, in the current directory. `spdx3tohtml.html` for standard input. |
| `-t, --title <text>` | Title of the page, in the browser tab and in the header. | The name of the input file, without its `.json` or `.jsonld` suffix; `spdx3tohtml` for standard input |
| `--lang <ja\|en>` | Language the page opens in. The page can switch later. | `en` |
| `--icon <file>` | Favicon and header image: `.png`, `.svg`, `.jpg`, `.jpeg`, or `.ico`. The image is embedded in the HTML at its full size. | No icon |
| `--theme <name>` | Colors of the page, one of [the themes](themes.md). The page cannot switch the theme later. | `default` |
| `--edit <on\|off>` | `off` writes a page that has no Edit mode. See [Write a page without Edit mode](#write-a-page-without-edit-mode). | `on` |
| `--view <both\|table\|graph>` | `table` writes a page that has the tables only, and `graph` a page that has the graph only. See [Write a page with one view](#write-a-page-with-one-view). | `both` |
| `--config <file>` | YAML file that sets the columns of the tables. See [Configure the columns of the tables](#configure-the-columns-of-the-tables). | The layout that `--print-default-config` prints |
| `--vex <file>` | OpenVEX 0.2.x file whose statements the page shows. Give the option again for more files. See [Add OpenVEX statements](#add-openvex-statements). | No statements |
| `--license-texts <on\|off>` | `off` leaves out the texts of the SPDX License List. See [Read the texts of listed licenses](#read-the-texts-of-listed-licenses). | `on` |
| `--diff <file>` | Older SPDX 3 document to compare the input with. See [Compare with an older document](#compare-with-an-older-document). | No comparison |
| `--print-default-config` | Print the default column configuration to standard output and exit. | |
| `--serve` | Serve the HTML on `127.0.0.1` and print the URL. Cannot be combined with `-o -`. | Off |
| `-p, --port <number>` | Port for `--serve`. `0` picks a free port. | `4173` |
| `-h, --help` | Print usage and exit. | |
| `-v, --version` | Print the version and exit. | |

An option that takes a value needs the value in the next argument. Without it, the command ends with exit code 1 and an error that names the option, such as `-o needs a value`. To give a value that starts with `-`, join it to the option with `=`, as in `--title=-x`.

The output path cannot be the input file or a file that `--diff`, `--config`, `--vex`, or `--icon` names. A symbolic link or a hard link to such a file counts as the file. The command then ends with exit code 1 and writes nothing.

## Configure the columns of the tables

```sh
spdx3tohtml --print-default-config > columns.yaml
spdx3tohtml input.spdx3.json --config columns.yaml
```

`--print-default-config` prints [config-reference.yaml](config-reference.yaml): the default columns, with a comment on every table, setting, and column. Copy it, delete what you do not want, and pass the copy to `--config`. A page written without the option is the same as a page written with the printed file. The command checks the file before it writes anything. On an error it prints one line that names the place in the file, writes no page, and exits with code 2.

[config.md](config.md) gives the rules that the comments cannot: how a file combines with the default, how any SPDX property becomes a column, and what the errors say. [examples/licence-review.yaml](../examples/licence-review.yaml) is a file for one job, and [this page of the live demo](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/rich-sample.licence-review.en.html) is the page that it gives.

## Add OpenVEX statements

```sh
spdx3tohtml input.spdx3.json --vex vendor.openvex.json --vex distributor.openvex.json
```

`--vex` reads OpenVEX files and shows their statements in the page, in the same file as the SBOM. The command checks each file against the OpenVEX 0.2.0 JSON Schema, and it reads an `@context` of 0.2.x only. A file of another version, or a file that is not OpenVEX, is an error.

The page gets a **Vulnerabilities** tab right after Packages, and the Packages tab has a **Vulnerabilities** column. The tab has one row for each pair of a vulnerability and a product. A claim is the status that one source gives for the pair. The source is an OpenVEX file or an assessment in the document. A row shows the status of the last claim: `affected`, `under_investigation`, `fixed`, or `not_affected`. The funnel of the Status column filters by status.

The Vulnerabilities column lists each vulnerability of the package with its status, the most severe first. A click on one goes to its row, which stays marked. The first line of the cell gives the total and the number of vulnerabilities without a status, for example `Total 5 · No status 2`. Neither the document nor a `--vex` file says whether those affect the package. Below this line the cell shows three vulnerabilities, and `+N` stands for the others. A click on it opens all the vulnerabilities of that package.

A column named `vex` counts the vulnerabilities of a package by status. The default does not show it, because the Vulnerabilities column already shows each status. To show it, add `vex: {}` to the `packages` table of a [column configuration](#configure-the-columns-of-the-tables). A click on a badge makes that package the scope of the tables and goes to its first vulnerability with that status.

The product of a row of the Vulnerabilities tab opens the graph of the package, and on a `--view table` page it opens the details panel.

The command matches a product to a package by package URL. It compares the type, the namespace, and the name in lower case, and the version as written. It ignores qualifiers and the subpath. A product without a version matches nothing.

The package URL of a package comes from its `software_packageUrl` and from each `externalIdentifier` of the type `packageUrl` or `purl`. The type `purl` is not an SPDX value, but some tools, such as sbom-tool, write it. Validation still reports `purl` as a value outside the SPDX vocabulary. An `externalIdentifier` can stand in the package or in `@graph`, where the package refers to it by its `@id`. A product that matches one of them matches the package. CPE names, hashes, and subcomponents are not read.

A statement joins a vulnerability of the document by its name, by its CVE identifier, or by an alias that an OpenVEX file gives. An alias counts for every statement, in whichever file it stands. For example, if one file says that `GHSA-aaaa` is an alias of `CVE-2026-0001`, a statement about either name goes to the same vulnerability. An alias never joins two CVE identifiers. A statement about an advisory whose aliases contain two CVE identifiers counts as a claim about each of them.

Claims about vulnerabilities of the document that share a CVE identifier count as claims about one vulnerability. Vulnerabilities of the document that share only another name stay apart.

An assessment of the document that has a `security_withdrawnTime` is withdrawn. It gives no status, no badge, and no entry in the Assessments column. The Relationships tab still lists it.

When claims about one pair differ, the last claim wins. The claims of the document come first, then the files in the order given, each in the order of its statements. The Conflict column of the row lists the claims that were overridden.

A product of an OpenVEX file that matches no package of the document is an unmatched product. Its row is marked **Unmatched**. For each statement that refers to such a product, the command also writes one line on standard error:

```text
Warning: vendor.openvex.json: pkg:npm/epsilon@5.0.1 matches no package
```

The lines follow the files in the order given, each file in the order of its statements, and each statement in the order of its products. Each line names the product as its statement wrote it. When two lines are the same, the command writes only the first.

Version 0.10.0 wrote the lines in the order of the rows of the Vulnerabilities tab. Within one vulnerability, it also named every spelling of one package URL by the first one, so `pkg:npm/foo@1` after `pkg:npm/Foo@1` got no line of its own. In the same way, it wrote one line for a package URL that cannot be decoded, such as `pkg:npm/f@1%x`, and a valid one that decodes to the same text, such as `pkg:npm/f@1%25x`. Now each spelling has its own line. The Vulnerabilities tab still joins the two spellings in one row.

The statements stay beside the document. They do not become elements, so Export JSON-LD writes the document as the command read it, and the page does not count as edited. Export HTML keeps the statements, and it writes the base name of each file and not its path. Two files with the same base name therefore look like one source.

The cells of the Vulnerabilities tab have no editor. Elements of the Security profile are read-only: the page does not change or delete them, in Edit mode too. It creates only `security_Vulnerability`, from **Add row** of the Vulnerabilities tab or from the element dialog, and only with a name. If you delete a package, the page removes it from the assessments that refer to it, and it deletes an assessment that refers to no other product.

`--vex` needs a table. With `--view graph` the command exits with code 2.

## Compare with an older document

```sh
spdx3tohtml new.spdx3.json --diff old.spdx3.json -o changes.html
```

`--diff` takes the older document, and the input is the newer one. The page shows the newer document, and its tables mark what changed since the older one.

[One page of the demo](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/diff-sample.en.html) is the rich sample compared with an older version of it.

Each table has a **Change** column after its first column. A row is `Added`, `Removed`, `Changed`, or `Same`. For a changed row, the column shows the first change and the number of the others. Click it to read all of them. The details panel lists the changes of the selected element too.

Each change is written in the form of a patch. A line that starts with `+` is in the newer document only, and a line that starts with `-` is in the older document only. A changed value is a `-` line with the old value and a `+` line with the new one:

```text
- software_packageVersion: 1.2.3
+ software_packageVersion: 1.2.4
+ software_supplier: Organization: Acme
- software_downloadLocation: https://example.org/old.tar.gz
```

A relationship and a VEX status are written in the same form, for example `- contains gone.c` or `+ CVE-2026-3001: fixed`. The background of an added line is green, and the background of a removed line is red, in every theme. The signs stay, so a reader who does not see the colors reads the same change.

The buttons **Added**, **Removed**, and **Changed** above the table count these rows. Click one to keep only its rows, and click another to add its rows.

A removed element is a row at the end of the table, with its name struck through. The page shows the cells of the older document for it. A click on it clears the details panel, because the newer document does not contain the element. The graph and the Document tab show the newer document only.

The command matches an element of the older document to one of the newer document in this order:

1. The same `spdxId`, if the type and the name are the same too.
2. For a package, the same package URL without its version. If several packages share it, the version and the qualifiers decide.
3. The same type and the same name. A license expression counts as a name, and an element without a name uses its first external identifier.
4. The same `spdxId` alone, for example for an element that has a new name. A license expression is an exception, because another expression is another license.

An element that has no name and no external identifier, such as an `Annotation`, matches by the same type, the same content, and the same relationships before rule 4 applies.

The Change column names the rule that matched after the state of the row, for example `Changed: package URL match`. The rules are named `spdxId match`, `package URL match`, `name match`, `content match`, and `both are the root SBOM`. The root SBOM of one document always matches the root SBOM of the other. If several elements share a name, the version of a package, the other properties, and the relationships tell them apart, for example the `LICENSE` files of several packages. An element that stays ambiguous has no match, because a guess would show a false change.

The name comes before the `spdxId` because some tools number the elements of each document, for example `#Package-1`. If such a tool adds a package, the numbers of the later packages shift. The rules also have limits. If an element gets a new name and a new element takes its old name, the page matches the old element with the new one that has this name. If several elements have the same type and name, for example two versions of one package, rule 1 still follows shifted numbers.

An element without a match is added or removed. An element without a name shows as removed and added if its content changed and the tool that wrote the documents gave it a new `spdxId`.

An element counts as changed in these cases:

- A property has another value.
- A relationship that starts at the element was added or removed. An assessment of a vulnerability is an exception. It marks its row in the Vulnerabilities tab, not the vulnerability element.
- The VEX status of the package for a vulnerability differs.

These differences do not count as a change:

- the CreationInfo, and the SpdxDocument element itself
- the `spdxId` of a matched element, and the list of the elements of an SBOM or of another collection, such as a `Bundle`
- the name of the root SBOM, if its `spdxId` differs too
- the `spdxId` of a value that stands beside its element, such as an `ExternalIdentifier` in the output of sbom-tool
- the order of elements and of values
- one relationship with several targets, written as several relationships

With `--vex`, the statements apply to both documents. A change of the OpenVEX files alone is therefore not a change in this page.

The page is for reading. It has no Edit mode, whatever `--edit` says, and it does not export.

The HTML file contains both documents. `--diff` needs a table, so with `--view graph` the command exits with code 2. The exit code is also 2 when the file cannot be read or is not an SPDX 3 document.

## Read the texts of listed licenses

A document often names a license by its identifier and does not contain its text. For such a license, the details panel shows the text of the SPDX License List 3.29.0 and names that source above the text.

The page adds a text only if one identifier of the list names the license, such as `MIT`. That is the expression of a `simplelicensing_LicenseExpression`, or the address or the name of an `expandedlicensing_ListedLicense`. The page adds none in these cases:

- The element that names the license contains its own text. Another element that only names the same license still gets the text of the list.
- The expression combines licenses with `AND` or `OR`, or adds an exception with `WITH`.
- The license is a `LicenseRef`.

The text is not a part of the document. **Export JSON-LD** does not write it, and the Text column of the Licenses tab stays blank, because it says what the document contains. **Export HTML** keeps it in the page.

The command contains all texts of the list and puts only those into the page that the document uses. It does not use the network. A license that you add in Edit mode gets a text only if the page already contains it. To write a page without these texts, use `--license-texts off`.

## Write a page without Edit mode

```sh
spdx3tohtml input.spdx3.json --edit off
```

A page written with `--edit off` has no Edit mode. The page leaves out the switch between View mode and Edit mode, the palette, the controls that create relationships for the selected nodes, and Undo and Redo. The palette is the list of element types beside the graph, from which Edit mode creates an element. A double-click on a cell opens no editor, and Delete, Ctrl+Z, and Ctrl+Y do nothing. The tables, the graph, the details panel, the search, the filters, the validation lists, and the language switch work as they do in View mode.

**Export JSON-LD**, **Export HTML**, and **Export as** stay. They write the document as the command read it, and the HTML that they write has no Edit mode either.

The option removes the Edit controls. It does not protect the file. The page still contains the code of Edit mode, and a person who changes the HTML source can turn Edit mode back on.

## Write a page with one view

```sh
spdx3tohtml input.spdx3.json --view table --edit off
```

Use `--view` to embed only the tables or only the graph in another page, for example in an `iframe`. The HTML file is self-contained with every value of the option.

A page written with `--view table` has the seven tables and the details panel. It has no Graph view and no control that opens one. The page leaves out the switch between Table and Graph, the layout choice, and the menu entries of the graph. A package name is text, not a link to the graph of the package.

A page written with `--view graph` opens on the graph and has the details panel. It has no Table view, no tabs in the menu, and no **Show in table**.

`--view` and `--edit` combine. With `--edit on`, Edit mode works in the view that the page has. A `--view table` page has no palette and no controls that create relationships for the selected nodes, because they are part of the Graph view. **Create element** and **Create relationship** stay in the menu.

**Export HTML** and **Export as** write a page with the same view.

The option removes the other view from the page. It does not remove data. The page still contains the whole document and the code of both views.

## The page is compressed

The page stores the document, and the older document of `--diff`, in parts. A part contains objects of one table tab, compressed with gzip and written in base64. Each part but the last of its tab contains at least 3.3 million characters of JSON. [The parts format](parts-format.md) describes them. When it opens, the page reads the parts and shows `Reading the document… (3 of 40 parts)` while it reads. It then puts the objects back in the order of the input.

The heap limit is the JavaScript memory that the browser gives the page. A document within the heap limit is read on the main thread. A document over the heap limit is read in background threads of the browser (Web Workers), one fewer than the computer has cores and at most 8. [Convert a large input](#convert-a-large-input) says what the page shows of such a document. The page starts the workers from its own script, so its Content Security Policy allows `worker-src blob:`. The page still makes no network request.

Export HTML and Export as write the parts again. Their parts contain the same JSON as the command's, but the browser compresses them with its own gzip, so an exported page is not byte-identical to the page that the command wrote, also without an edit. Export JSON-LD writes the document as indented JSON, the same bytes as earlier versions, in pieces, so it needs no string as long as the document.

The page removes each part once it has read it, to save memory. A copy of the open page that the browser saves itself, such as with "Save page as, complete", therefore has no parts and shows `Cannot read the input: The parts of the document are incomplete or damaged`. Use Export HTML or Export as.

A large document gets much smaller: the image SBOM of Automotive Grade Linux (AGL), with 107,566 objects, makes a page of 11 MB in place of 98 MB.

The page needs a browser that has `DecompressionStream` and `CompressionStream`: Chrome 80, Edge 80, Firefox 113, Safari 16.4, or newer. A browser that lacks one of them shows `This browser cannot open or export this page. Open it in a newer browser` in place of the page.

## Convert a large input

The command reads the input in parts and writes the parts of the page while it reads, so no step keeps the document or the page as one string. A file and standard input take the same path, and there is no option.

The page reads the document part by part, so its size is not bound by the longest string of the browser, 536,870,888 characters in Chromium, as it was in earlier versions. There the page of an AGL input of 466 MB did not open. In Chromium 160, the page of 14 copies of the AGL image SBOM (1,505,912 objects, a page of 125 MB) showed its first rows in 15 s, with a peak of 2.6 GB of JS heap.

Before it reads the parts, the page estimates the memory of the whole document at 3 bytes for each character of JSON. Chromium tells a page its heap limit. A document within the heap limit opens as before, with every view. Firefox and Safari tell a page no heap limit, so there every document counts as within it.

A document over the heap limit opens without the whole document in the JS heap. Its tabs show their rows, except the Vulnerabilities tab, and the Document tab shows the document. A page of rows reads only the parts that contain its rows and the elements that they refer to. The columns that need the relationships of the whole document, such as the files of a package and its licenses, are left out.

A click on a row shows the details of the element: its properties, its relationships, its license relationships, the text of a listed license, and its related elements. A related element is one that refers to the element or that the element refers to. When you go to a related element, the panel shows its details, but the table does not go to the page of its row. The details panel has no copy of the whole element, no reference warning, and no neighbor graph.

When the details of an element need more than 64 parts of the document, the panel says that the relationships are not available and shows the rest. The parts are those of the element, of its relationships, of the elements at their other ends, of the root elements that it refers to, and of the elements that refer to it as their root element or annotate it. This can happen to a license that very many packages share.

Sort, filter, search, the graph, and the comparison of `--diff` are not available for such a document, and the page says so.

In Chromium 160, 223 copies of the AGL image SBOM (23,986,552 objects, 18.5 GB of JSON, a page of 1.9 GB) opened in 45 to 55 s, with a peak of 5.6 GB of memory for the tab and 3.4 GB after the read, almost all of it outside the JS heap. A computer without that much free memory cannot open such a page: the tab crashes.

These are the times and the peak memory of the command for some inputs, for version 0.12.0 as published, built from its tag, and for version 0.13.0. Each is the median of 8 runs, and of 2 runs for the input of 337 MB, with the two versions run in turn in one session. They were measured on an Intel Core i7-12700K with 15 GiB of memory, under WSL2, with Node.js 22.24.0.

| Input | 0.12.0 | 0.13.0 |
| --- | --- | --- |
| `fixtures/agl-base-files.spdx.json`, 17 kB | 87 ms, 79 MiB | 71 ms, 71 MiB |
| A generated document of 10,000 objects, 2.8 MB | 245 ms, 144 MiB | 185 ms, 132 MiB |
| The AGL image SBOM, 83 MB | 1.99 s, 305 MiB | 1.32 s, 286 MiB |
| 4 copies of the AGL image SBOM by `scripts/gen-repeated-document.mjs`, 337 MB, from standard input | 7.4 s, 423 MiB | 4.6 s, 405 MiB |

The AGL image SBOM and the input of 337 MB take about two thirds of the time of 0.12.0, because the command compresses up to four parts at once while it reads the input. The memory is about the same. The command writes each object again as compact JSON for its part and compresses the parts at gzip level 9. The level makes the page about 5 % smaller, 10.9 MB in place of 11.4 MB for the AGL image SBOM.

The conversion has these limits:

- One object of `@graph` must fit in one string. A larger object is an error with exit code 2.
- The root without `@graph` must fit in one string. A larger root is an error with exit code 2 and `The root without @graph is too large to write as one string. A string holds at most 536870888 characters`. For the older document of `--diff`, the error starts with its file name and a colon, as in `old.json: The root without @graph is too large to write as one string`. The file name is printed on one line: a control character in it is written as `\u` and four hexadecimal digits.
- It writes its warnings after the page. When a check or the write fails, it writes no warning.
- It reads a value nested up to 2,000 levels deep, with the root object as level 1. A deeper value is an error with exit code 2 and `A value in the input is nested more than 2000 levels deep. At most 2000 levels can be read`. In Chromium, the deepest page that opened had 2,613 to 2,903 levels, and 2,498 to 2,517 with `--diff`, so the limit leaves a margin of about 500 levels.
- When more than one thing is wrong, it reports the first error that it meets. The order of the checks can change between versions.

A file output is written to a temporary file with a random name in the folder of the output, and the command renames it when the page is complete. A failure leaves no new file, and an old output file stays as it was.

SIGINT (Ctrl+C) or SIGTERM stops a conversion or `rehash`, also while it waits for standard input. The command writes no output, leaves no temporary file, and ends with exit code 130 for SIGINT or 143 for SIGTERM. An old output file stays as it was. After `rehash` has read the input, it stops when it has computed the codes and written the temporary file, so with a large input it can take a few seconds to stop. With `--serve`, a signal before the page is written ends the command in the same way. After the page is written, either signal stops the server, and the command ends with exit code 0.

The rename has these effects:

- A symbolic link as the output path is followed, so the link stays and the file that it names is replaced. When that file does not exist yet, the command creates it.
- The new file has the mode of the file that it replaces.
- The new file belongs to the user who runs the command. It does not keep the owner, the ACL, or the extended attributes of the file that it replaces.
- A hard link to the output file is broken. The other names keep the old content.
- A write-protected output file is not replaced. The command ends with exit code 3 and `Cannot write the output` before it converts, and the file stays as it was.
- The folder of the output must be writable, also when the output file exists and is writable. Otherwise the command ends with exit code 3 before it converts, and the error is `Cannot create a temporary file next to <output>`. Version 0.10.0 wrote over such a file in place.
- A file that a container mounts on its own, such as with `docker run -v "$PWD/out.html:/out.html"`, cannot be replaced, because Linux refuses a rename onto a mount point. The command ends with exit code 3 and `Cannot write the output`, and the file stays as it was. Mount the folder of the file instead.

When the output path is a folder, the command ends with exit code 3 and `Cannot write the output` before it converts.

`-o -` and an output that is not a regular file, such as `/dev/null` or a named pipe, get the page only when it is complete. The command writes the page to a temporary file in the folder for temporary files, which `TMPDIR` sets, and copies it to the output after the conversion succeeds. So a failure writes nothing to the output, and the reader of a named pipe gets nothing until the conversion ends. The folder for temporary files needs room for the page. When that folder is missing or cannot be written, the command ends with exit code 3 before it converts, and the error is `Cannot create a temporary file in <folder>. Set TMPDIR to a folder that can be written`. When it fills up, the command ends with exit code 3 and `Cannot write the output`, and writes nothing to the output.

A named pipe or a process substitution as the input file, such as `<(zcat big.json.gz)`, has no size. The command reads it like standard input.

`rehash` and the older document of `--diff` are read in parts by the reader of the conversion. So they have the same checks of the input, the same limits for reading it, and the same error messages and exit codes for a wrong input. An error in the older document of `--diff` starts with its file name and a colon. The warnings come at another time. `rehash` and the older document of `--diff` write their warnings when the input is read, before the output, so the warnings stay on standard error when a later step fails. The conversion writes its warnings after the page, and none when a check or the write fails. `--serve` and the input of `--diff` are converted like any other input. `--serve` keeps the page in memory and serves a page smaller than 2 GiB. With a page of 2 GiB or more, it writes the output file and ends with exit code 3 and `Serving failed`.

`rehash` and the older document of `--diff` keep the whole document in memory. For 7 copies of the AGL image SBOM by `scripts/gen-repeated-document.mjs`, 591 MB, `rehash` took 11.4 s with a peak of 1,465 MiB in one run, measured on the computer of the table above with Node.js 22.24.0. When the heap limit of Node.js is lower than the memory that a document needs, the process aborts with exit code 134 and the error `JavaScript heap out of memory`. To raise the limit, give its size in MiB in `NODE_OPTIONS`:

```sh
NODE_OPTIONS=--max-old-space-size=8192 spdx3tohtml rehash large.spdx3.json -o output.spdx3.json
```

`rehash` writes its output in pieces to a temporary file, as the conversion writes the page, so the effects that this section lists apply to `rehash` too. Version 0.12.0 wrote the output of `rehash` in place, so these effects are new for `rehash`:

- The folder of `-o` must exist and be writable, also when the output file exists and is writable. Otherwise the command ends with exit code 3 and `Cannot create a temporary file next to <output>`, and an old output file stays as it was.
- Standard output and an output that is not a regular file need the folder for temporary files that `TMPDIR` sets. When that folder is missing or cannot be written, the command ends with exit code 3 and `Cannot create a temporary file in <folder>. Set TMPDIR to a folder that can be written`.
- A hard link to the output file is broken. The other names keep the old content.
- The new file belongs to the user who runs the command. It keeps the mode of the file that it replaces, but not the owner, the ACL, or the extended attributes.
- With standard output, `rehash` writes its summary line on standard error before the JSON, not after it. With a file output, the summary still comes after the file is written.

`rehash` checks the output after it has read the input and computed the codes, not before it reads the input as the conversion does. So its warnings about the input come before an error about the output. One object of `@graph`, and the root without `@graph`, must each fit in one string when indented. A larger one ends with exit code 2, no output, and `An item of @graph or the root without @graph is too large to write as one string. A string holds at most 536870888 characters`.

## Recompute the package verification codes

```sh
spdx3tohtml rehash input.spdx3.json -o output.spdx3.json
```

Use `rehash` after an edit in the page changed the files of a package. It computes again every `PackageVerificationCode` that a package has in `verifiedUsing` and writes the document as JSON. It never changes the input file. An output path that is the input file, or a symbolic link or a hard link to it, ends with exit code 1. It keeps the whole document in memory. [Convert a large input](#convert-a-large-input) gives the memory that it needs and its limits.

A code covers every file that the package contains, including a file inside a directory of the package. It counts a file that contains files, such as a JAR file, as one file and does not cover the files inside it. It does not cover a file that a nested package contains, including a dataset package, or a file that only another element, such as an `Sbom`, contains. The **Package** column of the Files tab follows a wider rule, so it can show a package for a file that the code does not cover.

| Option | What it does | Default |
| --- | --- | --- |
| `-o, --output <path>` | Output path. `-` writes the JSON to standard output. | Standard output |
| `-h, --help` | Print usage and exit. | |

`rehash` skips a package, with a warning, in these cases:

- A file of the package has no SHA-1 hash.
- The package contains no file.
- The code of the package is not a `sha1` code.
- The code is an object of `@graph` that the package names by its `@id`, not an object in the package.

`rehash` does not change a `Hash`.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Success. |
| 1 | The arguments are wrong. |
| 2 | The input is wrong: it cannot be read, it is not JSON, a key of the root repeats or is a whole number out of order, `@graph` is not an array of objects, or a value is nested more than 2,000 levels deep. The file of `--config` is wrong: it cannot be read or it is not valid. A file of `--vex` is wrong: it cannot be read, it is not JSON, or it is not OpenVEX 0.2.x. `--vex` is given with `--view graph`. The input is too large for one string: see [Convert a large input](#convert-a-large-input). Nothing is written. |
| 3 | Writing or serving failed. For example, the output path is a folder or a loop of symbolic links, the folder of the output cannot be written, or the folder for temporary files is missing, cannot be written, or is full: see [Convert a large input](#convert-a-large-input). |
| 130 | SIGINT stopped the command before it wrote the output. |
| 134 | Node.js ran out of memory and aborted. `rehash` and the older document of `--diff` keep the whole document in memory. [Convert a large input](#convert-a-large-input) gives the memory that they need. |
| 143 | SIGTERM stopped the command before it wrote the output. |
