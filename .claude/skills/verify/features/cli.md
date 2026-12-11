# Convert, serve, and rehash from the command line

A user runs `spdx3tohtml` on an SPDX 3 JSON-LD file and gets one self-contained HTML file. With `--serve` the command also serves that file on the local machine and prints its URL. `--title`, `--icon`, and `--theme` give the page a title, an icon, and colors of its own. `--edit off` writes a page without Edit mode. `--view table` and `--view graph` write a page with one of the two views. The `rehash` subcommand writes a document with its package verification codes computed again. `docs/cli.md` is the reference of the command for a user.

## Sub-features

- `cli-convert` writes `<input name>.html` in the current directory, replacing a trailing `.json` or `.jsonld`. Any other name gets `.html` appended.
- `cli-output` honors `-o <path>`, and `-o -` writes the HTML to standard output.
- `cli-stdin` reads standard input when no file is named and writes `spdx3tohtml.html`. With a terminal on standard input it prints the usage to standard error and exits 1.
- `cli-title-lang` puts `-t` into the page title and into the header of the page, and opens the page in the language of `--lang ja|en`. Without `-t` the title is the name of the input file without its `.json` or `.jsonld` suffix, and `spdx3tohtml` for standard input. The default language is `en`.
- `cli-icon` writes the image of `--icon <file>` into the page as a `data:` URI: a `.png`, `.svg`, `.jpg`, `.jpeg`, or `.ico` file. It is the favicon, and the header shows it beside the title. Another extension exits 1, and a file that cannot be read exits 2, with no HTML written.
- `cli-theme` writes the page in the theme of `--theme <name>`: `default`, `solarized-light`, `solarized-dark`, `monokai`, `gruvbox-dark`, `gruvbox-light`, `dracula`, `nord`, `one-dark`, `catppuccin-mocha`, `tokyo-night`, `github-light`, `cobalt2`, `night-owl`, `ultramarine`, `rose-pine`, `rose-pine-dawn`, or `everforest`. Another name exits 1 with the list of the names. The page holds that one theme and has no control to switch it. The theme sets the colors of the application, the tints of the required, recommended, and optional headings, the colors of the warnings, and the colors of the graph.
- `cli-edit-off` writes a page that has no Edit mode for `--edit off`. `--edit on` is the default, and another value exits 1. The page has no `modes`, `history`, `palette`, `bulk`, `open-relationship`, `view-notice`, or `unsaved` control, a double-click on a cell opens no editor, and Delete, Ctrl+Z, and Ctrl+Y change nothing. Save JSON-LD, Save HTML, and Save as write the document unchanged, and the saved HTML has no Edit mode either. Everything else works as in View. `rehash` refuses the option.
- `cli-view` writes a page with one view for `--view table` or `--view graph`. `--view both` is the default, and another value exits 1. The page carries `data-view` on `#app`. A table page has no `pages` switch, no `#graph-pane`, no `layout`, `side-toggle`, `show-graph`, `package-graph`, `menu-package-graph`, `menu-show-graph`, or `drill-down` control, and no `menu-page-table` or `menu-page-graph` entry. A graph page opens on the graph and has no `pages` switch, no `#table-wrap`, and no `menu-tab`, `show-table`, or `popup-table` control. Edit mode works in the view that the page has, the option combines with `--edit off`, and the saved HTML keeps the view. `rehash` refuses the option.
- `cli-rehash` is the subcommand `spdx3tohtml rehash [input file] [-o <path>]`. It computes again every `PackageVerificationCode` that a package carries in `verifiedUsing` and writes the document as JSON to the path of `-o` or to standard output. It leaves every `Hash` as it is, never changes the input file, names each package that it skips in a warning, and ends with a line that counts the codes.
- `cli-examples` keeps the samples under `examples/` and their front page `examples/index.html` equal to what the command writes: `node scripts/gen-examples.mjs` writes them from one list, and `test/examples.test.ts` compares each of them.
- `cli-exit-codes` exits 1 for wrong arguments, 2 for wrong input with no HTML written, and 3 for a failed write or a failed serve. Each failure is one line on standard error.
- `cli-serve` writes the file, listens on `127.0.0.1` only, and prints `http://127.0.0.1:<port>/` as one line. `-p 0` takes a free port. A request whose Host is not that address gets 421, and a path other than `/` or `/index.html` gets 404.
- `cli-offline` writes a page with no outside `src` or `href`, under a Content Security Policy with `default-src 'none'`, `img-src data:`, and `connect-src 'none'`.
- `cli-warnings` writes one warning line to standard error, with exit code 0 and the page written, when the input holds numbers whose value changes on parsing (an integer beyond 2^53, a number too large for a double), and one when the input holds invalid UTF-8 that was replaced with U+FFFD.
- `cli-closed-pipe` ends with exit code 0 and nothing on standard error when the reader of `-o -` closes the pipe early.
- `cli-help-version` prints the usage for `-h` and the version of `package.json` for `-v`, on standard output, with exit code 0.

## How to get to it (user POV)

