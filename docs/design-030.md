# Graph design for 0.3.0

> **Status.** Later rounds replaced parts of this document, and its text is kept as the record of 0.3.0. `docs/design-060.md` withdrew the section "Boxed mode", replaced the sections "Renderer" and "Overlay order", and moved the graph from Cytoscape.js to Sigma.js. `docs/design-070.md` made the table the first screen. An edge no longer carries the relationship type as text in any mode: its color names the type. The sections "Modes", "Popup", "Bulk relationships", and "Edge colors" still hold, except for every mention of Boxes and of edge labels. `docs/spec.md` describes the page as it is now.

spdx3tohtml 0.3.0 has two graph modes, and both of them view and edit one document. The human view is the default. It is the curated reading of the document: the hierarchy, the shapes, the colors, the property card, drill-down, Boxes, and bulk relationships. The pure graph view is the second mode. It draws the document as stored, with no nesting and no omitted element.

A switch keeps the document, the edits, and the selection when that object is still drawn. An external terminal selected in the pure overview is absent from the human overview, so that switch clears the selection and closes the card. An edit made in one mode is in the document, so the other mode shows it. Search and the type filter apply in both modes. A match keeps the matched elements and both ends of each Relationship that touches a match, and the pure view also keeps that Relationship element.

Boxes stay off until the person turns them on. The human view draws them under the hierarchy layout and under the radial layout. The pure graph view and drill-down leave the graph flat, disable the checkbox, and keep the checked state.

## Modes

Relationship elements are a large part of the bundled documents: 4 of 15 elements in example 13, and 4 of 22 in the AGL file, counting two Relationship elements and two LifecycleScopedRelationship elements. The pure view therefore has more nodes than the human view of the same document. CreationInfo elements are 1 of 15 and 2 of 22. The AGL file also has relationship ends that are not elements, including the declared-license target and the recipe node, so each mode states what those ids do.

| | Human view | Pure graph view |
| --- | --- | --- |
| Element set | Every element whose type is not `Relationship` and does not end with `Relationship`. A lifecycle-scoped relationship and a security assessment relationship are edges here. | Every element, including each Relationship and each CreationInfo. |
| Edge derivation | A Relationship is a direct edge from `from` to each `to`. A `creationInfo` property is an edge only from an SpdxDocument. | Each `from` connects to the Relationship element, and the Relationship element connects to each `to`. The edge label is `relationshipType`. `creationInfo` is an edge from every element that names one, including a Relationship. Every other property that the schema defines as a reference is a dotted edge labelled with the property name. |
| External ids | An id with no element is omitted as a node. The property card shows the raw id. The SPDX individuals are the exception: `NoneElement`, `NoAssertionElement`, `NoneLicense`, and `NoAssertionLicense` are small nodes labelled `NONE` or `NOASSERTION`, one per relationship end. | An id with no element is a terminal ellipse. It is not a document object, so the inspector does not edit it. |
| Layout | Hierarchy (`dagre`, left to right) or radial (`concentric`). | The same two layouts. Hierarchy is the one that keeps `from`, the Relationship, and `to` in that left-to-right order. |
| Editing | Inspector, table, create dialogs, and bulk relationship assignment. A node tap opens the property card. | The same operations. A new Relationship appears as a node on the path, and a tap on that node opens the property card. |
| Shown | Elements other than Relationships, direct relationship edges, the document's `creationInfo` edge, and dotted `rootElement` and Annotation `subject` edges. | Every top-level document element, the path through each Relationship, every reference property, and external terminals. |
| Hidden on purpose | Relationship objects as nodes, external endpoints as nodes, reference properties other than the three above, and a Relationship whose end is another Relationship. | Readability nesting, and objects written inline inside a property. The count line says how many inline objects there are. |

Hierarchy (`dagre`, left to right) is the layout for checking structure, in both modes. Radial (`concentric`) is available in both modes. It does not keep the path in one direction, so it is not the layout for that check.

Drill-down is the same three-column detail graph in both modes. It is always flat. A side holds at most 50 neighbors, in document order, and one node labelled `+N` stands for the rest. A reference is read only from the properties the schema defines as references, so a name or a license expression that happens to equal an identifier adds no edge. Back restores the layout and the selection. The mode and the Boxes choice are not changed by drill-down, and the detail graph does not draw boxes.

The sections below define the human view. The pure view uses the same colors, the same shapes, the same property card, the same drill-down, and the same editing. It does not nest, and it draws every `creationInfo` edge.

