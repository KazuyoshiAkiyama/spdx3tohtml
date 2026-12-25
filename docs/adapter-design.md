# Design of the storage adapter

The storage adapter is a script that replaces how a generated page gets its SPDX document and where the page saves it. This document is the design of the adapter. Nothing in it is implemented. The owner decides from it whether the work enters the roadmap.

A page without an adapter stays what it is at 0.6.0, which is one HTML file that holds the document and the viewer and that loads nothing else. The adapter is for a person who serves the same view from a web server and wants the document to come from that server.

The owner made these decisions on 2026-12-13, and the design takes them as fixed.

| Decision | Consequence for the design |
| --- | --- |
| The adapter interface is a set of JavaScript functions. No REST interface is defined, and no sample for a REST server is written. | The page never fixes a URL scheme or a message format. The author of the adapter decides how it reaches a server. |
| The adapter is experimental, and stays experimental at 1.0. | The adapter is outside [the compatibility promise](roadmap-v1.md#the-compatibility-promise-of-10). |
| The command does not ship the page as several files. | The adapter is embedded in the HTML file. A server module is split from the page only after real use shows the need. |
| The sample adapter reads a copy of an Automotive Grade Linux document from GitHub Pages. | The sample data is fetched by a script and published on GitHub Pages. It is not committed. |

The owner did not decide the other points. The design settles some of them, argues each in its section, and lists them under [Choices that the owner can overrule](#choices-that-the-owner-can-overrule). The design leaves the others open, and [Open questions](#open-questions) lists each with its options and a recommendation.

## What the page does today

The design changes the behavior in this table. Each row names the file that holds the behavior now.

| Behavior at 0.6.0 | Where |
| --- | --- |
| The command embeds the document as JSON in `<script type="application/ld+json" id="spdx-data">`. Since 2026-12-22 it embeds the document in parts, which [the parts format](parts-format.md) describes. | `spdxWriter` in `src/html/page.ts` |
| The page reads that element once and gives the text to `parseDocument`. A failure replaces the page with one line of text. | `src/app/main.ts` |
| `parseDocument` calls `JSON.parse` and copies the result into objects that have no prototype. | `src/model/document.ts`, `bareObject` in `src/model/json.ts` |
| The page saves through **Save as**, **Save JSON-LD**, and **Save HTML**. Each one writes a file through the browser. | `exportAs`, `exportJson`, and `exportHtml` in `src/app/export-as.ts` |
| A save of an edited document first gives the document a new identity. | `written` in `src/app/export-as.ts`, `withNewCreationInfo` in `src/model/edited-export.ts` |
| The page shows a **Not exported** mark, and `beforeunload` warns while the mark is set. | `notExported` in `src/app/export-as.ts`, `onBeforeUnload` in `src/app/mount.ts` |
| The validation panel shows the schema issues and the model issues of the open document. An invalid document still opens. | `schemaIssuesInChunks` in `src/model/validate.ts`, `modelIssuesInChunks` in `src/model/conformance.ts` |
| The Content Security Policy of the page is one constant. It has `connect-src 'none'`, so the page can reach no server. | `CONTENT_SECURITY_POLICY` in `src/html/page.ts` |
| The source under `src/` never assigns `innerHTML`, and the bundle holds no `eval(` and no `new Function(`. | `test/view.test.ts`, `test/bundle.test.ts` |
| Without an input file the command reads standard input. | `inputSource` in `src/cli/run.ts` |
| `--serve` answers only with the page, and it sends the policy as a response header. | `startServer` in `src/cli/serve.ts` |
| **Save as** takes the stem of the suggested file name from the address of the page when that address names an HTML file, and from the title otherwise. | `exportAs` in `src/app/export-as.ts` |

## The interface

An adapter is one object that a script assigns to `globalThis.spdx3tohtmlAdapter`. The sketch below gives its shape in TypeScript.

```ts
interface Spdx3tohtmlAdapter {
	apiVersion: 1;
	name?: string;
	load?(context: { signal: AbortSignal }): Promise<LoadResult>;
	save?(request: SaveRequest): Promise<void>;
}

interface LoadResult {
	text: string;
	title?: string;
}

interface SaveRequest {
	text: string;
	title: string;
}
```

A member that the adapter leaves out keeps the behavior of 0.6.0. An adapter without `load` opens the embedded document. An adapter without `save` keeps the file saves and adds nothing. An adapter with neither member is an error, because it replaces nothing. An adapter with `load` does not receive an embedded document, and the page does not open one.

### load returns the text of the document

`load` resolves to the JSON-LD source as a string, and the page parses it. The page does not accept a parsed object.

`parseDocument` is the one place where outside data enters the page, and it starts from text. A parsed object would skip `JSON.parse`, so it could contain a getter, a proxy, a cycle, or a prototype, and none of those can come out of `JSON.parse`. The page would need a second set of checks for a second kind of input. A string has none of these cases.

The page checks `typeof text === 'string'` and refuses anything else, an object with a `toString` method included. The page uses a `title`, and the `name` of the adapter, only when the value is a string.

`title` is optional. When `load` gives one, the page uses it as the title of the tab and as the stem of the file names that the file saves suggest. A page that serves many documents needs it, because `--title` fixes one title when the page is generated.

At 0.6.0, **Save as** prefers the file name in the address of the page to the title. On an adapter page the address names the viewer and not the document, so **Save as** takes the stem from the title there. Otherwise a page at `/sbom/viewer.html` would suggest `viewer.html` for every document.

### save receives the whole document

`save` receives the full JSON-LD text, and that text is byte for byte what **Save JSON-LD** would write at the same moment. The page does not send a difference.

A difference needs a patch format, and a patch format is a second specification to version. The whole document is the item that the roadmap already promises to keep meaning the same. An adapter that wants to send less can compare the text with the text that its `load` returned.

The page writes the new identity before it calls `save`, as it does before a file save. Therefore a document that a person edited reaches the server with its new identity.

`save` resolves when the document is stored. A rejection means that it is not stored, and the page keeps the **Not exported** mark.

The interface has no version of the stored document. When two readers open one document and both save, the second save replaces the first unless the server refuses it. That check belongs to the adapter and the server. For example, the adapter keeps the `ETag` that came with the document in `load`, sends it with `save`, and rejects with a message when the server answers that the document changed. `load` and `save` are members of one object, so they can share that state.

### An adapter without save does not make the page read-only

An adapter that defines only `load` keeps the file saves of 0.6.0. `--edit off` is the one way to write a page that cannot change the document, with or without an adapter.

The alternative rule, where a missing `save` means a read-only page, joins two settings that a person wants apart. For example, the first sample that the owner asked for defines only `load`, so that a document comes from a server and a reader still saves a file. Under the alternative rule that adapter would make the page read-only.

| Page | `adapter.save` present | `adapter.save` absent |
| --- | --- | --- |
| `--edit on` | **Save** calls the adapter. The file saves stay in the menu. | The file saves of 0.6.0. |
| `--edit off` | The page never calls `save`, and it shows no **Save** button. The file saves stay. | The file saves of 0.6.0. |

### Asynchronous calls, errors, cancellation, and reload

Both functions return promises. The table gives what the page does in each case.

| Case | What the page does |
| --- | --- |
| `load` is pending | The page shows the loading screen with a **Cancel** button. |
| A person presses **Cancel**, or leaves the page | The page aborts `context.signal`. An adapter that passes the signal to `fetch` stops the request. After **Cancel** the page shows **Retry**. |
| `load` rejects | The page shows the `message` of the error as text, and **Retry**. A rejection without a `message` string gets a fixed line. |
| `load` resolves to something that is not a `LoadResult` | The page treats it as a rejection and says that the adapter returned no text. |
| `load` resolves to text that `parseDocument` refuses | The page shows the line that 0.6.0 shows for an unreadable document, and **Retry**. |
| `load` never settles | The page waits. A time limit belongs to the adapter, because only its author knows how long the server can take. |
| `save` is pending | The **Save** button is disabled. The page starts no second `save` before the first one settles. A person can go on editing. |
| `save` rejects | The page shows the `message` of the error as text, or the fixed line, and the **Not exported** mark stays. |

A `save` has no cancel. When a request is on its way, the page cannot know whether the server stored the document, so a cancel would leave the **Not exported** mark wrong whenever the server did store it.

**Retry** calls `load` again, so `load` must be safe to call more than once.

The page has no action that calls `load` again once a document is open. A person reloads the tab, and the `beforeunload` warning of 0.6.0 protects unsaved changes.

### One document for each page load

`load` returns one document. The page has no list of documents and no way to switch between them.

A server that holds many documents serves one page and lets the adapter choose. For example, the adapter reads an identifier from `location.search` and asks the server for that document. The page itself never reads the query string or the fragment of the address. A list of documents is a page of the server and not of this tool.

## How the adapter enters the page

### The command embeds the adapter file

`--adapter <file.js>` reads a JavaScript file and embeds it in the page as a classic inline script, before the script of the page.

```html
<div id="app" data-adapter="on"></div>
<script id="adapter-script">...</script>
<script id="app-script">...</script>
```

The command does not run the file and does not parse it as JavaScript. The command checks only that the file can sit inside a `<script>` element unchanged. The command refuses a file that is not valid UTF-8, and a file that contains `</script` in any letter case, `<!--`, or a NUL character. The error names the sequence and tells the author to write `<\/script` in a string. A file that cannot be read or that is refused ends the command with exit code 2, as the file of `--config` does.

The adapter is a classic script and not a module. Therefore the file cannot use `import` or `await` at its top level, and an author who writes the adapter in several files bundles them into one file first. Because the command does not parse the file, a syntax error appears only when the page opens.

The command does not rewrite the file the way `escapeEmbeddedSource` rewrites the bundle of the page. That function turns every `</` into `<\/`. The change is safe in the bundle, which the build checks. In a file of an unknown author it can change the meaning: `a</b/.test(s)` compares `a` with a regular expression, and after the rewrite it does not compile.

With `--adapter` the input file becomes optional. A document that is given as a file is embedded as before, and an adapter without `load` opens it. A command line with `--adapter` and without an input file embeds no document, and the command does not read standard input. Without `--adapter`, such a command line reads standard input, as `docs/cli.md` says, and that behavior does not change.

### A global variable, read once

The adapter script assigns the object to `globalThis.spdx3tohtmlAdapter`. Classic scripts run in the order of the document, so the adapter script has finished when the script of the page starts.

The page reads the variable only when the `#app` element has `data-adapter="on"`, and only the command writes that attribute. The page reads the variable once, before it touches any document data, and keeps the functions in a local variable. As a result, a page that was generated without `--adapter` never looks at the variable, whatever a document contains.

On a page with `data-adapter="on"`, a variable that holds no usable adapter is an error. The cases are an adapter script that did not compile or that threw before it assigned the variable, an object with neither `load` nor `save`, a wrong `apiVersion`, and an adapter without `load` on a page that embeds no document. The page then shows one line that names the case, and it opens nothing. The page does not fall back to an embedded document, because a reader would take that copy for the document of the server.

The alternative is a registration function, where the adapter calls `spdx3tohtml.registerAdapter(...)`. For that call the script of the page must run first and wait, and the adapter script must run second. The page would start in two phases and would gain a public global of its own. Registration gives nothing that the variable does not give, so the design takes the variable.

### No reference to an outside script

The command does not write `<script src="...">`. A reference needs `script-src` to allow an origin, and then that origin can change the code of every copy of the page at any time. A reference also splits the page into two files, against the decision of the owner. An operator who wants one adapter for many pages generates each page with the same file.

### The other options stay options of the command

The adapter covers the document and its title only. The column configuration, the theme, the language, the icon, `--edit`, and `--view` stay fixed when the page is generated. `--title` sets the title of a page until `load` gives another one.

The command validates the column configuration and merges the theme into the stylesheet. Neither step exists in the page, and to move them the page would have to contain the YAML parser and every theme. An operator who needs two layouts generates two pages.

## Security

The adapter is code that the operator chose when the page was generated. The document is data that can come from anyone. The design keeps these two apart at every step, and the sections below give the mechanism and the test for each one.

### Who is trusted

| Party | Trust | What the party controls |
| --- | --- | --- |
| The operator, who runs the command | Trusted. The adapter is the operator's own program. | The adapter file, every option, and the server. |
| The author of a document, and anyone who can change what the server returns | Not trusted. | The text that `load` returns. |
| A person who sends a link to the page | Not trusted. | The query string and the fragment of the address. |
| The reader | Not trusted with the server. | The edits, and therefore the text that `save` receives. |

A hostile adapter is outside the design. The adapter runs with every right that the page has, so the page cannot defend against it, and it does not try. The user documentation must say this in its first paragraph.

### Data cannot become code

The rule of the design is that no path leads from a document to a script. Each path that could exist is closed by one mechanism, and each mechanism has a test.

| Path | Why it is closed | Test |
| --- | --- | --- |
| A document makes the command write an adapter | The command takes the adapter from the path after `--adapter` and from nowhere else. The document, the column configuration, the title, and the icon cannot name a file. | A hostile document without `--adapter` gives a page with no `adapter-script` element and no `data-adapter` attribute. |
| A page without `--adapter` picks up an adapter at run time | The page reads the variable only under `data-adapter="on"`. | A page without the attribute, with the variable set by the test, never calls it. |
| An element shadows the variable | A browser exposes an element with an `id`, and some elements with a `name`, as a global of that name. The page gives no element an `id` or a `name` that comes from a document, and it reads the variable before it draws any data. The page also accepts only an object whose `load` or `save` is a function. | An element with `id="spdx3tohtmlAdapter"` is refused as an adapter. |
| Loaded text runs | The text goes to `JSON.parse` through `parseDocument` and to nothing else before it is parsed. | The tests of 0.6.0 that forbid `innerHTML`, `eval(`, and `new Function(` stay. A loaded document full of `</script><script>` adds no script element. |
| Loaded text changes a prototype | `parseDocument` copies every object into one without a prototype. | A loaded document with a `__proto__` key leaves `Object.prototype` unchanged. |
| An error message or a title runs | The page writes both through `textContent` and `document.title`. | A rejection whose message holds markup shows the markup as text. |
| A loaded document reaches a saved page | **Save HTML** and **Save as** write the document into its part scripts and its root script through `documentWriter` of `src/parts/`, as they do for an embedded document since 2026-12-22. The root script is escaped for a script element, and the parts are base64. | A loaded document full of `</script><script>` gives a saved page with the script elements of 0.6.0 and no other. |
| A loaded title reaches a saved page | At 0.6.0 the title comes from the operator. With an adapter it can come from a server. **Save HTML** and **Save as** write it through `escapeHtmlText` in `pageHead`. | A loaded title that holds `</title><script>` gives a saved page with no added script element. |
| The adapter spreads through a saved page | **Save HTML** and **Save as** write a page without the adapter. See [Saved pages](#a-saved-page-is-a-standalone-copy). | A page saved from an adapter page has no `adapter-script` element and has the policy of 0.6.0. |

The adapter can read the address of the page, and the page cannot stop it. The user documentation must tell the author to treat the query string as an identifier and never as a URL to fetch or as text to run.

### The Content Security Policy opens one directive

A page without `--adapter` keeps the policy of 0.6.0 byte for byte. A page with `--adapter` differs in `connect-src` only. The command refuses `--adapter-connect` without `--adapter` with exit code 1, because the option would open the policy of a page that has no adapter.

`--adapter-connect <source>` adds one source to `connect-src`, and the option can be repeated. A source is `self` or one origin, such as `https://sbom.example.com`.

The command accepts a source only when the whole argument has one of these forms.

- `self`
- `https://`, a host name, and an optional port
- `http://localhost` or `http://127.0.0.1`, and an optional port

A host name is a series of labels that dots join. A label holds only the letters `a` to `z`, digits, and hyphens, and it starts and ends with a letter or a digit. A port is a number from 1 to 65535. Every other argument ends the command with exit code 1. The refused arguments include a wildcard, a path, a query, credentials, and another scheme. Therefore no space, semicolon, comma, quote, or asterisk from the command line can enter the policy.

The command does not rely on a URL parser for this check, because the parser keeps a semicolon, a comma, a quote, and an asterisk in a host name, and it turns `%2A` into an asterisk. For example, `new URL("https://a.com;x").origin` is `https://a.com;x` in Node.js 22.

Without the option, `connect-src` stays `'none'`, and an adapter that calls `fetch` fails with a policy error in the console.

```text
spdx3tohtml --adapter agl.js --adapter-connect self -o viewer.html
```

`script-src` does not change. The policy of 0.6.0 already allows inline scripts, and the adapter is one more inline script. `docs/decisions.tsv` has an open row about replacing that allowance with hashes. If that work is done, the command must also hash the adapter.

The other directives stay closed too. An adapter cannot load a script, an image, a font, or a worker from a server, and it cannot call `eval` or `new Function`. An author who bundles a library into the adapter must check the library against these limits.

`--serve` sends the policy as a response header from the same constant. With `--adapter` it must send the policy of the page, because a browser applies both policies and the stricter header would block the adapter. `--serve` answers only with the page, so it cannot serve data to an adapter. An operator who tries an adapter serves the page from the server that holds the data.

### An adapter page is weaker than a standalone page

This section states a cost of the feature, and the user documentation must state it too.

On a standalone page, `connect-src 'none'` stops `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, and `sendBeacon`. Suppose that a defect in the page let a document run a script. That script could not call a server, read an answer, or act with the cookies of the reader. An adapter page loses this protection for every source that `--adapter-connect` lists.

The policy does not stop a navigation on either kind of page. A script can still send data in the address of a page that it opens, because the navigation directives of Content Security Policy Level 3 are `form-action` and `frame-ancestors`, and neither covers an address that a script opens. The standalone page was never closed against this path, and the adapter does not change it.

An adapter page also runs in the origin of its server. If the page shares that origin with other applications, a defect in the page is a defect in all of them, and the page can use their cookies. Therefore the documentation recommends one of these setups. The first is an origin that serves only the page and its data. The second is a sandboxed `<iframe>` in a page of the application.

The setups differ in how the adapter reaches the server. On an origin of its own, the browser sends the session cookie of that origin with each request of the page. In a sandboxed `<iframe>` without `allow-same-origin`, the page has an opaque origin. The browser then treats each request of the page as a request from another origin. The server sees the origin `null` and must allow it with a CORS header, and a cookie travels only when the adapter asks for credentials and the cookie permits use from another site.

An adapter in that frame therefore talks to the parent page with `postMessage`, and the parent page talks to the server. The frame needs `allow-scripts` to run, `allow-downloads` for the file saves, `allow-modals` for the `beforeunload` warning, and `allow-popups` for **Open** in the dialog after **Save as**. These statements come from the definition of the `sandbox` attribute in the HTML Standard, and the browser test of the plan checks them.

### A saved page is a standalone copy

**Save HTML** and **Save as** on an adapter page write the standalone page of 0.6.0. The copy embeds the document as it is on the screen, contains no adapter, and has `connect-src 'none'`.

A person saves a page to send it to someone. The receiver opens it from a disk, where the server is out of reach, so a copy with the adapter would fail to load. A copy with the adapter would also contain the addresses of an internal server to every receiver.

### Loaded data passes the checks of an embedded document

A loaded document takes the path of an embedded one: `parseDocument`, then the page, then the validation panel, which runs `schemaIssuesInChunks` in `src/model/validate.ts`. The adapter cannot skip a check, because it never hands the page anything but text.

The checks report, and they do not block. An invalid document opens with its issues listed, as it does at 0.6.0.

Some warnings of the command have no counterpart in the page. The command warns when the input holds invalid UTF-8, and when a number cannot be stored exactly. For a loaded document the page must count the inexact numbers with the `onInexactNumber` option of `parseDocument` and show the count. Invalid UTF-8 is replaced by `response.text()` before the page sees it, so the page cannot report it.

The count matters more on an adapter page, because a file save writes the changed numbers to a new file, while `save` writes them over the copy of the server. The count relies on the source text that `JSON.parse` passes to its reviver, and a browser that passes none reports no count.

One refusal moves from the command to the page. The command exits with code 2 for an input that `parseDocument` refuses, so such a document never becomes a page. A loaded document of that kind reaches the page, and the page shows the line for an unreadable document.

### A large document can still stop the page

The page of 0.6.0 has no limit on the size of a document, and the adapter adds none. The parse and the checks run on the main thread, so the tab is blocked while they run.

The graph of 0.6.0 has these defenses. Above `DAGRE_NODE_LIMIT` in `src/app/layout.ts`, which is 2,000 drawn nodes, the layout falls back to one column of nodes for each depth. `START_NODE_LIMIT` in `src/model/depth.ts` limits the nodes that a graph draws at first to 1,000. The defense of the tables is `renderVertical: 'virtual'` in `src/app/table.ts`, which draws only the rows in view. `docs/decisions.tsv` records that a page of 53,755 elements did not load in 30 seconds. That measurement is older than the fallback, and no later measurement of a large document exists.

The adapter changes who pays. A standalone page is slow for the person who generated it from a file of a known size. An adapter page can receive any size from the server. A limit on the length of the loaded text would let the page refuse a longer text before it parses. Whether the first release has such a limit is an [open question](#open-questions), because no measurement supports a number.

Neither the length in bytes nor the number of elements predicts the cost well. The table gives the time of the first run in a fresh process of Node.js 22 on the machine of this work. Each document was run in five processes.

| Document | Size | `JSON.parse` | `validateDocument` |
| --- | --- | --- | --- |
| Rootfs document of Automotive Grade Linux | 16,644,602 bytes | About 20 ms | 717 ms to 794 ms |
| Document of Yocto 5.2 | 2,758,671 bytes | About 4 ms | 280 ms to 298 ms |

That is, six times the bytes cost about two and a half times the time, while the two documents hold about the same number of elements. The generated schema validator took the largest share of the time. These numbers come from Node.js on a desktop machine and not from a browser on a phone.

### The tool holds no credentials

The command has no option for a token, a password, or a header, and the page stores nothing. Authentication belongs to the adapter and the server.

The adapter file is embedded as plain text in a page that anyone with the address can read. Therefore a secret in the adapter file is a published secret. The documentation must say so, and must point to the ways that keep the secret out of the file. The first is a session cookie of the server, which the browser sends when the page and the data share an origin. The second is a login page of the server that the adapter sends the browser to.

The server cannot trust the page. A reader can change the page in the browser, or call the server without the page. Therefore the server checks each request itself: who sends it, whether that person may store the document, and how long the text is. A server that authenticates with a cookie also needs its own defense against a request that another site forges. The page cannot make these checks for the server.

## The page with an adapter

### Loading and failure

While `load` is pending, the page shows one line that says the document is loading, the `name` of the adapter, and **Cancel**. After a failure the page shows the message and **Retry**. Both screens use the place where 0.6.0 shows the line for an unreadable document.

### Save

With `adapter.save`, the toolbar shows **Save** as its main button, and Ctrl+S calls it. The hint of the button names the adapter. **Save as**, **Save JSON-LD**, and **Save HTML** move to the menu. They still write a file to the disk of the reader, as they do at 0.6.0.

While the adapter saves, the status line says so. After a success the status line says that the document is saved, and no dialog opens. The dialog of 0.6.0 offers to open the saved file, and a save to a server has no file to open.

### The Not exported mark

With `adapter.save`, only a successful `save` clears the **Not exported** mark. A file save does not clear it. A reader who exported a file and closes the tab has not stored the document on the server, and the warning must say so.

A reader can edit while a `save` is pending. The mark then stays after the `save` succeeds, because the page compares the document on the screen with the document that it sent. `notExported` in `src/app/export-as.ts` makes this comparison for **Save as**.

Without `adapter.save` the mark works as it does at 0.6.0, where each file save clears it.

### The reader can see that the page is not standalone

The status line of an adapter page shows the `name` of the adapter, or `adapter` when it has none. A reader can tell from it that the page talks to a server.

### Edit mode and the views

`--edit off` and `--view` combine with the adapter without a special case. `--edit off` gives the row of the table under [An adapter without save](#an-adapter-without-save-does-not-make-the-page-read-only). `--view table` and `--view graph` change which parts of the page exist, and the loading screen, the **Save** button, and the status line belong to the parts that every view has.

## Versions and the experimental status

### The adapter declares the version it was written for

`apiVersion` is required and is an integer. The page of one release supports one value. When the values differ, the page calls nothing and shows both numbers. For example, "This page runs adapters of version 2, and this adapter declares version 1."

The number rises with every change that can break a working adapter. A new optional member does not raise it, and the page ignores members that it does not know.

A mismatch appears the first time an operator opens a page that a newer command generated. The command cannot find it earlier, because it never runs the adapter.

### How a user learns that the adapter is experimental

The design marks the status in these places.

- The command writes one line to standard error each time `--adapter` is used. The line says that the option is experimental and can change in any release.
- `docs/cli.md` marks `--adapter` and `--adapter-connect` as experimental.
- The roadmap adds a row to the table of items that are not promised. The row covers `--adapter`, `--adapter-connect`, the interface, and the behavior of an adapter page.

While the adapter is experimental, a release that raises the version supports only the new one. No release warns first.

## The alternatives

Each alternative solves a part of the problem. The table gives the reason for the choice, and the sections after it give the detail.

| Approach | Load | Save | Code from the operator in the page | Verdict |
| --- | --- | --- | --- | --- |
| Adapter | Yes | Yes | Yes | Chosen. |
| `?src=` in the address | Yes | No | No | Not built. An adapter can do it. |
| `mount()` as a JavaScript interface | Yes | Yes | The page becomes a library | Deferred until real use asks for it. |
| `postMessage` to a parent page | Yes | Yes | No | Not built as a protocol. An adapter can do it, and the documentation recommends the `<iframe>`. |

### A source in the address

With `?src=<url>` the page would fetch the address that the query string names. The person who writes the link chooses what the page shows, so a reader can be shown a false document under the address of a trusted server. The page would need `connect-src` open to origins that nobody knows when the page is generated. The approach has no save and no authentication.

An operator who wants this behavior writes an adapter of a few lines that reads an identifier from the query string and checks it against the documents of the server.

### The page as a library

The page would publish `mount(element, options)` as a module, and an application would call it with its own load and save functions. This form is the cleanest for an application that already has a build.

The form makes the stylesheet and the element structure of the page a contract, because they then live inside a page of someone else. The roadmap says that those internals can change in any release. The form also needs a second published file. The owner has decided to split a server module from the page only when real use shows the need, and this alternative is that module.

### Messages to a parent page

The generated page would sit in an `<iframe>`. The parent page would send the document with `postMessage`, and the page would send each save back.

Of the approaches in the table, this one keeps data and code furthest apart. No code of the operator enters the page, the policy keeps `connect-src 'none'`, and a sandboxed `<iframe>` gives the page an origin of its own. The cost is a message protocol. A protocol is a specification that the tool must version, and the owner decided against one for REST on the same ground. The parent page must also check the origin of every message, because a parent page without that check accepts a document from any site.

The adapter covers this case without a protocol of the tool, because an adapter can itself speak `postMessage` to its parent. If a second user asks for the page inside an application with a login, that adapter is the first example to write.

## The sample adapter

The sample shows that the mechanism works, and it lets a person open a larger SPDX 3 document on a phone.

### What the sample does

The sample replaces `load` with a fetch of a copy on the same origin. It replaces `save` with a download whose file name contains the date. The second replacement is small on purpose, because it only has to show that `save` is called with the text.

```js
globalThis.spdx3tohtmlAdapter = {
	apiVersion: 1,
	name: 'AGL sample',
	async load({ signal }) {
		const response = await fetch('data/agl-rootfs.spdx.json', { signal });
		if (!response.ok) throw new Error(`The sample data answered ${response.status}`);
		return { text: await response.text(), title: 'agl-ivi-demo-qt-rootfs' };
	},
	async save({ text, title }) {
		const link = document.createElement('a');
		link.href = URL.createObjectURL(new Blob([text], { type: 'application/ld+json' }));
		link.download = `${title}.${new Date().toISOString().slice(0, 10)}.spdx.json`;
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 1000);
	},
};
```

The sample revokes the address of the download after one second, as `download` in `src/app/download.ts` does. The page is generated with `--adapter-connect self`.

The design holds no sample that calls a REST server, because the owner decided on 2026-12-13 to leave that sample out.

### The data, checked at the source

These facts were read from `download.automotivelinux.org` on 2026-12-13, from the snapshot `2026-12-13-b3952` of the `qemux86-64` build.

| File under `deploy/` | Size | Content |
| --- | --- | --- |
| `spdx/3.0.1/qemux86_64/packages/package-base-files.spdx.json` | 16,868 bytes | One package. It is the committed fixture, from the snapshot `2026-12-08-b3947`. |
| `spdx/3.0.1/qemux86_64/rootfs/initramfs-netboot-image-qemux86-64-rootfs.spdx.json` | 205,948 bytes | Not inspected. |
| `spdx/3.0.1/qemux86_64/rootfs/agl-ivi-demo-qt-qemux86-64-rootfs.spdx.json` | 16,644,602 bytes | 4,035 elements. See below. |
| `images/qemux86-64/agl-ivi-demo-qt-qemux86-64.spdx.json` | 82,114,530 bytes | The whole image. Not downloaded. |

The owner named the rootfs document of 16.6 MB as the candidate. These facts about it bear on that choice.

- **It is large in bytes and small in elements.** Of its 4,035 elements, 4,025 are files and one is a package. One relationship lists 75,484 targets and takes 12.7 MB of the file. Of those targets, 71,459 are files that other documents hold. The page would show a long table of files and one package. The brief of this design sets another candidate aside because its packages are thin, and this document has the same weakness. Only the whole image of 82 MB holds the packages.
- **The server sends no `Access-Control-Allow-Origin` header for it.** A request with an `Origin` header got none back. A page on another origin cannot fetch the file.
- **The address of a snapshot does not last, and the address of a release lasts longer.** The server listed seven dated snapshots, from `2026-12-07-b3946` to `2026-12-13-b3952`. A dated address stops working when its snapshot leaves the list. In contrast, the release `vimba/22.0.1` holds a document of the same name under `AGL/release/vimba/22.0.1/qemux86-64/deploy/spdx/3.0.1/qemux86_64/rootfs/`. That document has 17,125,381 bytes and 4,178 elements, of which 4,168 are files and one is a package. The server sends no `Access-Control-Allow-Origin` header for it either. A release address expires too, only later. On 2026-12-13 the server kept the release lines `unagi`, `vimba`, and `walleye` under `AGL/release/`. The address of the older line `trout` answered 404, and its files were on `archive.automotivelinux.org`.

The transfer is small. The server sent the snapshot file as about 0.8 MB with gzip, and the number changed by a few kilobytes from request to request. The open point is the phone, which must parse 16.6 MB and hold the result. Whether the page of 0.6.0 opens this document was not measured, because no browser starts on the machine of this work. The command wrote the page of 20.0 MB without an error.

### A second candidate from the Yocto Project

The brief of this design names a document of the Yocto Project release 5.2 as a candidate. The file is `core-image-minimal-dev-qemuarm64.rootfs.spdx.json` under `https://downloads.yoctoproject.org/releases/yocto/yocto-5.2/machines/qemu/qemuarm64/`. The table compares it with the rootfs document of Automotive Grade Linux. Both columns were read at the source on 2026-12-13.

| Fact | Rootfs document of Automotive Grade Linux | Document of Yocto 5.2 |
| --- | --- | --- |
| Size | 16,644,602 bytes | 2,758,671 bytes |
| Elements | 4,035 | 4,107 |
| Packages | 1 | 157 |
| Files | 4,025 | 2,509 |
| Relationships | 3 | 912, of which 15 are VEX statements |
| Vulnerabilities | 0 | 38 |
| Relationship targets that the document itself holds | 4,026 of 78,325 | 5,706 of 5,706 |
| Address | A dated snapshot that expires. The release `vimba/22.0.1` holds a document of the same shape at an address that lasts until the release line moves to the archive. | A release directory |
| `Access-Control-Allow-Origin` header | None | None |

The two documents hold about the same number of elements, and the Yocto document has one sixth of the bytes. The Yocto document is the richer test of the page. It holds packages, files, licenses, vulnerabilities, and VEX statements, and every target of its relationships is an element of the document. Its address names a release and not a date, so a publishing workflow can fetch it on each run and compare a SHA-256. In contrast, it is not a file of Automotive Grade Linux, which the owner named as the source, and the terms of the file were not checked.

### Where the copy lives

A browser fetch from the origin of GitHub Pages to the server of Automotive Grade Linux fails, and a fetch to the server of the Yocto Project fails for the same reason. The design therefore compares the ways around the failure.

| Way | Works without a third party | Cost |
| --- | --- | --- |
| A copy on the origin of the page, on GitHub Pages | Yes | The project redistributes the file, with the attribution that `docs/sample-sources.md` already uses. |
| Ask Automotive Grade Linux to send the header | No | The sample waits for another project. |
| A proxy that adds the header | Yes | A service to run and to pay for, and an open proxy is a risk of its own. |
| Instructions to serve the page and the data from a local server | Yes | It does not reach a phone without more setup, so it does not let a person open the document on a phone. |

The copy on GitHub Pages is the way the owner chose, and the facts above support it. It is also the general answer for an adapter author, who should put the page and the data on one origin.

GitHub Pages serves every project site of one account from one origin. The sample therefore breaks the rule that the origin serves nothing else. The sample can accept the break, because its data is public and it uses no cookie.

The choice has a consequence for how the site is published. The workflow [Pages](../.github/workflows/pages.yml) builds the example pages and puts them on the branch `gh-pages`. A file that is published and not committed on `main` is added there.

The workflow can fetch a release document on each run and compare a SHA-256, so a release document needs no copy of its own while its address lasts. When the address moves, the publish fails at the fetch, and the owner sets the new address. A snapshot document needs a home outside the tree, because its address expires. Which source the workflow uses is an [open question](#open-questions).

## The implementation plan

The plan applies only if the owner accepts the design. Each phase ends in a state that the tests of that phase check.

1. **Name the boundary in the page.** `src/app/main.ts` and `mount` take the load and the save through one internal interface whose only implementation is the behavior of 0.6.0. No option exists yet. The existing tests need no change. They pass after the example pages are generated again, which every change of the script of the page requires, because each page embeds that script.
2. **Add the options and the policy.** The command gains `--adapter` and `--adapter-connect`. `renderPage` writes the adapter element and computes the policy. `--serve` sends the computed policy.
3. **Add the adapter path in the page.** The page reads the adapter, checks the version, and shows the loading screen, the failure screen, **Save**, and the status line, in English and in Japanese.
4. **Write the documentation and the sample.** A new `docs/adapter.md` is the reference and the security guidance. A script fetches the sample data, and a publishing workflow puts the sample page and the data on GitHub Pages. The feature index of the `verify` skill gains a file for the adapter.

### Tests

Mock adapters drive the page in Node, where the existing tests of `mount` run. A mock is an object in the test, so the tests need no server.

| Group | What it holds |
| --- | --- |
| Interface | A mock for each row of the table under [Asynchronous calls](#asynchronous-calls-errors-cancellation-and-reload): pending, cancelled, rejected, wrong result, unreadable text, a second `save` while the first is pending, and a rejected `save`. A mock for each case of a variable that holds no usable adapter. A `title` that is not a string. **Save as** on an adapter page suggests the loaded title. `save` receives the text that **Save JSON-LD** writes, with the new identity of an edited document. An edit while a `save` is pending leaves the **Not exported** mark, and so does a file save on a page with `adapter.save`. A loaded document with a schema issue, a model issue, and an inexact number shows each in the page. |
| Security regression | Every row of the table under [Data cannot become code](#data-cannot-become-code). |
| Command | The refusals of `--adapter` and `--adapter-connect` with their exit codes, `</SCRIPT` in capitals and `--adapter-connect` without `--adapter` among them. The line on standard error, and the exact policy for each combination, in the page and in the header of `--serve`. A source with a semicolon, a comma, a quote, an asterisk, `%2A`, or a space is refused, and so are an empty label and a port above 65535. A command line with `--adapter` and no input file reads no standard input. A page without `--adapter` holds no `adapter-script` element and no `data-adapter` attribute, and its policy is the policy of 0.6.0 byte for byte. An adapter file that would write a marker file if it ran leaves no marker. |
| Browser | The browser smoke opens an adapter page under its real policy. A fetch to a listed origin succeeds, and a fetch to an unlisted origin is blocked. A request from the same page in a sandboxed `<iframe>` has the origin `null`, and it contains no cookie unless the adapter asks for credentials. Only a browser enforces the policy and the sandbox, so Node cannot hold this test. |

### Rules of this design and what checks each one

A rule that a machine can check becomes a test or a type, and the list above names it. The rules below are the ones that no check can hold. They go into `docs/adapter.md` as guidance for the adapter author, and nowhere else.

- The adapter is the operator's own code, and the operator answers for it.
- No secret goes into the adapter file.
- The query string is an identifier and never a URL or code.
- The page and its data share an origin, and that origin serves nothing else.
- The server checks every request as if the page did not exist.

### Place in the roadmap

The adapter is outside the compatibility promise, so it does not block 1.0 and can enter at any release. These facts limit the choice.

- The browser test of the policy needs the browser smoke to run in CI. The check foundation of 0.7.0 delivers that.
- The large sample depends on how the page handles a large document, which is the work of 0.9.0.

The recommendation is to split the work along those facts. The mechanism, with phases 1 to 3 and a small sample that loads the committed AGL fixture, becomes a third part of 0.8.0. The large sample and the limit on the loaded text join the large-SBOM part of 0.9.0, where the measurements are made. The adapter has no order constraint with VEX, because `save` sends the text that **Save JSON-LD** writes, whatever that text holds.

The roadmap itself is not changed by this document.

## Choices that the owner can overrule

The design settles each point below, and the linked section gives the reason. The owner did not rule on them. An overruled choice changes the interface or the command, so the owner should read this table before the open questions.

| Choice of the design | Alternative that the design rejects | Section |
| --- | --- | --- |
| `load` returns text. | `load` returns a parsed object. | [load returns the text of the document](#load-returns-the-text-of-the-document) |
| `save` receives the whole document. | `save` receives a difference. | [save receives the whole document](#save-receives-the-whole-document) |
| The adapter and the server guard against two readers who save. | The interface has a version of the stored document. | [save receives the whole document](#save-receives-the-whole-document) |
| An adapter without `save` keeps the file saves. | An adapter without `save` makes the page read-only. | [An adapter without save does not make the page read-only](#an-adapter-without-save-does-not-make-the-page-read-only) |
| A page load opens one document. | The page lists documents and switches between them. | [One document for each page load](#one-document-for-each-page-load) |
| The command embeds the adapter file. | The page refers to a script on a server. | [No reference to an outside script](#no-reference-to-an-outside-script) |
| With `--adapter` and no input file, the command reads no standard input. | The command reads standard input as it does without `--adapter`. | [The command embeds the adapter file](#the-command-embeds-the-adapter-file) |
| The adapter is a global variable that the page reads once. | The adapter calls a registration function. | [A global variable, read once](#a-global-variable-read-once) |
| A page whose adapter is missing or wrong opens nothing. | The page falls back to the embedded document. | [A global variable, read once](#a-global-variable-read-once) |
| The adapter covers the document and its title only. | The adapter also supplies the column configuration, the theme, or the language. | [The other options stay options of the command](#the-other-options-stay-options-of-the-command) |
| `connect-src` opens only for the origins that `--adapter-connect` lists. | `--adapter` alone opens `connect-src`. | [The Content Security Policy opens one directive](#the-content-security-policy-opens-one-directive) |
| A saved page contains no adapter. | A saved page keeps the adapter. | [A saved page is a standalone copy](#a-saved-page-is-a-standalone-copy) |
| With `adapter.save`, Ctrl+S calls the adapter. | Ctrl+S stays **Save as**. | [Save](#save) |
| On an adapter page, **Save as** names the file after the title. | **Save as** names the file after the address of the page, as at 0.6.0. | [load returns the text of the document](#load-returns-the-text-of-the-document) |
| With `adapter.save`, only a save to the server clears the **Not exported** mark. | A file save clears the mark, as at 0.6.0. The page then behaves the same with and without an adapter, and a reader can lose changes that the server never received. | [The **Not exported** mark](#the-not-exported-mark) |
| `--adapter-connect` refuses a wildcard such as `https://*.example.com`. | The command accepts a wildcard. Content Security Policy allows one, and one page then reaches every host of a domain. | [The Content Security Policy opens one directive](#the-content-security-policy-opens-one-directive) |
| `load` does not receive an embedded document. | The page passes the embedded document as `context.embedded`, so that an adapter can fall back to it when the server is out of reach. No user has asked for this. | [The interface](#the-interface) |

## Open questions

The design leaves these points open for the owner. The first option of each is the recommendation.

1. **Does the work enter the roadmap, and where?**
   - The mechanism in 0.8.0 and the large sample in 0.9.0, as [Place in the roadmap](#place-in-the-roadmap) argues.
   - All of it in 0.9.0, in one part with large-SBOM support.
   - After 1.0.
   - Not at all.
2. **What is the name of the option?**
   - `--adapter`, with the line on standard error. The option keeps its name if the status ever changes.
   - `--experimental-adapter`. The status is in every command line, and the name must change when the status does.
3. **Which document is the large sample?**
   - Measure first. Open the rootfs document of 16.6 MB and the Yocto 5.2 document of 2.8 MB on a desktop browser and on the phone, and decide from the result. This design could not make the measurement.
   - The Yocto 5.2 document. It holds 157 packages and comes from a release address. It is not a file of Automotive Grade Linux, so this option changes the decision of the owner about the source, and its terms are unchecked.
   - The rootfs document of the release `vimba/22.0.1`, accepted as a list of files with one package. Its address outlasts the address of a snapshot, and it expires when the release line moves to the archive.
   - The initramfs rootfs document of 206 kB, which loads on any device and tests nothing about size.
   - A document that the project builds from several package documents of one snapshot, so that it holds real packages at a chosen size. This option needs a merge script, and the result is no longer an unmodified file of Automotive Grade Linux.
4. **Where does the publishing workflow get the sample data?**
   - The release address of the document, on each publish, with a SHA-256 that the workflow compares. The project stores no copy. A publish fails while the server of the source is down, and after Automotive Grade Linux moves the release line to its archive. This option exists for the release `vimba/22.0.1` and for Yocto 5.2, and not for a snapshot.
   - An asset of a GitHub release of this repository, uploaded once by the owner with its SHA-256. The publishing workflow copies it into the site. The file is in no branch.
   - The `latest` address of Automotive Grade Linux, fetched on each publish. The sample changes without notice and breaks when the layout of the server changes.
5. **Does the first release limit the length of the loaded text?**
   - No limit until 0.9.0 measures one, with the risk stated in the documentation.
   - A fixed limit now, for example 32 MiB, that the rootfs document passes. The number has no measurement behind it.
