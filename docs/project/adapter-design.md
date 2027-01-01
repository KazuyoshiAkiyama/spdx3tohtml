# Design of the storage adapter

The storage adapter is a script that replaces how a generated page gets its SPDX document and where the page saves it. This document is the design of the adapter, which is a part of 0.17.0. [adapter.md](../integration/adapter.md) is the guide for the person who writes an adapter.

A page without an adapter stays one HTML file that holds the document and the viewer and that loads nothing else. The adapter is for a person who serves the same view from a web server and wants the document to come from that server.

The owner made these decisions, and the design takes them as fixed. The first three are of 2026-12-13, and the others are of 2026-12-30. On 2026-12-30 the owner also changed one decision of 2026-12-13. The adapter was to be experimental.

| Decision | Consequence for the design |
| --- | --- |
| The adapter interface is a set of JavaScript functions. No REST interface is defined, and no sample for a REST server is written. | The page never fixes a URL scheme or a message format. The author of the adapter decides how it reaches a server. |
| The command does not ship the page as several files. | The adapter is embedded in the HTML file. A server module is split from the page only after real use shows the need. |
| The sample adapter reads a copy of its document from GitHub Pages. | The workflow that publishes the pages fetches the document and puts the copy beside the sample page. The document is not committed. |
| The adapter is inside [the compatibility promise](roadmap-v1.md#the-compatibility-promise-of-10). | The options, the interface, and what the page does with an adapter do not break in a minor or patch release from 1.0. No text calls the adapter experimental, and the command prints no line about its status. |
| The option is `--adapter`. | The option that opens the policy is `--adapter-connect`. |
| The large sample is the SBOM of the image `agl-ivi-demo-flutter` of Automotive Grade Linux, although it states no license. | [The sources of the samples](sample-sources.md) name the publisher and say that no license is stated. [The measurements](#the-measurements) are in this document. |
| The workflow fetches the sample from its release address on each publish, without a SHA-256. | The document is not committed. A publish fails while the server of the source is down, and when the address moves. |
| The loaded text has no limit on its length. | [The guide](../integration/adapter.md) states the risk. |

The owner did not decide the other points. The design settles them, argues each in its section, and lists them under [Choices of the design](#choices-of-the-design).

## What the page does today

The design changes the behavior in this table. Each row names the file that holds the behavior now.

| Behavior at 0.16.0 | Where |
| --- | --- |
| The command reads the document with the kernel, which is WebAssembly, and embeds an image of it that the page opens without a second reading. | `streamPage` in `src/convert/stream.ts` |
| The page opens the image in short tasks, and shows the step that it is at. A failure replaces the page with one line of text. | `src/app/main.ts`, `openKernel` in `src/app/open.ts` |
| The page contains the kernel that wrote the image, so it can read the text of a document too. **Export HTML** uses this. | `encoding` in `src/kernel/document.ts`, `imageOf` in `src/app/exported-files.ts` |
| The page writes files with **Export as**, **Export JSON-LD**, and **Export HTML**. | `exportCommands` in `src/app/export-as.ts` |
| An export of an edited document first gives the document a new identity, and each edited judgment the `CreationInfo` of the edit. | `newCreationInfo` in `src/kernel/export.ts` |
| The page shows a **Not exported** mark, and `beforeunload` warns while the mark is set. | `notExported` in `src/app/export-as.ts`, `onBeforeUnload` in `src/app/page.ts` |
| The validation panel shows the issues of the open document. An invalid document still opens. | `validationPanel` in `src/app/validation-view.ts` |
| The Content Security Policy of the page is one constant. It has `connect-src 'none'`, so the page can reach no server. It allows inline scripts and WebAssembly. | `CONTENT_SECURITY_POLICY` in `src/html/page.ts` |
| Without an input file the command reads standard input. | `inputSource` in `src/cli/run.ts` |
| `--serve` answers only with the page, and it sends the policy as a response header. | `startServer` in `src/cli/serve.ts` |
| **Export as** takes the stem of the suggested file name from the address of the page when that address names an HTML file, and from the title otherwise. | `exportAs` in `src/app/export-as.ts` |
| The command embeds the texts of the SPDX License List that the document names, and it names each product of a `--vex` file that matches no package. | `streamPage` in `src/convert/stream.ts` |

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

A member that the adapter leaves out keeps the behavior of a page without an adapter. An adapter without `load` opens the embedded document. An adapter without `save` keeps the exports and adds nothing. An adapter with neither member is an error, because it replaces nothing. An adapter with `load` does not receive an embedded document, and the page does not open one.

### load returns the text of the document

`load` resolves to the JSON-LD source as a string, and the kernel in the page reads it. The page does not accept a parsed object.

The kernel is the one place where outside data enters the page, and it starts from text. A parsed object would skip that reader, so it could contain a getter, a proxy, a cycle, or a prototype. The page would need a second set of checks for a second kind of input. A string has none of these cases.

One instance of the kernel reads the text and gives the image, and a second instance opens the image as it opens an embedded one. The page then lets the first instance go, because the memory of WebAssembly never shrinks. The page has one way to open a document, whether the command or the page made the image.

The page checks `typeof text === 'string'` and refuses anything else, an object with a `toString` method included. The page uses a `title`, and the `name` of the adapter, only when the value is a string.

`title` is optional. When `load` gives one, the page uses it as the title of the tab and of the header, and as the stem of the file names that the exports suggest. A page that serves many documents needs it, because `--title` fixes one title when the page is generated.

Without an adapter, **Export as** prefers the file name in the address of the page to the title. On a page whose adapter has `load`, the address names the viewer and not the document, so **Export as** takes the stem from the title there. Otherwise a page at `/sbom/viewer.html` would suggest `viewer.html` for every document.

### save receives the whole document

`save` receives the full JSON-LD text, and that text is byte for byte what **Export JSON-LD** would write at the same moment. The page does not send a difference.

A difference needs a patch format, and a patch format is a second specification to version. The whole document is the item that the compatibility promise covers already. An adapter that wants to send less can compare the text with the text that its `load` returned.

The text has the new identity and the new `CreationInfo` of an export. Therefore a document that a person edited reaches the server with them.

`save` resolves to nothing when the document is stored. A rejection means that it is not stored, and the page keeps the **Not saved** mark. The page treats any other result as a failure. An author who returns the promise of `fetch` would otherwise see a success for the answer 500, and the rule keeps the result free for a later version.

The interface has no version of the stored document. When two readers open one document and both save, the second save replaces the first unless the server refuses it. That check belongs to the adapter and the server. For example, the adapter keeps the `ETag` that came with the document in `load`, sends it with `save`, and rejects with a message when the server answers that the document changed. `load` and `save` are members of one object, so they can share that state.

### An adapter without save does not make the page read-only

An adapter that defines only `load` keeps the exports. `--edit off` is the one way to write a page that cannot change the document, with or without an adapter.

The alternative rule, where a missing `save` means a read-only page, joins two settings that a person wants apart. For example, the first sample that the owner asked for defines only `load`, so that a document comes from a server and a reader still exports a file. Under the alternative rule that adapter would make the page read-only.

| Page | `adapter.save` present | `adapter.save` absent |
| --- | --- | --- |
| `--edit on` | **Save** calls the adapter. The exports are in the menu. | The exports of a page without an adapter. |
| `--edit off` | The page never calls `save`, and it shows no **Save** button. The exports stay in the toolbar. | The exports of a page without an adapter. |
| `--diff` | The page compares and exports nothing, so it never calls `save`. | The page exports nothing. |

### Asynchronous calls, errors, cancellation, and reload

Both functions return promises. The table gives what the page does in each case.

| Case | What the page does |
| --- | --- |
| `load` is pending | The page shows the loading screen with a **Cancel** button. |
| A person presses **Cancel**, or leaves the page | The page aborts `context.signal`. An adapter that passes the signal to `fetch` stops the request. After **Cancel** the page shows **Try again**. |
| `load` rejects | The page shows the `message` of the error as text, and **Try again**. A rejection with a string shows the string, and one with neither gets a fixed line. |
| `load` resolves to something that is not a `LoadResult` | The page treats it as a rejection and says that the adapter returned no text. |
| `load` resolves to text that the kernel refuses | The page shows the reason that the command gives for the same input, and **Try again**. |
| `load` never settles | The page waits. A time limit belongs to the adapter, because only its author knows how long the server can take. |
| `save` is pending | The **Save** button is disabled. The page starts no second `save` before the first one settles. A person can go on editing. |
| `save` rejects | The page shows the `message` of the error as text, or the fixed line, and the **Not saved** mark stays. |

A `save` has no cancel. When a request is on its way, the page cannot know whether the server stored the document, so a cancel would leave the **Not saved** mark wrong whenever the server did store it.

**Try again** calls `load` again, so `load` must be safe to call more than once.

The page has no action that calls `load` again once a document is open. A person reloads the tab, and the `beforeunload` warning protects changes that are not saved.

### One document for each page load

`load` returns one document. The page has no list of documents and no way to switch between them.

A server that holds many documents serves one page and lets the adapter choose. For example, the adapter reads an identifier from `location.search` and asks the server for that document. The page itself never reads the query string, and it uses the fragment only to return to a place in the open document. A list of documents is a page of the server and not of this tool.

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

The command does not rewrite the file the way `escapeEmbeddedSource` rewrites the bundle of the page. That function turns `</` into `<\/`. The change is safe in the bundle, which the build checks. In a file of an unknown author it can change the meaning. For example, `a</b/.test(s)` compares `a` with a regular expression, and after the rewrite it does not compile.

With `--adapter` the input file becomes optional. A document that is given as a file is embedded as before, and an adapter without `load` opens it. A command line with `--adapter` and without an input file embeds no document, and the command does not read standard input. Without `--adapter`, such a command line reads standard input, as `docs/command/cli.md` says, and that behavior does not change.

### A global variable, read once

The adapter script assigns the object to `globalThis.spdx3tohtmlAdapter`. Classic scripts run in the order of the document, so the adapter script has finished when the script of the page starts. The page calls `load` and `save` as members of the object, so that both can use `this`.

The page reads the variable only when the `#app` element has `data-adapter="on"`, and only the command writes that attribute. The page reads the variable once, before it touches any document data, and keeps the functions in a local variable. As a result, a page that was generated without `--adapter` never looks at the variable, whatever a document contains.

On a page with `data-adapter="on"`, a variable that holds no usable adapter is an error. The cases are an adapter script that did not compile or that threw before it assigned the variable, an object with neither `load` nor `save`, a `load` or a `save` that is not a function, a wrong `apiVersion`, and an adapter without `load` on a page that embeds no document. The page then shows one line that names the case, and it opens nothing. The page does not fall back to an embedded document, because a reader would take that copy for the document of the server.

The alternative is a registration function, where the adapter calls `spdx3tohtml.registerAdapter(...)`. For that call the script of the page must run first and wait, and the adapter script must run second. The page would start in two phases and would gain a public global of its own. Registration gives nothing that the variable does not give, so the design takes the variable.

### No reference to an outside script

The command does not write `<script src="...">`. A reference needs `script-src` to allow an origin, and then that origin can change the code of every copy of the page at any time. A reference also splits the page into two files, against the decision of the owner. An operator who wants one adapter for many pages generates each page with the same file.

### The other options stay options of the command

The adapter covers the document and its title only. The column configuration, the theme, the language, the icon, `--edit`, and `--view` stay fixed when the page is generated. `--title` sets the title of a page until `load` gives another one.

The command validates the column configuration and merges the theme into the stylesheet. Neither step exists in the page, and to move them the page would have to contain the YAML parser and every theme. An operator who needs two layouts generates two pages.

The statements of `--vex` and the older document of `--diff` work with a loaded document, because the page applies both when it opens the document. The command cannot see the loaded document, so it differs in these points.

- It does not name the products of a `--vex` file that match no package when it has no input file.
- It cannot know which license texts a loaded document needs, so it embeds every text of the SPDX License List. The owner decided this on 2026-12-30. The texts have 5.1 MB, and compressed they add 1.3 MB to the page. `--license-texts off` leaves them out. **Export HTML** writes only the texts that its document needs, as the command does.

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
| Loaded text runs | The text goes to the kernel as bytes and to nothing else before it is read. | The tests that forbid `innerHTML`, `eval(`, and `new Function(` stay. A loaded document full of `</script><script>` adds no script element. |
| Loaded text changes a prototype | The kernel holds the document in its own memory, and the page writes no key of a document into an object with a prototype. | A loaded document with a `__proto__` key leaves `Object.prototype` unchanged. |
| An error message or a title runs | The page writes both through `textContent` and `document.title`. | A rejection whose message holds markup shows the markup as text. |
| A loaded document reaches an exported page | **Export HTML** and **Export as** write the document as an image of the kernel, in base64, as they do for an embedded document. | A loaded document full of `</script><script>` gives an exported page with the script elements of any page and no other. |
| A loaded title reaches an exported page | Without an adapter the title comes from the operator. With an adapter it can come from a server. **Export HTML** and **Export as** write it through `escapeHtmlText` in `pageStart`. | A loaded title that holds `</title><script>` gives an exported page with no added script element. |
| The adapter spreads through an exported page | **Export HTML** and **Export as** write a page without the adapter. See [Exported pages](#an-exported-page-is-a-standalone-copy). | A page exported from an adapter page has no `adapter-script` element and has the policy of a page without an adapter. |

The adapter can read the address of the page, and the page cannot stop it. The user documentation must tell the author to treat the query string as an identifier and never as a URL to fetch or as text to run.

### The Content Security Policy opens one directive

A page without `--adapter` keeps its policy byte for byte. A page with `--adapter` differs in `connect-src` only. The command refuses `--adapter-connect` without `--adapter` with exit code 2, because the option would open the policy of a page that has no adapter.

`--adapter-connect <source>` adds one source to `connect-src`, and the option can be repeated. A source is `self` or one origin, such as `https://sbom.example.com`.

The command accepts a source only when the whole argument has one of these forms.

- `self`
- `https://`, a host name, and an optional port
- `http://localhost` or `http://127.0.0.1`, and an optional port

A host name is a series of labels that dots join. A label holds only the letters `a` to `z`, digits, and hyphens, and it starts and ends with a letter or a digit. A port is a number from 1 to 65535. Every other argument ends the command with exit code 2. The refused arguments include a wildcard, a path, a query, credentials, and another scheme. Therefore no space, semicolon, comma, quote, or asterisk from the command line can enter the policy.

The command does not rely on a URL parser for this check, because the parser keeps a semicolon, a comma, a quote, and an asterisk in a host name, and it turns `%2A` into an asterisk. For example, `new URL("https://a.com;x").origin` is `https://a.com;x` in Node.js 22.

Without the option, `connect-src` stays `'none'`, and an adapter that calls `fetch` fails with a policy error in the console.

```text
spdx3tohtml --adapter agl.js --adapter-connect self -o viewer.html
```

`script-src` does not change. The policy already allows inline scripts, and the adapter is one more inline script. `docs/project/decisions.tsv` has an open row about replacing that allowance with hashes. If that work is done, the command must also hash the adapter.

The other directives stay closed too. An adapter cannot load a script, an image, a font, or a worker from a server, and it cannot call `eval` or `new Function`. An author who bundles a library into the adapter must check the library against these limits.

`--serve` sends the policy as a response header from the same constant. With `--adapter` it must send the policy of the page, because a browser applies both policies and the stricter header would block the adapter. `--serve` answers only with the page, so it cannot serve data to an adapter. An operator who tries an adapter serves the page from the server that holds the data.

### An adapter page is weaker than a standalone page

This section states a cost of the feature, and the user documentation must state it too.

On a standalone page, `connect-src 'none'` stops `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, and `sendBeacon`. Suppose that a defect in the page let a document run a script. That script could not call a server, read an answer, or act with the cookies of the reader. An adapter page loses this protection for every source that `--adapter-connect` lists.

The policy does not stop a navigation on either kind of page. A script can still send data in the address of a page that it opens, because the navigation directives of Content Security Policy Level 3 are `form-action` and `frame-ancestors`, and neither covers an address that a script opens. The standalone page was never closed against this path, and the adapter does not change it.

An adapter page also runs in the origin of its server. If the page shares that origin with other applications, a defect in the page is a defect in all of them, and the page can use their cookies. Therefore the documentation recommends one of these setups. The first is an origin that serves only the page and its data. The second is a sandboxed `<iframe>` in a page of the application.

The setups differ in how the adapter reaches the server. On an origin of its own, the browser sends the session cookie of that origin with each request of the page. In a sandboxed `<iframe>` without `allow-same-origin`, the page has an opaque origin. The browser then treats each request of the page as a request from another origin. The server sees the origin `null` and must allow it with a CORS header, and the browser sends a cookie only when the adapter asks for credentials and the cookie permits use from another site.

An adapter in that frame therefore talks to the parent page with `postMessage`, and the parent page talks to the server. The frame needs `allow-scripts` to run, `allow-downloads` for the exports, `allow-modals` for the `beforeunload` warning, and `allow-popups` for **Open** in the dialog after **Export as**. These statements come from the definition of the `sandbox` attribute in the HTML Standard, and the browser test of the plan checks them.

### An exported page is a standalone copy

**Export HTML** and **Export as** on an adapter page write a page without an adapter. The copy embeds the document as it is on the screen, contains no adapter, and has `connect-src 'none'`.

A person exports a page to send it to someone. The receiver opens it from a disk, where the server is out of reach, so a copy with the adapter would fail to load. A copy with the adapter would also contain the addresses of an internal server to every receiver.

### Loaded data passes the checks of an embedded document

A loaded document takes the path of an embedded one: the kernel, then the page, then the validation panel. The adapter cannot skip a check, because it never hands the page anything but text.

The checks report, and they do not block. An invalid document opens with its issues listed.

The command warns about numbers that cannot be stored exactly, and about halves of characters. The kernel in the page counts both, and the page shows the same sentences under the toolbar until the reader closes them. `response.text()` replaces invalid UTF-8 before the page sees it, so the page cannot report that. The same holds for half a character that the string of an adapter contains unescaped.

The count matters more on an adapter page, because an export writes the changed numbers to a new file, while `save` writes them over the copy of the server.

One refusal moves from the command to the page. The command exits with code 2 for an input that the kernel refuses, so such a document never becomes a page. A loaded document of that kind reaches the page, and the page shows the reason.

### A large document can still stop the page

The page has no limit on the size of a document, and the adapter adds none. The page reads and opens a loaded document in short tasks, so that it can draw and answer between them. The memory is the limit. The kernel has at most 4 GB, a JavaScript string has at most 536,870,888 characters in Chromium, and a phone closes a tab long before that.

A page without an adapter is slow for the person who generated it from a file of a known size. An adapter page can receive any size from the server. The owner decided on 2026-12-30 to set no limit until a measurement supports one. [The guide](../integration/adapter.md) tells the author that the server or the adapter must refuse a document that is too long.

### The tool holds no credentials

The command has no option for a token, a password, or a header, and the page stores nothing. Authentication belongs to the adapter and the server.

The adapter file is embedded as plain text in a page that anyone with the address can read. Therefore a secret in the adapter file is a published secret. The documentation must say so, and must point to the ways that keep the secret out of the file. The first is a session cookie of the server, which the browser sends when the page and the data share an origin. The second is a login page of the server that the adapter sends the browser to.

The server cannot trust the page. A reader can change the page in the browser, or call the server without the page. Therefore the server checks each request itself: who sends it, whether that person may store the document, and how long the text is. A server that authenticates with a cookie also needs its own defense against a request that another site forges. The page cannot make these checks for the server.

## The page with an adapter

### Loading and failure

While `load` is pending, the page shows one line that says the document is loading, the `name` of the adapter, and **Cancel**. After a failure the page shows the message and **Try again**. Both screens use the place where a page without an adapter shows the line for an unreadable document.

### Save

With `adapter.save`, the toolbar shows **Save** as its main button, and Ctrl+S calls it. The hint of the button names the adapter. **Export as**, **Export JSON-LD**, and **Export HTML** are in the menu. They write a file to the disk of the reader.

While the adapter saves, the button is disabled. After a success the page says that the document is saved, and no dialog opens. The dialog after **Export as** offers to open the file, and a save to a server has no file to open. After a failure the page shows the reason until the reader closes it or saves again, also after an edit.

### The Not saved mark

With `adapter.save`, the mark reads **Not saved**, and only a successful `save` clears it. An export does not clear it. A reader who exported a file and closes the tab has not stored the document on the server, and the warning must say so.

A reader can edit while a `save` is pending. The mark then stays after the `save` succeeds, because the page compares the document on the screen with the document that it sent.

Without `adapter.save` the mark is **Not exported**, and each export clears it.

### The reader can see that the page is not standalone

The header of an adapter page shows the `name` of the adapter, or `adapter` when it has none. A reader can tell from it that the page talks to a server.

### Edit mode and the views

`--edit off` and `--view` combine with the adapter without a special case. `--edit off` gives the row of the table under [An adapter without save](#an-adapter-without-save-does-not-make-the-page-read-only). `--view table` and `--view graph` change which parts of the page exist, and the loading screen, the **Save** button, and the name belong to the parts that every view has.

## Versions

`apiVersion` is required and is an integer. The page of one release supports one value, which is 1. When the values differ, the page calls nothing and shows both numbers. For example, "This page runs adapters of version 1, and this adapter declares version 2."

The number rises with every change that can break a working adapter. A new optional member does not raise it, and the page ignores members that it does not know. The guide reserves every name that does not start with `_`, so that a later member does not meet a member of the author.

The adapter is inside the compatibility promise. From 1.0, a release that refuses version 1 is therefore a major release, and at least one minor release warns first.

A mismatch appears the first time an operator opens a page that a newer command generated. The command cannot find it earlier, because it never runs the adapter.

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

A module would publish `mount(element, options)` as a module, and an application would call it with its own load and save functions. This form is the cleanest for an application that already has a build.

The form makes the stylesheet and the element structure of the page a contract, because they then live inside a page of someone else. The roadmap says that those internals can change in any release. The form also needs a second published file. The owner has decided to split a server module from the page only when real use shows the need, and this alternative is that module.

### Messages to a parent page

The generated page would sit in an `<iframe>`. The parent page would send the document with `postMessage`, and the page would send each save back.

Of the approaches in the table, this one keeps data and code furthest apart. No code of the operator enters the page, the policy keeps `connect-src 'none'`, and a sandboxed `<iframe>` gives the page an origin of its own. The cost is a message protocol. A protocol is a specification that the tool must version, and the owner decided against one for REST on the same ground. The parent page must also check the origin of every message, because a parent page without that check accepts a document from any site.

The adapter covers this case without a protocol of the tool, because an adapter can itself speak `postMessage` to its parent. If a second user asks for the page inside an application with a login, that adapter is the first example to write.

## The sample adapter

The sample shows that the mechanism works, with a real SPDX 3 document that is large.

### What the sample does

[examples/adapter-sample.js](../../examples/adapter-sample.js) is the adapter. Its `load` fetches a compressed copy of the document on the same origin and decompresses it with `DecompressionStream`. The copy has 7 MB, and the document has 84 MB. Its `save` is a download whose file name contains the date, because it only has to show that the page calls `save` with the text. The page is generated with `--adapter-connect self` and without an input file.

The design holds no sample that calls a REST server, because the owner decided on 2026-12-13 to leave that sample out.

### The measurements

The document is the SBOM of the image `agl-ivi-demo-flutter` for `qemux86-64`, release 22.0.1.

| Fact | Value |
| --- | --- |
| Size | 84,015,641 bytes |
| Objects | 108,972 |
| Installed packages | 2,877 |
| Packages of every purpose | 6,426 |
| Files | 80,044 |
| Vulnerabilities | 395 |

The sample page loaded the document from a server on the same computer. The times start at the navigation, and each is the median of three runs on 2026-12-30.

| Device | Table shown | Validation finished |
| --- | --- | --- |
| Desktop, headless Chrome 159 | 1.3 s | 2.5 s |
| Phone viewport, processor slowed 4 times | 5.5 s | 10.4 s |
| Phone viewport, processor slowed 6 times | 8.4 s | 16.0 s |

The process of the page used up to 585 MiB of memory. No real phone was measured. The slowed processor does not show the memory limit of a phone, nor the time of a mobile network. A phone with little memory may stop the page.

### Where the copy lives

A browser cannot fetch the document from the server of its publisher, because the server sends no `Access-Control-Allow-Origin` header. Therefore a copy lies on GitHub Pages beside the sample page. An adapter author has the same general answer, which is to put the page and the data on one origin.

No branch contains the document. The workflow [Pages](../../.github/workflows/pages.yml) fetches it from its release address each time it publishes.

Automotive Grade Linux keeps a snapshot of its main branch for about a week, and a release for longer. It later moves a release to its archive, where the address is different. Such an address can answer with an HTML page and without an error. Therefore the workflow converts the document once, and an HTML page or a damaged file stops the publication. Somebody then sets the new address.

GitHub Pages serves every project site of one account from one origin. The sample therefore breaks the rule that the origin serves nothing else. The sample can accept the break, because its data is public and it uses no cookie.

## The implementation

Each phase ends in a state that its tests check.

1. **One way to open a document.** `src/app/open.ts` starts the kernel once, and opens a document from an image of the page or from a text. No option exists yet.
2. **The options and the policy.** The command has `--adapter` and `--adapter-connect`. `pageStart` in `src/html/page.ts` writes the adapter element and computes the policy. `--serve` sends the computed policy.
3. **The adapter in the page.** `src/app/adapter.ts` reads the variable once and gives a checked adapter or the reason of the refusal. The page has the loading screen, the failure screen, **Save**, the mark, and the name of the adapter, in English and in Japanese.
4. **The documentation and the sample.** [adapter.md](../integration/adapter.md) is the reference and the security guidance. The workflow that publishes the example pages fetches the sample data and publishes the sample page beside it. The feature index of the `verify` skill has a file for the adapter.

### Tests

Mock adapters drive the page in Node, where the existing tests of `mount` run. A mock is an object in the test, so the tests need no server.

| Group | What it holds |
| --- | --- |
| Interface | A mock for each row of the table under [Asynchronous calls](#asynchronous-calls-errors-cancellation-and-reload): pending, cancelled, rejected, wrong result, unreadable text, a second `save` while the first is pending, and a rejected `save`. A mock for each case of a variable that holds no usable adapter. A `title` that is not a string. **Export as** on an adapter page suggests the loaded title. `save` receives the text that **Export JSON-LD** writes, with the new identity of an edited document. An edit while a `save` is pending leaves the **Not saved** mark, and so does an export on a page with `adapter.save`. A loaded document with a schema issue, a model issue, and an inexact number shows each in the page. |
| Security regression | Every row of the table under [Data cannot become code](#data-cannot-become-code). |
| Command | The refusals of `--adapter` and `--adapter-connect` with their exit codes, `</SCRIPT` in capitals and `--adapter-connect` without `--adapter` among them. The exact policy for each combination, in the page and in the header of `--serve`. A source with a semicolon, a comma, a quote, an asterisk, `%2A`, or a space is refused, and so are an empty label and a port above 65535. A command line with `--adapter` and no input file reads no standard input. A page without `--adapter` holds no `adapter-script` element and no `data-adapter` attribute, and its policy does not change by a byte. An adapter file that would write a marker file if it ran leaves no marker. |
| Browser | The browser smoke opens an adapter page under its real policy. A fetch to a listed origin succeeds, and a fetch to an unlisted origin is blocked. A request from the same page in a sandboxed `<iframe>` has the origin `null`, and it contains no cookie unless the adapter asks for credentials. Only a browser enforces the policy and the sandbox, so Node cannot hold this test. |

### Rules of this design and what checks each one

A rule that a machine can check becomes a test or a type, and the list above names it. The rules below are the ones that no check can hold. They go into `docs/integration/adapter.md` as guidance for the adapter author, and nowhere else.

- The adapter is the operator's own code, and the operator answers for it.
- No secret goes into the adapter file.
- The query string is an identifier and never a URL or code.
- The page and its data share an origin, and that origin serves nothing else.
- The server checks every request as if the page did not exist.

## Choices of the design

The design settles each point below, and the linked section gives the reason. The owner confirmed them with the decision of 2026-12-30 to build the design.

| Choice of the design | Alternative that the design rejects | Section |
| --- | --- | --- |
| `load` returns text. | `load` returns a parsed object. | [load returns the text of the document](#load-returns-the-text-of-the-document) |
| `save` receives the whole document. | `save` receives a difference. | [save receives the whole document](#save-receives-the-whole-document) |
| The adapter and the server guard against two readers who save. | The interface has a version of the stored document. | [save receives the whole document](#save-receives-the-whole-document) |
| An adapter without `save` keeps the exports. | An adapter without `save` makes the page read-only. | [An adapter without save does not make the page read-only](#an-adapter-without-save-does-not-make-the-page-read-only) |
| A page load opens one document. | The page lists documents and switches between them. | [One document for each page load](#one-document-for-each-page-load) |
| The command embeds the adapter file. | The page refers to a script on a server. | [No reference to an outside script](#no-reference-to-an-outside-script) |
| With `--adapter` and no input file, the command reads no standard input. | The command reads standard input as it does without `--adapter`. | [The command embeds the adapter file](#the-command-embeds-the-adapter-file) |
| The adapter is a global variable that the page reads once. | The adapter calls a registration function. | [A global variable, read once](#a-global-variable-read-once) |
| A page whose adapter is missing or wrong opens nothing. | The page falls back to the embedded document. | [A global variable, read once](#a-global-variable-read-once) |
| The adapter covers the document and its title only. | The adapter also supplies the column configuration, the theme, or the language. | [The other options stay options of the command](#the-other-options-stay-options-of-the-command) |
| `connect-src` opens only for the origins that `--adapter-connect` lists. | `--adapter` alone opens `connect-src`. | [The Content Security Policy opens one directive](#the-content-security-policy-opens-one-directive) |
| An exported page contains no adapter. | An exported page keeps the adapter. | [An exported page is a standalone copy](#an-exported-page-is-a-standalone-copy) |
| With `adapter.save`, Ctrl+S calls the adapter. | Ctrl+S stays **Export as**. | [Save](#save) |
| With `adapter.load`, **Export as** names the file after the title. | **Export as** names the file after the address of the page, as it does without an adapter. | [load returns the text of the document](#load-returns-the-text-of-the-document) |
| With `adapter.save`, only a save to the server clears the mark. | An export clears the mark, as it does without an adapter. A reader can then lose changes that the server never received. | [The Not saved mark](#the-not-saved-mark) |
| `--adapter-connect` refuses a wildcard such as `https://*.example.com`. | The command accepts a wildcard. Content Security Policy allows one, and one page then reaches every host of a domain. | [The Content Security Policy opens one directive](#the-content-security-policy-opens-one-directive) |
| `load` does not receive an embedded document. | The page passes the embedded document as `context.embedded`, so that an adapter can fall back to it when the server is out of reach. No user has asked for this. | [The interface](#the-interface) |
