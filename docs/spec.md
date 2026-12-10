# spdx3tohtml specification

spdx3tohtml is a tool that puts a viewer, an editor, and one SPDX 3 JSON-LD document into a single HTML file. Opening that file in a browser shows and edits the SBOM with no server and no further fetch. The command name is `spdx3tohtml`. The implementation language is TypeScript.

## Why the initial release is shaped this way

SPDX 3 represents packages, files, licenses, vulnerabilities, builds, and suppliers as a graph. Moving that graph into a spreadsheet splits Relationship and Element references across several tables. Writing the edited tables back to JSON-LD drops data. An editor that keeps the SPDX 3 JSON-LD document as the source has to read and write the same graph from both a graph view and a table.

## What the initial release does

The initial release meets acceptance criteria 1 through 10 in `docs/plan.md`. It accepts SPDX 3 JSON-LD whose `@graph` is an array. The official example puts `https://spdx.org/rdf/3.0.1/spdx-context.jsonld` in `@context`. Each object has `type`.

An Element object also has `spdxId`. An object that is not an Element, such as CreationInfo, may have `@id`. The initial release reads both forms.

A person can do the following in the initial release.

- Keep every object from the SPDX 3 JSON-LD document.
- Read the document as tables, a graph, and a detail inspector.
- Limit the view by name, identifier, type, any other string property, and `type`.
- Change, add, and delete a property.
- Create an Element.
- Add a Relationship, and delete an object.
- Save the edit as SPDX 3 JSON-LD.
- Validate the document with the bundled SPDX 3.0.1 JSON Schema.
- Open the single HTML file with no network connection.
- Switch the interface between English and Japanese without changing the SPDX document.

Deleting one Element is part of the initial release. An Element that cannot be deleted would stay in the document after a mistaken add. Deleting an element also removes the references that would dangle. A Relationship whose `from` is the element is removed. A Relationship that lists the element in `to` loses that entry, and it is removed when no entry is left. The rule repeats for each Relationship that is removed, so a Relationship or an Annotation that hangs on a removed Relationship is handled the same way, down any chain. A property of another object that names the element is left as it is. When the delete removes or changes a Relationship, the page first asks for confirmation with the counts, for example "Delete base-files. This also removes 12 relationships and changes 1." When it touches no Relationship, it runs at once. A status line then says what was removed and how many properties still name the element. The delete is one step of the history, so one Undo brings back the element and its relationships. Deleting a Relationship removes only that object. While two objects carry the same identifier, deleting one of them leaves every reference in place.

## What the initial release leaves out

Phase 3 and Phase 4 of the plan are outside this specification, except JSON Schema validation. That validation is pulled into the initial release because acceptance criterion 9 requires it. The items that stay out are the 2.5-dimensional view, compound filters, N-hop search, SHACL, the full set of reference checks, and a diff of two documents.

Column reordering, CSV export, copy and paste, and a form made only for External Identifier stay out. AI integration, license analysis, vulnerability analysis, and CI integration stay out as well.

JSON-LD that is a single object with no `@graph` is not read. The command rejects that shape as bad input. SPDX 2.x tag-value and SPDX 2.x JSON are not read.

## Design

### Product

The distributed pieces are the `spdx3tohtml` command, which runs on Node.js, and the one HTML file that the command writes. That file contains the page structure, the page style, the application, and the SPDX 3 JSON-LD document that was read.

The application code and the SBOM data sit in separate `script` elements of the same file. The selection state and the validation result are not written back into the SPDX data. The interface language is page state of the same kind: changing it does not change the SPDX document.

The runtime is Node.js 22. `package.json` sets `engines.node` to `>=22`. The development tests depend on Node.js 24 running TypeScript directly. The page runs as a file opened in a browser. The build output is ES2022.

### Command line

The command line has this form.

```text
spdx3tohtml [input file] [options]
```

Omitting the input file reads standard input. When standard input is a terminal and no input file is given, the command writes usage to standard error and exits 1. Passing more than one input file also exits 1. An output path that resolves to the input file exits 1 too, and the input is left as it was. A UTF-8 byte order mark at the start of the input is skipped.

The options are as follows.

- `-o`, `--output <path>`. This is the output path. `-` writes the HTML to standard output. When the option is omitted, a `.json` or `.jsonld` suffix on the input file name is replaced with `.html`, and that name is written in the current directory. Standard input writes `spdx3tohtml.html`.
- `-t`, `--title <text>`. This is the HTML title. The default is `spdx3tohtml`.
- `--lang <ja|en>`. This is the language shown when the page opens. The default is `en`. The value selects a catalog of interface strings. It does not change the SPDX document that is embedded.
- `--serve`. This serves the written HTML on `127.0.0.1` only. The process stays up to keep serving. The command writes the URL to standard output as one line.
- `-p`, `--port <number>`. This is the port for `--serve`. The default is 4173. `0` lets the operating system pick a free port.
- `-h`, `--help`. This writes usage to standard output and exits 0.
- `-v`, `--version`. This writes the version to standard output and exits 0.

The exit codes are as follows.

