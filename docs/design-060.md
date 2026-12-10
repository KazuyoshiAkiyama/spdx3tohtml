# Graph renderer and page design for round 060

Round 060 replaces the graph renderer of the generated page with Sigma.js and rebuilds the page around a full-viewport graph, a depth control, and separate View and Edit modes. The version stays 0.1.0. This document says how each decision of the round is realized, what it supersedes in `docs/design-030.md` and `docs/spec.md`, and where it departs from the UX report of 2026-12-09.

The inputs are the decision dossier of the round and the UX report `intuitive-graph-tool-ux-20261209-0211`. The dossier fixes the decisions, so this document does not reopen them. The report ranks its recommendations P0, P1, and P2, and the section "Conflicts with the UX report" lists each one that this round does not follow.

## What this round supersedes

The following parts of `docs/design-030.md` no longer describe the page.

- The section "Boxed mode" is withdrawn. The page has no compound nodes, no Boxes checkbox, and no collapse cue. The owner approved dropping the mode.
- The section "Renderer" is replaced by "Renderer" below. Cytoscape.js, cytoscape-dagre, and cytoscape-expand-collapse leave the bundle.
- The section "Overlay order" is replaced by "Page layout" below.
- In "Node shapes", size no longer follows degree in the human view. The shapes, the colors, and the tier rules stay.
- The list "Not in this round" is closed for drag-to-connect, undo and redo, the drill-down trail, and depth as the size cue. The minimap and the animated layout stay out.

The sections "Modes", "Popup", "Bulk relationships", and "Edge colors" of that document stay in force, except that every mention of Boxes is void.

`docs/spec.md` is updated in the same commits as the code. Its statements about Cytoscape.js, about Boxes, about deleting an element without touching its relationships, and about the missing undo history are replaced.

## Renderer

The graph is drawn by Sigma.js 4 on a graphology graph. The dossier names Sigma v3 in its engineering notes, because v4 was an alpha when those notes were written. Sigma 4.0.0 was published on 2026-10-08 and 4.0.6 is the `latest` tag on npm on 2026-12-09, so the round takes v4. That choice changes one note: a shape is a signed-distance function that the library compiles into its node program, and it is not a hand-written node program.

A spike built Sigma 4.0.6 into one inline script under the page's Content Security Policy and opened it in headless Chromium. The seven shapes drew, a click picked the node under the pointer, and the bundle held neither `new Function(` nor `eval(`. The bundle test keeps guarding those two strings.

### Shapes

Each tier keeps its shape, and the table below maps the shape to its Sigma source.

| Tier | Shape | Source |
| --- | --- | --- |
| Primary | round rectangle | `sdfSquare` with a corner radius |
| File | rectangle | `sdfRectangle` |
| License | tag | custom signed-distance function |
| Agent, record | circle | `sdfCircle` |
| Creation | diamond | `sdfDiamond` |
| Build | hexagon | custom signed-distance function |
| Relationship | rhomboid | custom signed-distance function |

A custom shape is a GLSL function of the form `float sdf_name(vec2 uv, float size)`. The three custom shapes are short, and each one is a constant in `src/app/shapes.ts`. The legend and the palette draw the same seven outlines as inline SVG, so a shape means the same thing in the canvas, the legend, and the palette.

### Edges

An edge keeps the color of its relationship type and ends in an arrow. A provenance edge is dashed and a property edge is dotted, as before. Both come from one dashed layer whose dash and gap lengths are edge attributes, so a solid edge is the same layer with a gap of zero. Two relationships between one pair of nodes are drawn as curves that spread apart, which keeps a declared license and a concluded license distinguishable.

An edge carries no text. The round first drew a label on the selected edge and on the edges of the selected node, and a later fix removed those labels: the color names the type, the legend lists the colors, and the inspector shows the type of a selected edge.

### Sizes and the camera

Node sizes are in layout units, not in screen pixels, so a node covers the same share of the layout at every zoom. As a result, a fitted large graph has small nodes. A label is text of one size, 12 pixels, at every zoom, so labels crowd as the camera moves out. The section on node labels describes which of them are drawn.

The page fixes the bounding box that Sigma normalizes. When the layout is smaller than the canvas, the box is the size of the canvas and starts at the top-left node, so a small graph is drawn at its natural size from the top left. Without that box, a two-node document would be magnified until two nodes filled the canvas. When the layout is larger than the canvas, the box has the aspect ratio of the canvas and the graph is fitted.

