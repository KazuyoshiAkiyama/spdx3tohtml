# Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

> **Status.** This plan records each round as it was built, in order. A later round replaces parts of an earlier one, and the task text of the earlier round is not rewritten. `docs/spec.md` describes the page as it is now. The larger replacements are these: Sigma.js replaced Cytoscape.js and the Boxes mode was withdrawn (`docs/design-060.md`), the page opens on the table and the table has six tabs (`docs/design-070.md`), a delete cascades to relationships, undo and redo exist, an edge carries no text, and the model conformance check stands beside the schema validation (`docs/design-conformance.md`).

**Goal:** Ship the initial release of the `spdx3tohtml` command, which turns SPDX 3 JSON-LD into one self-contained HTML file that can browse and edit the graph, the table, and the detail inspector, validate with JSON Schema, and write JSON-LD again.

**Architecture:** A document stays an array of parsed JSON objects. An edit function copies only the object it changes and returns a new document. Vite makes a browser IIFE of the application and one CSS file. esbuild makes the command. The command embeds both assets with the input JSON in one HTML file. The page shell is Vue, compiled ahead of time so the bundle does not include the template compiler. Sigma.js draws the graph on a graphology graph, with dagre for the hierarchy positions. Tabulator draws the table in a browser. Validation uses Ajv 2020, precompiled to a standalone function at build time (`npm run generate-validator`), because the page Content Security Policy forbids the runtime code generation Ajv normally uses.

**Tech Stack:** Node.js 22 (`engines.node` is `>=22`), TypeScript ESM, `parseArgs` from `node:util`, `node:http`, `node:test`, Vite, esbuild, Vue 3 runtime, Sigma.js, graphology, dagre, Tabulator, Ajv 8 from `ajv/dist/2020`, and ES2022 output.

**Spec:** `docs/spec.md` (the plan is `docs/plan.md`)

## Constraints on the whole release

- The initial release meets acceptance criteria 1 through 10 in the plan. Only the JSON Schema validation from Phase 3 is pulled into that scope.
- JSON with no `@graph` is an input error, and no HTML is written.
- Unknown keys, extension profiles, `@context`, extra root keys, and the order of `@graph` are kept. The prototype of an object is `Object.create(null)`.
- Libraries used by the embedded application are inside the HTML. An element of the generated HTML must not have an `http:` or `https:` `src` or `href`.
- The application source does not use `innerHTML`, `insertAdjacentHTML`, or `document.write`.
- JSON embedded in a script replaces `<`, `>`, `&`, U+2028, and U+2029 with the Unicode escapes in the specification. Application JavaScript and CSS replace `</` with `<\/`.
- Hono is not a dependency. `--serve` uses `node:http` and listens only on `127.0.0.1`.
- A validation failure does not block saving. Ajv is compiled with `strict: false`. `strict: true` rejects the unmodified SPDX schema at `#/if` with `strictRequired`.
- The committed validator (`src/model/validate-spdx.generated.js`) is regenerated from the bundled schema by `scripts/generate-validator.mjs` whenever the schema changes. A bundle test keeps runtime code generation (`new Function`) out of `dist/app.js`.
- `--serve` and `-o -` cannot be used together. Standard output carries either the HTML document or the preview URL.
- The development tests depend on Node.js 24 running TypeScript directly.
- `--lang` is `en` or `ja`. The default is `en`. It chooses the interface catalog and does not change the SPDX document.

## Failures to look at first in review

- A property value that contains `</script>` or U+2028 must not close the data script early. The page-generation test checks the escaped text.
- A key named `__proto__` must not pollute `Object.prototype`. The parse test checks both the prototype and the key.
- An AGL extension key, and the `from` of a Relationship that was not edited, stay strings. The round trip and the adjacent-edit test check this.
- A Relationship whose end is missing from the document stays in the table and is not a graph edge. The AGL `hasDeclaredLicense` and `LifecycleScopedRelationship` objects are the check.
- Rewriting `spdxId` does not change `from` or `to` on other objects. The edit test checks this.
- Switching the interface language does not change the serialized SPDX document. The page test compares the embedded JSON, and the view test compares the document after a switch.