- 0 means success.
- 1 means the arguments are wrong. An unknown option is included here. So is a `--lang` value other than `ja` or `en`.
- 2 means the input is wrong. The file cannot be read, the text is not JSON, the root is not an object, `@graph` is not an array, or an element of that array is not an object.
- 3 means writing or serving failed. A failed write and a port that is already in use both land here.

An expected failure writes one line of explanation to standard error. It does not write a stack trace. When the reader of standard output closes the pipe before the HTML is written in full, as in `-o - | head`, the command stops with exit status 0 and writes nothing to standard error. When input validation fails, the command writes no HTML.

`--serve` returns the generated file only for `GET /` and `GET /index.html`. Any other path is 404. The response carries `Content-Security-Policy`. The value matches the `meta` element in the HTML: `default-src 'none'`, `style-src 'unsafe-inline'`, `script-src 'unsafe-inline'`, `connect-src 'none'`, `base-uri 'none'`, and `form-action 'none'`. The server answers 421 unless the `Host` header is `127.0.0.1:<port>` or `localhost:<port>`, so a page that rebinds another host name to the loopback address cannot read the document.

### Embedded application

The page opens on the table page, on its Packages tab. Table and Graph are separate pages, and the graph is drawn when its page is first shown. The header starts with Menu and then shows the title, the Table and Graph control, the search field, the View and Edit control, Undo and Redo, Save JSON-LD, and Save HTML. View is the default. Menu holds only secondary items: the type filter, the layout, the language, the switch for the details panel, and short notes. The details panel holds the detail inspector and the two validation lists. On the Table page it is a panel along the bottom of the screen. On the Graph page it is a side panel, shown in Edit mode and when the person turns it on from Menu or presses Edit in the property card. Otherwise the graph has the whole width. Below 720 pixels of width the panel sits under the page, and the property card is a sheet at the bottom of the graph. The graph, the table, and the panel share one graph model, and an edit is shown in each region.

An attempt to change the document in View mode does not change it. The page shows a notice that is not modal, with a control that switches to Edit. Typing into a field of the inspector, pressing Delete with a selection, and opening a create dialog are such attempts. In View mode the fields of the inspector are read-only. Switching mode keeps the document, the selection, and the history. The unsaved mark stays visible until Save JSON-LD or Save HTML, or until the document is again the one last saved. Edit mode is signalled in four ways: the filled segment of the View and Edit control, the accent strip under the header and the accent frame of the graph, the edit controls and the palette that only Edit mode shows, and the crosshair pointer over the graph.

In Edit mode a palette stands at the left of the graph. It lists every element class of the major profiles that a document may instantiate and that is not a relationship class, grouped by profile: Core, Software, Simple Licensing, Expanded Licensing, AI, Dataset, Build, and Security. The list comes from the schema, through `PALETTE_GROUPS` in `src/model/catalog.ts`, so it is not written by hand. It leaves out the Extension profile, whose classes carry no fixed properties, and the two classes `IndividualElement` and `expandedlicensing_IndividualLicensingInfo`, which SPDX uses only through its named individuals. A filter field above the list narrows it by class name or profile name. An entry is drawn with the shape, color, and name of the legend. Clicking a type, or dragging it onto the graph, creates an element of that type at once. The element is named "New" followed by its type, it is selected, and the name field of the inspector takes the focus with the name selected. The drop position is ignored, because the layout owns every position. The last entry, Other type, opens the element dialog, which accepts a type name as free text. Below 720 pixels of width the palette is a strip above the graph.

In Edit mode the selected element shows a connect handle. A relationship is created by dragging from the handle to a target, or by clicking the handle and then clicking the target, so the task also works by tap. While a connection is pending, the page finds the node nearest the pointer from the positions it computes itself. A target that at least one relationship type may reach gets a green ring. A target that none may reach gets a red ring and the text "Cannot connect". Releasing over a legal target creates the relationship when exactly one type of the plain `Relationship` class is legal. When several are legal, a chooser opens at that point. It lists the legal types with the common ones first and has a filter field. Releasing over an illegal target or over the background creates nothing, and Escape cancels a pending connection or the chooser. The new relationship has one `from`, one `to`, and the chosen type, and a status line names it. The chooser also offers the relationship class when more than one is legal for the pair: `Relationship`, `LifecycleScopedRelationship`, and, from a vulnerability, the assessment classes of the Security profile, each with the types it allows. A relationship of such a class starts with the required properties of the class as placeholders. The connection is made without the chooser only when the plain `Relationship` class has exactly one legal type for the pair.