Camera rotation is off. Zoom in, zoom out, and Fit animate the camera.

### Selection and hover

A selected node gets a light backdrop behind the node and its label. The selected neighborhood keeps its colors, and everything else is faded, not hidden. The label of the selected node is always drawn. A neighbor's label is drawn where it collides with no label that ranks before it. Hovering a node shows its label and nothing else, so hover stays a preview.

### Box selection

Sigma has no box selection, so the page implements it from its own geometry. While Box select is on, a transparent layer above the canvas takes the pointer events. On release, the page converts the position of every drawn node to viewport coordinates and keeps the nodes inside the rectangle. It reads no selection state from the renderer, which is the lesson of the earlier defect in which the page read a half-updated selection.

A press and release that moves less than four pixels is a click. It selects the nearest node within reach, or clears the selection when there is none. The function that decides which nodes are inside a rectangle is pure and has a Node test. The browser smoke test drags a real rectangle and then runs Relate, so the whole path is exercised.

### Layout

Layouts stay outside the renderer. `src/app/layout.ts` takes the elements, a layout name, and a flow direction, and returns one position per node. It imports no renderer, so the Node tests call it directly.

- Hierarchy runs `@dagrejs/dagre` with `rankdir` set to the flow direction. The SpdxDocument is raised to the first place of its rank, as before. A long rank is then folded, as described below.
- Radial places each node on a ring whose radius is its depth. A ring grows when its nodes would overlap.
- Detail places the incoming neighbors, the center, and the outgoing neighbors in three bands along the flow direction.
- Above 2,000 drawn nodes, hierarchy and radial give way to depth columns: each depth is one column, or one row in portrait, filled in document order. That placement is linear in the number of nodes.

A rank that holds many nodes is folded into lanes. A package with 300 files puts 300 nodes on one rank, and the layout becomes a strip 300 nodes long: the fit shrinks every node to a dot, no label is drawn, and a few wheel steps land in empty space. The owner reported exactly that on the rich sample. The capacity of a lane is the square root of twice the node count when the graph flows left to right, and the square root of the node count divided by 2.5 when it flows top to bottom, and never less than 8. A rank over the capacity is split into lanes of equal length, side by side along the flow, and the later ranks move along to make room. Dagre had spread the other ranks along the strip, so after a fold every rank is packed toward the start: its nodes keep their order, and no gap between two of them stays wider than one pitch. A graph with no rank over the capacity keeps the positions that dagre gave it. The depth columns are folded the same way. The rich sample was 4,200 by 18,700 layout units before the fold and is 4,200 by 2,800 after it.

The flow direction follows the canvas. A canvas that is wider than it is tall flows left to right, and a taller canvas flows top to bottom. The binding watches the size of its container and runs the layout again when the direction changes.

### Module boundary

Sigma reads `WebGL2RenderingContext` when its module loads, so Node cannot import it. `src/app/graph.ts` is therefore the only module that imports Sigma, and `src/app/main.ts` passes its `attachSigma` function to `mount`. The Node tests pass their own function, as they already do. `mount` no longer has a default renderer.

## Depth

Depth is the distance of a node from the SpdxDocument, and `src/model/depth.ts` computes it from the drawn graph of the human view with no filter applied.

1. Each SpdxDocument node is a root at depth 0. When the document has none, each node with no incoming edge is a root.
2. A breadth-first search follows edges from source to target. The first node that reaches another becomes its parent in the depth tree.
3. A second search starts from the nodes already reached and follows edges in either direction, so an agent that only points at the document still gets a depth.
4. A node that is still unreached belongs to a component with no link to a root. The lowest-numbered node of that component gets depth 1, as if the document contained it, and the search continues from there.

Rule 4 is the documented fallback for unreachable nodes. For example, a license that no relationship mentions is drawn at depth 1 beside the document's direct children.

### Level of detail in the human view

The size of a node in the human view is its tier size multiplied by a depth factor: 1 at depth 0 and 1, then 0.85, 0.72, 0.62, and 0.55 from depth 5 on. Degree no longer changes the size in that view, because one visual variable should not carry two meanings.

At the fitted camera, a label is eligible when the node's depth is 2 or less. Each halving of the camera ratio makes one more depth eligible. The selected node, its neighbors, and a hovered node are eligible at every zoom. While a node is selected, only that node, its neighbors, and a hovered node are eligible.

### Node labels