## File layout

- `src/model/json.ts` holds the JSON value types and the copy onto a null prototype.
- `src/model/document.ts` parses, serializes, reads identifiers, decides which objects are Relationships, and reads edge ends.
- `src/model/edit.ts` changes and deletes a property, adds an Element or a Relationship, assigns one relationship to many elements, and deletes an object.
- `src/model/query.ts` searches, limits by type, orders the table, and builds the filtered graph.
- `src/model/validate.ts` validates with Ajv and lists `relationshipType` values.
- `src/model/presentation.ts` colors nodes, chooses a node shape and size, converts the document to graph elements for the human view and the pure graph view, colors edges by relationship type, records node degree, formats the property card, collects the one-hop detail graph, and counts the Relationship objects that refer to an element. The page turns that count into a sentence.
- `src/html/escape.ts` and `src/html/page.ts` build the self-contained HTML. `page.ts` also names the `en` and `ja` language values.
- `src/app/i18n.ts` holds the English catalog and the Japanese catalog of interface strings.
- `src/cli/args.ts`, `src/cli/serve.ts`, `src/cli/run.ts`, and `src/cli/main.ts` are the command.
- `src/app/mount.ts`, `src/app/graph.ts`, `src/app/style.css`, and `src/app/main.ts` are the embedded application.
- `vite.config.ts` writes the application IIFE and the CSS into `dist/`. `scripts/build.mjs` writes the command into `dist/`. `index.html` is the Vite development page.
- `fixtures/example13.spdx3.json` is the official example. `fixtures/agl-base-files.spdx.json` is a complete AGL package document.
- `examples/agl-base-files.en.html` and `examples/agl-base-files.ja.html` are that AGL document rendered with `--lang en` and `--lang ja`.

## Work in the initial release

### Document model

The task creates these files.

- `src/model/json.ts`, `src/model/document.ts`, `src/model/edit.ts`, `src/model/query.ts`, `src/model/validate.ts`, and `src/model/presentation.ts` are created.
- `test/document.test.ts`, `test/edit.test.ts`, `test/query.test.ts`, and `test/validate.test.ts` are the tests.

The task exposes these interfaces.

- The task consumes nothing.
- The task produces these functions.
  - `parseDocument(text: string): SpdxDocument`
  - `serializeDocument(doc: SpdxDocument): string`
  - `graphOf(doc: SpdxDocument): JsonObject[]`
  - `elementId(obj: JsonObject): string | undefined`
  - `isRelationship(obj: JsonObject): boolean`
  - `endpoints(obj: JsonObject): { from: string[]; to: string[] }`
  - `setProperty(doc, index, key, value): SpdxDocument`
  - `removeProperty(doc, index, key): SpdxDocument`
  - `removeElement(doc, index): SpdxDocument`
  - `createElement(doc, input: { type: string; name?: string }, newId?: () => string): SpdxDocument`
  - `createRelationship(doc, input: { from: string; to: string[]; relationshipType: string }, newId?: () => string): SpdxDocument`
  - `visibleGraph(doc, filter: { query: string; type: string }): { nodes: number[]; edges: { index: number; source: number; target: number }[] }`
  - `orderedIndexes(doc, filter, sort: { column: SortColumn; direction: 'asc' | 'desc' }): number[]`
  - `validateDocument(doc): { instancePath: string; message: string; graphIndex: number | null }[]`
  - `relationshipTypeValues(): string[]`
  - `typeFamily(type: string): 'software' | 'security' | 'license' | 'agent' | 'document' | 'other'`

- [x] **Step 1: Write a failing test**

