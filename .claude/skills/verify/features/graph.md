# Graph page: views, depth, fade, and drill-down

The Graph page draws the document as a hierarchy that flows from the SpdxDocument at the top left. A user zooms and pans, limits the depth, expands a collapsed node, selects a node to read its property card, and drills down into one element and its neighbors.

## Sub-features

- `graph-views` offers Human, where a relationship is an edge, and Graph, where every element is a node, each Relationship included.
- `graph-layout` offers the hierarchy and the radial layout from Menu. The layout owns every position, so a node cannot be dragged.
- `graph-zoom` zooms with the wheel and with the In, Out, and Fit buttons, and pans with a drag of the background.
- `graph-edges` draws no text on an edge. The color names the relationship type, and a provenance edge is dashed.
- `graph-legend` lists the drawn types with shape, color, and count, and the relationship colors of the view. Clicking a type sets the type filter, and clicking it again clears the filter.
- `graph-card` opens a property card for the selected node: name, type, core fields, and relationship counts, with Expand, Drill down, Show in table, Edit, and Close. The card of an element of the document is not shown while the details panel is beside the graph and unfolded, as in Edit or with the panel switched on in Menu, because the panel shows the same element. The panel then offers Expand as `[data-role="inspector-expand"]`. The card opens when the panel goes or is folded, for example on the switch back to View. The card of an element outside the document is shown beside the panel, which cannot show it.
- `graph-label-place` draws the label of a node below it. Where the left edge of the stage, the depth control, or the right edge would cut or cover the label, it is drawn to the right or to the left of the node. A label that fits in none of the three places takes the widest one, and its text is shortened in the middle.
- `depth-limit` hides the nodes below the chosen depth. The nearest drawn ancestor carries a `+N` badge that counts them.
- `depth-fade` draws the depth after the whole part of the depth value as ghosts while the value has a fraction: faded to the fraction raised to 2.2, without labels, and not selectable. At a whole value it draws no ghost.
- `depth-input` sets the depth by a click on a step, the arrow keys, Home, and End in whole steps; by a drag; by the wheel over the control in quarter steps; and by Alt with the wheel over the canvas in whole steps.
- `depth-expand` draws up to 100 hidden children of a node from Expand in its card and offers the rest again.
- `graph-drill` replaces the graph with one element and its neighbors, at most 50 on each side, and adds a step to the trail. Back or a trail step returns to the previous graph with its camera and selection.
- `graph-scope` shows a chip for the package, the file, or the license that the table scoped the graph to. The chip reads `Package: <name>` for a package and `Scope: <name>` for the others, and it clears the scope. Back to the table, `[data-role="graph-return"]`, stands before the chip after a jump from the table and returns to the tab of the jump with the graph of before the jump behind it; `table.md` has its recipe.
- `graph-theme` draws the fill of a node by the family of its type, the label of a node and its halo, the backdrop of the selected node, and the `+N` badge with the CSS variables `--node-<family>` and `--graph-*` of the page, so a page written with `--theme` has a canvas in the colors of that theme. The color of an edge is the same in every theme. `cli.md` has the recipe.
- `graph-filter` shows, under a search or a type filter, the matches and both ends of each edge that touches one. The depth control is disabled then, and also in the Graph view and in drill-down.
- `graph-copy` copies the selected nodes with **Copy** (`[data-role="graph-copy"]`) or Ctrl+C, in View and in Edit. The text is a JSON-LD fragment: the `@context` of the document, an `@graph` of the nodes, the relationships whose source and at least one target are selected (the targets are cut to the selected ones), and the blank nodes that those objects use, and the key `spdx3tohtmlClipboard` with `{"version": 1}`. Elements of the Security profile and the SpdxDocument are left out, and the status line says how many.
- `graph-paste` pastes such a fragment with **Paste** (`[data-role="graph-paste"]`, Edit only), Ctrl+V, or the paste dialog when the browser does not let the page read the clipboard. Every `spdxId` is minted anew in the namespace of the target, references among the pasted objects are rewritten, and the pasted objects take the CreationInfo of the target (the first one of its graph, as a created element does). A reference to an element outside the fragment stays if the target has that id, and is removed and counted otherwise. A relationship that loses its source or all targets is skipped. A fragment of Security elements alone, and text that is not this format, are refused in `[data-role="bulk-status"]`, and the document is the same. The paste is one step of Undo and Redo, and it selects the new elements.

## How to get to it (user POV)

- Choose Graph in the header.
- Click a package name in the Packages tab, or Open graph in a row menu, to arrive with that package as the scope. Click the first cell of a Files or a Licenses row to arrive with that file or license as the scope, drawn with the elements one relationship away.
- Choose Show in graph in the row menu of another tab.

## Driving it with Playwright

Preconditions:

- `.claude/skills/verify/doctor.sh` exits 0.
- `VERIFY_DIR/agl.html` is freshly loaded in Chromium at 1280 by 800, and `[data-role="page-graph"]` was clicked. A `canvas` appears within 15 seconds.

