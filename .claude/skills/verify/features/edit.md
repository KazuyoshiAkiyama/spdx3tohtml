# Edit mode: palette, inspector, connect, Relate, delete, and history

The page starts in View, where nothing changes the document. A page written with `--edit off` has no Edit mode at all, and `cli.md` holds its recipe. In Edit a user creates an element from a palette, edits its properties in the inspector, connects two nodes by dragging, relates many selected nodes to one target, deletes, and undoes.

## Sub-features

- `edit-switch` switches between View and Edit from the header and keeps the document, the selection, and the history.
- `edit-guard` leaves the document unchanged when an edit is attempted in View and shows a notice with a button that switches to Edit and a Close button. The next action closes the notice: another selection, a tab, a page, a search of the document, a fold, opening Menu, Escape, or Close. A second attempt keeps it.
- `palette-list` lists the instantiable element classes of the eight major profiles that are not relationship classes, grouped by profile, with a filter field. It leaves out `IndividualElement`, `expandedlicensing_IndividualLicensingInfo`, and the Security profile.
- `palette-create` creates an element at once on a click, or on a drag onto the graph, names it "New" followed by its type, selects it, and puts the focus in the name field with the name selected.
- `palette-other` opens the element dialog from Other type, where the type is free text. On a screen at most 720 pixels wide the palette is one row above the graph that scrolls sideways, and Other type is at its end. At that width the header does not show Create Relationship, which Menu offers. The `palette` check of `scripts/browser-smoke.mjs` reaches Other type on both viewports, and it fails when the graph stage is under 40% of the height of the window in Edit.
- `create-skeleton` starts a created element with a placeholder for every property that the JSON Schema requires of its class and for every property that the SPDX 3.0.1 model makes mandatory for it. Neither validation list reports the new element.
- `create-info` links the CreationInfo of the document to a created element, and leaves `creationInfo` out when the document has none.
- `inspector-edit` edits a string, a number, or a boolean directly and an array or an object as JSON. While that JSON is invalid the property is unchanged. An enum property and a text property that the document stores values for are comboboxes, as in a cell of the table; `table.md` holds that recipe.
- `inspector-identifier` refuses an empty `spdxId` or `@id` and one that another object already carries. The field returns to its value, and a line beside it says why.
- `inspector-fields` offers the fields that the schema gives the class and the element lacks, one button each, and a form that adds a property by name.
- `connect-drag` creates a relationship by dragging from the handle of the selected node to a target, or by clicking the handle and then the target. A legal target gets a green ring and an illegal one a red ring.
- `connect-chooser` offers only the relationship types that SPDX allows between the two classes, and the relationship class when more than one is legal.
- `bulk-relate` selects nodes with a box while Box select is on, and Relate adds one relationship between each of them and a chosen target.
- `delete-cascade` deletes the selected object, removes the relationships that would lose an end, repeats that for every relationship it removed, and asks for confirmation when a relationship is touched. It also takes the object out of the `element` and `rootElement` lists of every collection.
- `delete-referrers` opens `dialog[data-role="cascade-dialog"]` when another object names the deleted one in a reference property other than `from`, `to`, `element`, and `rootElement`. The dialog lists those objects, at most 20, and offers to delete them too or to leave the references. Either answer is one step of the history. A CreationInfo is deleted this way too.
- `delete-root` opens `dialog[data-role="root-dialog"]` after a delete that leaves a collection with members and an empty `rootElement`. The chosen members become the roots in a step of the history of their own. Closing the dialog leaves the list empty, and the model check reports it.
- `integrity-fill` keeps the SpdxDocument up with an edit. A created element or relationship joins its `element` list where the document has one, a profile that `profileConformance` lacks is added, and a reference to an identifier that the document does not define adds an ExternalMap to `import`.
- `relationship-dialog` creates a relationship from two filtered lists of elements. Each list holds at most 300 candidates beside the selected ones and ends with a disabled entry that counts the rest.
- `edit-security` locks every element of the Security profile in Edit as in View. The inspector says so in `[data-role="shown-only"]`, its fields are read-only, and it has no button that adds, removes, or deletes. Delete, a cell editor, a type change to a Security class, and the element dialog leave the document unchanged.
- `history` undoes and redoes edits and view changes, from the header and from Ctrl+Z, Ctrl+Shift+Z, and Ctrl+Y.