- Run `spdx3tohtml <file>` after `npm install -g spdx3tohtml`, or `npx spdx3tohtml <file>`.
- In this checkout, run `node dist/cli.js <file>` after `npm run build`.
- Pipe a document into the command with no file argument.

## Driving it with a shell

Preconditions:

- `.claude/skills/verify/doctor.sh` exits 0.
- `VERIFY_DIR` exists, and the shell stands in it, because the default output goes to the current directory. `REPO` is the repository root.

- **Convert.** Run `node "$REPO/dist/cli.js" "$REPO/fixtures/example13.spdx3.json"; echo $?`. It prints 0, and `example13.spdx3.html` exists in the current directory.
- **Output path and title.** Run `node "$REPO/dist/cli.js" "$REPO/fixtures/agl-base-files.spdx.json" -o out.html -t base-files --lang ja`. `grep -c '<title>base-files</title>' out.html` prints 1, and `grep -o '<html lang="[a-z]*"' out.html` prints `<html lang="ja"`.
- **Standard output.** Run `node "$REPO/dist/cli.js" "$REPO/fixtures/example13.spdx3.json" -o - | grep -ci '<!doctype html>'`. It prints 1, and no file is written.
- **Standard input.** Run `node "$REPO/dist/cli.js" < "$REPO/fixtures/example13.spdx3.json"`. `spdx3tohtml.html` exists.
- **Wrong arguments.** Run `node "$REPO/dist/cli.js" --nope; echo $?`. One line on standard error, then 1.
- **Wrong input.** Run `echo '{"@graph": 1}' | node "$REPO/dist/cli.js" -o bad.html; echo $?`. One line on standard error, then 2, and `bad.html` does not exist.
- **Serve.** Run `node "$REPO/dist/cli.js" "$REPO/fixtures/example13.spdx3.json" --serve -p 0 > url.txt & PID=$!`, wait until `url.txt` holds a line, and set `URL=$(head -1 url.txt)`. `curl -si "$URL" | head -1` shows 200, and the response carries a `content-security-policy` header. `curl -so /dev/null -w '%{http_code}\n' "${URL}x"` prints 404. `curl -so /dev/null -w '%{http_code}\n' -H 'Host: evil.test' "$URL"` prints 421. `kill -INT $PID; wait $PID; echo $?` prints 0.
- **Serve to standard output is refused.** Run `node "$REPO/dist/cli.js" --serve -o - < /dev/null; echo $?`. One line on standard error, then 1.
- **Inexact number.** Run `echo '{"@graph":[{"a":9007199254740993,"b":1.10}]}' | node "$REPO/dist/cli.js" -o n.html; echo $?`. Standard error holds one line that starts with `Warning: 1 number`, then 0, and `n.html` exists.
- **Invalid UTF-8.** Run `printf '{"@graph":[{"name":"\xc3\x28"}]}' | node "$REPO/dist/cli.js" -o u.html; echo $?`. Standard error holds one line that starts with `Warning: the input held invalid UTF-8`, then 0.
- **Closed pipe.** Run `node "$REPO/dist/cli.js" "$REPO/fixtures/agl-base-files.spdx.json" -o - | head -c 100 > /dev/null; echo "${PIPESTATUS[0]}"`. It prints 0, and standard error is empty.
- **Icon.** Run `node "$REPO/dist/cli.js" "$REPO/fixtures/example13.spdx3.json" --icon "$REPO/examples/s-bomb-icon.png" -t S-BOMB -o icon.html`. `grep -c '<link rel="icon" href="data:image/png;base64,' icon.html` prints 1. `--icon "$REPO/package.json"` prints `The icon is not a png, svg, jpg or ico file` and exits 1, and `--icon missing.png` prints `Cannot read the icon` and exits 2. `save-and-shell.md` has the recipe for the header.
- **Theme.** Run `node "$REPO/dist/cli.js" "$REPO/fixtures/rich-sample.spdx.json" --theme nord -o nord.html`. `grep -c '/\* theme: nord \*/' nord.html` prints 1, and a page without the option holds no such line. In Chromium `getComputedStyle(document.documentElement).getPropertyValue('--panel')` is `#3b4252`, the `data-level` headings of Packages have three different background colors, and on the Graph page the labels are pale on the dark stage. Take a screenshot of both pages.
- **No edit.** Run `node "$REPO/dist/cli.js" "$REPO/fixtures/rich-sample.spdx.json" --edit off -o noedit.html`. `grep -c '<div id="app" data-edit="off">' noedit.html` prints 1, and the same count on `rich.html` prints 0. In Chromium on `noedit.html`, `document.querySelectorAll('[data-role="modes"], [data-role="history"], [data-role="palette"], [data-role="bulk"], [data-role="view-notice"]').length` is 0 on the Table page and on the Graph page. Double-click a `version` cell, select a row and press Delete, and press Ctrl+Z: no editor and no notice appears, and `#spdx-data` holds the same text as before. Click `save-html` and check that the download holds `data-edit="off"`. Repeat the count on `rich.html`: it is 5, and a double-click on a cell shows `view-notice`. Take a screenshot of both pages.
- **One view.** Run `node "$REPO/dist/cli.js" "$REPO/fixtures/rich-sample.spdx.json" --view table --edit off -o table.html`, and the same with `--view graph -o graph.html`. `grep -c '<div id="app" data-edit="off" data-view="table">' table.html` prints 1, and `grep -c '<div id="app" data-edit="off" data-view="graph">' graph.html` prints 1. `--view nope` prints `Invalid view. Use both, table or graph.` and exits 1. In Chromium on `table.html`, `document.querySelectorAll('[data-role="pages"], #graph-pane, canvas, [data-role="layout"], [data-role="show-graph"], [data-role="package-graph"], [data-role="drill-down"]').length` is 0, the Menu panel lists no `menu-page-graph`, a click on a package name selects the row and `.shell` keeps `data-page="table"`, and the row menu holds `menu-scope` and `menu-details` only. On `graph.html`, `.shell` has `data-page="graph"`, `#graph canvas` exists, and `document.querySelectorAll('[data-role="pages"], #table-wrap, [data-role="menu-tab"], [data-role="show-table"], [data-role="popup-table"]').length` is 0. Without `--edit off`, switch each page to Edit: rename a package in the inspector of the table page and click a `palette-type` of the graph page, and check that the change shows. Click `save-html` on each page and check that the download holds the same `data-view`. Take a screenshot of both pages.
- **Unknown theme.** Run `node "$REPO/dist/cli.js" "$REPO/fixtures/example13.spdx3.json" --theme not-a-theme; echo $?`. Standard error holds one line that starts with `Unknown theme: not-a-theme. Use one of: default, solarized-light`, then 1, and no HTML is written.
- **Rehash.** No fixture holds a `PackageVerificationCode`, so write one: a package `urn:p` whose `verifiedUsing` holds `{"type":"PackageVerificationCode","algorithm":"sha1","hashValue":"<forty zeros>"}`, a `software_File` `urn:a` whose `verifiedUsing` holds a `sha1` Hash of `d6a770ba38583ed4bb4525bd96e50461655d2758`, and a `contains` relationship from `urn:p` to `urn:a`, in `in.json`. Run `node "$REPO/dist/cli.js" rehash in.json -o out.json; echo $?`. Standard error reads `Recomputed 1 package verification code, 1 changed, 0 skipped`, then 0. `out.json` holds `c79ef6c95079dc0db51179cf846e8ced0c3526bc`, which is what `printf d6a770ba38583ed4bb4525bd96e50461655d2758 | sha1sum` prints, and `in.json` still holds the zeros. `-o in.json` exits 1 with `The output path is the input file`. `node "$REPO/dist/cli.js" rehash --help` prints the usage of the subcommand.
- **Examples.** Run `node scripts/gen-examples.mjs` from the repository root after a build. `git status --short examples` prints nothing.
- **Offline page.** Run `grep -Eo '(src|href)="https?:[^"]*"' out.html | head`. It prints nothing.

