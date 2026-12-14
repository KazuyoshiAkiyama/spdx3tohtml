# License texts

A user opens a page and reads the text of a license that the document names by its identifier only. The text comes from the SPDX License List, and the page names that source. `docs/cli.md` holds the rules.

## Sub-features

- `texts-option` embeds the used texts in `#license-texts`. `--license-texts off`, and a document that uses no listed license, write no such tag.
- `texts-details` shows the text and its source below the properties of the license, in View, in Edit, and on a page with one view.
- `texts-none` adds no text to a compound expression, a `LicenseRef`, an exception, or a license with a text of its own.
- `texts-save` keeps the texts out of Save JSON-LD and in the page of Save HTML.

## How to get to it (user POV)

- Run `spdx3tohtml <sbom>`, open the HTML, choose the Licenses tab, and click the Kind cell of a license.

## Driving it with Playwright

Preconditions:

- `.claude/skills/verify/doctor.sh` exits 0.
- `VERIFY_DIR/rich.html` is written as the skill says.

Handles: `[data-role="listed-text"]` with `[data-role="listed-text-source"]` and a `pre`, and `#license-texts`.

- **Text.** In Licenses click the Kind cell of `BSD-3-Clause`. The source line names the SPDX License List with its version, and the `pre` starts with `Copyright (c) <year> <owner>`.
- **None.** Click the Kind cell of `Apache-2.0 OR MIT`, and then of `MIT License`, which has a text of its own. `[data-role="listed-text"]` is absent.
- **Saved data.** Click Save JSON-LD. The file equals the input as the command serialized it.
- **Control.** Write the page with `--license-texts off`. It differs from `rich.html` only by the tag `#license-texts`.

`test/license-texts.test.ts` covers the same behavior in Node.

## Gotchas

- The Text column of the Licenses tab stays blank for these licenses. It says what the document holds.
