# Graph design for 0.3.0

spdx3tohtml 0.3.0 has two graph modes, and both of them view and edit one document. The human view is the default. It is the curated reading of the document: the hierarchy, the shapes, the colors, the property card, drill-down, Boxes, and bulk relationships. The pure graph view is the second mode. It draws the document as stored, with no nesting and no omitted element.

A switch keeps the document, the edits, and the selection when that object is still drawn. An edit made in one mode is in the document, so the other mode shows it. Search and the type filter apply in both modes. A match keeps the matched elements and both ends of each Relationship that touches a match, and the pure view also keeps that Relationship element.

Boxes stay off until the person turns them on, and only the human view's hierarchy draws them.

## Modes

Relationship elements are a large part of the bundled documents: 4 of 15 elements in example 13, and 4 of 22 in the AGL file, counting two Relationship elements and two LifecycleScopedRelationship elements. The pure view therefore has more nodes than the human view of the same document. CreationInfo elements are 1 of 15 and 2 of 22. The AGL file also has relationship ends that are not elements, including the declared-license target and the recipe node, so each mode states what those ids do.

| | Human view | Pure graph view |
| --- | --- | --- |
| Element set | Every element that is not a Relationship. | Every element, including each Relationship and each CreationInfo. |
| Edge derivation | A Relationship is a direct edge from `from` to each `to`. A `creationInfo` property is an edge only from an SpdxDocument. | Each `from` connects to the Relationship element, and the Relationship element connects to each `to`. The edge label is `relationshipType`. `creationInfo` is an edge from every element that names one, including a Relationship. |
| External ids | An id with no element is omitted as a node. The property card shows the raw id. | An id with no element is a terminal ellipse. It is not a document object, so the inspector does not edit it. |
| Layout | Hierarchy (`dagre`, left to right) or radial (`concentric`). | The same two layouts. Hierarchy is the one that keeps `from`, the Relationship, and `to` in that left-to-right order. |
| Editing | Inspector, table, create dialogs, and bulk relationship assignment. A node tap opens the property card. | The same operations. A new Relationship appears as a node on the path, and a tap on that node opens the property card. |
| Shown | Elements other than Relationships, direct relationship edges, and the document's `creationInfo` edge. | Every document element, the path through each Relationship, every `creationInfo` edge, and external terminals. |
| Hidden on purpose | Relationship objects as nodes, and external endpoints as nodes. | Readability nesting. Nothing in the document is hidden. |

Hierarchy (`dagre`, left to right) is the layout for checking structure, in both modes. Radial (`concentric`) is available in both modes. It does not keep the path in one direction, so it is not the layout for that check.

Drill-down is the same three-column detail graph in both modes. It is always flat. Back restores the layout and the selection. The mode and the Boxes choice are not changed by drill-down, and the detail graph does not draw boxes.

The sections below define the human view. The pure view uses the same colors, the same shapes, the same property card, the same drill-down, and the same editing. It does not nest, and it draws every `creationInfo` edge.

## Boxed mode

Boxed mode is a checkbox in the graph toolbar. It starts unchecked. The hierarchy layout is the only layout that draws boxes. Radial layout disables the checkbox and draws the graph flat. Returning to the hierarchy enables the checkbox and restores the previous choice. The pure graph view disables the checkbox the same way.

Only a `contains` relationship can become nesting. Every other relationship type stays an edge in both modes. A `creationInfo` property never becomes a parent.

The builder walks `contains` edges in document order. The first container of an element becomes its parent. A later `contains` to that same element stays a normal edge. A `contains` that would make a cycle stays a normal edge. A `contains` from an element to itself stays an edge.

The edge that became a parent link is not also drawn. Edges that stayed edges keep the per-type color from the table below.

A collapsed box uses cytoscape-expand-collapse. Collapsing a box removes its children and moves each edge that touched a child onto the box with `edge.move`. That path does not merge edges. The extension's separate edge-merge API is not called, so two types do not become one proxy, and each edge keeps `data(color)`.

The collapse cue is drawn by the extension. The cue canvas does not receive pointer events, so dragging still reaches the graph, and a press on the cue still expands or collapses the box.

When the rendered graph has more than 150 nodes, a box with more than eight children starts collapsed. Otherwise every box starts expanded. The count is the rendered graph, not the raw document. A filter can hide most of a large document, and collapsing that small remainder would hide a graph the person can already read. This replaces the draft's "document has more than 150 nodes" with the rendered count. The 0.2.0 code used the same rendered count.

