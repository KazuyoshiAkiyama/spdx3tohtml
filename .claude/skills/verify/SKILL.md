---
name: verify
description: "Prove a behavior of spdx3tohtml in the real artifact: the CLI that turns SPDX 3 JSON-LD into one self-contained HTML file, and the table, graph, inspector, validation and edit screens of that file in Chromium. Use after a change to src/, before claiming a user-facing behavior works, and as the feature map that /maintain-verification-skill audits against the source and the docs."
---

# Verify spdx3tohtml

last-synced-commit: 0b6a588

That line names the newest commit whose product code and documents the feature map under `features/` was checked against. A commit that changes only this directory does not move it. `/maintain-verification-skill` advances it at the end of a pass. `git log <that commit>..HEAD -- src scripts schema README.md docs` lists what the map has not seen yet.

The product has two surfaces. The primary one is the generated HTML page, driven in Chromium. The other is the `spdx3tohtml` command, driven in a shell. There is no long-lived server to keep: the command is short-lived and the page is a local file. `--serve` is the one exception, and its recipe is in `features/cli.md`.

Two harnesses already exist, and they stay the only ones. Refer to them; do not copy their steps into a new script.

- `npm test` runs the model, the CLI, and the page logic in Node against a DOM without layout and a stand-in for the graph renderer. It proves logic. It does not prove layout, canvas drawing, or real browser input.
- `scripts/browser-smoke.mjs` opens a generated file in Chromium through Playwright at a desktop and a phone viewport. It proves the page in a real browser.

## Launch

Run every command from the repository root.

```sh
npm ci                # once per checkout
npm run build         # vite build, bundle dist/cli.js, typecheck; ready when it exits 0
export VERIFY_DIR="${TMPDIR:-/tmp}/spdx3tohtml-verify/$(date +%Y%m%dT%H%M%S)-$$"
mkdir -p "$VERIFY_DIR"
node dist/cli.js fixtures/rich-sample.spdx.json --lang en -o "$VERIFY_DIR/rich.html"
node dist/cli.js fixtures/agl-base-files.spdx.json --lang en -o "$VERIFY_DIR/agl.html"
```

Ready means both HTML files exist and the command exited 0. `rich.html` holds every class the edit screen creates, in about 650 objects. `agl.html` is a real build document of one package. Each run gets its own `VERIFY_DIR`, so two runs never share state, and nothing listens on a port.

Rebuild after any change under `src/`, `schema/`, or `scripts/build.mjs`: the page embeds the bundle that was current when the command ran.

## Doctor

```sh
.claude/skills/verify/doctor.sh
```

Read-only. It checks that `dist/cli.js` exists, reports the version of `package.json`, and is not older than the sources; that Playwright can be found; and that the two fixtures exist. It prints the current HEAD beside the last-synced commit. Run it first, and again whenever a result surprises you. A stale `dist` is the usual cause of a proof that contradicts the source.

Playwright is installed outside the repository. The smoke looks at `PLAYWRIGHT_PATH`, then `~/workspace/tools/browser-test/node_modules/playwright`, then `/tmp/bt/node_modules/playwright`. To install it: `mkdir -p /tmp/bt && cd /tmp/bt && npm init -y && npm i playwright && npx playwright install chromium --only-shell`.

## Drive

The whole suite, which takes about a minute:

```sh
npm test
```

One test file, without the rebuild that `npm test` does first:

```sh
node --import ./test/register-vue.mjs --test test/catalog.test.ts
```

The browser smoke. The third argument `interact` adds the box select, Relate, and the multi-line edit on the desktop viewport. On the rich sample the run takes about three minutes, so give it a timeout of five.

```sh
node scripts/browser-smoke.mjs "$VERIFY_DIR/agl.html" "$VERIFY_DIR/smoke" interact
node scripts/browser-smoke.mjs "$VERIFY_DIR/rich.html" "$VERIFY_DIR/smoke-rich"
```

It prints one line of facts per check and ends with `SMOKE OK`, or with `SMOKE FAIL` and one line per problem and exit code 1.

For a behavior the smoke does not reach, drive the page with a short Playwright script kept in `VERIFY_DIR`, not in the repository. Load Playwright the way the smoke does (`createRequire` on the path the doctor printed), open `pathToFileURL(html).href`, and use the `data-role` handles that each feature file lists. The page marks its controls with `data-role`; prefer those to text, because the text follows the language switch. The embedded document is readable as `JSON.parse(document.querySelector('#spdx-data').textContent)`, which is the way to check that an edit reached the data and not only the screen.

For the command, run `node dist/cli.js` in a shell and record the arguments, standard output, standard error, and the exit code.

## Evidence

Everything goes under `VERIFY_DIR`: the generated HTML, the smoke screenshots (`smoke-<viewport>*.png`), any script you wrote, and a transcript of the commands with their output. Name the feature file and the sub-feature ID with each artifact.

The standard of proof:

- Exercise the path a user takes. Click the control; do not call a function of the bundle.
- Capture the action and the resulting state, not only the final screen.
- For an edit, check the side effect as well as the screen: the `@graph` in `#spdx-data` after Save HTML, or the downloaded JSON-LD.
- `npm test` passing is evidence for logic only. A claim about what the user sees needs the browser.
- Say what you did not drive. A skipped entry point is not verified through another one.

## Cleanup

A run starts no process that outlives it, except `--serve`: stop that one by the PID you started it with, never by name. Leave `VERIFY_DIR` in place, because it is the evidence. Nothing in the repository changes during a run; `git status --short` shows the same entries before and after.

## Helpers

- `.claude/skills/verify/doctor.sh` is the doctor above. It takes no argument and changes nothing.

## Feature map

`features/README.md` is the index, with one file per user-facing feature. Read the index before driving, then follow the matching file. A proof that drives one entry point is incomplete when the file lists others.

## Keeping the map and the documents honest

Run `/maintain-verification-skill` after a round of changes. It rereads the source for each feature, drives each feature, and corrects this directory. In this repository the pass also compares `README.md`, `docs/spec.md`, and the `docs/design-*.md` files with the source, feature by feature, and fixes a document that describes behavior the code no longer has. It never changes product code. A behavior that contradicts a document is either drift in the document, which the pass fixes, or a regression, which the pass reports.