Handles: `[data-role="graph-copy"]`, `[data-role="graph-paste"]`, `dialog[data-role="paste-dialog"]` with `paste-field`, `paste-ok`, and `paste-cancel`, `[data-role="view-human"]`, `[data-role="view-graph"]`, `[data-role="layout"]`, `[data-role="zoom-in"]`, `[data-role="zoom-out"]`, `[data-role="zoom-fit"]`, `[data-role="counts"]`, `[data-role="depth"]` with `role="slider"`, `aria-valuetext`, and `aria-disabled`, `[data-role="depth-step"][data-step=<n>]`, `[data-role="legend"]`, `[data-role="legend-type"][data-node-type=<type>]`, `[data-role="graph-popup"]` with `popup-title`, `popup-type`, `popup-expand`, `drill-down`, `popup-table`, `popup-edit`, `popup-close`, `[data-role="graph-back"]`, `[data-role="trail"]`, and `#graph-pane [data-role="scope-chip"]`. The nodes are drawn on a canvas and have no DOM element. The `#graph` element carries two functions for a harness: `labelBoxes()` returns the label boxes that are drawn, with their positions, `edgeLabels()` returns `{ rendered, labelled }`, and `depthLevels()` returns one entry for each depth in the scene with `depth`, `nodes`, `opacity`, `edges`, and `edgeOpacity`, where the opacities are the lowest that the renderer gave a node of that depth and an edge that ends there.

- **The whole recipe in one command.** Run `node scripts/browser-smoke.mjs "$VERIFY_DIR/agl.html" "$VERIFY_DIR/smoke"`. Its `labels` check zooms in both views and fails on overlapping labels and on a label that the edge of the stage cuts or the depth control covers at the initial fit, its `toolbar` check finds the view and zoom buttons, its `tablePage` check ends with a jump to a scoped graph, and its `card` check opens a property card and fails when the card leaves the stage, when the graph or the legend covers the card, when a long value does not open on focus, or when the legend covers the connect handle. It ends with `SMOKE OK`.
- **No text on an edge.** Evaluate `document.getElementById('graph').edgeLabels()`. It returns `rendered: false` and `labelled: 0`.
- **Depth.** Read the number of nodes from `[data-role="counts"]`. Click `[data-role="depth-step"][data-step="1"]`. The node count is smaller, and `aria-valuetext` of `[data-role="depth"]` names depth 1. Click the last step: the count is back.
- **Fade.** At depth 1, `depthLevels()` has no entry for depth 2. Send one wheel event with `deltaY: 100` to `[data-role="depth"]`, which moves the value a quarter step, and read `depthLevels()` at once, because the value settles after 200 ms: depth 2 has the opacity `fraction ** 2.2`, with the same `edgeOpacity`. At depth 2, depth 2 has opacity 1 and depth 3 has no entry.
- **Views.** Click `[data-role="view-graph"]`. The node count rises, because each Relationship is a node, and `[data-role="depth"]` has `aria-disabled="true"`. Click `[data-role="view-human"]`.
- **Card and drill-down.** Take a box from `labelBoxes()`, which has `id`, `side`, `left`, `top`, `right`, and `bottom` in pixels of the `#graph` element. Its node is about 10 pixels above the middle of its `top` when `side` is `below`, about 10 pixels left of its `left` when `side` is `right`, and about 10 pixels right of its `right` when `side` is `left`. Click there in View. `[data-role="graph-popup"]` opens with the name in `popup-title`. Click `[data-role="drill-down"]`: `[data-role="graph-back"]` is visible. Click it: the previous node count is back.
- **Copy and paste between pages.** Open `agl.html`, choose Graph, Edit, tick `[data-role="box-select"]`, and drag a box over the whole canvas. Click `[data-role="graph-copy"]`: `[data-role="clip-status"]` reads `Copied N elements and M relationships.` and the clipboard holds the fragment. Open `rich.html` in a second page of the same context, choose Graph and Edit, and click `[data-role="graph-paste"]`: the status reads `Pasted N elements and M relationships with new identifiers.`, and Save JSON-LD holds N + M new objects with `spdx3tohtml-` in their identifiers and one CreationInfo of the target. `[data-role="undo"]` takes all of them out at once. Write plain text to the clipboard and paste: the status says that the text is not a copy from spdx3tohtml, and the saved document is as before. The second page needs the clipboard permissions `clipboard-read` and `clipboard-write` of the context. Without a box pick, Copy takes the one selected node, so on a touch device a tap on a node is enough.
- **Legend filter.** Click a `[data-role="legend-type"]`. The node count falls to the matches and their neighbors. Click it again: the count is back.

`test/graph.test.ts`, `test/depth.test.ts`, `test/labels.test.ts`, and `test/view.test.ts` cover the elements passed to the renderer, the depth rules, and the label choice in Node, with a stand-in for the renderer.

## Gotchas

- The renderer is Sigma.js on WebGL. A headless browser without WebGL shows the notice that the graph cannot be drawn, and the table, the inspector, validation, and saving keep working. That notice on a normal browser is a failure.
- The graph is drawn when its page is first shown, so wait for the canvas after the first switch.
- A node has no DOM element. Reach it through `labelBoxes()` or through the table: select a row and choose Show in graph.
- A ghost looks like a faded node and does not answer a click. It exists only while the depth control is between two whole depths, so a settled page has none.
- Moving the depth clears what Expand drew. Setting a scope resets the depth and the expansions.
- Above 2,000 nodes every layout places each depth in one column, so a large document looks different from the samples. The hierarchy gives way to the same columns when its estimated cost passes 2,000, which a long chain crossed by long edges reaches with a few hundred nodes. `[data-role="counts"]` then ends with a sentence that says the layout was replaced. Both samples stay under the budget and are drawn by dagre.
- On a screen narrower than 720 pixels the property card is a sheet at the bottom of the graph.