Two node labels never overlap. The first version left the choice to Sigma, whose label grid limits the number of labels in each screen cell. That grid does not compare label boxes, so two long file names in neighboring cells were drawn on top of each other, and the page had forced the labels of a whole selected neighborhood past the grid. The owner reported labels stacked until they could not be read.

The page now chooses the labels itself, in `src/app/labels.ts`, a module with no renderer in it. After each frame the binding gives it the eligible nodes that are in the viewport, each with its position and radius in pixels and the measured width of its text. The module takes them in priority order and draws a label only where its box, with 3 pixels of clear space, touches no box that is already drawn. A label that loses is not drawn. It is never moved and never stacked. The order is: the selected node, the hovered node, the neighbors of the selection, and then every other node, the shallower first and, at one depth, the better connected first. The first label in that order has nothing to collide with, so the label of the selected node is always drawn.

The binding passes the result to Sigma through the node reducer: a chosen label is `visible`, which also takes it out of Sigma's grid and its size threshold, and every other label is `hidden`. When the choice differs from the last frame, only the changed nodes are drawn again. The rule holds in both views and at every size of the canvas, because it works on pixels and not on the layout.

The label box follows Sigma's placement: below the node, centered, 5 pixels from the node's radius, 12 pixels tall, with 2 pixels of background on each side. The text is measured on a 2D canvas in the same font.

The binding exposes the boxes it drew as `labelBoxes()` on the graph container. The browser smoke reads them, zooms with the wheel in both views and on both viewports, and fails if two boxes overlap at any step. The unit tests check the choice directly: for a dense column at nine zoom levels the drawn set is free of collisions.

Two things are not covered. A label can run under the legend, the depth control, or the property card, which are drawn above the canvas. A label is centered under its node, so the label of a node at the left edge of the fitted graph can be cut by the edge of the stage.

The pure graph view keeps degree as the size cue and makes every label eligible. The detail graph does the same.

### Depth limit

The depth limit is the largest depth that is drawn. A node below the limit is not drawn, and its nearest drawn ancestor in the depth tree shows a `+N` badge, where N counts every node hidden under it. An edge with a hidden end is not drawn.

The reduction is a pure function over the elements, and the layout then runs on the reduced set. The alternative was to lay the whole graph out once and hide nodes in the renderer. That alternative keeps every position fixed while the limit moves, but it lays out every node of a large document before the first frame, which is the cost the dossier measured. Laying out the reduced set is what lets a large document open quickly.

A person can open one collapsed node without moving the limit. The property card of a node with collapsed children offers "Expand +N", which draws up to 100 of them. When more remain, the card offers the button again with the number that the next press draws, so an expansion is never truncated silently.

An expansion can be restricted to one relationship type and one direction. SPDX has 59 relationship types, and an expansion over all of them floods the scene. When the collapsed children hang on the node by more than one relationship, the card shows a list beside the button: "Any relationship (342)", then one entry for each type and direction with its count, such as "contains → (120)" for a relationship that leaves the node and "← generates (3)" for one that arrives. The button then draws only the children over the chosen relationship, 100 at a time as before. A child that hangs by two relationships is counted under both. The list is built from the relationships of the collapsed children, so it never offers a type that would draw nothing.

Selecting a hidden object from the table or from a validation row pins it and the ancestors below the limit, and a pinned node is drawn clear. The expansions and the pins are cleared when the limit moves.

### Fading depth

The depth value is a real number. Let `D` be the value, `n` its whole part, and `f = D − n` its fraction.

- A node at a depth up to `n` is clear.
- A node at depth `n + 1` is a ghost while `f` is above 0: it is drawn faded, without a label, and out of reach of the pointer. At a whole value there is no ghost, and depth `n + 1` is not drawn at all.
- A deeper node is not drawn.

The frontier is the deepest depth that is drawn: `n` at a whole value, and `n + 1` otherwise. A node past the frontier is counted in the `+N` badge of its nearest drawn ancestor, so the badges sit on the ghosts while there are ghosts, and each badge fades with its node. An edge takes the opacity of its fainter end, so the edges that reach a ghost fade with it. The count line, the legend, and the selection count only the clear nodes.