## Boxed mode

Boxed mode is a checkbox in the graph toolbar. It starts unchecked. The human view draws boxes for both layouts. The pure graph view and drill-down disable the checkbox and draw the graph flat, and the checked state stays so that returning to the human overview shows the same choice.

Only a `contains` relationship can become nesting. `hasInput`, `hasOutput`, and every other relationship type stay edges. A `creationInfo` property never becomes a parent.

The builder walks `contains` edges in document order. The first container of an element becomes its parent. A later `contains` to that same element stays a normal edge. A `contains` that would make a cycle stays a normal edge. A `contains` from an element to itself stays an edge.

The edge that became a parent link is not also drawn. Edges that stayed edges keep the color of their relationship type.

A collapsed box uses cytoscape-expand-collapse. Collapsing a box removes its children and moves each edge that touched a child onto the box with `edge.move`. That path does not merge edges. The extension's separate edge-merge API is not called, so two types do not become one proxy, and each edge keeps `data(color)`.

The collapse cue is drawn by the extension. The cue canvas does not receive pointer events, so dragging still reaches the graph, and a press on the cue still expands or collapses the box.

When the rendered graph has more than 150 nodes, a box with more than eight children starts collapsed. Otherwise every box starts expanded. The count is the rendered graph, not the raw document. A filter can hide most of a large document, and collapsing that small remainder would hide a graph the person can already read. This replaces the draft's "document has more than 150 nodes" with the rendered count. The 0.2.0 code used the same rendered count.

For example, a build that contains thousands of files opens as one collapsed box once the rendered graph passes 150 nodes and the box holds more than eight files. A build that only names those files through `hasInput` or `hasOutput` stays a separate hexagon.

A boxed hierarchy lays the children of each compound out on their own, then lays the top level out with dagre, left to right. A collapsed box is a leaf of that layout. The SpdxDocument stays at the top left of its rank. A boxed radial layout uses that same split and then the concentric layout, and it leaves the SpdxDocument where that layout places it.

## Overlay order

The graph pane has a fixed stacking order. The toolbar and the palette stay in normal flow. Between them, `.graph-stage` is the positioning context for the canvas overlays, so the legend and the property card cover the graph and leave those bars free. The card is inset 8px from the top, right, and bottom of that stage. Its height is a percentage of the stage, so the card scrolls inside the stage instead of spilling over the toolbar, the palette, or the inspector. The graph canvases and the expand-collapse cue sit inside `#graph`, which is `position: relative` at `z-index: 0`, so the cue stays under the other graph overlays. The legend is `z-index: 2`. The property card is `z-index: 4`, and its title uses the ink color. The bulk dialog and the two create dialogs are native `dialog` elements, and the browser top layer places them above the card.

## Popup

The card opens for a selected node. It scrolls inside a maximum height. The action row stays pinned to the bottom of the card.

The card is read from the header down to the actions.

1. Header. The title is `name` when that string is non-empty. Otherwise it is a shortened `spdxId` or `@id`: the id itself when it is at most 28 characters, otherwise the first 12 characters, an ellipsis, and the last 8. The type badge is the element's type and a swatch of its type color.
2. Core fields that are present. The first keys, in order, are `spdxId`; version (`software_packageVersion`, then `versionInfo` when that key is also present); supplier (`suppliedBy`, otherwise `supplier`); download location (`software_downloadLocation`, then `downloadLocation`); licenses; copyright (`software_copyrightText`, then `copyrightText`); checksums; external identifiers. Profile fields that are present follow those keys, in the fixed order below.
3. Creation summary when `creationInfo` names an element: `created`, then `createdBy` resolved to agent names. When the id is not in the document, the row shows the raw id.
4. Relationship counts for this element. Outgoing and incoming are separate. The text is `contains → 12` or `← dependsOn 3`. Only types with a count are listed, in document order of first appearance.
5. Every remaining property, in the object's key order. A nested value is compact JSON. The full text is the `title` of the value.
6. Actions: drill-down, edit, and close. Edit moves focus to the first field in the detail inspector.

After that sequence, each present profile field is a core line. The keys cover relationship identity (`relationshipType`, `from`, `to`, `scope`, `completeness`), creation (`specVersion`, `created`, `createdBy`), SBOM and file identity, snippet range, license expression text, the identifying AI and dataset fields, build id, type, times, config, and parameters, and the security assessment fields, including score, severity, and vector. An empty value is omitted. `from`, `to`, `createdBy`, `security_assessedElement`, and `software_snippetFromFile` resolve to element names, and the title keeps the raw id. `build_parameter` is one line per dictionary entry, written `key: value`. A list of scalars is joined with commas, so `software_sbomType` shows `analyzed` when the value is `["analyzed"]`.

