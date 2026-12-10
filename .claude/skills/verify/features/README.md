# spdx3tohtml verification map

This directory is the maintained source for verifying the user-facing behavior of spdx3tohtml. Read this index before driving the app, then use the matching feature file as the recipe. Each file is written from the source, from the point of view of a user.

## Baseline preconditions

- Run from the repository root, after `npm ci` and `npm run build`.
- `.claude/skills/verify/doctor.sh` exits 0.
- `VERIFY_DIR` is a fresh directory outside the repository, and it holds `rich.html` and `agl.html`, generated as the Launch section of `../SKILL.md` shows.
- Nothing needs a network connection, an account, or a port, except the serve recipe of `cli.md`, which takes a free port with `-p 0`.

## Driving conventions

- The existing harnesses come first: `npm test` for logic and `scripts/browser-smoke.mjs` for the page in Chromium. A recipe names the check of the harness that covers it and adds a step-by-step path only for what the harness does not reach.
- Start every browser recipe from a freshly loaded file. The page keeps no state between loads.
- Select by `data-role` and by the listed attributes. Visible text follows the language switch, and the header buttons are icons.
- The graph is a canvas. Reach a node through `labelBoxes()` on `#graph`, or through a table row and Show in graph.
- Read the document from `#spdx-data` to check that an edit reached the data.
- Keep a script written for a run in `VERIFY_DIR`. Do not add a harness to the repository for one proof.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final screen.
- A browser proof includes a screenshot, and the values read from the DOM that the recipe names.
- A command proof includes the arguments, standard output, standard error, and the exit code.
- An edit proof includes a second view of the stored value: `#spdx-data` of the saved HTML, or the downloaded JSON-LD.
- Record the feature file and the sub-feature ID with every artifact.
- Report an entry point that could not be reached with the attempted step and the unmet precondition. Do not report it as verified through another path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph that describes the behavior a user sees. It then has exactly four H2 sections in this order.

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every entry point.
3. `Driving it with <harness>` starts with `Preconditions:` and pairs each user action with the exact step and the observable result.
4. `Gotchas` lists the traps that can waste or invalidate a run.

## Features

- [Convert, serve, and rehash from the command line](./cli.md) covers conversion, the output name, standard input, the exit codes, `--serve`, the offline page, `--title`, `--icon`, `--theme`, the `rehash` subcommand, and the samples under `examples/`.
- [Table page](./table.md) covers the six tabs, the package rollup, the SPDX headings and their level tints, the column picker, sorting, the row menu, the package scope, the jump to the graph and the return from it, the column filters, the search inside a table, the SPDX 2.3 field names and the license relationships of the inspector, and editing a cell with its candidate list.
- [Graph page](./graph.md) covers the two views, the layouts, the legend, the property card, the depth control with its fading depth, Expand, and drill-down.
- [Edit mode](./edit.md) covers the View and Edit switch, the palette, the creation skeleton, the inspector, connect, Relate, delete, and Undo and Redo.
- [Page shell, validation, and saving](./save-and-shell.md) covers the start page, the navigation menu, the language switch, the details panel and its fold, the title and the icon of the header and its fold, the schema list and the model conformance list, Save JSON-LD, Save HTML, Save as, and the new identity of an edited document.

## Documents that the maintain pass compares with the source

`README.md`, `docs/spec.md`, `docs/cli.md`, `docs/themes.md`, and the `docs/design-*.md` files describe the same features. `docs/spec.md` describes the page as it is now. A design document and `docs/implementation-plan.md` record a round, and a banner or a sentence in place says what a later round replaced. The pass fixes a statement about current behavior that the code contradicts, and it leaves the record of an earlier round alone when it is marked as such.