A relationship type is legal for a pair when the source is of the class the type requires at its `from` end and the target is of the class it requires at its `to` end, following the parent classes of the schema. The JSON Schema does not carry these constraints, so `src/model/relationship-rules.ts` writes them from the wording of the SPDX 3.0.1 `RelationshipType` vocabulary. A type whose description names no class runs from `Element` to `Element`. `affects`, `doesNotAffect`, `fixedIn`, `hasAssessmentFor`, and `underInvestigationFor` run from a `security_Vulnerability`. `coordinatedBy`, `exploitCreatedBy`, `fixedBy`, `foundBy`, `publishedBy`, `reportedBy`, and `republishedBy` run from a `security_Vulnerability` to an `Agent`. `hasAssociatedVulnerability` runs from an `Artifact` to a `security_Vulnerability`. `hasConcludedLicense` and `hasDeclaredLicense` run from a `software_SoftwareArtifact` to a `simplelicensing_AnyLicenseInfo`. `hasAddedFile` and `hasDeletedFile` run to a `software_File`. `hasInput`, `hasOutput`, and `hasHost` run from a `build_Build`. `invokedBy` runs to an `Agent`. `delegatedTo` runs from an `Agent` to a `Relationship`. `serializedInArtifact` runs from an `SpdxDocument` to an `Artifact`. Both ends must have an `spdxId`, so a CreationInfo is never an end. A node cannot connect to itself, and a type that already connects the pair in that direction is not offered again. A type outside the schema counts as an `Element`. The Create Relationship dialog and Relate keep the full enumeration, for a case these rules do not foresee.

In the details panel the inspector starts with the type of the selected object as a badge with its shape and color, and with its relationship counts. It has no control for color, size, or shape, because the type decides those.

Undo and Redo are buttons in the header. They cover an edit, a change of the search text or the type filter, a change of layout or of the Human and Graph choice, a change of depth, an expand, and a drill-down or a return. A change of selection alone, a camera move, a page switch, a mode switch, and a language switch are not recorded. A drag of the depth control is one step. The history keeps 100 steps, lives in memory, and is not written into the saved HTML or the SPDX document. Ctrl+Z undoes and Ctrl+Shift+Z or Ctrl+Y redoes while the focus is not in a text field, where the browser's own undo applies. With a selection and the focus outside a text field, Delete or Backspace deletes the selected object in Edit mode.

The human view is the default canvas. It draws every `@graph` element that is not a Relationship as a node, and it draws a Relationship as an edge. A Relationship whose ends are not both in the document is not drawn as an edge. It remains in the table and in the detail inspector. The exception is an end that is one of the SPDX individuals `NoneElement`, `NoAssertionElement`, `NoneLicense`, and `NoAssertionLicense`: that end is a small node labelled `NONE` or `NOASSERTION`, so the difference stays visible. A Relationship that lists the same end twice is one edge. `rootElement` and the `subject` of an Annotation are dotted property edges. The pure graph view draws every element, including each Relationship and each CreationInfo, and an id with no element is a terminal that the inspector does not edit. The pure view also draws a dotted edge for each property that the schema defines as a reference to another object, such as `suppliedBy`, `createdBy`, `element`, and `subject`. A string in any other property is text, even when it equals an identifier. Switching the Human and Graph controls keeps the document. It keeps the selection when the new view draws that object, and clears it otherwise. A selection that a filter hides keeps its card open, so the person can go on reading it while they type.

The SpdxDocument element is one of those nodes. The hierarchy layout places it at the top left when the document contains one. A `creationInfo` property on the SpdxDocument is drawn as a dashed provenance edge to the CreationInfo element it names. Other elements keep that property in the property card and in drill-down, because the same property is present on nearly every element. CreationInfo uses the core type color `#4d5560` and the small diamond.

Graph interaction is zooming with the wheel, panning by dragging the background, and selecting a node or an edge. A node cannot be dragged, because the layout owns every position. Box select turns the background drag into a rectangle selection. The page decides which nodes are inside the rectangle from the node positions it computes itself, and it reads no selection state from the renderer. A press and release that moves less than four pixels is a click on the nearest node. The layout control offers a hierarchy (`dagre`, the default) and a radial layout (`concentric`). The hierarchy flows left to right when the canvas is wider than it is tall, and top to bottom otherwise, and the page lays the graph out again when that direction changes. A graph smaller than the canvas is drawn at its natural size from the top-left corner, and a larger graph is fitted. A rebuild that keeps the layout, such as a filter change or an edit, keeps the zoom and the pan. Above 2,000 drawn nodes the page places each depth in one column, or one row when the flow is top to bottom, and does not run dagre or the radial layout. The hierarchy gives way to the same columns when its estimated cost passes 2,000: the cost is the number of drawn nodes plus, for each edge, the number of ranks between its two ends, taken from a longest-path ranking. A long chain crossed by long edges reaches that cost with a few hundred nodes, and dagre would block the page for a minute on it. When the columns replace the chosen layout, the count line says so. An arrow points from the relationship's `from` element toward its `to` element.

Node color and shape follow the class rules in `docs/design-030.md`. The family comes from the profile of the most specific type in `type`, and the tier comes from the first matching ancestor in the schema. `SpdxDocument`, `software_Package`, and `Bom` (so `software_Sbom`) are the largest round rectangles. `software_File` and `software_Snippet` are rectangles, a license element is a tag, and `build_Build` is a hexagon.

Person, Organization, Tool, and other agents are ellipses. CreationInfo is the smallest diamond. A relationship element in the pure graph view is a rhomboid. A class with no anchor is a record ellipse, and an unknown type uses the other color `#607089`.