`software_packageUrl` and `software_primaryPurpose` stay in the remaining-property list, which keeps the minimum-elements card on its existing keys.

A relationship subclass is an edge in the human view and a node in the pure view. That includes `LifecycleScopedRelationship` and each security assessment relationship. The card of an ordinary element still counts that relationship. Selecting the relationship from the table fills the inspector and leaves the card closed, because the human canvas has no node for it. A tap on that node in the pure view opens the card, and the core lines include the type, the ends, the scope, and any assessment score. In the overview, switching from the pure view to the human view while that relationship is selected keeps the selection on its edge and closes the card, while drill-down still draws the relationship as the center node and leaves the card open.

A license row comes from a Relationship whose `from` includes this element and whose type is `hasConcludedLicense` or `hasDeclaredLicense`. Concluded rows come first. When `to` is an element, the visible text is that element's name, and the `title` is the raw id. When `to` is not in the document, the visible text is the raw id. Drill-down in the human view does not invent a node for that external id.

Checksums are read from `verifiedUsing`, then from `checksums` if that key is present. Each hash is `algorithm: value`. The visible value is cut to 12 characters and an ellipsis only when it is longer than 12 characters. The `title` keeps the full value. External identifiers are read from `externalIdentifier`, then `externalIdentifiers`. Each one is `type: value`.

A referenced agent is shown by `name` when the element exists, and the `title` keeps the raw id. An absent core field is omitted. The fields that the card already showed are not repeated in the remaining-property list.

The SPDX 3 names are a deviation from the draft's SPDX 2 names (`versionInfo`, `supplier`, `downloadLocation`, `copyrightText`, `checksums`, `externalIdentifiers`). The fixtures and the schema use the namespaced names. A card that read only the draft names would be empty on every bundled document. The draft names are still read when those keys exist.

`fixtures/minimum-elements.spdx.json` is the document that carries the minimum-element fields the AGL file and example 13 omit. The package `enriched-app` 1.2.3 is supplied by Example Supplier Inc., its download location is `https://example.org/dist/enriched-app-1.2.3.tar.gz`, and its copyright is "Copyright (c) 2026 Example Supplier Inc." The card shows `sha256: dad6bcaca591…` with the full hash in the title, the identifiers `packageUrl: pkg:generic/enriched-app@1.2.3` and `cpe23: cpe:2.3:a:example:enriched-app:1.2.3:*:*:*:*:*:*:*`, and license rows Apache-2.0 for both `hasConcludedLicense` and `hasDeclaredLicense`. `suppliedBy` is one string, the CreationInfo element is keyed by `@id` `_:CreationInfo0` and carries `specVersion` `3.0.1`, and the card shows created `2026-12-09T00:00:00Z` and createdBy Example Maintainer. The remaining keys are `software_primaryPurpose`, `summary`, `description`, and `software_packageUrl`.

That package's relationship counts are `contains → 2`, `dependsOn → 1`, `hasConcludedLicense → 1`, and `hasDeclaredLicense → 1`. Drill-down of the package places Apache-2.0 on the outgoing side for both license relationships. It does not place MIT there, because that license belongs to `enriched-lib`. The outgoing side also includes the two contained files, `enriched-lib`, the supplier, the CreationInfo element, and the agents named on it. The `software_Sbom` element is incoming, because its `rootElement` names the package.

## Bulk relationships

The toolbar has a box-select checkbox. It starts off. While it is off, dragging the background pans. While it is on, that drag selects the nodes in the rectangle, and panning is off.

A click still selects one node. In box-select mode a click adds or removes that node from the set. The table selection replaces the set with that one object.

When the set is not empty, the Relate button is enabled. The dialog has the relationship type, the target, and the direction. The type list is the schema enumeration, and the default is `dependsOn`. The target list is every element that has an `spdxId`, except the elements in the set. A CreationInfo is not an Element, so it is neither a target nor a source. A search field filters that list by name, type, and id. The direction is selected → target, or target → selected.

Apply creates one Relationship per selected element. `from` is a string and `to` is a one-element array. A pair is skipped when it is a self-pair, when the element has no `spdxId`, or when a Relationship already has that type and those two ends. The dialog closes. The toolbar reports how many were created and how many were skipped.

