# Index of the features to verify

This directory describes how to verify the user-facing behavior of spdx3tohtml. Read this index before you operate the page or the command, and then follow the matching feature file. Each file is written from the source, from the point of view of a user.

## Baseline preconditions

- Run from the repository root, after `npm ci` and `npm run build`.
- `.claude/skills/verify/doctor.sh` exits 0.
- `VERIFY_DIR` is a fresh directory outside the repository, and it contains `sample.html` and `small.html`, generated as the Launch section of `../SKILL.md` shows.
- Nothing needs a network connection, an account, or a port, except the serve steps of `cli.md`, which takes a free port with `-p 0`.

## Driving conventions

- The existing test scripts come first: `npm test` for logic and `scripts/browser-smoke.mjs` for the page in Chromium. The steps of a feature name the check that covers it and add a path by hand only for what no check reaches.
- Start the browser steps of each feature from a freshly loaded file. The page keeps no state between loads.
- Select by `data-role` and by the listed attributes. Visible text follows the language switch, and the header buttons are icons.
- The graph is a canvas. Reach a node through `labelBoxes()` on `#graph`, or through a table row and Show in graph.
- Read the document from an HTML file, decoded as `SKILL.md` shows, to check that an edit reached the data.
- Keep a script written for a run in `VERIFY_DIR`. Do not add a test script to the repository for one verification.

## Evidence and skipped steps

- Capture the user action and the resulting state, not only the final screen.
- The evidence for the page includes a screenshot, and the values read from the DOM that the steps name.
- The evidence for a command includes the arguments, standard output, standard error, and the exit code.
- The evidence for an edit includes a second view of the stored value: the document of the exported HTML, or the downloaded JSON-LD.
- Record the feature file and the sub-feature ID with every artifact.
- Report an entry point that could not be reached with the attempted step and the unmet precondition. Do not report it as verified through another path.

## Features

- [Convert, serve, and rehash from the command line](./cli.md) covers conversion, the output name, standard input, the exit codes, `--serve`, the offline page, `--title`, `--icon`, `--theme`, `--edit`, `--view`, the `rehash` subcommand, the checks of the output path, the depth limit, the signals, the JavaScript API `convert`, and the samples under `examples/`.
- [Table view](./table.md) covers the seven tabs, the package rows, the SPDX headings and their level tints, the column picker, sorting, the row menu and its Add row and Delete row, the package scope, the link to the graph and the return from it, the column filters, the search inside a table, the pages of 1,000 rows, the SPDX 2.3 field names and the license relationships of the details panel, and editing a cell with its list of suggestions.
- [Vulnerabilities and OpenVEX](./vex.md) covers `--vex`, the Vulnerabilities tab, the status filter, the VEX badges of the Packages tab, the Unmatched mark, the warnings, and the way the statements stay out of the exported JSON-LD.
- [Diff of two documents](./diff.md) covers `--diff`, the Change column, the match rule, the switch, the removed rows, and the read-only page.
- [Graph view](./graph.md) covers the simplified and the full graph, the layouts, the legend, the popup, the depth control with its fading depth, Expand and Collapse, the move to a related element, the neighbor graph, and dragging a node in Edit mode.
- [Package tree](./packages.md) covers the cards of packages, opening and closing them, the packages outside the tree, the search of the cards, the details of a card, the way to a row of the table and back, **Show in package tree**, and the keys.
- [Edit mode](./edit.md) covers the switch between View mode and Edit mode, the palette, the placeholder properties of a created element, the details panel, creating one or many relationships, delete, the Add row icon of the status line, Add row and Delete row of the row menu, and Undo and Redo.
- [The adapter](./adapter.md) covers `--adapter`, `--adapter-connect`, loading, **Save**, and what the page can reach.
- [Page shell, validation, and exporting](./export-and-shell.md) covers the start page, the loading text, the navigation menu, the language switch, the details panel and how it collapses, the title and the icon of the header and how it collapses, the schema list and the model conformance list, Export JSON-LD, Export HTML, Export as, the new identity of an edited document, the message after an export and its **I have the file** button in a frame, and the Back and Forward buttons of the browser.
