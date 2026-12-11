# The spdx3tohtml command

```text
spdx3tohtml [input file] [options]
spdx3tohtml rehash [input file] [-o <path>]
```

## Convert a document to HTML

```sh
spdx3tohtml input.spdx3.json
spdx3tohtml input.spdx3.json -o sbom.html -t "My SBOM" --icon logo.png --theme nord
```

Without an input file the command reads standard input.

| Option | What it does | Default |
| --- | --- | --- |
| `-o, --output <path>` | Output path. `-` writes the HTML to standard output. | The input name with `.json` or `.jsonld` replaced by `.html`, in the current directory. `spdx3tohtml.html` for standard input. |
| `-t, --title <text>` | Title of the page, in the browser tab and in the header. | The name of the input file, without its `.json` or `.jsonld` suffix; `spdx3tohtml` for standard input |
| `--lang <ja\|en>` | Language the page opens in. The page can switch later. | `en` |
| `--icon <file>` | Favicon and header image: `.png`, `.svg`, `.jpg`, `.jpeg`, or `.ico`. The image is embedded in the HTML at its full size. | No icon |
| `--theme <name>` | Colors of the page, one of [the themes](themes.md). The page cannot switch the theme later. | `default` |
| `--serve` | Serve the HTML on `127.0.0.1` and print the URL. Cannot be combined with `-o -`. | Off |
| `-p, --port <number>` | Port for `--serve`. `0` picks a free port. | `4173` |
| `-h, --help` | Print usage and exit. | |
| `-v, --version` | Print the version and exit. | |

## Recompute the package verification codes

```sh
spdx3tohtml rehash input.spdx3.json -o output.spdx3.json
```

Use `rehash` after an edit in the page changed the files of a package. It computes again every `PackageVerificationCode` that a package carries in `verifiedUsing` and writes the document as JSON. It never changes the input file.

| Option | What it does | Default |
| --- | --- | --- |
| `-o, --output <path>` | Output path. `-` writes the JSON to standard output. | Standard output |
| `-h, --help` | Print usage and exit. | |

`rehash` skips a package, with a warning, in these cases:

- A file of the package has no SHA-1 hash.
- The package contains no file.
- The code of the package is not a `sha1` code.

`rehash` does not change a `Hash`.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Success. |
| 1 | The arguments are wrong. |
| 2 | The input is wrong: it cannot be read, it is not JSON, or `@graph` is not an array of objects. Nothing is written. |
| 3 | Writing or serving failed. |