The new objects are ordinary Relationship elements. They use the same creator as the one-at-a-time dialog, including `creationInfo` when the document has one. They show up in the graph, the table, and both exports.

## Edge colors

Color is the signal. Every `relationshipType` value in SPDX 3.0.1 has its own color. That enumeration has 59 values. The map also colors the draft aliases `dependedOnBy`, `generatedBy`, `describedBy`, and `otherRelationship`, the `creationInfo` property edge, and `generatedFrom`. A type with no entry uses `#607089`. The legend lists only the types on the edges of the current canvas.

`generatedFrom` is absent from the 3.0.1 enumeration. For example, Zephyr emits it, the map colors it `#a33b2c`, and `fixtures/zephyr-shape.spdx.json` includes one such relationship. Schema validation of that file fails on that `relationshipType`, and the other messages are the schema's echo of the same object and of the document that contains it.

`other` and `otherRelationship` share `#7c5c3a`, because the second name is the draft alias of the first. Every other pair of colors differs. `dependsOn` is `#1f4b99` and `dependedOnBy` is `#6d8fd4`. `generates` is `#c44536`, `generatedBy` is `#e07a5f`, and `generatedFrom` is `#a33b2c`. `describes` is `#5c3d8f` and `describedBy` is `#9b7ec4`.

The hex value of each type is the `EDGE_COLOR` table in `src/model/presentation.ts`. The colors fall into these groups.

- Containment, in greens: `contains`, `hasAddedFile`, `hasDeletedFile`, `hasDataFile`, `hasOptionalComponent`, `expandsTo`.
- Dependency, in blues: `dependsOn`, `dependedOnBy`, `hasOptionalDependency`, `hasProvidedDependency`, `hasDependencyManifest`, `hasPrerequisite`, `hasStaticLink`, `hasDynamicLink`, `hasVariant`, `hasHost`.
- Generation and build, in reds: `generates`, `generatedBy`, `generatedFrom`, `hasOutput`, `hasInput`, `hasDistributionArtifact`, `serializedInArtifact`, `availableFrom`, `configures`.
- Licensing, in the two golds named above: `hasConcludedLicense`, `hasDeclaredLicense`.
- Description, in the two purples named above: `describes`, `describedBy`.
- Authorship and publication, in browns: `creationInfo`, `other`, `otherRelationship`, `amendedBy`, `ancestorOf`, `descendantOf`, `copiedTo`, `coordinatedBy`, `delegatedTo`, `invokedBy`, `modifiedBy`, `packagedBy`, `publishedBy`, `republishedBy`, `reportedBy`, `usesTool`, `patchedBy`, `fixedBy`, `fixedIn`, `foundBy`.
- Vulnerability assessment, in reds: `affects`, `doesNotAffect`, `hasAssessmentFor`, `hasAssociatedVulnerability`, `exploitCreatedBy`, `underInvestigationFor`.
- Documentation and tests, in purples: `hasDocumentation`, `hasEvidence`, `hasExample`, `hasMetadata`, `hasRequirement`, `hasSpecification`, `hasTest`, `hasTestCase`, `testedOn`, `trainedOn`.

A provenance type stays dashed and keeps its type color. The dashed set is authorship, publication, amendment, ancestry, generation, and tool use: `amendedBy`, `ancestorOf`, `copiedTo`, `coordinatedBy`, `creationInfo`, `delegatedTo`, `descendantOf`, `exploitCreatedBy`, `fixedBy`, `fixedIn`, `foundBy`, `generatedBy`, `generatedFrom`, `generates`, `invokedBy`, `modifiedBy`, `packagedBy`, `patchedBy`, `publishedBy`, `reportedBy`, `republishedBy`, and `usesTool`. `hasInput` stays a solid generation edge. `exploitCreatedBy` is dashed and uses the vulnerability color.

`creationInfo` is not an edge from every element in the human view. The dossier counts that property on 14 of 15 elements in example 13 and on 20 of 22 elements in the AGL file. An edge from each of them would be most of the graph, and it would erase the left-to-right reading order. Correction 8 asked for that edge on every node. This design departs from that correction.

The human view draws one provenance edge, from the SpdxDocument to the CreationInfo it names. That edge is dashed, it uses the creationInfo color, and it never becomes a parent. Every other element's created date and createdBy stay in the popup. Drill-down still draws that element's `creationInfo` and the agents named on it. The pure graph view draws a `creationInfo` edge from every element that names one, including a Relationship, because that view keeps the document's structure.

