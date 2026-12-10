# Table page design for round 070

The table page of round 070 is a set of tabs that show one SPDX 3 document the way a person reads a software bill of materials: one row for each package, with the facts attached to the package rolled up into the row. The page that the generated HTML opens on is this table page, on its Packages tab. This document fixes the tabs, the columns, the derivation behind them, the detail surfaces, the package scope, and the jump from a package to its graph. It supersedes the flat table of round 060 and the rule that the page opens on the graph.

## What the owner asked for

The owner gave the direction on 2026-12-09 and confirmed the reading of it. The table has to show packages with the information attached to them, such as the name, the license, the package URL, the CPE, and the notice text, in the style of the flat package listing of the SPDX 2.3 Lite profile. The details of an element appear when a row or a cell is chosen. From the table, a package leads to the graph of that package. As a result, the table is the default screen.

The reference for the tabs is the spreadsheet that spdx/tools-java writes for SPDX 2.3. That format has a central Package Info sheet, and the other sheets refer to a package by its identifier. For example, the Per File Info sheet carries the owning package as a column and does not nest the files under the package. The table page follows the same shape with SPDX 3 classes.

## Tabs

The page has six tabs. Each tab button shows a count, which is the number of rows of the tab, or the number of objects for the Document tab.

| Tab | Rows | Reference sheet |
|---|---|---|
| Packages | each `software_Package` and each class derived from it, except `dataset_DatasetPackage` | Package Info, External Refs |
| Files | each `software_File` and each `software_Snippet` | Per File Info, Snippets |
| Licenses | each element of the Simple Licensing and Expanded Licensing profiles | Extracted License Info |
| Relationships | one row for each pair of a `from` and a `to` of each relationship element | Relationships |
| Document | the first `SpdxDocument`, shown as a panel of keys and values | Document Info |
| Other | every object that no other tab holds | Annotations and the rest |

Every object of `@graph` belongs to exactly one tab. The rule matters because a person who cannot find an object in one tab must be able to trust that another tab holds it. For example, `ai_AIPackage` derives from `software_Package` and is a Packages row, while `dataset_DatasetPackage` is an Other row, as the owner decided. A `CreationInfo` object and a second `SpdxDocument` are Other rows, because the Document panel shows only the first document and the creation information that it names.

The classes are tested through the schema's class hierarchy and not through a list of names. A class that a later schema derives from `software_File` therefore lands in Files with no change here.

## Columns

The columns of a tab are fixed. A cell is one of five kinds, and the kind decides how the cell is drawn and what a click does.

| Kind | Drawn as | A click |
|---|---|---|
| text | text on one line, cut with an ellipsis | selects the row |
| number | a right-aligned number | selects the row |
| chips | one chip for each referenced element, by name | selects the referenced element |
| overflow | the first value and the count of the others | opens the cell popup with every value |
| jump | the name of a package, a file, or a license as a link | opens the graph of that element |

### Packages

The Packages columns are name, purpose, version, supplier, originator, declared license, concluded license, package URL, CPE, notice, download location, hashes, files, dependency count, dependencies, and identifier. The purpose is `software_primaryPurpose`, and it comes right after the name because it is a first way to narrow the packages.

- The supplier is `suppliedBy` and the originator is `originatedBy`, each as chips that name the agent.
- A license column lists the targets of the `hasDeclaredLicense` or `hasConcludedLicense` relationships that leave the package. A license element is named by its expression when it has one, and by its name otherwise.
- The package URL is `software_packageUrl` together with each `externalIdentifier` of type `packageUrl`. The CPE is each `externalIdentifier` of type `cpe22` or `cpe23`.
- The notice is the distinct `software_copyrightText` and `software_attributionText` values of the package and of its own contents, in document order. The values `NONE` and `NOASSERTION` are left out, because they state that there is no text.
- The hashes are the `verifiedUsing` entries, each as the algorithm and the value. In the cell a value is cut to its first 12 characters.
- The file count is the number of files and snippets among the package's own contents.
- The dependencies are the targets of the `dependsOn` relationships that leave the package, as chips. The count column gives their number so that the tab can be sorted by it.

The notice and the hashes are overflow cells. The cell shows the first value, and the popup shows all of them in full.

### Files

The Files columns are name, kind, purpose, package, from file, content type, hashes, concluded license, declared license, copyright, and identifier. The kind is `file`, `directory`, or `snippet`. The package column holds the owners of the row as chips, or the word Unowned (未所属 in Japanese) when the row has none. For a snippet, the from-file column names `software_snippetFromFile`.