## How to get to it (user POV)

- Choose Edit in the header.
- Attempt an edit in View and choose the button of the notice.
- Choose Edit in the property card of a node.
- In Edit, open Menu and choose Create Element or Create Relationship.

## Driving it with Playwright

Preconditions:

- `.claude/skills/verify/doctor.sh` exits 0.
- `VERIFY_DIR/rich.html` is freshly loaded in Chromium at 1280 by 800.

Handles: `[data-role="mode-view"]`, `[data-role="mode-edit"]` with `aria-pressed`, `.shell[data-mode]`, `[data-role="view-notice"]`, `[data-role="notice-edit"]`, `[data-role="notice-close"]`, `[data-role="palette"]`, `[data-role="palette-filter"]`, `[data-role="palette-group"][data-profile=<profile>]`, `[data-role="palette-type"][data-type=<class>]`, `[data-role="open-element"]`, `[data-role="create-element"]`, `#inspector textarea[data-key=<property>]`, `[data-role="class-field"][data-key=<property>]`, `[data-role="delete-object"]`, `dialog[data-role="cascade-dialog"]` with `cascade-text`, `cascade-list`, `cascade-total`, `cascade-all`, `cascade-keep`, `cascade-cancel`, `dialog[data-role="root-dialog"]` with `root-text`, `root-search`, `root-list`, `root-set`, `root-later`, `[data-role="connect-handle"]`, `[data-role="connect-chooser"]` with `connect-class`, `connect-filter`, `connect-type`, `connect-cancel`, `[data-role="open-relationship"]`, `select[data-role="relationship-from"]`, `select[data-role="relationship-to"]`, `input[data-role="relationship-search"]`, `option[data-role="id-more"]`, `[data-role="box-select"]`, `[data-role="bulk"]`, `[data-role="bulk-target"]`, `[data-role="bulk-apply"]`, `[data-role="bulk-status"]`, `[data-role="undo"]`, `[data-role="redo"]`, `[data-role="unsaved"]`, and in the validation pane `[data-role="issue"]` and `[data-role="model-issue"]`. The palette is on the Graph page.

- **Box select, Relate, and a multi-line edit in one command.** Run `node scripts/browser-smoke.mjs "$VERIFY_DIR/agl.html" "$VERIFY_DIR/smoke" interact`. Its `interactions` check runs them on the desktop viewport and ends with `SMOKE OK`.
- **Guard.** In View, on the Table page, select a row and type into `#inspector textarea[data-key="name"]`. `[data-role="view-notice"]` is visible, and the name in `#spdx-data` after Save HTML is unchanged. Select another row: the notice is hidden. Type into the field again, then click `[data-role="notice-edit"]`: `.shell` has `data-mode="edit"` and the notice is hidden.
- **Palette.** Click `[data-role="page-graph"]` and `[data-role="mode-edit"]`. `[data-role="palette-type"]` counts 26 entries, and none has `data-type="IndividualElement"`. Type `dataset` into `[data-role="palette-filter"]`: one entry is left.
- **Create a model-conformant element.** Click `[data-role="palette-type"][data-type="ai_AIPackage"]`. The focused field is `textarea[data-key="name"]` with the value `New ai_AIPackage`. The inspector holds the properties `software_primaryPurpose`, `software_downloadLocation`, `software_packageVersion`, `releaseTime`, and `suppliedBy`. `#validation` holds no `[data-role="issue"]` and no `[data-role="model-issue"]`.
- **The model check reacts.** Click the remove button of `software_packageVersion`, which is `#inspector button[data-key="software_packageVersion"]`. One `[data-role="model-issue"]` appears and names `ai_AIPackage` and `software_packageVersion`. Click `[data-role="undo"]`: it is gone.
- **Undo the creation.** Click `[data-role="undo"]` again. The element is gone, and `[data-role="unsaved"]` is hidden.
- **Security is shown only.** In Edit, open the Relationships tab and select a row whose class starts with `security_`. Every field of `#inspector` is read-only, `[data-role="shown-only"]` is visible, and `[data-role="delete-object"]` is absent. Press Delete: the count of the tab is the same and `[data-role="unsaved"]` is hidden. Select a row of the class `Relationship`: `[data-role="delete-object"]` is back.
- **Identifier guard.** Select a package, read the `spdxId` of another one from `#spdx-data`, type it into `#inspector textarea[data-key="spdxId"]`, and leave the field. The field holds its old value, the line under it says that another object already carries the identifier, and `[data-role="unsaved"]` stays hidden.
- **Dialog cap.** Click `[data-role="open-relationship"]`. `select[data-role="relationship-from"]` holds 301 options on `rich.html`, and the last one is disabled, has `data-role="id-more"`, and names the count of the rest. Type `firmware` into `input[data-role="relationship-search"]`: the list is shorter and has no `id-more` entry.
- **Delete.** Select a package that has relationships and click `[data-role="delete-object"]`. A confirmation names the relationships it removes. Accept it: the object and those relationships are gone from the tabs. Click `[data-role="undo"]`: they are back.
- **Delete what other objects name.** Select an object that another one names in a property, such as an agent that is the `suppliedBy` of a package, and click `[data-role="delete-object"]`. `dialog[data-role="cascade-dialog"]` opens and lists the objects in `[data-role="cascade-list"]`. `[data-role="cascade-all"]` deletes them too and `[data-role="cascade-keep"]` leaves the references. One click of `[data-role="undo"]` brings everything back after either.
- **Delete the one root of a collection.** Neither fixture loses its last root to one delete, so write a document of an SpdxDocument, a `software_Sbom` with `element` of three files and `rootElement` of the first, and the three files, and generate its page. In Edit, on the Files tab, focus the row of the root file, press Enter, and click `[data-role="delete-object"]`. `dialog[data-role="root-dialog"]` opens with the two files that are left in `select[data-role="root-list"]`, and `[data-role="root-set"]` is disabled. Select both options: the button is enabled, and typing into `[data-role="root-search"]` keeps the selected options. Click `[data-role="root-set"]`: `[data-role="bulk-status"]` says "Set the rootElement of sbom to 2 elements." and `#validation` holds no `[data-role="model-issue"]`. Click `[data-role="undo"]` once: one `[data-role="model-issue"]` says that `rootElement` is missing. Click it again: the file is back. Escape and `[data-role="root-later"]` close the dialog and leave that issue.