## Node shapes

The type color and the degree scaling stay. Shape carries the tier. Size grows with degree inside the band, and degree is clamped from 0 to 10. A primary node at degree 0 is larger than a build at degree 0, a build at degree 0 is larger than a file at degree 10, and a file at degree 0 is larger than a relationship node at degree 0, which is larger than CreationInfo at degree 10. An agent, a license, a file, and a record share the 24–40 band, so a Person and a file of the same degree are the same size.

Family and tier are read from the bundled schema `schema/spdx-json-schema-3.0.1.json`. A class is each `$defs` entry whose key ends in `_props`. SPDX 3.0.1 has 90 of those classes. The set includes abstract classes such as `Element` and vocabulary classes such as `HashAlgorithm`. The profile is the prefix before the first underscore, and a core class has no underscore.

The family of a profile class is the family of that profile. Software is `#2f6f4e`, security is `#8f2d2d`, both licensing profiles are `#8a6a12`, ai is `#7c3a6b`, dataset is `#0f6f8a`, build is `#b45309`, extension is `#3f4a3c`, and core is `#4d5560`. `Agent` and `Tool` are the agent family `#1f4b99`, and `SpdxDocument` is the document family `#5c3d8f`. `CreationInfo` stays in the core family. A name that is not in the inventory, and a prefix outside these profiles, is the other family `#607089`.

The tier walks the parent chain and keeps the first anchor it finds. `software_Package`, `Bom`, and `SpdxDocument` are primary, so `software_Sbom`, `ai_AIPackage`, and `dataset_DatasetPackage` are round rectangles. SPDX 3.0.1 names those packages `ai_AIPackage` and `dataset_DatasetPackage`. `software_File` and `software_Snippet` are files, `Agent` and `Tool` are agents, `CreationInfo` is the creation diamond, and `Relationship` is the relationship tier, so a lifecycle-scoped relationship and a security assessment relationship are rhomboids. `build_Build` is a hexagon.

A class with no anchor uses the profile default. Both licensing profiles are tags, and the build profile is a hexagon. Software, security, ai, dataset, extension, and core are record ellipses, so `security_Vulnerability` is a security-colored ellipse. An unknown type is a record ellipse.

When `type` lists more than one class, classification uses every listed string. A name that is not in the inventory is ignored when another listed name is in the inventory. A listed class that is an ancestor of another listed class is dropped. For example, `software_File` wins over `Element` and `Artifact`. When neither of two remaining classes is an ancestor of the other, the more specific profile wins, in this order: ai, dataset, build, security, expanded licensing, simple licensing, software, extension, then core. For instance, `ai_AIPackage` wins over `software_Package`, and the same rank breaks a tie by the English sort of the class name.

| Tier | Shape | Size | Classes |
| --- | --- | --- | --- |
| Primary | round-rectangle | 44–64 | `SpdxDocument`, `software_Package`, `Bom`, and subclasses such as `software_Sbom` |
| File | rectangle | 24–40 | `software_File`, `software_Snippet` |
| License | tag | 24–40 | simple licensing and expanded licensing |
| Agent | ellipse | 24–40 | `Agent`, `Tool`, and their subclasses |
| Creation | diamond | 14–20 | `CreationInfo` |
| Build | hexagon | 42–58 | `build_Build`, and the build profile when it has no earlier anchor |
| Relationship | rhomboid | 22–32 | `Relationship` and its subclasses |
| Record | ellipse | 24–40 | the record default, and any unknown name |

`Tool` is an agent ellipse. The draft named Person, Organization, and SoftwareAgent. The AGL document contains a Tool, and the schema places `Tool` under `Element` rather than under `Agent`, so the anchor names `Tool` itself.

On `fixtures/minimum-elements.spdx.json`, `enriched-app` and `enriched-lib` are round rectangles, and `src/main.c` and `src/util.c` are rectangles. Apache-2.0 and MIT are tags. Example Maintainer, Example Supplier Inc., and example-sbom-generator 1.0 are ellipses, and CreationInfo is the small diamond. The `software_Sbom` element is a round rectangle in the software color, because `Bom` is a primary anchor.

Labels keep the light halo in the normal, faded, selected, parent, and collapsed states.

## Renderer

The graph stays on Cytoscape.js. Sigma.js was compared for the same display and was not adopted.