`test/cli.test.ts` and `test/page.test.ts` cover the same behavior in Node, including the port and Host rules. `test/theme.test.ts` covers the themes, the icon, and the title, `test/edit-off.test.ts` covers `--edit off`, `test/view-option.test.ts` covers `--view`, `test/verification-code.test.ts` covers `rehash`, and `test/examples.test.ts` covers the samples. Run them with `node --import ./test/register-vue.mjs --test test/cli.test.ts test/page.test.ts test/theme.test.ts test/edit-off.test.ts test/view-option.test.ts test/verification-code.test.ts test/examples.test.ts`.

## Gotchas

- The default output goes to the current directory, not beside the input. Running the command from the repository root leaves an untracked HTML file there.
- A wrong port exits 1 even without `--serve`.
- `--edit off` removes controls and is not a protection: deleting `data-edit="off"` from the HTML source gives Edit mode back.
- `--view` removes a view and is not a filter of the data: the page of `--view table` still carries the whole document and the code of the graph, and deleting `data-view` from the HTML source gives the other view back.
- The message for an unknown option and for an option that lacks its value is the same, "Unknown option".
- An output path that resolves to the input file is refused with exit code 1, so the command cannot overwrite its input.
- `--serve` keeps running until a signal. Stop the PID you started. Do not stop it by name: the user may have their own instance on port 4173, which is the default.
- An unexpected exception also exits 3.
- The number warning compares values, not spellings: `1.0`, `1.10`, and `1e2` raise nothing. A key that looks like an array index moves to the front of its object, and nothing warns about that.
- `rehash` is a subcommand only as the first argument. `spdx3tohtml in.json rehash` reads two input files and exits 1.
- `rehash` exits 0 when it skips a package. Read the warnings and the last line of standard error, not the exit code.
- The default theme follows the light or dark setting of the browser. Every other theme has one scheme, so a check of a color of the default theme must fix the scheme of the browser.
- A theme does not change the color of an edge, which names the relationship type.
- `--icon` does not resize the image. A large image makes a large page.
- `scripts/shoot-themes.mjs` writes the pictures of `docs/themes.md` into the repository. It is for a change of the interface, not for a proof: a proof keeps its screenshots in `VERIFY_DIR`.
- `PIPESTATUS` is a feature of bash. In another shell read the exit code of the command some other way.