Cover the round trip of the official example and the AGL fixture, `__proto__`, keeping the shape of edge ends, a search for `fstab` that leaves only the file, the package, and one edge, and schema validation that returns no issues for both fixtures.

- [x] **Step 2: Run the test and see it fail**

Run: `node --test test/document.test.ts test/edit.test.ts test/query.test.ts test/validate.test.ts`

Expected: FAIL, because the modules are missing.

- [x] **Step 3: Implement the model**

An object is a Relationship when `type` is the string `Relationship`, or when a string type ends with `Relationship`. When `type` is an array, any element that meets the test makes the object a Relationship. The filtered graph seeds itself with matching non-Relationship objects, then adds both ends of each edge that touches a seed. The seed set is not updated while edges are being added.

- [x] **Step 4: Confirm the tests pass**

Run: `node --test test/document.test.ts test/edit.test.ts test/query.test.ts test/validate.test.ts`

Expected: PASS

- [x] **Step 5: Commit**

```bash
git commit -m "feat: keep SPDX documents as raw JSON objects"
```

### HTML and the command

The task creates these files.

- `src/html/escape.ts`, `src/html/page.ts`, `src/cli/args.ts`, `src/cli/serve.ts`, `src/cli/run.ts`, `src/cli/main.ts`, and `scripts/build.mjs` are created.
- `test/page.test.ts` and `test/cli.test.ts` are the tests.

The task exposes these interfaces.

- The task consumes `serializeDocument`, `parseDocument`, and `DocumentError`.
- The task produces these functions.
  - `renderPage({ title, css, js, documentJson, lang }): string`
  - `CONTENT_SECURITY_POLICY`
  - `run(argv: string[], io: CliIo, assets: { css: string; js: string }): Promise<number>`
  - `startServer(html: string, port: number): Promise<{ port: number; url: string; close(): Promise<void> }>`

The exit codes are 0, 1, 2, and 3, as the specification says. The default output name replaces a trailing `.json` or `.jsonld` on the input base name with `.html` and writes that file in the current directory. Standard input writes `spdx3tohtml.html`. Any other name gains an `.html` suffix.

The default HTML title is `spdx3tohtml`. `--lang <ja|en>` sets the `lang` attribute of the page, and the default is `en`.

- [x] **Step 1: Write a failing test**

Cover a name that contains `</script>` and U+2028 without breaking the script, a `<` in the title becoming a character reference, the absence of an `http:` `src` or `href`, the exit codes, and the CSP and 404 behavior of `--serve`.

- [x] **Step 2: Run the test and see it fail**

Run: `node --test test/page.test.ts test/cli.test.ts`

Expected: FAIL

- [x] **Step 3: Implement page generation and the command**

Serving returns 200 only for `GET /` and `GET /index.html`, and 404 for every other path. The CSP on the response is the same string as the `meta` element.

- [x] **Step 4: Confirm the tests pass**

Run: `node --test test/page.test.ts test/cli.test.ts`

Expected: PASS

- [x] **Step 5: Commit**

```bash
git commit -m "feat: embed a SPDX document in one HTML file"
```

### Embedded application

The task creates these files.

- `src/app/mount.ts`, `src/app/graph.ts`, `src/app/style.css`, `src/app/main.ts`, and `src/app/i18n.ts` are created.
- `test/view.test.ts` is the test.

The task exposes these interfaces.

- The task consumes the model, `renderPage`, and `relationshipTypeValues`.
- The task produces `mount(options): { getDocument(): SpdxDocument }`. The browser entry is `src/app/main.ts`.

The initial release opened on the graph, with the inspector beside the page and the table columns `type`, the identifier, `name`, and `relationshipType`. Since round 070 the page opens on the table, whose tabs and columns are in `docs/design-070.md`, and the inspector runs along the bottom of the table page. Graph and Table are separate pages. View is the default mode, and Edit is a header control. In a browser those rows are virtual. The layouts are a left-to-right hierarchy (`dagre`, the default) and a radial layout (`concentric`).

