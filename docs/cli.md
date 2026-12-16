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

| Option | What it does | Default |
| --- | --- | --- |
| `-o, --output <path>` | Output path. `-` writes the HTML to standard output. | The input name with `.json` or `.jsonld` replaced by `.html`, in the current directory. `spdx3tohtml.html` for standard input. |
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

## Configure the columns of the tables

```sh
spdx3tohtml --print-default-config > columns.yaml
spdx3tohtml input.spdx3.json --config columns.yaml
```

`--print-default-config` prints [config-reference.yaml](config-reference.yaml): the default layout, with a comment on every table, setting, and column. Copy it, delete what you do not want, and pass the copy to `--config`. A page written without the option is the same as a page written with the printed file. The command checks the file before it writes anything. On an error it prints one line that names the place in the file, writes no page, and exits with code 2.

[config.md](config.md) holds the rules that the comments cannot: how a file combines with the default, how any SPDX property becomes a column, and what the errors say. [examples/licence-review.yaml](../examples/licence-review.yaml) is a file for one job, and [this page of the live demo](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/rich-sample.licence-review.en.html) is the page that it gives.

## Add OpenVEX statements

```sh
spdx3tohtml input.spdx3.json --vex vendor.openvex.json --vex distributor.openvex.json
```

`--vex` reads OpenVEX files and shows their statements in the page, in the same file as the SBOM. The command checks each file against the OpenVEX 0.2.0 JSON Schema, and it reads an `@context` of 0.2.x only. A file of another version, or a file that is not OpenVEX, is an error.

The page gets a **Vulnerabilities** tab right after Packages, and the Packages tab has a **Vulnerabilities** column. The tab has one row for each pair of a vulnerability and a product. A row shows the status of the last claim about the pair: `affected`, `under_investigation`, `fixed`, or `not_affected`. The funnel of the Status column filters by status.

The Vulnerabilities column names each vulnerability of the package with its status, the most severe first. A click on one goes to its row, which stays marked. The first line of the cell gives the total and the number of vulnerabilities without a status, for example `Total 5 · No status 2`. Neither the document nor a `--vex` file says whether those affect the package. Below this line the cell shows three vulnerabilities, and `+N` stands for the others. A click on it opens all the vulnerabilities of that package.

