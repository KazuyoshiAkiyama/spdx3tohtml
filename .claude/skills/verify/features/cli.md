# Convert and serve from the command line

A user runs `spdx3tohtml` on an SPDX 3 JSON-LD file and gets one self-contained HTML file. With `--serve` the command also serves that file on the local machine and prints its URL.

## Sub-features

- `cli-convert` writes `<input name>.html` in the current directory, replacing a trailing `.json` or `.jsonld`. Any other name gets `.html` appended.
- `cli-output` honors `-o <path>`, and `-o -` writes the HTML to standard output.
- `cli-stdin` reads standard input when no file is named and writes `spdx3tohtml.html`. With a terminal on standard input it prints the usage to standard error and exits 1.
- `cli-title-lang` puts `-t` into the page title and opens the page in the language of `--lang ja|en`. The default is `en`.
- `cli-exit-codes` exits 1 for wrong arguments, 2 for wrong input with no HTML written, and 3 for a failed write or a failed serve. Each failure is one line on standard error.
- `cli-serve` writes the file, listens on `127.0.0.1` only, and prints `http://127.0.0.1:<port>/` as one line. `-p 0` takes a free port. A request whose Host is not that address gets 421, and a path other than `/` or `/index.html` gets 404.
- `cli-offline` writes a page with no outside `src` or `href`, under a Content Security Policy with `default-src 'none'` and `connect-src 'none'`.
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
- **Offline page.** Run `grep -Eo '(src|href)="https?:[^"]*"' out.html | head`. It prints nothing.

`test/cli.test.ts` and `test/page.test.ts` cover the same behavior in Node, including the port and Host rules. Run them with `node --import ./test/register-vue.mjs --test test/cli.test.ts test/page.test.ts`.

## Gotchas

- The default output goes to the current directory, not beside the input. Running the command from the repository root leaves an untracked HTML file there.
- A wrong port exits 1 even without `--serve`.
- The message for an unknown option and for an option that lacks its value is the same, "Unknown option".
- An output path that resolves to the input file is refused with exit code 1, so the command cannot overwrite its input.
- `--serve` keeps running until a signal. Stop the PID you started. Do not stop it by name: the user may have their own instance on port 4173, which is the default.
- An unexpected exception also exits 3.
- The number warning compares values, not spellings: `1.0`, `1.10`, and `1e2` raise nothing. A key that looks like an array index moves to the front of its object, and nothing warns about that; `docs/spec.md` lists it as a known loss.
- `PIPESTATUS` is a feature of bash. In another shell read the exit code of the command some other way.
