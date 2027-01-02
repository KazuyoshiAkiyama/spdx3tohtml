# Load and save through an adapter

An adapter is your own JavaScript code, which the page runs with all of its rights. Embed only a file that you trust, because the page cannot protect the reader or your server from it.

With an adapter, a page gets its SPDX document from your server when it opens, and can store the edited document there. A page without an adapter contains its document and reaches no server.

```sh
spdx3tohtml --adapter my-adapter.js --adapter-connect self -o viewer.html
```

Put `viewer.html` on the server that holds the documents. [The sample](#the-sample) is a page that you can open now.

## The options

| Option | Meaning |
| --- | --- |
| `--adapter <file>` | The JavaScript file. The command embeds it unchanged and does not run it. The input file is then optional, and the command never reads standard input in its place. |
| `--adapter-connect <source>` | A server that the adapter can reach. Give the option again for more. Without it, the browser blocks each request of the page. |

A source is `self`, which is the origin of the page, or an origin such as `https://sbom.example.com:8443`. `http://` is accepted for `localhost` and `127.0.0.1` only. A path or a wildcard is refused.

The file must be UTF-8. It cannot contain `</script`, `<!--`, or a NUL character, because the HTML around it would break. Write `<\/script` in a string. The file is a classic script and not a module, so bundle an adapter that has several files. A syntax error shows when the page opens and not when the command runs.

## The interface

The file assigns one object to `globalThis.spdx3tohtmlAdapter`.

```js
globalThis.spdx3tohtmlAdapter = {
	apiVersion: 1,
	name: 'SBOM shelf',
	async load({ signal }) {
		const id = new URLSearchParams(location.search).get('id') ?? '';
		const response = await fetch(`/api/sboms/${encodeURIComponent(id)}`, { signal });
		if (!response.ok) throw new Error(`The shelf answered ${response.status}`);
		this._url = response.url;
		this._etag = response.headers.get('ETag');
		return { text: await response.text(), title: id };
	},
	async save({ text }) {
		const response = await fetch(this._url, { method: 'PUT', headers: { 'If-Match': this._etag }, body: text });
		if (response.status === 412) throw new Error('Somebody else changed this document. Export yours and open the page again');
		if (!response.ok) throw new Error(`The shelf answered ${response.status}`);
		this._etag = response.headers.get('ETag');
	},
};
```

| Member | Value |
| --- | --- |
| `apiVersion` | `1`. The page refuses an adapter of another version. |
| `name` | Optional. The header and the messages of the page show it. |
| `load({ signal })` | Optional. Gives `{ text, title }`, or a promise of it. `text` is the SPDX 3 JSON-LD as a string, and a parsed object is refused. `title` is optional. It is the title of the page and the start of the names of exported files. `signal` is aborted when the reader cancels or leaves. |
| `save({ text, title })` | Optional. Stores the document. Its promise resolves to nothing when the document is stored, and rejects when it is not. A promise that resolves to a value, such as the `Response` of `fetch`, counts as a failure, because the server can have refused the document. `text` is the whole document as **Export JSON-LD** writes it. |

The page accepts a loaded document in which elements without a name refer to each other in a ring, which [the command refuses](../command/cli.md#convert-a-large-input). With `--diff`, the comparison can then match such an element with one of a ring of another length.

An adapter needs `load` or `save`. Without `load`, the page opens the input file of the command. With `load`, the page never opens that file, but it contains the file if you give one.

The page ignores a member that it does not know. A later version can give a meaning to any name that does not start with `_`, so start the names of your own members with `_`. The options and this interface are part of [the compatibility promise](../project/roadmap-v1.md#the-compatibility-promise-of-10).

## What the reader sees

| Case | The page |
| --- | --- |
| `load` runs | Shows **Cancel**. The page sets no time limit. |
| `load` fails, or its text is not a readable document | Shows the `message` of the error as text, and **Try again**, which calls `load` again. |
| The document has issues | Opens it, and lists the issues in the validation panel. |
| A number or a character of the document cannot be kept | Opens it, and says how many. A save writes the changed values. For the input file of the command, the command says it, and the page does not. |
| The adapter has `save` | Shows **Save**, which Ctrl+S or Cmd+S presses too, and the mark **Not saved** after an edit. The exports are under **Menu**, and they do not clear the mark. |
| `save` fails | Shows the `message` of the error, and keeps the mark. |
| `--edit off` or `--diff` | Never calls `save`. |

**Export HTML** writes a page without the adapter, which contains the document and reaches no server.

Without an input file, the command cannot see the document. It then does not warn about products of `--vex` that match no package.

A page with an adapter contains every text of the SPDX License List, so that a loaded document can show the text of a license that it names. The texts add 1.3 MB to the page, and `--license-texts off` leaves them out.

## Keep the server safe

- **The adapter file is public.** Each person who can open the page can read it. Put no password or token in it. Use the session cookie of your server.
- **The address is not from you.** A link can contain any query string. Use it as an identifier that your server looks up, and never as an address to fetch or as code. The part after `#` belongs to the page, which changes it.
- **Give the page an origin of its own** that serves the page and its documents and nothing else. A defect in the page can use every source of `--adapter-connect` with the cookies of the reader. If the page must be part of an application, put it into a sandboxed `<iframe>` and let the adapter talk to the application with `postMessage`.
- **Check each request on the server** as if the page did not exist: who sends it, whether that person can store the document, and whether another site forged it.
- **Store a document under an identifier of your own.** Do not use the `spdxId` of the `SpdxDocument`. An edited document gets a new one, and two saves without a reload can have the same one.
- **Limit the length of a document on the server.** The page has no limit. A document that is too long for the memory of the device stops the tab, and on a phone that happens much earlier. [The measurements](../project/adapter-design.md#the-measurements) show what was tried.

If your server sends a `Content-Security-Policy` header with the page, the browser applies it in addition to the policy of the page. It must allow the same sources in `connect-src`.

## The sample

The adapter sample, [in English](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/adapter-sample.en.html) and [in Japanese](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/adapter-sample.ja.html), loads the SBOM of an image of Automotive Grade Linux, with about 109,000 objects, from a compressed file beside the page. The document has no stated license. [The sources of the samples](../project/sample-sources.md) say where it comes from. **Save** writes a download, to show what `save` receives. [examples/adapter-sample.js](../../examples/adapter-sample.js) is its adapter.