### Licenses

The Licenses columns are name, kind, text, used by, and identifier. The name is the license expression when the element has one. The kind is the class. The text column says whether the element carries `simplelicensing_licenseText` or `expandedlicensing_additionText`. Used by is the number of distinct elements that point at the license, through a relationship or through a property such as `dataLicense`.

### Relationships

The Relationships columns are from, relationship type, to, scope, class, comment, and identifier. A relationship with three targets gives three rows that share one element, and a relationship with no target gives one row with an empty end. Selecting any of them selects that element, and all three rows are marked as selected. An end that names no object of the document, such as `NoAssertionLicense`, is shown as text. The scope is filled for a `LifecycleScopedRelationship`. The class column tells a plain `Relationship` from a vulnerability assessment relationship.

### Other

The Other columns are name, type, purpose, profile, summary, and identifier. The purpose is filled for an element that carries `software_primaryPurpose`, such as a dataset package, and is empty for the others. The rows start sorted by profile and then by type, so that the elements of one profile stand together, in the order of the palette and the legend.

### Document

The Document tab is a panel and not a grid, because it describes one object. It has three sections. The first gives the document: its name, identifier, data license, root elements, profile conformance, namespaces, and the number of imports. The second gives the creation information that the document names: the time, the creators, the tools, the specification version, and the comment. The third counts the objects of `@graph` by profile. A reference to an element is a chip, as in the grids.

## Derivation

The facts that the tabs share are derived once for each document and kept in a `WeakMap` under the document's root object, as `documentIndex` already is. An edit replaces the root object, so the next read derives the facts again, and a render that follows no edit reads the kept result. The derivation walks the objects once and the relationships once.

The derivation yields these maps:

- the tab of each object
- the own contents of each package
- the owners of each file and snippet
- the direct dependencies of each package
- the declared and the concluded licenses of each element
- the number of users of each license

The own contents of a package are the elements reached from it along `contains` relationships, where the walk passes through files and other elements and stops at a package. That is, a firmware package that contains a library package has the library as one of its contents, and the files of the library belong to the library alone. Without the stop, the outermost package would own every file of the document, and the owner column would say nothing.

The owners of a file are the packages that have it among their own contents. A snippet with no owner of its own takes the owners of its file, and it then counts among the own contents of those packages. As a result, the file count of a package equals the number of rows that the scoped Files tab shows. A file that no package owns but that an SBOM or another element collection contains is shown with that collection as its owner, which mirrors the document-level containment of the reference format.

The rows of a tab are built from these maps when the tab is shown, and only for the tab that is shown. The rows are kept until the document, the scope, the search text, the type filter, or the sort changes, so that the grid can tell an unchanged table by the identity of the row array.

## Search, filter, and sort

The search field of the header narrows the rows of every tab, as it narrows the graph. A row stays when its element matches the search text in any property, or when the text of one of its cells does. The second condition matters for derived cells: a search for a license name finds the packages that declare it, although the package objects do not contain that name.

The type filter keeps the rows whose element has the chosen type. The count on a tab button does not follow the search or the type filter. In contrast, the line above the grid states how many of the tab's rows are shown.

A click on a column heading sorts by that column and a second click reverses the order, as before. Each tab keeps its own sort. A number column sorts by value and every other column by its text, with empty cells last.

## Details

The inspector is the primary surface for details. On the table page it is a panel along the bottom of the screen, under the grid, and it shows the same inspector and the same validation list as the side panel of the graph page. On a wide screen the two stand side by side in that panel. Editing stays in the inspector: the grid has no cell editor.

Selecting a row shows its element in the inspector. Moving the keyboard focus to a row selects it as well, so the arrow and Tab keys are enough to read through a tab. A click on a chip selects the element that the chip names, which is how a person reaches the supplier or the license of a package without leaving the Packages tab.

The selection is the one selection that the graph page uses. "Show in table" on the graph page therefore opens the tab that holds the selected element and scrolls its row into view, and "Show in graph" opens the graph with the element selected.

The cell popup is the second surface, and it is used only for the full content of one overflow cell. It is a small dialog over the grid with the column title, the row name, and every value in full, and it closes with its button or with Escape.

## Package scope