Layout in boxed mode is dagre, left to right, over the visible elements. Children of a compound are laid out on their own, then the top level is laid out. A collapsed box is a leaf. The SpdxDocument stays at the top left of its rank.

## Popup

The card opens for a selected node. It scrolls inside a maximum height. The action row stays pinned to the bottom of the card.

The card is read from the header down to the actions.

1. Header. The title is `name` when that string is non-empty. Otherwise it is a shortened `spdxId` or `@id`: the id itself when it is at most 28 characters, otherwise the first 12 characters, an ellipsis, and the last 8. The type badge is the element's type and a swatch of its type color.
2. Core fields that are present, in this order: `spdxId`; version (`software_packageVersion`, then `versionInfo` if that key is also present); supplier (`suppliedBy`, otherwise `supplier`); download location (`software_downloadLocation`, then `downloadLocation`); licenses; copyright (`software_copyrightText`, then `copyrightText`); checksums; external identifiers.
3. Creation summary when `creationInfo` names an element: `created`, then `createdBy` resolved to agent names. When the id is not in the document, the row shows the raw id.
4. Relationship counts for this element. Outgoing and incoming are separate. The text is `contains → 12` or `← dependsOn 3`. Only types with a count are listed, in document order of first appearance.
5. Every remaining property, in the object's key order. A nested value is compact JSON. The full text is the `title` of the value.
6. Actions: drill-down, edit, and close. Edit moves focus to the first field in the detail inspector.

A license row comes from a Relationship whose `from` includes this element and whose type is `hasConcludedLicense` or `hasDeclaredLicense`. Concluded rows come first. When `to` is an element, the visible text is that element's name, and the `title` is the raw id. When `to` is not in the document, the visible text is the raw id. Drill-down in the human view does not invent a node for that external id.

Checksums are read from `verifiedUsing`, then from `checksums` if that key is present. Each hash is `algorithm: value`. The visible value is cut to 12 characters and an ellipsis only when it is longer than 12 characters. The `title` keeps the full value. External identifiers are read from `externalIdentifier`, then `externalIdentifiers`. Each one is `type: value`.

A referenced agent is shown by `name` when the element exists, and the `title` keeps the raw id. An absent core field is omitted. The fields that the card already showed are not repeated in the remaining-property list.

The SPDX 3 names are a deviation from the draft's SPDX 2 names (`versionInfo`, `supplier`, `downloadLocation`, `copyrightText`, `checksums`, `externalIdentifiers`). The fixtures and the schema use the namespaced names. A card that read only the draft names would be empty on every bundled document. The draft names are still read when those keys exist.

`fixtures/minimum-elements.spdx.json` is the document that carries the minimum-element fields the AGL file and example 13 omit. The package `enriched-app` 1.2.3 is supplied by Example Supplier Inc., its download location is `https://example.org/dist/enriched-app-1.2.3.tar.gz`, and its copyright is "Copyright (c) 2026 Example Supplier Inc." The card shows `sha256: dad6bcaca591…` with the full hash in the title, the identifiers `packageUrl: pkg:generic/enriched-app@1.2.3` and `cpe23: cpe:2.3:a:example:enriched-app:1.2.3:*:*:*:*:*:*:*`, and license rows Apache-2.0 for both `hasConcludedLicense` and `hasDeclaredLicense`. `suppliedBy` is one string, the CreationInfo element is keyed by `@id` `_:CreationInfo0` and carries `specVersion` `3.0.1`, and the card shows created `2026-12-09T00:00:00Z` and createdBy Example Maintainer. The remaining keys are `software_primaryPurpose`, `summary`, `description`, and `software_packageUrl`.

That package's relationship counts are `contains → 2`, `dependsOn → 1`, `hasConcludedLicense → 1`, and `hasDeclaredLicense → 1`. Drill-down of the package places Apache-2.0 on the outgoing side for both license relationships. It does not place MIT there, because that license belongs to `enriched-lib`. The outgoing side also includes the two contained files, `enriched-lib`, the supplier, the CreationInfo element, and the agents named on it. The `software_Sbom` element is incoming, because its `rootElement` names the package.

## Bulk relationships

