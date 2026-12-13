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

`--print-default-config` prints the layout that every page has without `--config`. Copy it, edit it, and pass the copy to `--config`. A page written without the option is the same as a page written with the printed file.

The file is YAML 1.2, read with the core schema. `on`, `yes`, and `no` are text, not booleans. A key that appears twice is an error.

```yaml
version: 1
tables:
  packages:
    columns:
      name: {level: required, width: 200}
      packageVersion: {level: required, width: 210, align: left}
      downloadLocation: {level: recommended, width: 260, help: "Where to fetch it"}
      cpe: {width: 240}
```

[examples/licence-review.yaml](../examples/licence-review.yaml) is a file for one job, a licence review, and [examples/rich-sample.licence-review.en.html](../examples/rich-sample.licence-review.en.html) is the page that it gives. The comments at the top of the file say why each table has the columns that it has.

### Structure

| Key | Meaning |
| --- | --- |
| `version` | Required. The only value is `1`. |
| `tables` | Required. One entry for each table that the file changes. |
| `tables.<table>.pinned` | `true` or `false`. Whether the first column stays in view while the table scrolls sideways. Without it the table is pinned. |
| `tables.<table>.columns` | Required, with at least one column. A map from a column name to its settings. |

The tables are `packages`, `files`, `licenses`, `relationships`, and `other`. The Document tab has no columns.

The order of the map is the order of the columns. A column that the map does not list is not in that table, and the Columns picker does not offer it. The first column cannot be hidden in the picker.

A table that the file names is replaced as a whole. A table that the file does not name keeps the default. The file never merges with the default inside a table.

### Settings of a column

Write `{}` for a column with no setting.

| Setting | Value | Meaning |
| --- | --- | --- |
| `level` | `required`, `recommended`, or `optional` | Tints the heading of the column. Without `level`, the column has the normal level: the heading has no tint. `normal` is not a value, so a file never writes it. |
| `width` | A number greater than 0 | Width of the column in pixels. Without `width`, the width is 170. |
| `align` | `left`, `center`, or `right` | Alignment of the cells. Without `align`, a number column is right-aligned and every other column is left-aligned. |
| `help` | Text | A line below the hint that the heading shows on hover. |
| `minWidth` | A number greater than 0 | The least width of the column in pixels. Dragging the edge of the heading stops here. |
| `maxWidth` | A number greater than 0 | The greatest width of the column in pixels. Dragging the edge of the heading stops here. |
| `monospace` | `true` or `false` | Draws the cells of the column in a monospace font. Without it the font is the one of the page. |
| `wrap` | `true` or `false` | Wraps the text of the cells of the column, and the row grows to hold it. Without it a long text ends with an ellipsis. |

`minWidth` and `maxWidth` also bound the width that the page gives a column without `width`, 170, and the width of the first column on a narrow screen. A width outside them is an error, and the page never changes a number that the file holds.

`pinned` is a setting of the table and not of a column. Only the first column can be pinned. A table that the file names and that has no `pinned` is pinned, because a table that the file names is replaced as a whole. With `pinned: false` no data column is fixed, and the row menu column still is.

```yaml
version: 1
tables:
  packages:
    pinned: false
    columns:
      name: {level: required, width: 200, minWidth: 120}
      copyrightText: {level: required, width: 320, minWidth: 200, maxWidth: 480, wrap: true}
      spdxId: {monospace: true}
```

The levels say how much a missing value matters in an SBOM:

- `required`: a missing value is a defect of the SBOM.
- `recommended`: a missing value leaves room to improve the SBOM.
- `optional`: the value is supplementary.
- normal: no level is assigned, and the heading has no color.

The hint of a column is the name of the column and its level, as `Version · Required`. `help` does not replace the hint. The text follows on its own line, as written, in both languages of the page.

### Column names

A column name is the local name of the SPDX property that the column shows, without the profile prefix, such as `packageVersion` for `software_packageVersion`. A column that shows no property has a name of its own. The internal identifiers of the page, such as `version`, `id`, `class`, and `purl`, are not names. In `relationships`, `type` is the column that shows the `type` property of the relationship, which is its class, such as `Relationship`. It is not `relationshipType`.

| Table | Names, in the default order |
| --- | --- |
| `packages` | `name`, `spdxId`, `type`, `packageVersion`, `suppliedBy`, `originatedBy`, `downloadLocation`, `verifiedUsing`, `homePage`, `hasConcludedLicense`, `hasDeclaredLicense`, `copyrightText`, `packageUrl`, `cpe`, `notice`, `primaryPurpose`, `files`, `dependencyCount`, `dependencies` |
| `files` | `name`, `kind`, `primaryPurpose`, `package`, `snippetFromFile`, `contentType`, `verifiedUsing`, `hasConcludedLicense`, `hasDeclaredLicense`, `copyrightText`, `spdxId` |
| `licenses` | `name`, `kind`, `text`, `usedBy`, `spdxId` |
| `relationships` | `from`, `relationshipType`, `to`, `scope`, `type`, `comment`, `spdxId` |
| `other` | `name`, `type`, `primaryPurpose`, `profile`, `summary`, `spdxId` |

### Errors

The command checks the whole file before it writes anything. It rejects an unknown table, an unknown column name, an unknown setting, a `level` or `align` that is not in the list, a `width`, `minWidth`, or `maxWidth` that is not a number greater than 0, a `minWidth` greater than the `maxWidth`, a `width` below the `minWidth` or above the `maxWidth`, a `pinned`, `monospace`, or `wrap` that is not `true` or `false`, a value of the wrong type, a missing or unsupported `version`, a duplicate key, an empty `columns`, and YAML that does not parse. The command ignores nothing, so a typo is never skipped. The command prints one line that names the place in the file, writes no page, and exits with code 2.

```text
Config tables.packages.columns.nmae: unknown column. Known columns: name, spdxId, type, ...
```

```text
Config tables.packages.columns.name.width: must not be less than minWidth (100)
```

A column cannot be hidden by a setting. `hidable` is an unknown setting, and so is a pin on a column.

The page carries the file as written after the check. **Save HTML** and **Save as** write the same columns into the saved page.

### Hide a column in the page

A right click on the heading of a column opens a menu with **Filter…** and **Hide column**. The column then shrinks to a strip of 6 pixels in its place. Click the strip, or press Enter on it, to show the column again. The first column cannot be hidden: its **Hide column** is disabled.

The strips are a view of the page. They are not saved in the JSON-LD or in the HTML that **Save HTML** writes, a reload shows every column, and the Columns picker keeps its own choice. **Show all** in the picker also opens every strip. A right click anywhere else on the page opens the menu of the browser. A touch screen has no way to hide a column.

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

A page written with `--view table` has the six tables and the details panel. It has no Graph page and no control that opens one. The page leaves out the switch between Table and Graph, the layout choice, and the menu entries of the graph. A package name is text, not a link to the graph of the package.

A page written with `--view graph` opens on the graph and has the details panel. It has no Table page, no sheets in the menu, and no **Show in table**.

`--view` and `--edit` combine. With `--edit on`, Edit mode works in the view that the page has. A `--view table` page has no palette and no Relate controls, because they are part of the Graph page. Create Element and Create Relationship stay in the menu.

**Save HTML** and **Save as** write a page with the same view.

The option removes the other view from the page. It does not remove data. The page still carries the whole document and the code of both views.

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
| 2 | The input is wrong: it cannot be read, it is not JSON, or `@graph` is not an array of objects. The file of `--config` is wrong: it cannot be read or it is not valid. Nothing is written. |
| 3 | Writing or serving failed. |
