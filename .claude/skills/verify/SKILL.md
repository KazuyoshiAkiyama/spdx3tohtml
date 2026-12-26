---
name: verify
description: "Verify a behavior of spdx3tohtml in the built page or command: the CLI that turns SPDX 3 JSON-LD into one self-contained HTML file, and the table, graph, details, validation and edit screens of that file in Chromium. Use after a change to src/, before claiming a user-facing behavior works, and as the feature index that /maintain-verification-skill audits against the source and the docs."
---

# Verify spdx3tohtml

last-synced-commit: 8b43296

That line names the newest commit whose product code and documents the feature index under `features/` was checked against. A commit that changes only this directory does not move it. `/maintain-verification-skill` advances it at the end of a pass. `git log <that commit>..HEAD -- src scripts schema README.md docs` lists what the index does not cover yet.

The product has two parts to verify. The first is the generated HTML page, which you operate in Chromium. The other is the `spdx3tohtml` command, which you run in a shell. There is no long-lived server to keep: the command is short-lived and the page is a local file. `--serve` is the one exception, and its steps are in `features/cli.md`.

Two test scripts already exist, and they stay the only ones. Refer to them; do not copy their steps into a new script.

- `npm test` runs the light tests: the model, the CLI, and the page logic in Node against a DOM without layout and a stand-in for the graph renderer. It checks logic. It does not check layout, canvas drawing, or real browser input.
- `scripts/browser-smoke.mjs` opens a generated file in Chromium through Playwright at a desktop and a phone viewport. It checks the page in a real browser.

## Launch

Run every command from the repository root.

```sh
npm ci                # once per checkout
npm run build         # the kernel (needs rustup, see CONTRIBUTING.md), vite build, bundle dist/cli.js, typecheck; ready when it exits 0
export VERIFY_DIR="${TMPDIR:-/tmp}/spdx3tohtml-verify/$(date +%Y%m%dT%H%M%S)-$$"
mkdir -p "$VERIFY_DIR"
node dist/cli.js fixtures/rich-sample.spdx.json --lang en -o "$VERIFY_DIR/rich.html"
node dist/cli.js fixtures/agl-base-files.spdx.json --lang en -o "$VERIFY_DIR/agl.html"
```

Ready means both HTML files exist and the command exited 0. `rich.html` contains every class that Edit mode creates, in about 650 objects. `agl.html` is a real build document of one package. Each run gets its own `VERIFY_DIR`, so two runs never share state, and nothing listens on a port.

Rebuild after any change under `src/`, `schema/`, or `scripts/build.mjs`: the page embeds the bundle that was current when the command ran.

## Doctor

```sh
.claude/skills/verify/doctor.sh
```

Read-only. Run it first, and again whenever a result surprises you. A stale `dist` is the usual cause of a result that contradicts the source.

Playwright is pinned in `scripts/browser/` and is not part of the root package. Install it and its Chromium once per checkout:

```sh
npm ci --prefix scripts/browser
npx --prefix scripts/browser playwright install --only-shell chromium
```

On a machine that lacks the system libraries of Chromium, add `--with-deps` to the second command. It needs root.

## Drive

The light tests and the check of `test/manifest.json`, which take about 20 seconds:

```sh
npm test
```

Only the tests that the changed files select, with the reason for each. `--list` prints them without a run, and `--heavy` adds the heavy tests:

```sh
npm run test:changed
```

The heavy tests are each test that alone takes 2 s or more, uses 1 GiB or more, or reads a sample that `scripts/fetch-samples.mjs` fetches. Fetch the samples first:

```sh
node scripts/fetch-samples.mjs
npm run test:heavy
```

One test file, without the rebuild that `npm test` does first:

```sh
node scripts/tests.mjs test/connect.test.ts
```

A test that runs the command or reads `dist` needs `npm run build` before it. A test name pattern goes in the `=` form, `--test-name-pattern=<pattern>`, because a bare value that ends in `.test.ts` reads as a file name. A missing test file stops the run with exit 2.