Within a tier, size still grows with the number of connected edges. A primary node stays larger than a file, and a file stays larger than CreationInfo. Node labels use a light text background so the dark type color does not sit under the text. Elements outside the selected neighborhood are dimmed and their labels are hidden.

The graph has no nested boxes. A `contains` relationship is an edge like every other relationship type.

Every SPDX 3.0.1 relationship type has a fixed line color. The map also colors the draft aliases, the `creationInfo` property edge, and `generatedFrom`. A type with no entry uses the neutral color `#607089`. Provenance relationships stay dashed, and the color stays the type color.

A legend in the graph has two parts. The first lists the element types that are drawn, each with its shape, its color, its name, and its count. When fewer nodes of a type are drawn than the view holds without a filter and without a depth limit, the count is a pair such as "120 / 3,402", drawn then total. Clicking a type sets the type filter to that type, and clicking it again clears the filter. The second lists the relationship types present in the current view, with the color and the type name. The legend sits above the graph canvas and below the property card.

Depth is the distance of a node from the SpdxDocument in the human view with no filter applied. A document without an SpdxDocument uses the nodes with no incoming edge as roots. A node that no root reaches along the edge direction is reached against it, and a component with no link to a root starts at depth 1. In the human view the size of a node is the size of its tier multiplied by a factor that falls with depth: 1 at depth 0 and 1, then 0.85, 0.72, 0.62, and 0.55 from depth 5 on. At the fitted camera a label is drawn for a node of depth 2 or less, and each halving of the camera ratio adds one depth. The selected node, its neighbors, and a hovered node are always labelled. The pure graph view and drill-down size a node by its degree and label every node.

The depth control is a vertical slider at the left edge of the graph. Each step is a stack of layers, one layer for depth 1 and one more for each step, and the last step, a filled stack, shows every depth. The control shows no numbers. Its accessible value text reads "Depth 2 of 5" or "All depths". A click on a step, a drag along the control, the arrow keys, Home, and End set the depth, and the graph follows at once. A document deeper than eight levels shows seven numbered steps and the last step. The wheel over the control moves the depth a quarter of a step per notch, toward deeper when it scrolls down, and the value settles on a whole step shortly after the wheel rests. The wheel over the canvas with Alt held also moves one step, toward deeper when it scrolls up, as zooming in does. A plain wheel over the canvas zooms.

A node deeper than the chosen depth is not drawn. While the depth control moves between two whole depths, the nodes of the next depth fade in with the fraction of the value: faded, without labels, and not selectable, as `docs/design-060.md` describes. At a whole depth no such node is drawn. The nearest drawn ancestor of a hidden node carries a `+N` badge that counts every node hidden under it, and the badge shrinks to a dot while that node is drawn smaller than seven pixels. An edge with a hidden end is not drawn. The layout runs on the nodes that remain. The property card of a node with collapsed children offers Expand, which draws up to 100 of them and offers the rest again. When the children hang on the node by more than one relationship, a list beside the button restricts the expansion to one relationship type and direction. Selecting a hidden object from the table or from a validation row keeps it and its hidden ancestors drawn. Moving the depth clears what was expanded. The depth applies to the human view with no search and no type filter. With a filter, in the pure graph view, and in drill-down the control is disabled.

A document whose human view has more than 1,000 nodes opens at the greatest depth that draws 1,000 nodes or fewer, and at depth 1 when even that is more. Up to two depths below the chosen depth are drawn faded and without labels while the scene stays within 1,000 nodes, and they are not counted as shown. The count line then reads, for example, "Showing 171 of 2631 nodes · depth 4".

When the document has no object, the graph says so. When a search or a type filter matches nothing, the graph names the filter and offers a button that clears it.

Selecting a node opens a property card in the graph area. The card shows the name, or a shortened identifier, and a type badge. The core fields that are present come next, in this order: `spdxId`, version, supplier, download location, licenses, copyright, checksums, and external identifiers.

Profile fields that are present follow those keys, including relationship identity, license expression text, build parameters, and security assessment scores. A creation summary and the relationship counts follow, and the remaining properties stay in document order. A nested value is compact JSON. A long value is clipped, and focusing that value shows the full text. The card is the top graph overlay. A background tap clears the selection and closes the card.

The card closes from its close control, from Escape, or when the selection is cleared. Edit in the card focuses the first field in the detail inspector. Selecting an edge leaves the card closed and shows that Relationship in the detail inspector. The table, the graph, and the inspector select the same object.

Drill-down, from the card or from the inspector, shows that element and the elements one hop away in either direction. Incoming relations are on the left, the element is in the middle, and outgoing relations are on the right. The columns are placed directly, and the detail graph is flat in both views. A property that holds another element's identifier, including `creationInfo`, `createdBy`, `hasConcludedLicense`, and `hasDeclaredLicense`, contributes a node. `createdBy` and `createdUsing` on the CreationInfo reached through `creationInfo` are included as well. Each side shows at most 50 neighbors. A node labelled with the remaining count stands for the rest, so drilling into a shared CreationInfo or a document that lists every element stays readable.

