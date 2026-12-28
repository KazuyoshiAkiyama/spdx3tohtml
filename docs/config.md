# Column configuration rules

[config-reference.yaml](config-reference.yaml) is the reference. It lists every table, every setting, and every built-in column, each with a comment, and `spdx3tohtml --print-default-config` prints it. A built-in column is one that the reference lists. This page gives what comments cannot: how a file combines with the default, how a property becomes a column, and what the errors say.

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

A column name that is not a built-in column of the table can be any SPDX 3.0.1 property that an element of that table can have. The bundled SPDX schema is the only source of the names, so a name that the schema does not have is an error.

A column for a property that the reference does not list is a property column. Write the name of the property without the profile prefix. The column for `software_attributionText` is `attributionText`. The heading shows the full SPDX name. The prefixed name is accepted only when two properties of one table have the same name without the prefix, and then the name without the prefix is an error. SPDX 3.0.1 has no such pair, so the name without the prefix always works.

A column has one spelling. The prefixed name of a property is an error, and so is the name of the property that a built-in column shows, when the column has another name.

```yaml
version: 1
tables:
  packages:
    columns:
      name: {level: required, width: 200}
      builtTime: {width: 180}
      attributionText: {width: 260, wrap: true}
```

Every setting of a column works on a property column. `level` is never taken from the schema. Without it the heading has no tint.

| The value in the document | The cell |
| --- | --- |
| A text, a URI, a date and time, or a value from a list | The text. |
| `true` or `false` | The word `true` or `false`. |
| A number | The number, right-aligned and sorted as a number. The cell is blank when the property is absent. |
| A reference | A chip, which is a small label with the name of the element that the property refers to. A click on it selects the element. The chip shows the identifier when the element is not in the document. |
| A list of values | The first value and a count such as `+1`. A click opens the whole list. |
| An object | One line with its type and its first four properties that have plain values or lists of them, such as `PositiveIntegerRange (beginIntegerRange: 1, endIntegerRange: 9)`. A list of objects is a list of such lines. A copy of the cell contains every property in full. |
| Nothing | A blank cell. |
| A value of another shape than the schema says | The value as it is, as text or as a list. The page does not stop. |

Sorting, filtering, and searching work on the text of the cell, as for every column.

A property column edits as a built-in column of the same value does. A double click edits a single text, number, or true/false value in place, and adds the property to an element that lacks it. A list, an object, and a text of several lines open the details panel. A page written with `--edit off` edits nothing. A column that only shows a property never changes the exported document.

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
Config tables.packages.columns.builtDate: unknown column. Did you mean builtTime? Built-in columns: name, vex, spdxId, type, packageVersion, suppliedBy, originatedBy, downloadLocation, verifiedUsing, homePage, hasConcludedLicense, hasDeclaredLicense, copyrightText, packageUrl, cpe, notice, comment, primaryPurpose, files, dependencyCount, dependencies, vulnerabilities. Any SPDX 3.0.1 property of the elements in this table is also accepted
```

A property that no element of the table can have. The message names the tables that can:

```yaml error
version: 1
tables:
  packages:
    columns:
      name: {}
      isOsiApproved: {}
```

```text
Config tables.packages.columns.isOsiApproved: unknown column. isOsiApproved is an SPDX property, but no element of the packages table can have it. Write it under tables.licenses.columns instead. Built-in columns: name, vex, spdxId, type, packageVersion, suppliedBy, originatedBy, downloadLocation, verifiedUsing, homePage, hasConcludedLicense, hasDeclaredLicense, copyrightText, packageUrl, cpe, notice, comment, primaryPurpose, files, dependencyCount, dependencies, vulnerabilities. Any SPDX 3.0.1 property of the elements in this table is also accepted
```

A name with the profile prefix, where the name without it works:

```yaml error
version: 1
tables:
  packages:
    columns:
      name: {}
      software_attributionText: {}
```

```text
Config tables.packages.columns.software_attributionText: write attributionText, without the profile prefix. The prefix is only accepted when two properties of this table have the same name without it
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

Hiding is a feature of the page. The file has no setting for it, and `hidable` is an unknown setting.

A right click on a heading opens a menu that sorts, filters, copies, selects, and hides the column, and opens the Columns picker. In Edit mode it also has Add row and Clear values. Hide column leaves the column as a thin button, the column strip, and a click on the strip, or Enter on the strip, shows the column again. The first column cannot be hidden. Its Hide column is disabled. Show all in the Columns picker opens every strip.

The page does not keep the state, a reload shows every column, and the exported document never contains it. A touch screen has no way to hide a column.

## A file for one job

[examples/licence-review.yaml](../examples/licence-review.yaml) is a configuration for a license review. It shows a property column, and its comments say why each table has its columns.
