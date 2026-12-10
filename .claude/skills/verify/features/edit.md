# Edit mode: palette, inspector, connect, Relate, delete, and history

The page starts in View, where nothing changes the document. In Edit a user creates an element from a palette, edits its properties in the inspector, connects two nodes by dragging, relates many selected nodes to one target, deletes, and undoes.

## Sub-features

- `edit-switch` switches between View and Edit from the header and keeps the document, the selection, and the history.
- `edit-guard` leaves the document unchanged when an edit is attempted in View and shows a notice with a button that switches to Edit.
- `palette-list` lists the instantiable element classes of the eight major profiles that are not relationship classes, grouped by profile, with a filter field. It leaves out `IndividualElement` and `expandedlicensing_IndividualLicensingInfo`.
- `palette-create` creates an element at once on a click, or on a drag onto the graph, names it "New" followed by its type, selects it, and puts the focus in the name field with the name selected.
- `palette-other` opens the element dialog from Other type, where the type is free text.
- `create-skeleton` starts a created element with a placeholder for every property that the JSON Schema requires of its class and for every property that the SPDX 3.0.1 model makes mandatory for it. Neither validation list reports the new element.
- `create-info` links the CreationInfo of the document to a created element, and leaves `creationInfo` out when the document has none.
- `inspector-edit` edits a string, a number, or a boolean directly and an array or an object as JSON. While that JSON is invalid the property is unchanged. An enum property and a text property that the document stores values for are comboboxes, as in a cell of the table; `table.md` holds that recipe.
- `inspector-identifier` refuses an empty `spdxId` or `@id` and one that another object already carries. The field returns to its value, and a line beside it says why.
- `inspector-fields` offers the fields that the schema gives the class and the element lacks, one button each, and a form that adds a property by name.
- `connect-drag` creates a relationship by dragging from the handle of the selected node to a target, or by clicking the handle and then the target. A legal target gets a green ring and an illegal one a red ring.
- `connect-chooser` offers only the relationship types that SPDX allows between the two classes, and the relationship class when more than one is legal.
- `bulk-relate` selects nodes with a box while Box select is on, and Relate adds one relationship between each of them and a chosen target.
- `delete-cascade` deletes the selected object, removes the relationships that would lose an end, repeats that for every relationship it removed, and asks for confirmation when a relationship is touched.
- `relationship-dialog` creates a relationship from two filtered lists of elements. Each list holds at most 300 candidates beside the selected ones and ends with a disabled entry that counts the rest.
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

Handles: `[data-role="mode-view"]`, `[data-role="mode-edit"]` with `aria-pressed`, `.shell[data-mode]`, `[data-role="view-notice"]`, `[data-role="notice-edit"]`, `[data-role="palette"]`, `[data-role="palette-filter"]`, `[data-role="palette-group"][data-profile=<profile>]`, `[data-role="palette-type"][data-type=<class>]`, `[data-role="open-element"]`, `[data-role="create-element"]`, `#inspector textarea[data-key=<property>]`, `[data-role="class-field"][data-key=<property>]`, `[data-role="delete-object"]`, `[data-role="connect-handle"]`, `[data-role="connect-chooser"]` with `connect-class`, `connect-filter`, `connect-type`, `connect-cancel`, `[data-role="open-relationship"]`, `select[data-role="relationship-from"]`, `select[data-role="relationship-to"]`, `input[data-role="relationship-search"]`, `option[data-role="id-more"]`, `[data-role="box-select"]`, `[data-role="bulk"]`, `[data-role="bulk-target"]`, `[data-role="bulk-apply"]`, `[data-role="bulk-status"]`, `[data-role="undo"]`, `[data-role="redo"]`, `[data-role="unsaved"]`, and in the validation pane `[data-role="issue"]` and `[data-role="model-issue"]`. The palette is on the Graph page.