A checksum, a version, or another value that is not an element identifier stays in the card and the inspector. Drill-down on a neighbor adds that neighbor to a trail, for example "Graph › base-files › etc/fstab". Each entry of the trail is a button that returns to that level, and Back returns one level. Returning to the main graph restores the layout, the camera, and the selection when the object is still present. Show in table in the card opens the Table page on the tab that holds the object, with its row selected.

An edge never carries text. The legend and the inspector name the relationship type of an edge. Node labels never overlap: where two would collide, only the one of higher priority is drawn. The priority is the selected node, the hovered node, the neighbors of the selection, then the shallower node, then the node with more relationships. The label of the selected node is always drawn.

The table page has six tabs: Packages, Files, Licenses, Relationships, Document, and Other. `docs/design-070.md` fixes the tabs, the columns, and the derivation behind them. Every `@graph` object is in exactly one tab, and each tab button shows the number of its rows. A Packages row is a rollup of the package: the version, the supplier, the originator, the declared and the concluded license, the package URL, the CPE, the notice text of the package and its own contents, the download location, the hashes, the number of files, and the direct `dependsOn` targets. A Files row names the packages that own the file, or says that it is unowned. A Relationships row is one pair of a `from` and a `to`. The Document tab is a panel of keys and values for the first SpdxDocument and its creation information.

A row takes focus, and focus selects it, so the arrow keys read through a tab. The inspector shows the element of the selected row. A chip in a cell names another element, and a click on it selects that element. A cell holds one line. A notice or a list of hashes that does not fit opens in a popup with every value in full. Clicking a column heading switches that column between ascending and descending order, and each tab keeps its own sort. The funnel button of a heading, or a right click on the heading, opens the filter of that column: a text that the cell must contain and the distinct values of the column with a count each. The filters of several columns combine, a status line says how many rows are shown, and one control clears every filter. `docs/design-070.md` fixes the details. A `type` choice and a search string limit the rows. The search also reads the text of the cells, so a license name finds the packages that declare it.

The package scope is one chosen package that narrows both pages. While it is set, the Files and the Relationships tabs show the package and its own contents, and the graph draws the package, its own contents, the packages reached along `dependsOn`, and the elements one relationship away. The depth is then counted from the package. A click on a package name sets the scope and opens the graph. The row menu offers the same jump and the scope alone. The menu opens from the "…" button of the row, a right click, a long press, and the context menu key. A chip on each page names the scope and clears it, and Undo covers both.

In a browser the grid is Tabulator with virtual rows, so a long document does not build a row for every element at once. A cell is an element whose text is the value. Where `getComputedStyle` is missing, including the Node tests, the same rows are an HTML table. Show in table and Show in graph switch the page and keep the selection.

A double click on a cell edits the property behind it. A cell carries the position of its element and the key of the property when it shows exactly one property of the row's element; `Cell.source` in `src/model/tables.ts` holds them. A cell that is derived from several properties or from other elements carries none and has no editor: the counts, the licenses and the notice that a package rolls up, the package URL and the CPE that also come from external identifiers, the owning package of a file, the kind, the class, the type, and the profile. The name of a package stays the link to its graph. In Edit mode a double click opens an editor in the cell when the stored value is a string, a number, or a boolean, or when the element lacks the property and the schema gives it one of those kinds. The editor starts with the stored value. A single reference is edited as its identifier. A number field takes text and restores the old value when the text is not a number, or not an integer for an integer property. A boolean is a checkbox. Enter and a lost focus commit, and Escape cancels. A commit takes the path of an inspector edit: one history step, and the tables, the inspector, and both validation lists are drawn from the new document. An unchanged value commits nothing. An identifier keeps the guard of the inspector, so an empty one and one that another object carries are not committed. A list, an object, and a text of several lines are not edited in a cell. A double click on such a cell selects the row and puts the focus in the field of that property in the inspector. In View mode a double click opens no editor and shows the notice. A single click only selects the row.

A text editor with candidates is a combobox: the text field, and a list of candidates under it. `propertyCandidates` in `src/model/suggest.ts` gives the candidates of a property, and `attachCombobox` in `src/app/combobox.ts` draws the list for the cell editor and for the inspector alike. A single-valued property whose schema kind is `enum` offers its vocabulary in the order of the schema. A license expression is not an enum and offers nothing. The list opens when the field takes the focus, and it shows every candidate until the person types, whatever the field holds. Typed text narrows it through `filterCandidates`: the comparison ignores case, the candidates that start with the text come first, and those that only contain it follow. The list shows at most 100 candidates and says how many more match. Up and Down move the highlight and wrap around. Enter chooses the highlighted candidate, or commits the typed text when none is highlighted. A click chooses a candidate. Escape closes an open list; with the list closed it cancels the cell edit, and in the inspector it restores the stored value. The list is an aid and not a constraint: text outside it is committed, and the validation reports it as before. The list is placed on the viewport, under the field or above it where the room below is short, so the grid and the inspector do not clip it. A read-only field in View mode opens no list.