Boxed mode is a compound node. The parent is the first `contains` container, cytoscape-expand-collapse hides the children, and an edge that touched a hidden child moves onto the box. Graphology, which Sigma draws, has no parent on a node. A Sigma port would keep that nesting in a second structure, paint the boxes on another layer, and replace the collapse extension. That is a new implementation of a feature the page already has.

The tier shapes are a round rectangle, a rectangle, a tag, an ellipse, a diamond, a hexagon, and a rhomboid. Cytoscape selects each of those by name. The November 2026 Sigma v4 shape documentation ships signed-distance circle, square, triangle, diamond, and rectangle. A square can take a corner radius, so a round rectangle is close. A tag, a hexagon, and a rhomboid are still custom fragment shaders. Width and height are the same value today, so an ellipse and a circle look alike, and that pair is not a reason to stay.

Box selection is `boxSelectionEnabled` on the Cytoscape instance. Sigma does not provide that gesture. It would be a mouse captor that converts camera coordinates into a rectangle and then into a node set.

The hierarchy is cytoscape-dagre, split so each compound's children are laid out before the top level, and the viewport then moves to the top left. That move happens on the first layout and on a layout change. A rebuild under the same layout keeps the zoom, the pan, and the open boxes. Above 2,000 drawn nodes both layouts give way to a grid, because dagre on that many nodes blocks the page for longer than a filter keystroke can justify. A radial layout uses the same split with Cytoscape's concentric layout. Sigma can take positions from dagre, since dagre does not require Cytoscape. That move does not remove the cost measured with the current build. On this machine, converting 53,755 elements to HTML took under a second, a 10,755-element page spent most of a 58-second two-viewport load in layout and drawing, and the 53,755-element page did not reach `load` within 30 seconds. WebGL would help the draw. It would not make the synchronous layout cheap. The human view already drops relationship nodes and can open a large box collapsed. Sigma becomes worth another look when viewing the pure graph at 10,000 nodes or more is a primary case, and the layout strategy changes in that same change.

## Pages and modes

The shell is Vue, runtime only. Vite compiles the templates. The page bundle does not include the Vue compiler. Cytoscape and Tabulator are islands, so a Vue update does not clear the nodes those libraries own.

The first screen is the graph, using the height beside the inspector. Graph and Table are pages, not two panes. A note in the round asked for a hamburger as the only page switch. The UX report of 2026-12-09 overrides that: hidden navigation is used less, and the primary controls stay visible. The header shows Graph, Table, search, Save JSON-LD, Save HTML, and View/Edit. Menu, labelled Menu, holds the type filter, the layout, the language, and short notes.

View is the default. Edit is the other header control, not an item in Menu. Edit is signalled by the pressed control, an accent frame on the graph, a crosshair over the graph, and the type palette. An edit attempt in View does not change the document. It opens a notice with Switch to Edit. Changing mode does not drop the document. Unsaved stays visible in both modes until Save JSON-LD or Save HTML.

The palette is a closed list of SPDX types: `software_Package`, `software_File`, `software_Sbom`, `SpdxDocument`, `Person`, `Organization`, `Tool`, and `security_Vulnerability`. The names and the family colors match the graph. Choosing a type opens the create dialog with that type filled in. Shapes stay the graph's tier shapes.

The browser table is Tabulator, the full build, with virtual rows. A formatter returns an element and sets `textContent` to the field value. The library still builds its own chrome with `innerHTML`. Document values do not go through that path. The Node tests have no `getComputedStyle`, so they keep an HTML table with the same columns and the same sort. Show in table and Show in graph switch the page and keep the selection.

Alpine.js was not used. Its standard build calls `new Function`, and its CSP build drops the expressions this page needs. The Vue build that includes the compiler was not used, for the same `new Function` reason.

## Not in this round

- Drag-to-connect that offers only legal relationship types, with a chooser when several fit and a cannot-connect state when none do. The palette opens the create dialog.
- Undo and redo. Delete still asks for confirmation and says how many Relationship objects and properties still refer to the object. History is not stored in the SPDX document.
- A minimap.
- A drill-down trail longer than the one Back step.
- Depth as the size cue, and labels limited to shallow nodes in the human view. Size still follows degree. The initial reduction is still the existing collapse: more than 150 rendered nodes, and a box with more than eight children, starts collapsed.
- Bottom sheets on a narrow window. Below 720 pixels the inspector stacks under the graph.
- An animated camera.