`test/catalog.test.ts` creates one element of each of the 39 classes of the eight major profiles and requires that the document passes the JSON Schema and the model conformance check. `test/edit.test.ts`, `test/integrity.test.ts`, `test/delete-dialog.test.ts`, `test/root-dialog.test.ts`, `test/connect.test.ts`, `test/history.test.ts`, `test/rules.test.ts`, `test/shown-only.test.ts`, and `test/view.test.ts` cover the edits, the connect rules, and the history in Node.

## Gotchas

- The page creates 28 classes: 26 from the palette and 2 relationship classes from the connect chooser. The 11 classes of the Security profile are shown only. The Extension profile is not in the palette.
- A placeholder satisfies the cardinality and not the meaning. `TODO`, `urn:spdx:spdx3tohtml:todo`, the present time, and `other` are there to be replaced, and no check flags them.
- An element created by a type name that the schema does not know gets `type`, `spdxId`, the name, and `creationInfo`, and nothing else.
- The connect handle is drawn on the canvas at the selected node. Reach it by `[data-role="connect-handle"]`, not by coordinates.
- The chooser is skipped when the plain `Relationship` class has exactly one legal type for the pair, even when another relationship class is legal too.
- A drag on the graph pans unless Box select is on.
- The confirmation of a delete uses the `confirm` of the browser. In Playwright accept it with `page.on('dialog', (dialog) => dialog.accept())` before the click.
- The cascade of a delete follows Relationship objects and the `element` and `rootElement` lists. Another property that names the deleted element stays unless the person chooses "Delete them too", and the status line counts it. While two objects carry one identifier, deleting one of them touches no reference and opens no dialog.
- The cascade dialog and the root dialog are `<dialog>` elements of the page, not the `confirm` of the browser, so `page.on('dialog')` does not see them.
- The root dialog asks about one collection at a time. A delete that empties the roots of two collections opens it twice, the second time when the first is closed.
- A duplicate identifier that arrives in the input stays. The guard only keeps the inspector from making one.
- The history keeps 100 steps. The keyboard shortcuts do nothing while a text field has the focus.
- Out of scope for the tool at this version, and recorded in the conformance review: the inspector lets a VEX relationship take a type that its class does not allow, and a created element is attributed to the first CreationInfo of the document.