Search is case-insensitive. It looks for a partial match in the string, number, and boolean properties. The page filters 200 milliseconds after the last keystroke, and it waits for an input method to finish composing. A type filter whose type no longer exists in the document returns to all types. The selected row is the same object as the selection in the graph view and the detail inspector. While a filter is active, the graph shows the matching nodes and both ends of each edge that touches one of those nodes. The pure graph view also keeps the Relationship element on that path.

The detail inspector shows every property of the selected object. A string uses a multi-line text field, so a line break in a license text or a copyright text survives an edit. A number uses a number field, a boolean uses a checkbox, and an array or an object uses JSON text. While that JSON text is invalid, the property is not updated.

Adding a property takes a name and a value. The value is stored as a string. It is stored as JSON only when the person asks for that reading. `type`, `spdxId`, and `@id` have no delete button, and they cannot be set to an empty string. An identifier that another object already carries is refused as well: the field returns to its value and a line beside it says why. The add form refuses a name the object already has. Rewriting an identifier does not rewrite the reference strings in other objects. The inspector says how many Relationship objects a delete of the selected object would remove and change, and how many properties of other objects name it. The inspector is rebuilt when the document, the selection, the mode, or the language changes, so text typed into a field survives a render caused by something else.

Creating an Element appends an object to the end of `@graph`. The object has `type`, an optional `name`, and a generated `spdxId`. When the schema knows the class, the object also starts with a placeholder for every property that the JSON Schema requires of the class and for every property that the SPDX 3.0.1 model makes mandatory for it, so a created element passes the schema and the model conformance check at once. A placeholder is `TODO` for a string, `urn:spdx:spdx3tohtml:todo` for an IRI or a reference, the present time for a date, and `noAssertion`, `none`, or `other` for an enumeration that has one of them. A placeholder satisfies the cardinality and not the meaning. `docs/design-conformance.md` gives the rules. `type` is free text. Choosing a suggestion only fills that field, so a type name from an extension profile can be created too. When the document has a CreationInfo object, its `@id` is copied to `creationInfo`. When the document only has inline CreationInfo objects, the first one is copied, or its `@id` is used when it has one. When it has none, `creationInfo` is not added, and validation reports the gap. An inline object is one written inside another object's property. The graph does not draw inline objects, and the count line says how many there are.

Creating a Relationship appends an object whose `type` is `Relationship`. `from` is one identifier string, `to` is an array of identifier strings, and `relationshipType` is chosen from the enumeration in the schema, and the default is `dependsOn`. The `from` and `to` lists show each element once, by name and identifier, and a search field filters them. Each list holds at most 300 candidates beside the selected ones, and a last disabled entry says how many more match and asks for a narrower search. An object without an `spdxId`, such as a CreationInfo, is not offered, because a Relationship end must be an Element. A repeated `to` is written once. Deleting removes the selected object from `@graph`.

Relate adds one Relationship for each selected element. The type comes from the same enumeration, and the default is `dependsOn`. The direction is from the selection to the target, or from the target to the selection. A pair is skipped when it is the same element twice, when the selected object has no `spdxId`, or when that type already connects those two ends. The result line stays until the next selection or edit.

The validation panel holds two lists. The first lists JSON Schema failures. The second, headed Model conformance, lists what the SPDX 3.0.1 model requires beyond the schema: for each element, each property whose number of values falls outside the cardinality that the model sets for its class, such as a `software_Package` without a `name` or an `ai_AIPackage` without a `software_primaryPurpose`. The cardinality table is generated from the model source by `scripts/model-cardinality.mjs`, and `docs/design-conformance.md` describes the check. A row of the second list names the class, the element, and the property, and it selects the element. A property that the schema already requires appears only in the first list. Neither list blocks an edit or a save. Each row of the first list has an instance path and a message. When the path starts with `/@graph/<number>`, that row can select the object at that index. The document is validated once when it loads, and again after each edit. A render that does not change the document reuses the result. A message names the property or the value it is about, and an error that only says a branch of the schema failed is left out when the same object has a more specific one. The messages are the validator's English text in both languages.

Saving writes either JSON-LD or HTML. The JSON-LD download is the serialized graph model. The file name is the page title with `.json` or `.html`. In the title, each run of characters other than letters, digits, `.`, `_`, and `-` becomes one `-`, the result is cut to 80 characters, and an empty result becomes `spdx3tohtml`. The HTML download is the whole page with the SPDX `script` replaced by that serialization. The replacement uses the same escaping as the command. The saved HTML opens in the language that was on screen, and the embedded SPDX document is the document that was on screen, unchanged by the language.

Every interface string comes from an English catalog or a Japanese catalog, including the table headings and the dialog labels. SPDX property names and type names are shown as the document spells them. A language control on the page switches catalogs. The switch replaces the visible labels and leaves the SPDX document byte-for-byte as it was. `--lang` chooses the catalog used when the page opens. The default catalog is English.

### Graph model

The internal model is the array of JSON objects produced by parsing. It is not split into a typed property list and rebuilt. That split would drop unknown keys and the shape of an extension profile.

