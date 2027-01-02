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

The input is a JSON object, the root, with an array `@graph` of objects. Each key of the root appears once. A root key that is a whole number, such as `"5"`, goes before the other keys in the page and in each export, in ascending order, as in `JSON.parse`. A repeated key, a second `@graph` included, is an error with exit code 2. This holds in every object, not only in the root.

| Option | What it does | Default |
| --- | --- | --- |
| `-o, --output <path>` | Output path. `-` writes the HTML to standard output when the page is complete. | The input name with `.json` or `.jsonld` replaced by `.html`, in the current directory. `spdx3tohtml.html` for standard input. |
| `-t, --title <text>` | Title of the page, in the browser tab and in the header. | The name of the input file, without its `.json` or `.jsonld` suffix. `spdx3tohtml` for standard input. |
| `--lang <ja\|en>` | Language the page opens in. The page can switch later. | `en` |
| `--icon <file>` | Favicon and header image: `.png`, `.svg`, `.jpg`, `.jpeg`, or `.ico`. The image is embedded in the HTML at its full size. | No icon |
| `--theme <name>` | Colors of the page, one of [the themes](themes.md). The page cannot switch the theme later. | `default` |
| `--edit <on\|off>` | `off` writes a page that has no Edit mode. See [Write a page without Edit mode](#write-a-page-without-edit-mode). | `on` |
| `--view <both\|table\|graph>` | `table` writes a page that has the tables only, and `graph` a page that has the graph only. See [Write a page with one view](#write-a-page-with-one-view). | `both` |
| `--config <file>` | YAML file that sets the columns of the tables. See [Configure the columns of the tables](#configure-the-columns-of-the-tables). | The layout that `--print-default-config` prints |
| `--vex <file>` | OpenVEX 0.2.x file whose statements the page shows. Give the option again for more files. See [Add OpenVEX statements](#add-openvex-statements). | No statements |
| `--license-texts <on\|off>` | `off` leaves out the texts of the SPDX License List. See [Read the texts of listed licenses](#read-the-texts-of-listed-licenses). | `on` |
| `--diff <file>` | Older SPDX 3 document to compare the input with. See [Compare with an older document](#compare-with-an-older-document). | No comparison |
| `--adapter <file>` | JavaScript file that loads and saves the document of the page. The input file is then optional. See [Load and save through an adapter](../integration/adapter.md). | No adapter |
| `--adapter-connect <source>` | Server that the adapter can reach: `self`, or an origin such as `https://sbom.example.com`. Give the option again for more. It needs `--adapter`. | None |
| `--print-default-config` | Print the default column configuration to standard output and exit. | |
| `--serve` | Serve the HTML on `127.0.0.1` and print the URL. Cannot be combined with `-o -`. | Off |
| `-p, --port <number>` | Port for `--serve`. `0` picks a free port. | `4173` |
| `-h, --help` | Print usage and exit. | |
| `-v, --version` | Print the version and exit. | |

An option that takes a value needs the value in the next argument. Without it, the command ends with exit code 2 and an error that names the option, such as `-o needs a value`. To give a value that starts with `-`, join it to the option with `=`, as in `--title=-x`.

The output path cannot be the input file or a file that `--diff`, `--config`, `--vex`, `--icon`, or `--adapter` names. A symbolic link or a hard link to such a file counts as the file. The command then ends with exit code 2 and writes nothing.

## The form of the elements

Write each element as an object of `@graph`, and name it from other elements by its `spdxId`:

```json
{
  "@context": "https://spdx.org/rdf/3.0.1/spdx-context.jsonld",
  "@graph": [
    { "type": "SpdxDocument", "spdxId": "urn:example:document", "rootElement": ["urn:example:app"] },
    { "type": "software_Package", "spdxId": "urn:example:app", "name": "app" }
  ]
}
```

**spdx3tohtml does not read an element that is written inside another element**, such as a package inside `element` or `rootElement` of the `SpdxDocument`:

```json
{
  "@context": "https://spdx.org/rdf/3.0.1/spdx-context.jsonld",
  "@graph": [
    {
      "type": "SpdxDocument",
      "spdxId": "urn:example:document",
      "rootElement": [{ "type": "software_Package", "spdxId": "urn:example:app", "name": "app" }]
    }
  ]
}
```

The JSON Schema of SPDX 3.0.1 permits this form, but spdx3tohtml does not support it. The command gives no error. The page does not list the package in the tables, the package tree, or the graph, and a relationship that names it points to an id that is not in the document. The inner object stays in the details of the `SpdxDocument` and in each export.

CMake writes its SBOM in this form with `install(SBOM)` and `export(SBOM)`, at least in version 4.5.2. The page of such a document shows no packages, so **the SBOM of CMake is not supported as CMake writes it**. The program that writes the SBOM has to put the packages into `@graph`.

## Configure the columns of the tables

```sh
spdx3tohtml --print-default-config > columns.yaml
spdx3tohtml input.spdx3.json --config columns.yaml
```

`--print-default-config` prints [config-reference.yaml](config-reference.yaml), which contains the default columns and a comment on every table, setting, and column. Copy it, delete what you do not want, and pass the copy to `--config`. A page written without the option is the same as a page written with the printed file. The command checks the file before it writes anything. On an error it prints one line that names the place in the file, writes no page, and exits with code 2.

[config.md](config.md) gives the rules that the comments cannot: how a file combines with the default, how any SPDX property becomes a column, and what the errors say. [examples/licence-review.yaml](../../examples/licence-review.yaml) is a file for one job, and [this page of the live demo](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/yocto-like-sample.licence-review.en.html) is the page that it gives.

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

An assessment of the document that has a `security_withdrawnTime` is withdrawn. It gives no status, no badge, and no entry in the Assessments column. The Relationships tab still lists it. The page does not read this property of a vulnerability itself. A withdrawn vulnerability therefore keeps its row, and its color in the package tree.

When claims about one pair differ, the last claim wins. The claims of the document come first, then the files in the order given, each in the order of its statements. The Conflict column of the row lists the claims that were overridden.

A product of an OpenVEX file that matches no package of the document is an unmatched product. Its row is marked **Unmatched**. For each statement that refers to such a product, the command also writes one line on standard error:

```text
Warning: vendor.openvex.json: pkg:npm/epsilon@5.0.1 matches no package
```

The lines follow the files in the order given, each file in the order of its statements, and each statement in the order of its products. Each line names the product as its statement wrote it. When two lines are the same, the command writes only the first.

Version 0.10.0 wrote the lines in the order of the rows of the Vulnerabilities tab. Within one vulnerability, it also named every spelling of one package URL by the first one, so `pkg:npm/foo@1` after `pkg:npm/Foo@1` got no line of its own. In the same way, it wrote one line for a package URL that cannot be decoded, such as `pkg:npm/f@1%x`, and a valid one that decodes to the same text, such as `pkg:npm/f@1%25x`. Now each spelling has its own line. The Vulnerabilities tab still joins the two spellings in one row.

The statements stay beside the document. They do not become elements, so Export JSON-LD writes the document as the command read it, and the page does not count as edited. A statement that a person changes on the page is the exception, as described below. Export HTML keeps the statements, and it writes the base name of each file and not its path. Two files with the same base name therefore look like one source.

In Edit mode, a person can judge a vulnerability in a package: set the VEX status and the texts that belong to it. **Edit judgment** and **Add judgment** are in the details of a card in the package tree, and in the details panel of a vulnerability. The status `affected` needs an action statement, and `not_affected` needs a justification or an impact statement. One judgment is one step of **Undo**.

The page writes a judgment into the document as an assessment of the SPDX 3 Security profile, and Export JSON-LD saves it. The assessment gets the time of the judgment in `security_modifiedTime`, and the exported file gives it a CreationInfo that names spdx3tohtml. These rules apply:

- If the assessment is about several packages, the page takes the package out of it and makes a new assessment. The other packages keep theirs.
- If the document has several assessments of the pair with the same status, the judgment changes all of them. If their statuses differ, it changes only the last one.
- If the status came from an OpenVEX file, the judgment is a new assessment. The page also creates the `security_Vulnerability` if the document has none. The other statements of the file stay beside the document.
- The judgment counts over the statements of all OpenVEX files on that page. If you convert the exported document with OpenVEX files again, the newer of the judgment and the last statement about the pair counts. The last file comes last. If one of the two has no valid time, the statement counts. The Conflict column shows the other one.

The page offers no judgment if the package or the vulnerability has no usable `spdxId`, or if the assessment is about several vulnerabilities.

The cells of the Vulnerabilities tab have no editor. A `security_Vulnerability` can be edited and deleted as other elements can, in the details panel. To create one, use **Add row** of the Vulnerabilities tab, the palette, or the element dialog, which needs a name. The page does not change or delete the other assessments, such as CVSS, EPSS, SSVC, and the exploit catalog. If you delete a package, the page removes it from the assessments that refer to it, and it deletes an assessment that refers to no other product.

`--vex` needs a table. With `--view graph` the command exits with code 2.

## Compare with an older document

```sh
spdx3tohtml new.spdx3.json --diff old.spdx3.json -o changes.html
```

`--diff` takes the older document, and the input is the newer one. The page shows the newer document, and its tables mark what changed since the older one.

[One page of the demo](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/diff-sample.en.html) is the Yocto-like sample compared with an older version of it.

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

The command matches an element of the older document to one of the newer document in this order.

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

The command contains all texts of the list and puts only those into the page that the document uses. A page with an [adapter](../integration/adapter.md) contains all of them, which adds 1.3 MB. The command does not use the network. A license that you add in Edit mode gets a text only if the page already contains it. To write a page without these texts, use `--license-texts off`.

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

A page written with `--view table` has the seven tables and the details panel. It has no Graph view and no control that opens one. It has no package tree either. The page leaves out the switch between the views, the layout choice, and the menu entries of the graph. A package name is text, not a link to the graph of the package.

A page written with `--view graph` opens on the graph and has the details panel. It has no Table view, no package tree, no tabs in the menu, and no **Show in table**.

`--view` and `--edit` combine. With `--edit on`, Edit mode works in the view that the page has. A `--view table` page has no palette and no controls that create relationships for the selected nodes, because they are part of the Graph view. **Create element** and **Create relationship** stay in the menu.

**Export HTML** and **Export as** write a page with the same view.

The option removes the other views from the page. It does not remove data. The page still contains the whole document and the code of every view.

## The page is compressed

The page contains a WebAssembly module, the kernel, that holds the document and answers the questions of the tables, the graph, and the details panel. The document, and the older document of `--diff`, are in the page as gzip in base64, in the form in which the kernel holds them. That form is internal and can change with each version. To get the JSON out of a page, use Export JSON-LD.

The Content Security Policy of the page allows `'wasm-unsafe-eval'`, which a browser needs to compile the module. The page makes no network request, unless you give it [an adapter](../integration/adapter.md). When WebAssembly is not available, the page says `This page needs WebAssembly, and it is not available here` and what to do. If a server sends its own `Content-Security-Policy` header with the page, that header must allow `'wasm-unsafe-eval'` too.

Export HTML and Export as compress the document again. An exported page contains the same document as the command's, but the browser compresses it with its own gzip, so an exported page is not byte-identical to the page that the command wrote, also without an edit. Export JSON-LD writes the document as indented JSON, in pieces, so it needs no string as long as the document.

The page removes its data once it has read it, to save memory. A copy of the open page that the browser saves itself, such as with "Save page as, complete", therefore has no document and shows `Cannot read the input. The file is damaged or cut off. Get it again`. Use Export HTML or Export as.

While the page opens, it names each step, such as `Preparing the tables… (step 2 of 2)`. A page of `--diff` has four steps.

A large document gets much smaller: a generated document of 300,000 objects, 85 MB, makes a page of 4.4 MB.

The page needs Chrome 100, Edge 100, Firefox 113, Safari 16.4, or newer. A browser that lacks `DecompressionStream` or `CompressionStream` shows `This browser cannot open or export this page. Open it in a newer browser` in place of the page.

The graph needs WebGL. Without it, the page says `The graph cannot be drawn`, and the table and the package tree work as usual. In Firefox and Safari, a paste from the menu can first ask for your permission. If the browser refuses to read the clipboard, the page opens a box to paste into.

## Convert a large input

The command reads the input in pieces, and no step keeps the document or the page as one string. A file and standard input take the same path, and there is no option.

The page opens a document of any size with every feature, as long as the kernel holds it in memory. The memory of WebAssembly is at most 4 GB, and undo steps and a comparison need memory too. When the memory is full, the page says `The page stopped because of a fault or because the memory was full. Reload it to go on. Changes that were not exported are lost`.

These are the times and the peak memory of the command for two documents that `scripts/gen-large-fixture.mjs` writes, for version 0.13.0 and for version 0.14.0. Each is the median of 5 runs, with the two versions run in turn, on an AMD Ryzen 7 PRO 4750G under Linux with Node.js 26.15.1.

| Input | 0.13.0 | 0.14.0 |
| --- | --- | --- |
| 10,000 objects, 2.8 MB | 200 ms, 124 MiB | 160 ms, 115 MiB |
| 300,000 objects, 85 MB | 1.76 s, 315 MiB | 1.05 s, 187 MiB |
| `rehash` of the 300,000 objects | 2.77 s, 478 MiB | 1.01 s, 211 MiB |

Node.js needs address space for the kernel. With a limit of the address space (`ulimit -v`), allow about 12 GB for each conversion that runs at once. The command does not run with `--jitless`, which turns WebAssembly off.

The conversion has these limits:

- One property has at most 4 MiB of text, and the properties of one object of `@graph` have at most 512 MB together.
- An object has at most 256 properties and 100 types, an id has at most 32 KiB, and a number has at most 64 characters. A property name has at most 1,024 bytes, and a document has at most 4,096 different names.
- Objects and arrays are at most 64 levels deep, with the root object as level 1.
- It writes its warnings after the page. When a check or the write fails, it writes no warning.
- A document beyond a limit is an error with exit code 2, and so is a second byte order mark. The error says which limit and at which byte, as in `The input is refused: more than 64 objects and arrays inside each other, at byte 80`.
- Text that is not JSON is an error with exit code 2 and the byte where it stops being JSON.
- A ring of references is an error with exit code 2 if each member of the ring is a relationship, an element without a name and without an external identifier, or a node whose id starts with `_:`. An example is an `Sbom` without a name that lists a second one, which lists the first. SPDX allows such a ring, but no member says what it is without the others, so a comparison of two documents cannot always tell them apart. The error lists the ids of the ring. An element that refers only to itself is no ring, and neither is one through the `SpdxDocument`. A ring through the root is accepted too if the `SpdxDocument` has one `rootElement` and that is a collection, such as an `Sbom` without a name that lists an annotation about itself: a comparison pairs the two roots first. `rehash` accepts a ring, and so does [a page whose adapter loads the document](../integration/adapter.md#the-interface).
- Half of a character that JSON writes as two escapes, such as `\ud800` alone, becomes U+FFFD, with a warning.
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

`rehash` and the older document of `--diff` are read by the reader of the conversion. So they have the same checks of the input, the same limits for reading it, and the same error messages and exit codes for a wrong input. An error in the older document of `--diff` starts with its file name and a colon. The warnings come at another time. `rehash` and the older document of `--diff` write their warnings when the input is read, before the output, so the warnings stay on standard error when a later step fails. The conversion writes its warnings after the page, and none when a check or the write fails. `--serve` and the input of `--diff` are converted like any other input. `--serve` keeps the page in memory and serves a page smaller than 2 GiB. With a page of 2 GiB or more, it writes the output file and ends with exit code 3 and `Serving failed`.

`rehash` writes its output in pieces to a temporary file, as the conversion writes the page, so the effects that this section lists apply to `rehash` too. Version 0.12.0 wrote the output of `rehash` in place, so these effects are new for `rehash`:

- The folder of `-o` must exist and be writable, also when the output file exists and is writable. Otherwise the command ends with exit code 3 and `Cannot create a temporary file next to <output>`, and an old output file stays as it was.
- Standard output and an output that is not a regular file need the folder for temporary files that `TMPDIR` sets. When that folder is missing or cannot be written, the command ends with exit code 3 and `Cannot create a temporary file in <folder>. Set TMPDIR to a folder that can be written`.
- A hard link to the output file is broken. The other names keep the old content.
- The new file belongs to the user who runs the command. It keeps the mode of the file that it replaces, but not the owner, the ACL, or the extended attributes.
- With standard output, `rehash` writes its summary line on standard error before the JSON, not after it. With a file output, the summary still comes after the file is written.

`rehash` checks the output after it has read the input and computed the codes, not before it reads the input as the conversion does. So its warnings about the input come before an error about the output.

## Recompute the package verification codes

```sh
spdx3tohtml rehash input.spdx3.json -o output.spdx3.json
```

Use `rehash` after an edit in the page changed the files of a package. It computes again every `PackageVerificationCode` that a package has in `verifiedUsing` and writes the document as JSON. It never changes the input file. An output path that is the input file, or a symbolic link or a hard link to it, ends with exit code 2. It keeps the whole document in memory. [Convert a large input](#convert-a-large-input) gives the memory that it needs and its limits.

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
| 2 | The arguments are wrong. The input is wrong: it cannot be read, it is not JSON, a key repeats in an object, `@graph` is not an array of objects, relationships or elements without a name refer to each other in a ring, or a value is over a limit, such as 64 levels of nesting. The file of `--config` is wrong: it cannot be read or it is not valid. The file of `--adapter` is wrong: it cannot be read, or HTML cannot contain it. A file of `--vex` is wrong: it cannot be read, it is not JSON, or it is not OpenVEX 0.2.x. `--vex` is given with `--view graph`. Nothing is written. |
| 3 | Writing or serving failed. For example, the output path is a folder or a loop of symbolic links, the folder of the output cannot be written, or the folder for temporary files is missing, cannot be written, or is full, or WebAssembly cannot start in Node.js. See [Convert a large input](#convert-a-large-input). |
| 130 | SIGINT stopped the command before it wrote the output. |
| 134 | Node.js ran out of memory and aborted. |
| 143 | SIGTERM stopped the command before it wrote the output. |