The opacity of a ghost is `f ^ 2.2`, not `f`. Perceived brightness grows as a power of intensity with an exponent near 0.33 to 0.5 (Stevens' power law). A linear ramp of alpha therefore looks front-loaded: most of the change that a person sees comes early in the travel of the control. Raising the fraction to the gamma exponent 2.2, as gamma correction does, makes the perceived change about even along the travel. The exponent is the constant `GHOST_FADE_GAMMA` in `src/model/depth.ts`, and `levelOpacity` is the one function that maps a depth and a depth value to an opacity. The entrance easings of motion guidelines, such as an ease-out curve, do not apply: they shape a change over time, and this change follows the position of the control.

This model replaces a fog band that ghosted up to two depths below the limit at every value, with an opacity that fell with the distance from the value. The band is now exactly one depth, and only the fraction drives it.

While the control is dragged or wheeled, the depth value is a fraction. A new layout runs only when the value reaches or leaves a whole depth, because only then does the set of drawn nodes change. Between two whole depths the page passes the value to the renderer, which redraws with the new opacity and keeps every position. A value within rounding error of a whole depth counts as that depth. On release, or 200 ms after the last wheel notch, the value settles on the nearest whole depth. Only the settled depth is announced and recorded for undo.

The limit applies to the human overview with no filter. While a search or a type filter is active, the graph shows the matches and their neighbors at any depth, and the control is disabled. The pure graph view and the detail graph also disable it.

### Reduced start

The scene budget is 1,000 nodes. A document whose human view has more nodes than the budget opens at the largest limit whose clear nodes fit the budget, and never below 1. The first working value was 300. The budget replaced it after a survey of Neo4j's graph tools, which never draw a whole large graph and start scenes on the order of 1,000 nodes. The count line states the reduction, for example "Showing 120 of 4,312 nodes · depth 2".

### The depth control

The depth control is a vertical slider on the left edge of the graph. Each step is a layer-stack glyph: one layer for depth 1, one more layer for each step, and a full stack for All. The shallow end is at the top. The control shows no numbers, and its `aria-valuetext` reads "Depth 2 of 5" or "All depths".

The control has `role="slider"`. A click or a tap on a step selects it, and the arrow keys, Home, and End move it by whole depths. A drag along the track moves a thumb continuously and settles on the nearest step at release. A wheel notch over the control moves the value by a quarter of a depth. The graph follows each change at once.

A document deeper than seven levels shows steps 1 to 7 and All, because a longer column would not fit a phone screen. The wheel still reaches the levels between 7 and All, and the thumb then rests on the last numbered step.

The deepest level draws the same graph as All, so it has no step of its own: a document of depth 5 shows steps 1 to 4 and All.

The wheel changes the depth in two places. Over the control, each wheel notch moves the value a quarter of a depth. Over the canvas, a wheel notch with Alt held moves one whole step, and the page stops Sigma from zooming on that event. A plain wheel over the canvas zooms. Both paths end in the same function as a click on a step, so the thumb always shows the depth that is drawn. Over the control a notch toward the bottom goes deeper, because the deep end is at the bottom. Over the canvas a notch upward goes deeper, because the same notch without Alt zooms in.

## Page layout

The graph page was the first screen in this round. Since round 070 the page opens on the table, as `docs/design-070.md` says, and the rest of this section still describes the graph page. Its stage fills the viewport under the header, and the fitted graph, the legend, the counts, and the search field are visible before any interaction.

```text
+--------------------------------------------------------------------+
| Menu | title | Table Graph | search | View Edit | Undo Redo | Save  |
+--------------------------------------------------------------------+
| counts, showing X of Y | trail | Human Graph | zoom | box select     |
+----+-----------------------------------------------+---------------+
| d  |                                               | property card |
| e  |                 graph stage                   | (View)        |
| p  |                                               | or properties |
| t  | legend                                        | panel (Edit)  |
| h  |                                               |               |
+----+-----------------------------------------------+---------------+
```

### Navigation

The header holds the primary controls, and each is visible on every page: the Table and Graph segmented control, the search field, the View and Edit segmented control, Undo and Redo, Save JSON-LD, and Save HTML. An unsaved mark sits beside the save buttons in both modes.

Menu is the first control of the header and carries the word "Menu". It holds only secondary items: the type filter, the layout, the language, the switch for the details panel, which holds the inspector and the validation lists, About, and Shortcuts. No primary function is reachable only through Menu.

The Human and Graph switch, the zoom buttons, and Box select stay in the graph toolbar, because they act on the canvas.

### Legend and counts

The legend has two parts. The first lists the element types that are drawn, each with its shape, its color, its name, and its count. When the scene holds fewer nodes of a type than the view does without a filter and without a depth limit, the count is a pair such as "120 / 3,402": the nodes drawn, then the nodes in the view. The pair shows how much the depth limit, an expansion cap, or a filter hides. A type that is drawn in full shows one number. The drill-down graph shows one number, because its neighborhood has no whole to compare with. Clicking a type row sets the type filter to that type, and clicking it again clears the filter. The second part lists the relationship types on the canvas with their colors, as before.

The count line gives the nodes and edges that are drawn and the objects that match out of the total. It adds the depth when a limit is active.

### Empty states

When the document has no object, the stage says so. When a search or a type filter matches nothing, the stage names the filter and offers a button that clears it.

### The detail surfaces

In View mode the property card is the detail surface of the graph page. It overlays the right side of the stage and does not take width from the graph. The card gains "Show in table" and, for a node with a badge, "Expand +N".

The side panel holds the inspector and the validation list. It is shown in Edit mode, on the Table page, and when the person turns it on from Menu or from the card's Edit button. Otherwise the graph has the whole width.

Below 720 pixels of width the card is a sheet at the bottom of the stage, and the side panel stacks under the page.

### Drill-down

Drill-down keeps a trail. The trail starts at "Graph" and adds one entry per drilled element, for example "Graph › base-files › etc/fstab". Each entry is a button that returns to that level, and Back returns one level.

Entering the first level saves the overview's selection and camera. Returning to the overview restores both. Back is navigation and is separate from Undo, although a drill is also recorded in the history.

## Modes

The page has a View mode and an Edit mode, and View is the default.

The mode is signalled in four ways, which exceeds the two the dossier requires.

- The View and Edit segmented control in the header shows the active mode as the filled segment.
- The header strip and the frame of the stage use the accent color in Edit mode.
- The palette and the edit toolbar exist only in Edit mode, and the inspector's fields are editable only in Edit mode. In View mode the fields are read-only.
- In Edit mode the selected node shows a connect handle, and the pointer over the canvas is a crosshair.

An edit attempted in View mode changes nothing and shows a notice that is not modal: "You're in View mode" with a "Switch to Edit" button. Typing into a read-only field, pressing Delete with a selection, and opening a create dialog all count as attempts.

Switching the mode never changes the document, the selection, or the history.

### Palette

The palette is a column on the left of the stage in Edit mode. It lists every class that the page creates as a node, under a heading for its profile, and draws each with the legend's shape, color, and name. A filter field above the list narrows it by class name or profile name, and the list scrolls.

The list is not written by hand. `src/model/catalog.ts` derives it from the bundled SPDX 3.0.1 schema: a class is in scope when the schema lets a document instantiate it, when it is a subclass of `Element`, and when it belongs to one of the major profiles, which are Core, Software, Simple Licensing, Expanded Licensing, AI, Dataset, Build, and Security. The schema marks a class as instantiable by giving it a definition of its own beside its property definition. The Extension profile is out of scope, because its classes carry no fixed properties to edit, and "Other type" still creates them.

| Profile | Classes in the palette |
| --- | --- |
| Core | `Agent`, `Annotation`, `Bom`, `Bundle`, `Organization`, `Person`, `SoftwareAgent`, `SpdxDocument`, `Tool` |
| Software | `software_File`, `software_Package`, `software_Sbom`, `software_Snippet` |
| Simple Licensing | `simplelicensing_LicenseExpression`, `simplelicensing_SimpleLicensingText` |
| Expanded Licensing | `expandedlicensing_ConjunctiveLicenseSet`, `expandedlicensing_CustomLicense`, `expandedlicensing_CustomLicenseAddition`, `expandedlicensing_DisjunctiveLicenseSet`, `expandedlicensing_ListedLicense`, `expandedlicensing_ListedLicenseException`, `expandedlicensing_OrLaterOperator`, `expandedlicensing_WithAdditionOperator` |
| AI | `ai_AIPackage` |
| Dataset | `dataset_DatasetPackage` |
| Build | `build_Build` |
| Security | `security_Vulnerability` |

Three groups of classes are not in the palette.

- Abstract classes. The schema does not let a document instantiate `Element`, `Artifact`, `ElementCollection`, `software_SoftwareArtifact`, `simplelicensing_AnyLicenseInfo`, `expandedlicensing_License`, `expandedlicensing_ExtendableLicense`, `expandedlicensing_LicenseAddition`, `security_VulnAssessmentRelationship`, or `security_VexVulnAssessmentRelationship`. Their properties still reach the page through their subclasses.
- Individual-only classes. The schema accepts `IndividualElement` and `expandedlicensing_IndividualLicensingInfo`, but the specification gives them meaning only through its named individuals: `NoneElement`, `NoAssertionElement`, `expandedlicensing_NoneLicense`, and `expandedlicensing_NoAssertionLicense`. A document refers to those by name and does not create them, so the palette does not create the classes.
- Relationship classes. `Relationship`, `LifecycleScopedRelationship`, and the ten `security_…VulnAssessmentRelationship` classes need two ends, so the connect interaction creates them. See "Connecting".

A created element is schema-valid before the user fills it in. Besides a new `spdxId` and the `creationInfo` link that other elements of the document use, it carries every property that the schema requires of its class, with a placeholder value of the right kind.

| Kind of required property | Placeholder |
| --- | --- |
| Text | `TODO`, and `NOASSERTION` for a license expression |
| IRI | `urn:spdx:spdx3tohtml:todo` |
| Number | The schema minimum, or 0 |
| Boolean | `false` |
| Enumeration | `noAssertion`, `none`, or `other` when the enumeration has one of them, and its first value otherwise. `security_decisionType` has none of them and starts as `track` |
| Reference to an element | The selected element when it is of the wanted class. Otherwise a named individual when the wanted class has one, and `urn:spdx:spdx3tohtml:todo` when it has none. |

The rule for a reference makes the common case one click: with a package selected, clicking `Annotation` creates an annotation whose `subject` is that package. A license set, which needs two members, gets the two license individuals, because two equal members would collapse into one in JSON-LD.

Clicking a type, or dragging it onto the canvas, creates an element of that type at once. The new element is selected, and the name field of the inspector takes the focus. The element is created with the name "New" followed by its type, because an element without a name has no name field to focus, and that name is selected so that typing replaces it. The drop position is ignored, because the layout owns every position.

The last palette entry, "Other type", opens the element dialog, which accepts a type name as free text. It stays because `docs/spec.md` promises that a type from an extension profile can be created.

### Connecting

A relationship is created by connecting two nodes, in either of two ways that share one implementation.

- Drag: press the connect handle of the selected node and drag to a target.
- Click: click the connect handle, then click a target. This path needs no drag, so it works by tap.

While a connection is pending, the page finds the node nearest the pointer from its own geometry and asks `legalRelationshipTypes` which types may run from the source to that target. A target with a legal type gets a green ring. A target with none gets a red ring and the text "Cannot connect".

On release over a legal target, the result depends on the number of legal types. One type of the plain `Relationship` class creates the relationship. Several types open a chooser at the drop point, which lists them with the common ones first and has a filter field.

The chooser also has a class field, which starts on `Relationship`. It lists every relationship class that is legal for the pair. `LifecycleScopedRelationship` takes any type that `Relationship` takes. Each assessment class takes one type, which the specification fixes: the four VEX classes take `affects`, `doesNotAffect`, `fixedIn`, and `underInvestigationFor`, and the CVSS, EPSS, exploit-catalog, and SSVC classes take `hasAssessmentFor`. Those types run from a `security_Vulnerability`, so the assessment classes appear only when the source is one. Choosing a class narrows the type list to the types of that class. The created relationship carries the required properties of its class with the placeholders of the palette, so a CVSS assessment starts with score 0 and severity `none`. Release over an illegal target, or over the background, creates nothing. Escape cancels a pending connection.

### Legal relationship types

`src/model/relationship-rules.ts` holds one rule per relationship type: the class the `from` end must be and the class the `to` end must be. A type is legal for a pair when the source is of the `from` class and the target is of the `to` class, where the class test walks the schema's parent chain.

The JSON Schema does not carry these constraints, so the table is written from the wording of the SPDX 3.0.1 `RelationshipType` vocabulary. A type whose description names no class is `Element` to `Element`. The rules that narrow a type are the following.

| Types | From | To |
| --- | --- | --- |
| `affects`, `doesNotAffect`, `fixedIn`, `hasAssessmentFor`, `underInvestigationFor` | `security_Vulnerability` | `Element` |
| `coordinatedBy`, `exploitCreatedBy`, `fixedBy`, `foundBy`, `publishedBy`, `reportedBy`, `republishedBy` | `security_Vulnerability` | `Agent` |
| `hasAssociatedVulnerability` | `Artifact` | `security_Vulnerability` |
| `hasConcludedLicense`, `hasDeclaredLicense` | `software_SoftwareArtifact` | `simplelicensing_AnyLicenseInfo` |
| `hasAddedFile`, `hasDeletedFile` | `Element` | `software_File` |
| `hasInput`, `hasOutput`, `hasHost` | `build_Build` | `Element` |
| `invokedBy` | `Element` | `Agent` |
| `usesTool` | `Element` | `Tool` |
| `delegatedTo` | `Agent` | `Relationship` |
| `serializedInArtifact` | `SpdxDocument` | `Artifact` |

The table answers for every pair of classes, because a type that it does not narrow falls back to `Element` to `Element`. That fallback is deliberate: the specification words most types without naming a class, and a rule that the specification does not state would refuse documents that are valid. `test/catalog.test.ts` checks every relationship of the rich sample against the table.

Three further rules apply to every type. Both ends must be elements with an `spdxId`, so a CreationInfo is never a legal end. A node cannot connect to itself. A type that already connects the pair in that direction as the same relationship class is not offered again, so a CVSS assessment and an EPSS assessment of one pair can coexist.

An element whose type is not in the schema is treated as an `Element`, so an extension type can still take the general relationship types. The create-relationship dialog and Relate keep the full enumeration, because they are the paths for a case the table does not foresee.

### Properties panel

In Edit mode the side panel answers what the selected object is. It shows the type as a badge that cannot be edited through the palette, the editable properties, the relationship counts with their consequences for a delete, and the actions for the selection: drill down, show in table or graph, and delete. It has no control for color, size, or shape, because the type decides those.

Below the properties that the object has, the panel lists the fields that the schema gives its class and that the object lacks, each as a button. The list comes from the schema through `classFields`, with the fields of the class first and those of each ancestor after. The properties of `Element` and `ElementCollection` are left out of the buttons, because every element has them and the free-form add row reaches them. A button adds the field with an empty value of the right JSON kind, so the matching editor opens: a text area for text, a number field for a number, a checkbox for a boolean, and JSON for a list. The tooltip of a button names the class that declares the field and the kind of its value.

The property card shows the same schema fields as core fields. The card first shows the fields that it formats in its own way, then the best-known profile fields in a fixed order, and then every other field of the class in schema order. A field whose value is a reference shows the name of the element it refers to.

### Delete

Deleting an element also removes the references that would dangle. A relationship whose `from` is the element is removed. A relationship that lists the element in `to` loses that entry, and it is removed when no entry is left. Properties of other objects that name the element are left as they are, and the page says how many there are.

The delete states its consequence before it happens. When the delete touches no other object, it runs at once. When it removes or changes a relationship, the page asks for confirmation with the counts, for example "Delete base-files. This also removes 12 relationships and changes 1." After the delete, a status line repeats what was removed. The delete is one step in the history, so one Undo brings back the element and its relationships.

This supersedes the rule in `docs/spec.md` that a delete leaves every relationship in place.

## Undo and redo

Undo and Redo are buttons in the header, and they cover view operations as well as edits.

A history entry is a snapshot of the document and of the view state that an operation can change: the search text, the type filter, the layout, the Human or Graph choice, the depth limit, the expanded nodes, the drill-down trail, and the selection. The document is an immutable value that shares structure between versions, so a snapshot costs one reference per field.

An entry is recorded before each of these operations: an edit, a change of the search text or the type filter, a change of layout or of the Human and Graph choice, a change of depth, an expand, and a drill or a return. A change of selection alone, a camera move, a page switch, a mode switch, and a language switch record nothing.

A drag of the depth control records one entry for the whole drag. The history keeps 100 entries. Ctrl+Z and Ctrl+Shift+Z, or Ctrl+Y, do the same as the buttons when the focus is not in a text field, where the browser's own undo applies.

The history lives in memory and is not written into the saved HTML or into the SPDX document. The unsaved mark compares the document with the one last saved, so undoing back to the saved document clears the mark.

## Interaction rules

Every core task has a path that uses only a click or a tap.

| Task | Click or tap path |
| --- | --- |
| Inspect a node | click the node, read the card |
| Drill down, go back | card button, trail button |
| Open a collapsed node | card button "Expand +N" |
| Change depth | click a step of the depth control |
| Create an element | click a palette type |
| Connect two nodes | click the handle, click the target, click a type |
| Delete | button in the properties panel |
| Zoom and fit | buttons in the graph toolbar |

Hover, the wheel, drag, double-click, and the keyboard are accelerators. Sigma's node picking gets a padding of six pixels, and the page's own nearest-node search uses a reach of 24 pixels, so a small node is still easy to hit on a phone.

## Interface text

Every new string has an English and a Japanese entry in `src/app/i18n.ts`. The catalog type already makes a missing Japanese key a compile error. SPDX type names and relationship type names are shown as the document spells them in both languages.

## Security

The Content Security Policy of the generated file does not change. Sigma draws with WebGL and renders its labels from a glyph atlas that it builds on a canvas, so it needs no image, font, or worker source. The page does not use Sigma's label attachments, which would create object URLs. The `+N` badges are drawn by the page on a canvas layer above the stage. A badge shrinks to a dot while its node is drawn smaller than seven pixels, so the badges of a fitted large graph do not cover it.

Text from the document still reaches the page only through `textContent`, an input value, or a canvas text call.

## Conflicts with the UX report

The report's P0 recommendations are all followed. The differences below are in P1 and P2, apart from the first, where the dossier and the report disagree.

- Phone navigation. The report prefers a bottom tab bar on a phone. The dossier fixes a labelled Menu at the top left with the primary controls visible beside it, and the dossier wins. The header wraps on a narrow screen and keeps every primary control visible.
- Minimap, P1 item 12. Not built in this round. Fit is one button away, and the depth control already reduces the graph that has to be overviewed.
- Legend as a multi-type filter, P1 item 10. The legend sets the single type filter the page already has. Toggling several types at once is not built.
- Okabe-Ito palette, P1 item 10. The family colors and the edge colors of `docs/design-030.md` stay, because the tests, the examples, and the documentation name them. Shape and name repeat every color cue, which is the report's requirement behind the palette.
- Animated layout changes, P2 item 14. The camera animates, and the nodes do not. A depth change re-runs the layout and fits the result.
- Phone editing, P2 item 13. The palette and the properties panel stack under the stage on a phone. They do not become bottom sheets, and the verb set is not reduced.
- Context menus. The report allows them as a duplicate layer. The page has none, so no verb is hidden in one.
- Inline rename by double-click, section 7.3. A double-click zooms, as Sigma does by default. The name is edited in the properties panel, which takes the focus when an element is created.

## Planned for the next round

The survey of Neo4j's graph tools gave five practices that fit this page. Three are built: the scene budget with the capped expansion, the expansion by relationship type, and the two legend counts. Two are planned and not built.

- Aggregated parallel relationships. In the human view, several relationships between the same two nodes become one edge that carries their count, and selecting it lists the relationships in the property card. A pair such as `hasDeclaredLicense`, `hasConcludedLicense`, and `dependsOn` then costs one edge at the fitted zoom. The pure graph view keeps every relationship, because there each one is a node of its own. The transform is a pure function over the graph elements, placed after the depth reduction.
- Shortest-path highlighting. With one node selected, a second selection highlights the shortest path between the two and fades the rest. With one node selected and no second, the path runs from the document root, which answers why a package is in the image. The search is a breadth-first walk over the drawn relationships that respects their direction, with a limit on its length.

The survey also sets three constraints on anything this page adopts. The page has no query language and no suggestion that is evaluated as code, because the Content Security Policy forbids `eval`. It fetches no style and no other resource. A layout that runs in a worker or from a blob URL is checked against the policy before it is adopted, because the policy has no worker source.

## Implementation slices

Each slice is one or more commits, and `npm run build`, `npm test`, and the browser smoke on the regenerated example pass at each commit.

1. Renderer swap. Sigma and graphology replace Cytoscape and its two extensions. Boxed mode and its state leave the model, the page, the catalog, and the tests. The layout module, the shapes, box selection from geometry, and the existing views work on the new renderer.
2. Navigation and pages. The header order, the labelled Menu with secondary items only, the full-viewport stage, the side panel rule, the two-part legend with counts, the empty states, and the drill-down trail with a restored camera.
3. Depth. The depth model, size and label level of detail, the depth limit with badges and expand, the reduced start, the vertical control, and both wheel paths.
4. Modes and editing. Undo and redo, the four mode signals, read-only fields in View, the palette that creates at once, the relationship rules, connecting by drag and by click, the chooser, and the cascading delete.
5. Major-profile coverage. The class catalog derived from the schema, the grouped palette, the valid skeletons, the class fields in the inspector and the card, the relationship classes in the chooser, and the rich sample with its coverage test.

The examples under `examples/` are regenerated in every commit that changes the bundle, because the smoke command reads them.