- **Box select, Relate, and a multi-line edit in one command.** Run `node scripts/browser-smoke.mjs "$VERIFY_DIR/agl.html" "$VERIFY_DIR/smoke" interact`. Its `interactions` check runs them on the desktop viewport and ends with `SMOKE OK`.
- **Guard.** In View, on the Table page, select a row and type into `#inspector textarea[data-key="name"]`. `[data-role="view-notice"]` is visible, and the name in `#spdx-data` after Save HTML is unchanged. Click `[data-role="notice-edit"]`: `.shell` has `data-mode="edit"`.
- **Palette.** Click `[data-role="page-graph"]` and `[data-role="mode-edit"]`. `[data-role="palette-type"]` counts 27 entries, and none has `data-type="IndividualElement"`. Type `dataset` into `[data-role="palette-filter"]`: one entry is left.
- **Create a model-conformant element.** Click `[data-role="palette-type"][data-type="ai_AIPackage"]`. The focused field is `textarea[data-key="name"]` with the value `New ai_AIPackage`. The inspector holds the properties `software_primaryPurpose`, `software_downloadLocation`, `software_packageVersion`, `releaseTime`, and `suppliedBy`. `#validation` holds no `[data-role="issue"]` and no `[data-role="model-issue"]`.
- **The model check reacts.** Click the remove button of `software_packageVersion`, which is `#inspector button[data-key="software_packageVersion"]`. One `[data-role="model-issue"]` appears and names `ai_AIPackage` and `software_packageVersion`. Click `[data-role="undo"]`: it is gone.
- **Undo the creation.** Click `[data-role="undo"]` again. The element is gone, and `[data-role="unsaved"]` is hidden.
- **Identifier guard.** Select a package, read the `spdxId` of another one from `#spdx-data`, type it into `#inspector textarea[data-key="spdxId"]`, and leave the field. The field holds its old value, the line under it says that another object already carries the identifier, and `[data-role="unsaved"]` stays hidden.
- **Dialog cap.** Click `[data-role="open-relationship"]`. `select[data-role="relationship-from"]` holds 301 options on `rich.html`, and the last one is disabled, has `data-role="id-more"`, and names the count of the rest. Type `firmware` into `input[data-role="relationship-search"]`: the list is shorter and has no `id-more` entry.
- **Delete.** Select a package that has relationships and click `[data-role="delete-object"]`. A confirmation names the relationships it removes. Accept it: the object and those relationships are gone from the tabs. Click `[data-role="undo"]`: they are back.

`test/catalog.test.ts` creates each of the 39 creatable classes and requires that the document passes the JSON Schema and the model conformance check. `test/edit.test.ts`, `test/connect.test.ts`, `test/history.test.ts`, `test/rules.test.ts`, and `test/view.test.ts` cover the edits, the connect rules, and the history in Node.

## Gotchas

- 39 classes are creatable: 27 from the palette and 12 relationship classes from the connect chooser. The Extension profile is view-only.
- A placeholder satisfies the cardinality and not the meaning. `TODO`, `urn:spdx:spdx3tohtml:todo`, the present time, and `other` are there to be replaced, and no check flags them.
- An element created by a type name that the schema does not know gets `type`, `spdxId`, the name, and `creationInfo`, and nothing else.
- The connect handle is drawn on the canvas at the selected node. Reach it by `[data-role="connect-handle"]`, not by coordinates.
- The chooser is skipped when the plain `Relationship` class has exactly one legal type for the pair, even when another relationship class is legal too.
- A drag on the graph pans unless Box select is on.
- The confirmation of a delete uses the `confirm` of the browser. In Playwright accept it with `page.on('dialog', (dialog) => dialog.accept())` before the click.
- The cascade of a delete follows Relationship objects only. A property of another object that names the deleted element stays, and the status line counts it. While two objects carry one identifier, deleting one of them touches no reference.
- A duplicate identifier that arrives in the input stays. The guard only keeps the inspector from making one.
- The history keeps 100 steps. The keyboard shortcuts do nothing while a text field has the focus.
- Out of scope for the tool at this version, and recorded in the conformance review: the inspector lets a VEX relationship take a type that its class does not allow, and a created element is attributed to the first CreationInfo of the document.
