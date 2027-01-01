# The adapter

`--adapter` embeds a script that loads and saves the document. [docs/integration/adapter.md](../../../../docs/integration/adapter.md) describes the behavior.

## Sub-features

- `adapter-load`: the loading screen, **Cancel**, **Try again**, and the failure messages. `test/adapter.test.ts` covers them.
- `adapter-save`: **Save**, Ctrl+S, the mark **Not saved**, and the notice. `test/adapter.test.ts` covers them.
- `adapter-policy`: what the browser lets the page reach. `scripts/adapter-smoke.mjs` covers it.

## How to get to it (user POV)

Serve a page that `--adapter` wrote. `--serve` shows the page and answers no request for data.

## Driving it with Playwright

`node scripts/adapter-smoke.mjs fixtures/small-package.spdx.json` starts its own servers and ends with `ADAPTER OK`. The controls are `adapter-button`, `adapter-name`, `save`, `export-notice`, and `not-exported`.

## Gotchas

- The sample pages that `scripts/gen-examples.mjs` writes need their compressed document in the folder `data` beside them. Only `.github/workflows/pages.yml` puts it there.