The toolbar has a box-select checkbox. It starts off. While it is off, dragging the background pans. While it is on, that drag selects the nodes in the rectangle, and panning is off.

A click still selects one node. In box-select mode a click adds or removes that node from the set. The table selection replaces the set with that one object.

When the set is not empty, the Relate button is enabled. The dialog has the relationship type, the target, and the direction. The type list is the schema enumeration, and the default is `dependsOn`. The target list is every element that has an id, except the elements in the set. A search field filters that list by name, type, and id. The direction is selected → target, or target → selected.

Apply creates one Relationship per selected element. `from` is a string and `to` is a one-element array. A pair is skipped when it is a self-pair, when the element has no id, or when a Relationship already has that type and those two ends. The dialog closes. The toolbar reports how many were created and how many were skipped.

The new objects are ordinary Relationship elements. They use the same creator as the one-at-a-time dialog, including `creationInfo` when the document has one. They show up in the graph, the table, and both exports.

## Edge colors

Color is the signal. A provenance type stays dashed and keeps its type color. A type with no entry uses `#607089`.

| Type | Color | Note |
| --- | --- | --- |
| contains | `#2a9d8f` | Also the nesting edge, when it stays an edge. |
| dependsOn | `#1f4b99` | In the schema. |
| dependedOnBy | `#6d8fd4` | Not a schema value. Kept because the draft named it. |
| generates | `#c44536` | In the AGL fixture. |
| generatedBy | `#e07a5f` | Not a schema value. Kept because the draft named it. |
| hasConcludedLicense | `#8a6a12` | |
| hasDeclaredLicense | `#c4a35a` | In the AGL fixture. |
| describes | `#5c3d8f` | |
| describedBy | `#9b7ec4` | Not a schema value. Kept because the draft named it. |
| creationInfo | `#0e7490` | A property edge, not one of the 57 types. |
| other | `#7c5c3a` | The schema value. The draft said `otherRelationship`. |
| otherRelationship | `#7c5c3a` | Alias of `other`, so the draft name still maps. |
| hasOutput | `#b4537a` | In the AGL fixture. |
| availableFrom | `#3d6b4f` | In example 13. |

The other schema types use the neutral color. The legend lists only the types on the edges of the current canvas.

`creationInfo` is not an edge from every element in the human view. The dossier counts that property on 14 of 15 elements in example 13 and on 20 of 22 elements in the AGL file. An edge from each of them would be most of the graph, and it would erase the left-to-right reading order. Correction 8 asked for that edge on every node. This design departs from that correction.

The human view draws one provenance edge, from the SpdxDocument to the CreationInfo it names. That edge is dashed, it uses the creationInfo color, and it never becomes a parent. Every other element's created date and createdBy stay in the popup. Drill-down still draws that element's `creationInfo` and the agents named on it. The pure graph view draws a `creationInfo` edge from every element that names one, including a Relationship, because that view keeps the document's structure.

## Node shapes

The type color and the degree scaling stay. Shape carries the tier. Size grows with degree inside the band. A primary node at degree 0 is still larger than a file at degree 10, and a file at degree 0 is still larger than CreationInfo at degree 10.

| Tier | Types | Shape | Size |
| --- | --- | --- | --- |
| Primary | `SpdxDocument`, `software_Package` | round-rectangle | 44–64 |
| File | `software_File` | rectangle | 24–40 |
| License | `simplelicensing_`, `expandedlicensing_`, or a type containing "license" | tag | 24–40 |
| Agent | `Person`, `Organization`, `Tool`, or a name ending in `Agent` | ellipse | 24–40 |
| Creation | `CreationInfo` | diamond | 14–20 |
| Other | Everything else, including `software_Sbom` and an external id | ellipse | 24–40 |

`Tool` is an agent ellipse. The draft named Person, Organization, and SoftwareAgent. The existing type colors already treat `Tool` as an agent, and the AGL document contains one.

On `fixtures/minimum-elements.spdx.json`, `enriched-app` and `enriched-lib` are round rectangles, and `src/main.c` and `src/util.c` are rectangles. Apache-2.0 and MIT are tags. Example Maintainer, Example Supplier Inc., and example-sbom-generator 1.0 are ellipses, and CreationInfo is the small diamond. The `software_Sbom` element stays an ellipse of the other band.

Labels keep the light halo in the normal, faded, selected, parent, and collapsed states.
