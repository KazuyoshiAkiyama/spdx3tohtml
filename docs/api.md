# The JavaScript API

The package `spdx3tohtml` exports one function, `convert`, which writes the page that the command writes. A Node.js server or a build script calls it in place of the command.

The API is experimental in 0.x. A minor release can change or remove any name, option, or type on this page, and the changelog says so. The [roadmap](roadmap-v1.md#the-compatibility-promise-of-10) lists the API under "Not promised". The command line is the promised interface.

## Import

The package is an ES module for Node.js 22 or later, with type declarations in `dist/index.d.ts`.

```js
import { convert, InputError } from 'spdx3tohtml';
```

`require('spdx3tohtml')` fails with `ERR_PACKAGE_PATH_NOT_EXPORTED`. In a CommonJS module, use `await import('spdx3tohtml')`. The package exports no other path: `spdx3tohtml/dist/index.js` and the other files of `dist` cannot be imported.

Keep the package external when you bundle your server. `convert` reads the scripts and the stylesheet of the page from the folder of `dist/index.js` when the module loads, and a bundle moves the module away from that folder.

## convert

```ts
function convert(input: Chunks, write: (piece: string) => void | Promise<void>, options?: ConvertOptions): Promise<Converted>;

type Chunks = AsyncIterable<Uint8Array | string> | Iterable<Uint8Array | string>;

interface Converted {
  warnings: string[];
}
```

`input` is the SPDX 3 JSON-LD document. A Node.js `Readable`, a web `ReadableStream`, and an array of `Uint8Array` or string pieces are all `Chunks`.

`write` receives the page in pieces, in order. When `write` returns a promise, `convert` waits for it before it writes the next piece, so `write` is never called while an earlier call is still pending. Join the pieces, and you have the text that the command writes for the same input and the same options.

`convert` resolves when the last piece is written. It does not end a stream that `write` writes to.

## Options

Each option is an option of [the command](cli.md), with the contents of a file in place of its path. Each default is the command's default for standard input.

| Option | Type | Option of the command | Default |
| --- | --- | --- | --- |
| `title` | `string` | `-t, --title` | `spdx3tohtml`, as for standard input |
| `lang` | `'en' \| 'ja'` | `--lang` | `'en'` |
| `theme` | `string` | `--theme`. One of the names in [the themes](themes.md) | `'default'` |
| `edit` | `boolean` | `--edit` | `true` |
| `view` | `'both' \| 'table' \| 'graph'` | `--view` | `'both'` |
| `icon` | `{ name: string; bytes: Uint8Array }` | `--icon`. The extension of `name` gives the type: png, svg, jpg, jpeg, or ico | none |
| `config` | `string` | `--config`. The YAML text | the default columns |
| `vex` | `readonly { name: string; text: string }[]` | `--vex`, in the order of the array. `text` is the OpenVEX JSON | none |
| `diff` | `{ name: string; input: Chunks }` | `--diff`. `input` is the older document | none |
| `licenseTexts` | `boolean` | `--license-texts` | `true` |

The command names an OpenVEX file and the older document by the last part of their paths. `convert` uses `name` as it is given, in the warnings and in the page.

## Errors

`convert` rejects with an `InputError` when the command would refuse the same input or options. These are the cases where the command exits with code 2, and the cases of a wrong language, theme, view, or icon type, where it exits with code 1. The `message` of the error is the line that the command prints, without the line break. The `name` of the error is `InputError`.

Some messages name the option of the command, as in `--vex needs a table, and --view graph writes none`. The option `view: 'graph'` together with `vex` gives this message.

The options are checked in the order of the command, so two wrong options give the error that the command gives. The options are checked before the input is read. `write` receives its first piece only after the whole input is read and accepted, so an input that is refused never leaves part of a page.

`convert` also checks the type of each argument and each option when it runs, for callers in JavaScript without types. A wrong type, such as `edit: 'off'` or a `vex` that is not an array, gives an `InputError` before `write` receives its first piece. The command has no such messages, because it reads every option as text.

`convert` passes every other error on as it is. When `write` throws or rejects, `convert` rejects with that same error object and calls `write` no more. When the iteration of `input` or of `diff.input` throws, for example because a stream was destroyed or aborted, `convert` rejects with that same error object too. An error that your own code throws never becomes an `InputError`.

When `write` fails, or when the memory ends while the page is written, `write` has received part of a page. The command writes to a temporary file and renames it at the end, and a caller that must not leave part of a page does the same.

`convert` has no option to stop. To stop a conversion, destroy the stream of `input` and throw from `write`. Until the whole input is read, only the first of the two ends it, because `write` is not called.

## Warnings

`convert` prints nothing. It returns the warnings in `warnings`: each is a line that the command prints after `Warning: `, in the same order. The warnings of the older document come first, and they start with its name.

## Memory and streaming

`convert` reads the input in parts into the memory of a WebAssembly module, and then writes the page in parts. It does not hold the input or the page as one string. Each conversion has a memory of its own, which Node.js frees after the conversion. The older document of `diff` is read first, and what the page contains of it stays in memory as one compressed string.

Other work of your program runs between the steps of a conversion. [Convert a large input](cli.md#convert-a-large-input) gives the limits.

When the module loads, it reads about 1.9 MB of scripts and stylesheet from `dist`. It keeps them for every call. The first call reads the WebAssembly module, about 180 kB of compressed data. With `licenseTexts` on, a call reads and decompresses the texts of the SPDX License List when the input has a license identifier, about 390 kB of compressed data.

## Examples

### Serve a page from a Node.js server

The server converts a file for each request and writes the page into the response. `write` waits for the `drain` event when the response buffers more than its limit. When the client closes the connection, the signal ends the reading of the file and the wait.

```js
import { once } from 'node:events';
import { createReadStream } from 'node:fs';
import { createServer } from 'node:http';
import { convert, InputError } from 'spdx3tohtml';

createServer(async (request, response) => {
  const closed = new AbortController(), { signal } = closed;
  response.on('close', () => closed.abort());
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  try {
    await convert(createReadStream('sbom.spdx.json', { signal }), async (piece) => {
      signal.throwIfAborted();
      if (!response.write(piece)) await once(response, 'drain', { signal });
    }, { title: 'SBOM' });
    response.end();
  } catch (error) {
    if (response.headersSent) return response.destroy();
    response.statusCode = error instanceof InputError ? 400 : 500;
    response.end(error instanceof InputError ? error.message : 'The conversion failed');
  }
}).listen(8080, '127.0.0.1');
```

The status code goes out with the first piece, after the whole input is accepted. So the client gets 400 for every refused input. Only a failure while the page is written ends the connection without the end of the page.

### Write a page in a build script

```js
import { once } from 'node:events';
import { createReadStream, createWriteStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { finished } from 'node:stream/promises';
import { convert } from 'spdx3tohtml';

const output = createWriteStream('sbom.html');
const { warnings } = await convert(createReadStream('sbom.spdx.json'), async (piece) => {
  if (!output.write(piece)) await once(output, 'drain');
}, {
  title: 'SBOM',
  vex: [{ name: 'vendor.openvex.json', text: await readFile('vendor.openvex.json', 'utf8') }],
});
output.end();
await finished(output);
for (const line of warnings) console.warn(`Warning: ${line}`);
```

## Embedding in a web page

The page is one self-contained HTML file. It loads nothing from the network, and its own `Content-Security-Policy` meta element sets `connect-src 'none'`. A web application shows it in a sandboxed `<iframe>`.

1. Serve the page from a URL of your server, for example a route that calls `convert` as in [Serve a page from a Node.js server](#serve-a-page-from-a-nodejs-server).
2. Show the page in an `<iframe>` with these attributes:

   ```html
   <iframe src="/sbom.html" title="SBOM"
     sandbox="allow-scripts allow-downloads allow-modals allow-popups"
     allow="clipboard-read; clipboard-write"
     style="width: 100%; height: 80vh; border: 0"></iframe>
   ```

3. If your application sets a `Content-Security-Policy`, allow the URL of the page in `frame-src`.
4. Do not send a `Content-Security-Policy` header on the route that serves the page. The browser applies the header together with the meta element of the page, and a header such as `script-src 'self'` blocks the inline scripts of the page, which then shows only "Loading the document…".

The `allow` attribute is optional. Without it, Copy still works, and Paste in the graph opens the paste dialog.

Do not add `allow-same-origin` when the page comes from the origin of your application. With both `allow-scripts` and `allow-same-origin`, the script of the page can reach the DOM of your application, and Chromium warns that the frame can escape its sandbox. Without `allow-same-origin`, the page has an opaque origin. It cannot read the cookies or the storage of your application, and your application cannot reach into its DOM. The page does not use `localStorage`, so the opaque origin costs it nothing.

### What works with which tokens

The table gives what Chromium did with a page of `fixtures/rich-sample.spdx.json` in a frame served over HTTP from `127.0.0.1`, for each value of the `sandbox` attribute. Each row adds its tokens to the row above it.

| Attributes | What works | What does not work |
| --- | --- | --- |
| `sandbox=""` | Nothing. | The frame shows "Loading the document…", because the browser blocks the scripts. |
| `sandbox="allow-scripts"` | The tables, the graph, Edit mode with the question before a delete, Copy, and the paste dialog. A document over the heap limit of the page shows its tabs and its Document tab without an error. | Export JSON-LD, Export HTML, and Export as write no file. The browser does not warn before the frame closes with changes that are not exported. Open after Export as does nothing. |
| `+ allow-downloads` | Export JSON-LD, Export HTML, and Export as download the file. Export as cannot show the file picker in the frame, so it downloads the file. The Not exported mark stays, as described below. | The warning before closing, and Open, as above. |
| `+ allow-modals` | The browser warns before the frame closes with changes that are not exported. | Open, as above. |
| `+ allow-popups` | Open after Export as opens the exported page in a new tab. | |
| `allow="clipboard-read; clipboard-write"` | Copy writes through the Clipboard API, and Paste in the graph reads the clipboard without the paste dialog. | |

Without the `allow` attribute, Copy still works, because the page falls back to the copy command of the document. Paste then opens a dialog where the person pastes the text by hand.

These limits matter:

- **The Not exported mark in a frame.** In any frame, the mark stays after a download of an edited document. The browser blocks the download of a frame without `allow-downloads` and tells the page nothing. No event fires and no error is thrown, and Chromium only writes a message to the console. The page cannot read the tokens of its `sandbox` attribute either, so it cannot tell a blocked download from one that arrived. The message after the export names the file that it asked the browser to download, says that the mark stays until the person clicks **I have the file**, and says what the export changed in the file. **Close** hides the message and leaves the mark.
- **What clears the mark in a frame.** The message has the button **I have the file**. When the person clicks it, the page counts the export as done. The mark clears, and the message keeps the sentences that a top-level page shows after the same export: what the export changed in the file, and that the validation had not finished, if it had not. When no such sentence is left, the message hides. An Export as that writes through the file picker clears the mark too, where the browser shows the picker. In the check, Chromium showed the picker only in a frame without a `sandbox` attribute that came from the origin of the host page. An Undo or a Redo back to the document that was last exported also clears the mark. Until an export clears the mark, that is the document that was read.
- **Downloads from a frame.** Give the frame `allow-downloads` so that the file arrives, and tell the people who use the page to check that each file arrived. A `sandbox` directive in a `Content-Security-Policy` header blocks downloads in the same way outside a frame, where the page clears the mark. Step 4 above already rules out such a header.
- **Closing without `allow-modals`.** The browser shows no warning before the frame closes or reloads with changes that are not exported.
- **Export as.** In a sandboxed frame, Chromium refuses the file picker with a `SecurityError` ("Sandboxed documents aren't allowed to show a file picker"), and the page downloads the file instead. There, Export as never writes back to the file that the person opened.

A page with `edit: false` cannot change the document, and a page with `view: 'table'` or `view: 'graph'` shows one view. Both suit a frame that only shows the SBOM.

The page keeps one document per frame. It does not talk to the parent page, and the parent page cannot send it a document. For a page that loads and saves through your server, see the design of [the storage adapter](adapter-design.md), which is not built.

### How this was checked

A script drove headless Chromium with Playwright. It served the host page and the page from one `node:http` server on `127.0.0.1`, clicked each control in the frame, and recorded downloads, dialogs, new tabs, the console, and the uncaught errors of the frame. To make the page read its parts in workers, the script made `performance.memory.jsHeapSizeLimit` report 1 byte in the frame before the page started. The browser profile had the clipboard permissions granted.

Not checked:

- Firefox and Safari.
- The native file picker. Headless Chromium has no person to answer it. Outside a frame it ends the picker with an `AbortError`, and the page then exports nothing, as when a person closes the picker. In a sandboxed frame, Chromium refuses the picker before it opens, as described above.
- The prompt that a browser shows before a page reads the clipboard.
