# Column configuration rules

[config-reference.yaml](config-reference.yaml) is the reference. It lists every table, every setting, and every known column, each with a comment, and `spdx3tohtml --print-default-config` prints it. This page holds what comments cannot: how a file combines with the default, how a property becomes a column, and what the errors say.

## Combine a file with the default

- A table that the file names is replaced as a whole, `pinned` included. A table that the file names without `pinned` is pinned.
- A table that the file leaves out keeps the default.
- The order of the columns is the order on the page. A column that the file does not list is not shown.
- The file never merges with the default inside a table.

This file changes only the packages table. Vulnerabilities, files, licenses, relationships, and other keep the default.

```yaml
version: 1
tables:
  packages:
    columns:
      name: {level: required}
      packageVersion: {}
```

## Show any SPDX property as a column

A column name that is not a known column of the table can be any SPDX 3.0.1 property that an element of that table can carry. The bundled SPDX schema is the only source of the names, so a name that the schema does not have is an error.

Write the name without the profile prefix. The column for `software_attributionText` is `attributionText`. The heading shows the full SPDX name. The prefixed name is accepted only when two properties of one table share a bare name, and then the bare name is an error. SPDX 3.0.1 has no such pair, so the bare name always works today.

A column has one spelling. The prefixed name of a property that has a bare name is an error, and so is the property of a known column under its prefixed name.

```yaml
version: 1
tables:
  packages:
    columns:
      name: {level: required, width: 200}
      builtTime: {width: 180}
      attributionText: {width: 260, wrap: true}
```

Every setting of a column works on a property column. `level` is never taken from the schema: without it the heading has no tint.

| The value in the document | The cell |
| --- | --- |
| A text, a URI, a date and time, or a value from a list | The text. |
| `true` or `false` | The word `true` or `false`. |
| A number | The number, right-aligned and sorted as a number. The cell is blank when the property is absent. |
| A reference | A chip with the label of the element that it names, or the identifier when the element is not in the document. |
| A list of values | The first value and a count such as `+1`. A click opens the whole list. |
| An object | One line with its type and its first four fields that hold plain values or lists of them, such as `PositiveIntegerRange (beginIntegerRange: 1, endIntegerRange: 9)`. A list of objects is a list of such lines. A copy of the cell holds every field in full. |
| Nothing | A blank cell. |
| A value of another shape than the schema says | The value as it is, as text or as a list. The page does not stop. |

Sorting, filtering, and searching work on the text of the cell, as for every column.

A property column edits as a known column of the same value does. A double click edits a single text, number, or true/false value in place, and adds the property to an element that lacks it. A list, an object, and a text of several lines open the inspector. A page written with `--edit off` edits nothing. A column that only shows a property never changes the exported document.

## Errors

The command checks the whole file before it writes anything, prints one line, writes no page, and exits with code 2. The page checks the same way.

An unknown key:

```yaml error
version: 1
tables:
  packages:
    columns:
      name: {colour: red}
```

```text
Config tables.packages.columns.name.colour: unknown setting. Known settings: level, width, minWidth, maxWidth, align, help, monospace, wrap
```

A name that is not an SPDX property. The message offers the nearest names, at most three. SPDX 3.0.1 names the time a package was built `builtTime`:

```yaml error
version: 1
tables:
  packages:
    columns:
      name: {}
      builtDate: {}
```

```text
Config tables.packages.columns.builtDate: unknown column. Did you mean builtTime? Known columns: name, vex, spdxId, type, packageVersion, suppliedBy, originatedBy, downloadLocation, verifiedUsing, homePage, hasConcludedLicense, hasDeclaredLicense, copyrightText, packageUrl, cpe, notice, primaryPurpose, files, dependencyCount, dependencies, vulnerabilities. Any SPDX 3.0.1 property of the elements in this table is also accepted
```

A property that no element of the table can carry. The message names the tables that can:

```yaml error
version: 1
tables:
  packages:
    columns:
      name: {}
      isOsiApproved: {}
```

```text
Config tables.packages.columns.isOsiApproved: unknown column. isOsiApproved is an SPDX property, but no element of the packages table can carry it. Write it under tables.licenses.columns instead. Known columns: name, vex, spdxId, type, packageVersion, suppliedBy, originatedBy, downloadLocation, verifiedUsing, homePage, hasConcludedLicense, hasDeclaredLicense, copyrightText, packageUrl, cpe, notice, primaryPurpose, files, dependencyCount, dependencies, vulnerabilities. Any SPDX 3.0.1 property of the elements in this table is also accepted
```

A prefixed name where the bare name works:

```yaml error
version: 1
tables:
  packages:
    columns:
      name: {}
      software_attributionText: {}
```

```text
Config tables.packages.columns.software_attributionText: write the bare name attributionText. The profile prefix is only accepted when two properties of this table share one bare name
```

A bare name that two properties of the table share names no column. The message lists the prefixed names, and one of them is the column:

```text
Config tables.packages.columns.foo: ambiguous column. Several properties of this table are called foo. Write one of core_foo, software_foo
```

A contradiction between widths. The page never changes a number of the file:

```yaml error
version: 1
tables:
  packages:
    columns:
      name: {minWidth: 300, maxWidth: 200}
```

```text
Config tables.packages.columns.name.minWidth: must not be greater than maxWidth (200)
```

## Hide a column in the page

Hiding is a feature of the page. The file has no setting for it, and `hidable` is an unknown setting. A right click on a heading opens a menu with Filter, Hide column, and Select column. Hide column leaves the column as a thin strip, and a click on the strip, or Enter on the strip, shows the column again. The first column cannot be hidden. Its Hide column is disabled. Show all in the Columns picker opens every strip. The page does not keep the state, a reload shows every column, and the exported document never holds it. A touch screen has no way to hide a column.

## A file for one job

[examples/licence-review.yaml](../examples/licence-review.yaml) is a configuration for a licence review. It shows a property column, and its comments say why each table has its columns.