`test/corpus.test.ts` runs the command, the page, and an export on every committed document of `fixtures/corpus/manifest.json`, and `test/corpus.heavy.test.ts` on every fetched one. The fetched ones are not in the repository, and their tests skip until you fetch them:

```sh
node scripts/fetch-samples.mjs   # needs the network; exits 1 when a file is missing or has other bytes
npm run build
CORPUS=all node scripts/tests.mjs test/corpus.test.ts test/corpus.heavy.test.ts
```

`test/edit-property.test.ts` applies seeded random edits with seeds 1 and 2, and `test/edit-property.heavy.test.ts` applies them with seeds 3 to 8. A failure prints its seed and the command that runs that case again. `EDIT_SEEDS=250 node scripts/tests.mjs test/edit-property.heavy.test.ts` runs seeds 3 to 250 and takes about eight minutes.

The browser smoke test. The third argument `interact` adds the box select, **Create relationships**, and the multi-line edit on the desktop viewport. A run takes about a minute on an idle machine and several minutes on a loaded one.

```sh
node scripts/browser-smoke.mjs "$VERIFY_DIR/agl.html" "$VERIFY_DIR/smoke" interact
node scripts/browser-smoke.mjs "$VERIFY_DIR/rich.html" "$VERIFY_DIR/smoke-rich"
```

It prints one line of facts per check and ends with `SMOKE OK`, or with `SMOKE FAIL` and one line per problem and exit code 1.

For a behavior that the smoke test does not reach, operate the page with a short Playwright script kept in `VERIFY_DIR`, not in the repository. Load Playwright the way the smoke test does (`createRequire` on `scripts/browser/package.json`), open `pathToFileURL(html).href`, and use the `data-role` selectors that each feature file lists. The page marks its controls with `data-role`; prefer those to text, because the text follows the language switch. The names can change between versions, so take them from the files of the version that you verify. The page contains the embedded document in parts (docs/parts-format.md) and removes each part once it has read it, so read the document from an HTML file, not from the open page: `embeddedJson(html)` of `test/fixture.ts` decodes the parts of a file, as `documentInFile` of `scripts/browser-smoke.mjs` does. This is the way to check that an edit reached the data and not only the screen: decode the file that Export HTML wrote, or read the downloaded JSON-LD.

For the command, run `node dist/cli.js` in a shell and record the arguments, standard output, standard error, and the exit code.

## Evidence

Everything goes under `VERIFY_DIR`: the generated HTML, the smoke screenshots (`smoke-<viewport>*.png`), any script you wrote, and a transcript of the commands with their output. Name the feature file and the sub-feature ID with each artifact.

The evidence must meet these rules:

- Exercise the path a user takes. Click the control; do not call a function of the bundle.
- Capture the action and the resulting state, not only the final screen.
- For an edit, check the side effect as well as the screen: the `@graph` of the file that Export HTML wrote, or the downloaded JSON-LD.
- `npm test` passing is evidence for logic only. A claim about what the user sees needs the browser.
- Say what you did not operate. A skipped entry point is not verified through another one.

## Cleanup

A run starts no process that outlives it, except `--serve`: stop that one by the PID you started it with, never by name. Leave `VERIFY_DIR` in place, because it is the evidence. Nothing in the repository changes during a run; `git status --short` shows the same entries before and after.

## Feature index

`features/README.md` is the index, with one file per user-facing feature. Read the index first, then follow the matching file. A verification of one entry point is incomplete when the file lists others.

## Keeping the index correct

Run `/maintain-verification-skill` after a series of changes. It rereads the source for each feature, operates each feature, and corrects this directory. It also fixes a statement of `README.md`, `docs/cli.md`, or `docs/themes.md` that the code contradicts. It never changes product code. `test/docs.test.ts` fails when a file of this directory names a path or a `data-role` that the repository no longer has, or when a feature file lacks one of its four sections.