The identifier is `spdxId` when that value is a string. Otherwise it is `@id` when that value is a string. An object with neither identifier stays in the array. Duplicate identifiers that arrive in the input are both kept.

An object is a Relationship when `type` is the string `Relationship`, or when a string type ends with `Relationship`. When `type` is an array, the object is a Relationship if any element meets that test. A key named `relationshipType` does not by itself make an object a Relationship.

The ends of an edge are read from `from` and `to`. A string is one end. An array of strings is all of those ends. When a Relationship is serialized after the person created it, `from` is a string and `to` is an array. The `from` and `to` shape of an input object is left as it was until that property is edited.

Edit functions return a copied document and do not mutate the input. Only the changed object is copied. The other keys are copied in the same order. The prototype of an object is `Object.create(null)`, so a key named `__proto__` cannot pollute the prototype.

### Reading and writing JSON-LD

Reading parses the text as JSON. It does not expand or compact JSON-LD. SPDX 3 JSON is a subset of JSON-LD. The official serialization of this format uses `type` and `spdxId`. A general JSON-LD expansion can rewrite those keys as IRIs, and it is a poor way to keep the spelling of an unknown property.

The value of `@context` is kept as it arrived, whether it is a string, an array, or an object. The URL is not fetched. Root keys other than `@context` and `@graph` are kept. Serialization writes those keys back in the input order. The order of `@graph` is also the input order.

Serialization is JSON indented by two spaces. A number written as `1.0` may come back as `1`. Two more losses follow from the JSON functions of JavaScript. An integer beyond 2^53 comes back as the nearest value a double can hold, and a number too large for a double comes back as `null`. A key that looks like an array index, such as `"10"`, moves in front of the other keys of its object, in ascending order. The command counts the numbers whose value changes and writes one warning line with that count to standard error. It also writes one warning line when the input holds invalid UTF-8, where each invalid byte sequence becomes U+FFFD. Both warnings leave the exit status at 0. No key is dropped. Duplicate keys follow JSON parse rules, so only the later value remains.

Validation passes the serialized object to the Ajv 2020-12 implementation. The schema is `https://spdx.org/schema/3.0.1/spdx-json-schema.json`, bundled without changes. An unknown property fails the schema and remains in the model. A validation failure does not block saving. The person can read the failure and still write JSON-LD. The model conformance check runs beside the schema validation on the same document and follows the same policy.

### Technology choices

The command and the embedded application are both TypeScript ESM. Arguments are parsed with `parseArgs` from `node:util`. Serving uses `node:http`. The page shell is Vue. Vite compiles the single-file components, and the page bundle uses Vue's runtime build. That build does not compile templates when the page opens. The Vite configuration replaces `process.env.NODE_ENV`, because the runtime build reads that name and a browser page has no `process`. Sigma.js and Tabulator are islands: a Vue update does not redraw the nodes those libraries own. Text that this application writes uses `textContent`, an input `value`, or a checkbox `checked` state.

The single HTML file is assembled by the command. Vite builds the application as one browser IIFE and one CSS file. esbuild builds the command. The command inserts the script and the stylesheet into the page as strings. The page does not refer to a CDN or a package URL at run time. `npm run dev` serves `index.html` through Vite so the interface can be edited with replacement of modules. That page has no Content Security Policy, because the Vite socket would violate `connect-src 'none'`. The file the command writes keeps the policy.

The graph is drawn with Sigma.js 4 on a graphology graph, through WebGL. The layouts are computed outside the renderer: the hierarchy by `@dagrejs/dagre`, and the radial, detail, and depth-column placements by this application. All of these are bundled into the HTML file. A solid edge and a dashed edge share one program, in which a dashed layer paints the gaps in the color of the canvas.

In a browser the table is Tabulator, using the full build so a column formatter is accepted, with virtual rows. JSON Schema validation uses Ajv 8 from `ajv/dist/2020`. The tests use `node:test`, which ships with Node.js.

Hono is not used. The alternatives section records why.

### Security

An SBOM is untrusted input. Its strings are not interpreted as HTML. A value shown on the page goes through `textContent`, the `value` of an input, or the `checked` state of a checkbox. The application source does not use `innerHTML`, `insertAdjacentHTML`, or `document.write`. Tabulator assigns its own chrome with `innerHTML`. A formatter in this application returns an element and sets `textContent` to the field value, so a document string is not parsed as HTML. The Vue compiler is not in the page bundle.

When JSON is placed in an `application/ld+json` script, characters in the `JSON.stringify` result are replaced. `<` becomes `\u003c`, `>` becomes `\u003e`, `&` becomes `\u0026`, U+2028 becomes `\u2028`, and U+2029 becomes `\u2029`. The replacement stops the character sequence `</script>` from closing the script element. The application JavaScript and CSS replace `</` with `<\/` and `<!--` with `<\!--` before they are inserted, so neither a closing tag nor a comment opener can change how the HTML parser reads the script element. A test parses the escaped bundle as JavaScript. The title turns `&`, `<`, `>`, and `"` into character references.