A column named `vex` counts the vulnerabilities of a package by status. The default does not show it, because the Vulnerabilities column already names each status. To show it, add `vex: {}` to the `packages` table of a [column configuration](#configure-the-columns-of-the-tables). A click on a badge narrows the tables to that package and goes to its first vulnerability with that status.

The product of a row of the Vulnerabilities tab opens the graph of the package, and on a `--view table` page it opens the details panel.

The command matches a product to a package by package URL. It compares the type, the namespace, and the name in lower case, and the version as written. It ignores qualifiers and the subpath. A product without a version matches nothing.

The package URL of a package comes from its `software_packageUrl` and from each `externalIdentifier` of the type `packageUrl`. A product that matches one of them matches the package. CPE names, hashes, and subcomponents are not read.

A statement joins a vulnerability of the document by its name, by its CVE identifier, or by an alias that an OpenVEX file gives. An alias counts for every statement, in whichever file it stands. For example, if one file says that `GHSA-aaaa` is an alias of `CVE-2026-0001`, a statement about either name goes to the same vulnerability. An alias never joins two CVE identifiers. A statement about an advisory whose aliases hold two CVE identifiers counts as a claim about each of them.

Claims about vulnerabilities of the document that share a CVE identifier count as claims about one vulnerability. Vulnerabilities of the document that share only another name stay apart.

An assessment of the document that has a `security_withdrawnTime` is withdrawn. It gives no status, no badge, and no entry in the Assessments column. The Relationships tab still lists it.

When claims about one pair differ, the last claim wins. The claims of the document come first, then the files in the order given, each in the order of its statements. The Conflict column of the row lists the claims that were overridden.

A product that matches no package gets a row that is marked Unmatched, and one line on standard error for each product of each file:

```text
Warning: vendor.openvex.json: pkg:npm/epsilon@5.0.1 matches no package
```

The statements stay beside the document. They do not become elements, so Save JSON-LD writes the document as the command read it, and the page does not count as edited. Save HTML keeps the statements, and it holds the base name of each file and not its path. Two files with the same base name therefore look like one source.

The cells of the Vulnerabilities tab have no editor. The page shows the elements of the Security profile and does not create, change, or delete them, in Edit mode too. If you delete a package, the page takes it out of the assessments that name it, and it removes an assessment that names no other product.

`--vex` needs a table. With `--view graph` the command exits with code 2.

## Compare with an older document

```sh
spdx3tohtml new.spdx3.json --diff old.spdx3.json -o changes.html
```

`--diff` takes the older document, and the input is the newer one. The page shows the newer document, and its tables mark what changed since the older one.

[One page of the demo](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/diff-sample.en.html) is the rich sample compared with an older edition of it.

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

The Change column names the rule that matched after the state of the row, for example `Changed: package URL match`. The rules are named `spdxId match`, `package URL match`, `name match`, `content match`, and `root SBOM`. The root SBOM of one document always matches the root SBOM of the other. If several elements share a name, the version of a package, the other properties, and the relationships tell them apart, for example the `LICENSE` files of several packages. An element that stays ambiguous has no match, because a guess would show a false change.

The name comes before the `spdxId` because some tools number the elements of each document, for example `#Package-1`. If such a tool adds a package, the numbers of the later packages shift. The rules also have limits. If an element gets a new name and a new element takes its old name, the page matches the old element with the new one that has this name. If several elements have the same type and name, for example two versions of one package, rule 1 still follows shifted numbers.

An element without a match is added or removed. An element without a name shows as removed and added if its content changed and the tool that wrote the documents gave it a new `spdxId`.

An element counts as changed in these cases:

- A property has another value.
- A relationship that starts at the element was added or removed. An assessment of a vulnerability is an exception. It marks its row in the Vulnerabilities tab, not the vulnerability element.
- The VEX status of the package for a vulnerability differs.

These differences do not count as a change:

- the creation information, and the document element itself
- the `spdxId` of a matched element, and the list of the elements of an SBOM or of another collection, such as a `Bundle`
- the name of the root SBOM, if its `spdxId` differs too
- the `spdxId` of a value that stands beside its element, such as an `ExternalIdentifier` in the output of sbom-tool
- the order of elements and of values
- one relationship with several targets, written as several relationships

With `--vex`, the statements apply to both documents. A change of the OpenVEX files alone is therefore not a change in this page.

The page is for reading. It has no Edit mode, whatever `--edit` says, and it does not save.

The HTML file holds both documents. `--diff` needs a table, so with `--view graph` the command exits with code 2. The exit code is also 2 when the file cannot be read or is not an SPDX 3 document.

## Read the texts of listed licenses

A document often names a license by its identifier and does not hold its text. For such a license, the details panel shows the text of the SPDX License List 3.29.0 and names that source above the text.

The page adds a text only if one identifier of the list names the license, such as `MIT`. That is the expression of a `simplelicensing_LicenseExpression`, or the address or the name of an `expandedlicensing_ListedLicense`. The page adds none in these cases:

- The element that names the license holds its own text. Another element that only names the same license still gets the text of the list.
- The expression combines licenses with `AND` or `OR`, or adds an exception with `WITH`.
- The license is a `LicenseRef`.

The text is not a part of the document. **Save JSON-LD** does not write it, and the Text column of the Licenses tab stays blank, because it says what the document holds. **Save HTML** keeps it in the page.

The command holds all texts of the list and puts only those into the page that the document uses. It does not use the network. A license that you add in Edit mode gets a text only if the page already holds it. To write a page without these texts, use `--license-texts off`.

## Write a page without Edit mode

```sh
spdx3tohtml input.spdx3.json --edit off
```

A page written with `--edit off` has no Edit mode. The page leaves out the switch between View and Edit, the palette, the Relate controls, and Undo and Redo. A double-click on a cell opens no editor, and Delete, Ctrl+Z, and Ctrl+Y do nothing. The tables, the graph, the details panel, the search, the filters, the validation lists, and the language switch work as they do in View.

**Save JSON-LD**, **Save HTML**, and **Save as** stay. They write the document as the command read it, and the HTML that they write has no Edit mode either.

The option removes the Edit controls. It does not protect the file. The page still carries the code of Edit mode, and a person who changes the HTML source can turn Edit mode back on.

## Write a page with one view

```sh
spdx3tohtml input.spdx3.json --view table --edit off
```

Use `--view` to embed only the tables or only the graph in another page, for example in an `iframe`. The HTML file is self-contained with every value of the option.

A page written with `--view table` has the seven tables and the details panel. It has no Graph page and no control that opens one. The page leaves out the switch between Table and Graph, the layout choice, and the menu entries of the graph. A package name is text, not a link to the graph of the package.

A page written with `--view graph` opens on the graph and has the details panel. It has no Table page, no sheets in the menu, and no **Show in table**.

`--view` and `--edit` combine. With `--edit on`, Edit mode works in the view that the page has. A `--view table` page has no palette and no Relate controls, because they are part of the Graph page. Create Element and Create Relationship stay in the menu.

**Save HTML** and **Save as** write a page with the same view.

The option removes the other view from the page. It does not remove data. The page still carries the whole document and the code of both views.

## The page is compressed

The page stores the document, and the older document of `--diff`, as gzip in base64. It decompresses them when it opens. Save HTML and Save as write a compressed page again. Save JSON-LD writes the document as JSON.

A large document gets much smaller: the AGL image SBOM of 107,566 elements makes a page of 11 MB in place of 98 MB. Compression takes the command about 0.33 s for that document, and decompression takes the page about 0.15 s.

The page needs a browser that has `DecompressionStream`: Chrome 80, Edge 80, Firefox 113, Safari 16.4, or newer. An older browser shows `Cannot read the input: This browser cannot decompress the embedded data. Open the page in a newer browser` in place of the page.

## Convert a large input

An input of 256 MiB (268,435,456 bytes) or more is written as a stream. The command chooses this path by the size of the input. There is no option. For standard input, the command reads 256 MiB first. If the input ends before that, the usual path runs. Otherwise the stream path reads the rest.

The stream path reads the input in parts and packs the document while it goes, so no step holds the document or the page as one string. It writes the same page, byte for byte, as the usual path does. An input of 2.5 GB with 3.3 million elements (the AGL SBOM 31 times) took 27 s and about 300 MiB of memory from a file. From standard input the command holds the first 256 MiB before it starts to write, so the peak is about 700 MiB. The page was 284 MB.

The browser still reads the document of the page as one string, with the same limit of 536,870,888 characters. In Chromium 160, the page of 424 MB of input (the AGL SBOM 5 times) opens and is usable in about 6 s. The page of the 2.5 GB input does not open. It shows `Cannot read the input: The embedded data is not valid gzip+base64`, although the data is valid, because its document is 3,062,087,933 characters.

The limit of 256 MiB comes from these limits of the usual path.

- The usual path holds the decoded input and its indented form as strings, and a string holds at most 536,870,888 characters. At 256 MiB the indented form may be 2.0 times the input. The 62 documents of `fixtures/` that have a `@graph` reach 1.43 times, and the AGL SBOM 1.16 times.
- The usual path needs about 2.5 GiB of memory at this size, and about 4 GiB for 424 MB of AGL. `readFile` refuses a file of 2 GiB or more.

The stream path has these limits:

- It refuses `--diff`, `--serve`, and `rehash`, with exit code 2 and no output. Each needs the whole document in memory. The error names the size and the limit.
- It accepts `--vex`, and the page applies the statements. It does not check which products match no package, because that needs the whole document. One warning line says so.
- It needs one `@graph`. A root key after `@graph` must not be a whole number or repeat an earlier key, because JavaScript lists such a key before `@graph`. Otherwise the command exits with code 2.
- One element of `@graph` must fit in one string. A larger element is an error with exit code 2.

Errors in the input have the same message and exit code as on the usual path. A file output is written to a temporary file with a random name in the folder of the output, and the command renames it when the page is complete. A failure leaves no output file.

The rename has these effects:

- A symbolic link as the output path is followed, so the link stays and the file that it names is replaced.
- The new file has the mode of the file that it replaces.
- A hard link to the output file is broken. The other names keep the old content.

An output that is not a regular file, such as `/dev/null` or a named pipe, is written directly. A failure there leaves the part that was written. `-o -` writes to standard output while the command reads, so a failure there also leaves the part that was written, for example when the input turns out not to be JSON.

A named pipe or a process substitution as the input file, such as `<(zcat big.json.gz)`, has no size. The command reads it like standard input.

## Recompute the package verification codes

```sh
spdx3tohtml rehash input.spdx3.json -o output.spdx3.json
```

Use `rehash` after an edit in the page changed the files of a package. It computes again every `PackageVerificationCode` that a package carries in `verifiedUsing` and writes the document as JSON. It never changes the input file.

| Option | What it does | Default |
| --- | --- | --- |
| `-o, --output <path>` | Output path. `-` writes the JSON to standard output. | Standard output |
| `-h, --help` | Print usage and exit. | |

`rehash` skips a package, with a warning, in these cases:

- A file of the package has no SHA-1 hash.
- The package contains no file.
- The code of the package is not a `sha1` code.

`rehash` does not change a `Hash`.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Success. |
| 1 | The arguments are wrong. |
| 2 | The input is wrong: it cannot be read, it is not JSON, or `@graph` is not an array of objects. The file of `--config` is wrong: it cannot be read or it is not valid. A file of `--vex` is wrong: it cannot be read, it is not JSON, or it is not OpenVEX 0.2.x. `--vex` is given with `--view graph`. Nothing is written. |
| 3 | Writing or serving failed. |