The package scope is one chosen package that narrows what both pages show. It is one piece of state, so the table and the graph cannot disagree about it. A chip above the grid and in the graph toolbar names the package, and the button on the chip clears the scope.

While a scope is set, the tabs change as follows:

- Files shows the files and snippets among the package's own contents.
- Relationships shows the rows with an end that is the package or one of its own contents.
- The counts of those two tabs are the scoped counts.
- Packages, Licenses, Document, and Other are unchanged, and the Packages row of the scoped package is marked.

A file, a snippet, or a license can be the scope as well, set by a click on the first cell of its row. Such a scope narrows the graph alone: every tab stays whole, the row of the element is marked, and the chip reads Scope in the place of Package.

Setting and clearing the scope are view changes, so Undo and Redo cover them, like a search or a type filter.

A scope must not hide the selection that a person asked to see. "Show in table" clears the scope when the scoped tab does not hold the selected element, and "Show in graph" clears it when the scoped graph does not draw that element.

## Graph of a package

The graph of a package is the graph page drawn with that package as the scope. It is reached from the table in the following ways, and none of them needs a right click:

- a click on the package name
- the "…" button at the start of the row, which opens the row menu
- a right click on the row, which opens the same menu
- a long press on the row on a touch screen, which opens the same menu
- the context menu key on a focused row

The row menu offers the graph of the package, the scope for the tables alone, and the details. The first sets the scope, selects the package, and opens the graph page.

The scoped graph draws the following elements and the edges between them:

- the package
- its own contents
- every package reached from it along `dependsOn` relationships, at any distance
- every element on the other side of a relationship that has the package as an end, in either direction

The last group brings in the licenses of the package and the packages that depend on it, so that the neighborhood is not cut at the package itself.

The scoped graph reuses the depth machinery of the overview and adds no new control. The package takes the place of the SpdxDocument as the root at depth 0. The depth control, the fading depth, the reduced start, the expansion of a collapsed node, and the search then work inside the scope as they do on the whole document. For example, a package with 300 files opens with its files at depth 1, and the depth control folds the dependencies of its dependencies away. Drill-down still replaces the scene with one element and its neighbors, and it returns to the scoped graph.

The pure graph view keeps, in addition, each relationship element whose `from` and at least one `to` are in the scope, because that view draws a relationship as a node.

## Start page and drawing

The page opens on the table page. The graph is drawn only while the graph page is shown. Before round 070 the graph was attached at startup, when its container was visible, and later renders updated it while the table covered it. With the table first, the same rule would lay the whole graph out behind a hidden container before the first frame of the table. The first visit to the graph page therefore attaches the renderer, and each later visit updates it.

The function that mounts the page takes the start page as an option, with the table as the default. The Node tests of the graph pass the graph page.

## Modules

The work is split so that the derivation has no DOM in it and the grid has no SPDX in it.

| Module | Holds |
|---|---|
| `src/model/tables.ts` | the derivation, the tab of each object, the rows and the cells of each tab, the Document panel, the search and the sort of rows |
| `src/model/scope.ts` | the members of a package scope and the reduction of graph elements to a scope |
| `src/app/cells.ts` | the drawing of one cell |
| `src/app/table.ts` | the Tabulator grid for one tab |
| `src/app/table-page.ts` | the tab bar, the scope chip, the grid or the plain table, the Document panel, the row menu, and the cell popup |
| `src/app/mount.ts` | the state, the scope, and the wiring between the pages |

In a browser the grid is Tabulator, which draws only the rows in view, and one grid exists at a time: changing the tab replaces it. Where the DOM has no layout, as in the Node tests, the page draws a plain HTML table from the same rows with the same cell drawing. Both paths therefore share everything except the scrolling. The plain table follows every render, because a DOM without layout cannot tell a hidden page from a shown one.

A row has one height, and a cell holds one line. A fixed row height keeps the virtual scrolling exact, and it is the reason long text goes to the popup and not into a taller row. Each column has a set width and the grid scrolls sideways, with the first column kept in place. A phone therefore shows the name beside whichever columns are scrolled into view.

## Tests

The Node tests cover the derivation on the fixtures and on small documents written for one rule each: the tab of each object, the own contents with nested packages, the owners of a file and of a snippet, the notice and license rollups, the scoped rows, the members of a scope, and the root of a scoped graph. The view tests cover the start page, the tabs and their counts, the selection in both directions, the chip, the popup, the row menu, the scope chip, and the graph jump.