A new property is a string unless the person asks to store it as JSON, in which case the value is passed to `JSON.parse`. Invalid JSON does not update that property. `type`, `spdxId`, and `@id` have no delete button. Deletion removes the relationships that would be left without an end and rewrites the others, and it asks for confirmation only when a relationship is touched.

The interface strings live in the English catalog and the Japanese catalog. The page opens in the language given to `mount`, which `src/app/main.ts` reads from the `lang` attribute of the HTML element. A control switches the catalog. The switch does not replace the document. Saving HTML calls `renderPage` again with the CSS and JavaScript read at startup, the serialized document, and the language that is on screen.

- [x] **Step 1: Write a failing test**

Mount the AGL fixture and check that the package name appears in the table, that search reduces the rows, that renaming writes back to the document and keeps the extension keys, and that a validation failure row can select the object. The test replaces the graph attachment and checks how many elements would be passed to the graph renderer.

- [x] **Step 2: Run the test and see it fail**

Run: `node --test test/view.test.ts`

Expected: FAIL

- [x] **Step 3: Implement the page**

Drawing is limited to `textContent`, `value`, and `checked`. Saving HTML calls `renderPage` again with the CSS and JavaScript captured at startup and the serialized document.

- [x] **Step 4: Confirm the tests pass**

Run: `npm test`

Expected: PASS

- [x] **Step 5: Commit**

```bash
git commit -m "feat: browse and edit the embedded SPDX graph"
```

### Shape of the published package

The task touches these files.

- `README.md` is created.
- `bin` and the scripts in `package.json` are modified.

- [x] **Step 1: Write the README**

Write the overview, install steps, usage, development steps, and license.

- [x] **Step 2: Check the build, the tests, and sample generation**

Run: `npm run build`, `npm test`, `node dist/cli.js fixtures/example13.spdx3.json -o /tmp/example13.html`, `node dist/cli.js fixtures/agl-base-files.spdx.json -o /tmp/agl.html`

Expected: the build succeeds, every test passes, and both HTML files are written.

- [x] **Step 3: Commit**

```bash
git commit -m "docs: describe install and CLI usage"
```

## Planned, and not built in the initial release

Bulk property edit from Phase 2 is not implemented. Undo and redo were not part of the initial release and were added in round 060. Relationship assignment for a selected set is part of 0.3.0. Column reordering, CSV export, copy and paste, and a form made only for External Identifier are not implemented.

The 2.5-dimensional view, compound filters, N-hop search, SHACL, the full set of reference checks, and a diff of two documents from Phase 3 are not implemented. JSON Schema validation is part of the initial release.

CSV / XLSX, license analysis, vulnerability analysis, annotation and review, AI completion, and CI integration from Phase 4 are not implemented.

Deleting one Element is part of the initial release. The specification puts that operation inside the acceptance criteria so that an object added by mistake does not have to stay in the document.

## Graph readability

Version 0.2.0 draws the graph as a left-to-right hierarchy. cytoscape-dagre does not place the children of a compound, so the hierarchy layout positions the visible children of each compound on their own and then positions the top-level nodes. While a compound is collapsed, its children are hidden and the compound is laid out as a leaf. That choice keeps a left-to-right reading order while the compound is expanded and while it is collapsed. After the layout, the viewport is panned so the bounding box starts near the top-left of the canvas.

In that version, a `contains` relationship makes the `from` element the parent of each `to` element. When the graph has more than 150 nodes, a compound with more than eight children starts collapsed. Edge labels stay hidden until the edge is selected or touches the selected node. Node size follows degree. Provenance relationships, such as `generatedBy`, are drawn dashed. Containment and the other relationships stay solid.

## Graph revision 0.3.0

