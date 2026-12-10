# The spdx3tohtml command

This page describes every option of the command, the `rehash` subcommand, and the exit codes. [README.md](../README.md) has the short version, and [spec.md](spec.md) has the reasons.

```text
spdx3tohtml [input file] [options]
spdx3tohtml rehash [input file] [-o <path>]
```

## Convert a document to HTML

```sh
spdx3tohtml fixtures/example13.spdx3.json
spdx3tohtml fixtures/agl-base-files.spdx.json -o ./base-files.html -t "base-files"
spdx3tohtml fixtures/rich-sample.spdx.json --title "S-BOMB" --icon examples/s-bomb-icon.png --theme nord
```

Pass an input file and the command writes an HTML file in the current directory, replacing a `.json` or `.jsonld` suffix with `.html`. Omit the file name to read standard input; that path writes `spdx3tohtml.html`.

| Option | What it does | Default |
| --- | --- | --- |
| `-o, --output <path>` | Output path. `-` writes the HTML to standard output. | The input name with `.json` or `.jsonld` replaced by `.html`, in the current directory |
| `-t, --title <text>` | Title of the generated page: the `<title>` of the HTML and the title that the header shows. | `spdx3tohtml` |
| `--lang <ja\|en>` | Language the page opens in. The page can switch later. | `en` |
| `--icon <file>` | Image that becomes the icon of the page. See [The icon](#the-icon). | No icon |
| `--theme <name>` | Colors of the page. See [The theme](#the-theme). | `default` |
| `--serve` | Serve the HTML on `127.0.0.1` only, and print the URL as one line on standard output. Cannot be combined with `-o -`. | Off |
| `-p, --port <number>` | Port for `--serve`. `0` asks the operating system for a free port. | `4173` |
| `-h, --help` | Print usage and exit. | |
| `-v, --version` | Print the version and exit. | |

### The title

`--title` sets the `<title>` of the HTML, which the browser shows on the tab, and the title at the left of the header of the page. Without the option both are `spdx3tohtml`. The title is also the stem of the file name that Save JSON-LD and Save HTML propose.

### The icon

`--icon` takes the path of an image file. The command reads the file and writes it into the HTML as a `data:` URI, so the page stays one file that needs no network. The image is the favicon of the page, and the header shows it beside the title at 20 by 20 pixels. A page saved from the browser keeps the icon.

The type of the image follows from the extension of the file name, in any case:

| Extension | Media type |
| --- | --- |
| `.png` | `image/png` |
| `.svg` | `image/svg+xml` |
| `.jpg`, `.jpeg` | `image/jpeg` |
| `.ico` | `image/x-icon` |

A file with another extension ends the command with exit code 1, and a file that cannot be read ends it with exit code 2. In both cases no HTML is written. The command does not resize the image, so a large image makes a large page: an icon of 256 by 256 pixels or less is enough. The Content Security Policy of the page allows images from `data:` URIs only, so the page still loads nothing from outside.

### The theme

`--theme` takes one of the names that the tool defines: `default`, `solarized-light`, `solarized-dark`, `monokai`, `gruvbox-dark`, `gruvbox-light`, `dracula`, `nord`, `one-dark`, `catppuccin-mocha`, `tokyo-night`, `github-light`, and `materia-ui`. Any other name ends the command with exit code 1 and a message that lists the names. The command writes one theme into the page, and the page has no control that switches it. A page saved from the browser keeps the theme.

[themes.md](themes.md) describes what a theme changes and gives the source and the license of each theme.

## Recompute the package verification codes

```sh
spdx3tohtml rehash input.spdx.json -o output.spdx.json
```

A first argument that is `rehash` selects this subcommand. Every other call converts to HTML as before. The subcommand reads an SPDX 3 JSON-LD document and computes again every `PackageVerificationCode` that a package carries in `verifiedUsing`: the SHA-1 of the SHA-1 hashes of the files that the package `contains`, in lower case, sorted, and joined, without the files listed in `packageVerificationCodeExcludedFile`. The new value is the `hashValue` of the code. The document is written as JSON to the path of `-o`, or to standard output without `-o` and with `-o -`, and the input file is never changed. A package is left as it is, with a warning on standard error, when one of its files has no SHA-1 hash, when it contains no file, or when its code is not a `sha1` code. The command then still exits with 0, and the last line on standard error counts the codes that were computed, changed, and skipped. Use it after an edit in the page changed the files of a package.

The subcommand changes only the `PackageVerificationCode` of a package. It leaves every `Hash` as it is, including a `Hash` in the `verifiedUsing` of the SpdxDocument: SPDX 3.0.1 does not define how to compute a hash of a document that holds that hash.

| Option | What it does | Default |
| --- | --- | --- |
| `-o, --output <path>` | Output path. `-` writes the JSON to standard output. | Standard output |
| `-h, --help` | Print the usage of the subcommand and exit. | |

### Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | The arguments are wrong |
| 2 | The input is wrong — it cannot be read, it is not JSON, or `@graph` is not an array of objects. No HTML is produced |
| 3 | Writing or serving failed |