The browser smoke opens the rich sample at the desktop and the phone widths. It checks that the page lands on Packages, that each tab shows rows, that selecting a package fills the bottom inspector, and that the graph jump lands on a scoped graph with a canvas.

## Not in this round

Editing a cell in the grid, exporting a tab as CSV or XLSX, and the follow-ups to the Neo4j survey are outside round 070. The dependency columns count only `dependsOn`, which the owner named. The other dependency-like types, such as `hasStaticLink`, appear in the Relationships tab and in the graph.

## Addendum: the fix round after the first review

The owner reviewed round 070 and asked for five changes. This section records what each one changed.

### No text on an edge

The graph draws no relationship type on an edge, in the human view and in the pure graph view. The renderer has edge labels switched off and an edge carries no label attribute. The color of an edge still names its type, the legend lists the colors, and selecting an edge shows the relationship in the inspector.

### Purpose

The purpose column holds `software_primaryPurpose`. It comes right after the name on the Packages tab and after the kind on the Files tab, and the Other tab has it too, for an element such as a dataset package.

### Column filters

Every column heading has a funnel button. The button, or a right click on the heading, opens the filter of that column. A touch screen has no right click, so the button is always there.

The filter of a column has two parts, and a row must pass both. The first is a text that the cell must contain, compared without case. The second is the list of the distinct values of the column, each with the number of rows under it and a box. A box at the top checks or unchecks them all. A cell of chips counts under each chip, and an empty cell counts under the value shown as (blank). The columns whose values are long or nearly unique offer the text only: package URL, CPE, download location, identifier, copyright, comment, summary, notice, and hashes. A list longer than 300 values shows the first 300, and the text narrows it.

The values listed for a column are those of the rows that the search and the filters of the other columns leave, as in a spreadsheet. The filters of several columns combine with AND. Apply sets the filter and closes it, and Escape or a press outside closes it and changes nothing. In both cases the focus goes back to the funnel button.

A column with a filter shows its funnel filled and its title in the accent color. While any filter is set, the status line shows a control that clears all filters of the tab, and the count says how many rows are shown of how many. Each tab keeps its own filters, as it keeps its own sort. Showing an element in the table clears the filters of its tab when they would hide its row.

The search runs first, then the column filters, and the sort keeps its order. `src/model/tables.ts` holds the filter model: `filterRows`, `columnFacets`, `filterValues`, and `withFilter`. The grid of `src/app/table.ts` draws the funnel and reports the gesture, and `src/app/table-page.ts` builds the popup. The popup is plain DOM built by the page, so it needs nothing that the content security policy forbids.

### Inspector layout

The owner reported text and boxes that overlap in the bottom inspector. Two causes were found by measuring the boxes in a browser at 1280 by 800 and at 390 by 844, on both pages, with a package of the rich sample selected.

A property name is one unbroken word, such as `software_downloadLocation`. The row of a property is a grid whose first column is at most 9rem wide, and the name did not break, so it ran over the field beside it. The name now breaks inside its column, and at a width of 720px or less the name takes a line of its own above the field.

The form that adds a property had no layout of its own. Its checkbox took the full width that the rule for text fields gives, so the words beside the checkbox wrapped under it and ran over the Add button. The form is now a grid with one control on each line, and the checkbox keeps its own size.

The browser smoke measures the same thing on every run: with the inspector open on the table page and on the graph page, in View and in Edit, no two of its texts and boxes may overlap, none may run outside the panel, and no text may be wider than its own box. It takes a screenshot of the properties and of the end of the panel at both widths.

### Icon toolbar

The actions of the header and of the graph toolbar are drawn as icons: the menu, the table and graph pages, View and Edit, Undo and Redo, the two save actions, the human and pure graph views, and the three zoom actions. Undo and Redo are the usual curved arrows. The name of each action is its tooltip and its accessible name, and it follows the interface language.

A button shows text beside its icon only where the icon alone would not say enough. The two save buttons share one icon, so they show JSON-LD and HTML. The two graph views have no icon that everyone knows, so they keep their names. Every other button shows the icon alone, and its name stays inside it, hidden from sight, for a screen reader.

`src/app/icons.ts` holds the path of each icon. The icons are line drawings in a 24 by 24 box that take the color of the text, like the layer icons of the depth control, and none is an emoji. A disabled button, such as Undo with nothing to undo, is drawn muted and at about half opacity. The funnel of a column heading comes from the same module.