Version 0.3.0 keeps the left-to-right hierarchy and adds a pure graph view beside the human view. The human view draws every element that is not a Relationship as a node, and it draws a Relationship as an edge. The pure graph view draws every element, including each Relationship, as a node, and it draws an unknown endpoint as a terminal that is not a document object. It also draws a `creationInfo` edge from every element that names one. Switching views keeps the document and the selection when that object is still drawn. The mode table and the deviations from the draft names are in `docs/design-030.md`.

Round 060 withdrew the Boxes mode that this paragraph describes, and the page has no compound nodes now. Boxes were off until the person turned them on. The human view draws them under either layout. The pure graph view and drill-down leave the graph flat, disable the checkbox, and keep the checked state. A `contains` relationship nests the target under the first container in document order, and a later `contains`, or one that would cycle, stays an edge with the `contains` color. Every other relationship type stays an edge. When the rendered graph has more than 150 nodes, a box with more than eight children starts collapsed, and an edge that touched a hidden child moves onto the box without merging types.

The layout control offers the hierarchy and the radial layout. The page does not offer the organic layout. Each of the 59 SPDX 3.0.1 relationship types has a line color, the map also colors the draft aliases and `generatedFrom`, and a type with no entry uses one neutral color. Provenance edges stay dashed in the type color. A legend lists the relationship types in the current view. Family, tier, and the property-card profile fields are specified in `docs/design-030.md`.

The SpdxDocument element is a node, and the hierarchy places that node at the top left. A `creationInfo` property on the SpdxDocument is a dashed provenance edge to the CreationInfo element it names. Other elements do not draw that edge in the human view, because 14 of 15 elements in example 13 and 20 of 22 in the AGL file carry one. CreationInfo uses the core type color and the smallest diamond. A Relationship keeps `creationInfo` on the object. The human view draws a relationship subclass as an edge, and the pure graph view draws it as a rhomboid.

Node shape follows the tier in `docs/design-030.md`. `SpdxDocument`, `software_Package`, and `software_Sbom` are the largest round rectangles, and `software_File` is a rectangle. A license element is a tag. Person, Organization, Tool, and a name ending in Agent are ellipses. `build_Build` is a hexagon.

Within a tier, size grew with degree in 0.3.0. Since round 060 the human view sizes a node by its depth, and only the pure graph view and drill-down size it by degree. A primary node stays larger than a build, a build stays larger than a file, and a file stays larger than CreationInfo.

Node labels use a light text background so they stay readable on the dark type colors. Dimmed elements keep that background and hide their labels.

Selecting a node opens a property card in the graph. The card shows the name, or a shortened identifier, and the type. It then shows the core fields that are present, a creation summary, relationship counts by direction, and the remaining properties in document order. A nested value is compact JSON, a long value is clipped, and focusing the value shows the full text. The card closes from its close button, from Escape, or when the selection is cleared.

An edge selection still uses only the detail inspector. The table, the graph, and the inspector stay on the same object.

The card's drill-down control, and the same control in the inspector, replace the graph with the element's detail graph. That graph is a three-column layout, placed directly rather than by dagre: incoming relations on the left, the element in the middle, and outgoing relations on the right. One hop in either direction is included. A relationship supplies its ends. A property whose value is the identifier of another element supplies that element, which is how `creationInfo`, `createdBy`, `hasConcludedLicense`, and `hasDeclaredLicense` show up. When `creationInfo` on the chosen element points at a CreationInfo element, that element's `createdBy` and `createdUsing` agents are included too.

A checksum, a version, or another value that is not an element identifier stays in the card and the inspector. Drill-down on a neighbor re-centers the detail graph. Back returns to the main graph and restores the layout and the selection when that object is still in the document. The canvas and the Boxes choice stay as they were.

Box select changes a background drag from panning to a rectangle selection. Relate is enabled when at least one element is selected. It creates one plain Relationship per selected element, toward or from one target, and it skips a pair that already has that relationship. The toolbar reports how many were created and how many were skipped.