An element of the generated HTML must not have an `http:` or `https:` `src` or `href`. A URL inside the SPDX data is data. It is not written as a link. `@context` and external identifiers are not fetched. The CSP `connect-src 'none'` refuses connections from the page. When the graph library rejects the elements it is given, the page says that the graph cannot be drawn and keeps the table, the inspector, validation, and saving in use. Identifiers for created objects use `crypto.randomUUID`, or `crypto.getRandomValues` on a page served over plain HTTP, where the first is not available.

## Alternatives

Using Hono 5.0.0 as the preview server was considered. npm reported 5.0.0 as the version published under the `latest` dist-tag. That package is ESM-only and requires Node.js 22.12. Static files can be served with `serveStatic` from `@hono/node-server`.

`--serve` in the initial release returns one generated HTML document for one path. It needs no router and no middleware. `node:http` does the same work.

Hono 5.0.0 is a new major version, and it is not added as a dependency for this path alone. The embedded application has to run as a file page with no server. There is no reason to bundle Hono into that page.

Hono can be considered again if serving grows to several paths or to WebSocket. That condition is not met by the initial release.

Using jsonld.js for JSON-LD processing was rejected. Expansion can turn keys into IRIs, and that expansion is a weak guarantee that an unknown property comes back with the same spelling. A browser bundle of that library also tends to pull in Node.js dependencies. The initial release reads and writes the JSON structure.

Alpine.js was rejected. The standard build compiles attribute expressions with `new Function`, which the page Content Security Policy forbids. The CSP build of Alpine forbids arrow functions, template literals, destructuring, `Math`, `JSON`, and `x-html`, and the Hyvä CSP notes also drop `x-model`. Those limits cut across the filters, the labels, and the lists this page builds.

The Vue build that includes the template compiler was rejected for the same `new Function` reason. The runtime build is the one in the page. Vite compiles each single-file component ahead of time. The bundle test checks that `dist/app.js` contains neither `new Function(` nor `compileToFunction`. The package is not aliased to `vue.esm-bundler.js`, `vue.esm-browser.js`, `vue.global.js`, or `vue.cjs.js`.

Tabulator is used for the browser table. An earlier pass rejected it because its default formatter returns an HTML string and the library assigns that string with `innerHTML`. The page uses `TabulatorFull` and a formatter that returns an element created with `textContent`. Virtual rows are the reason to take the library: a hand-built table creates one row for every element, and the large fixtures are already past the size where that stays comfortable. Column reordering and CSV stay out of this version. The Node tests do not construct Tabulator, because linkedom does not provide `getComputedStyle` and its `dispatchEvent` cannot host the library's events.

Preact was not added. The shell needs a compiled template and a place to keep mode, page, and notice state. Vue's runtime does that. Sigma and Tabulator stay imperative islands, so the virtual DOM does not own their nodes.

Vite builds the embedded application. vite-plugin-singlefile is not used. That plugin inlines a Vite `index.html`, and this command writes a different HTML file for each SPDX document. The command remains the step that inlines the script and the stylesheet. The production script is an IIFE, not a module, so the page can keep a classic script element under `script-src 'unsafe-inline'`. esbuild still bundles the command, because that entry runs on Node.js and is not part of the page.

Three.js for a 2.5-dimensional view stays a Phase 3 candidate. The graph in the initial release uses only two-dimensional layouts.

## Open questions

The SHACL engine is not chosen. JSON Schema looks at structure and SHACL looks at meaning, which is the split in the plan. How the engine is bundled is decided when Phase 3 is implemented.

The undo history lives only in memory. It is not mixed into the SPDX data and is not saved.

The page policy still allows inline script and style. A hash of each embedded source would remove that allowance. It is not done yet, because the page that saves HTML would have to compute the same hashes.

An edit to an inspector field is committed when the field loses focus. If the next click lands on a control that the resulting render replaces, that click can be lost. Committing while the person types would avoid it and is not implemented.

When to switch the bundled schema to SPDX 3.1 is not decided. The bundled schema is 3.0.1. It was fixed after the official example, which uses the 3.0.1 `@context`, validated against that schema.

## Sources

The schema comes from the [SPDX 3.0.1 JSON Schema](https://spdx.org/schema/3.0.1/spdx-json-schema.json). The SPDX specification is licensed under the Community Specification License 1.0, and the earlier part under CC-BY-3.0. The file was not modified.

The official example used in tests comes from [example13.spdx3.json in spdx-examples](https://github.com/spdx/spdx-examples/blob/master/software/example13/spdx3.0/example13.spdx3.json). The COPYING file of that repository is GPL-3.0. The example is a test input. The distributed command does not link that file.

The serialization description was read from [Model and serializations in the SPDX Specification](https://spdx.github.io/spdx-spec/v3.1-dev/serializations/). The correspondence of `@graph`, `type`, and `spdxId` was checked against that page and the official example above.

The publication of Hono 5.0.0 was checked on [hono on npm](https://www.npmjs.com/package/hono) and in the [Hono v5 migration guide](https://hono.dev/docs/guides/migrating-to-v5).
