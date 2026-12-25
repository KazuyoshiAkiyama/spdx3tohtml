# The parts format

This document describes how an HTML page stores a JSON-LD document in parts, each compressed on its own. A browser has a limit on the length of one string, 536,870,888 characters in Chromium, and the JSON of a large SBOM can be longer. A part is one script element that contains a batch of elements of the document as gzip and base64. A page in this format never contains the document as one string, so a reader can read it part by part. The code is in `src/parts/`, which imports nothing else from the project.

This is version 1 of the format. The first part of this document is the format itself. [In spdx3tohtml](#in-spdx3tohtml) gives the choices that spdx3tohtml makes in it.

## Scripts on a page

A page can contain more than one document. In this document, an element is any object of `@graph`. Each document has a name, and a root script with an `id`. The page chooses the names and the ids, each made of the characters `A`–`Z`, `a`–`z`, `0`–`9`, `_` and `-`, so that they need no escape in an attribute and a CSS selector.

A document is one root script and any number of part scripts. Every part script comes before the root script of its document. The writer in `src/parts/` writes the root last, so a page that it wrote keeps this order.

```html
<script type="application/octet-stream" class="jsonld-part" data-doc="main" data-group="files"
        data-count="4021" data-json="3301234" data-encoding="gzip+base64">H4sI…</script>
<script type="application/json" id="spdx-root" data-version="1" data-count="107566">{"@context":…,"@graph":[]}</script>
```

| Attribute | Script | Value |
| --- | --- | --- |
| `data-doc` | part | The name of the document of the part. |
| `data-group` | part | The group of the elements of the part. See [Groups](#groups). |
| `data-count` | part | The number of elements in the part, in decimal digits. |
| `data-json` | part | The length of the body of the part, in UTF-16 units, before compression. A reader can estimate the memory of the document from it before it decodes a part. |
| `data-encoding` | part | `gzip+base64`, the only encoding of version 1. |
| `id` | root | The id that the page gives the root of the document. |
| `data-version` | root | The version of the format, `1`. |
| `data-count` | root | The number of elements of the document, the sum of `data-count` over its parts, in decimal digits. It is at most 2<sup>32</sup> − 1, the length limit of a JavaScript array. |

A page can give a root script more attributes, each named `data-` and not `data-version` or `data-count`. A reader ignores the attributes that it does not know. The values of all attributes are escaped for HTML: `&`, `<`, `>` and `"` are written as `&amp;`, `&lt;`, `&gt;` and `&quot;`.

The format is the scripts and the attributes that an HTML parser finds, not the bytes of their tags, so a reader of a page from any writer uses an HTML parser. `partsInHtml` in `src/parts/` reads without one, and reads only the tags exactly as `documentWriter` writes them: a check of a page that this code wrote needs no parser, and the format keeps one definition.

The root script contains the root object of the document as compact JSON, with `"@graph": []` at the place of `@graph`. The other keys of the root keep their order. The text is escaped for a script element: `<`, `>`, `&`, U+2028 and U+2029 are written as `\u` escapes. A root that has no `@graph` is the whole document: its root script contains it as it is, with `data-count` 0, and it has no parts.

## The body of a part

The body of a part is a compact JSON array:

```json
[[0,3,1,5],{"type":"software_File",…},{…},{…},{…}]
```

The first item is the list of gaps. The key of the first element is its gap. The key of each next element is the key before it plus its gap. The other items are the elements, in the order of their keys. The array has one gap for each element.

## Keys

The key of an element is its place in `@graph`, from 0. The keys of all the parts of a document together are each number from 0 to n − 1 once, where n is `data-count` of the root script. Inside a part the keys rise, so every gap after the first is at least 1. The parts can come in any order on the page.

Gaps take less space than the keys themselves: for the image SBOM of Automotive Grade Linux (AGL) the parts are 242 KB smaller in gzip, 3.7 %.

## Groups

A group is a name that the writer chooses for each element, so that the elements of one group share their parts. A reader that reads every part does not need the groups. A reader that wants only some elements can read only the parts of their groups.

## Size of a part

A writer keeps one open batch for each group. It adds each element as compact JSON and closes the batch once its JSON reaches a size that the writer chooses. A part therefore always ends at the end of an element, and one element larger than that size makes a part of its own. At the end of the input, the writer closes every open batch.

## Encoding

`gzip+base64` is the gzip of the UTF-8 bytes of the body, written in the standard base64 of RFC 4648, section 4, with padding. Any level of compression gives a valid part, so two writers can write different bytes for the same body.

A part script contains the text of its encoding as it is, so an encoding gives only text without `<`, which needs no escape in a script element.

## What a reader must do

1. Find the root script of the document by its `id`. If it is missing, refuse the document.
2. Check `data-version` of the root script before it decodes any part. If it is not a version that the reader knows, refuse the document.
3. For each part script of the document, check `data-encoding` and `data-count`, decode the base64, decompress the gzip, and parse the JSON. A text that is not valid in any of these steps makes the document damaged.
4. Check the body: an array whose first item is an array of integers with one entry for each element, elements that are JSON objects, and as many elements as `data-count` of the part.
5. Put each element at its key. A gap after the first that is below 1, a key below 0, a key of n or more, and a key that came before make the document damaged.
6. Check that every key from 0 to n − 1 has an element. A part that is missing makes the document incomplete.
7. Put the elements into `@graph` of the root object.

## The code

`src/parts/index.ts` is the entry of the code for a browser and for Node.js. `src/parts/node.ts` adds `gzipBase64PackLevel9`, which compresses with `node:zlib` at level 9.

| Export | What it does |
| --- | --- |
| `documentWriter({ doc, rootId, groupOf, pack, put, partCharacters? })` | Takes elements one at a time with `add`, and gives the text of each part script to `put`. `end(root, extra?)` writes the open batches, then the root script of `root` with `"@graph": []` and the attributes `extra`, and gives the number of elements. `partCharacters` is the size at which a batch closes, 3,300,000 by default. |
| `takePartsFromDocument(document, doc, rootId)` | Finds the root and the parts of a document in a DOM `Document`, with the number of parts and `jsonCharacters`, the sum of `data-json` over the parts. The parts can be read once: each part removes its script as it is read. |
| `partsInHtml(html, doc, rootId)` | Finds the root and the parts in the text of a page that `documentWriter` wrote. |
| `withoutParts(html)` | Gives the text of such a page without its part scripts. |
| `readParts(found, asElement, onPart?)` | Checks and decodes the parts that a finder found, and gives the JSON of the root and the elements in the order of their keys. `asElement` maps each element, which is already checked to be a `JsonObject`. |
| `gzipBase64Pack`, `Pack` | The `pack` of `documentWriter` that compresses with the `CompressionStream` of the platform, and the type of a `pack`: a function from the body of a part to its `gzip+base64` text. |
| `partPool(source, size)` | Starts Web Workers from the script `source`, at most `size`, the first at once and the others when work waits. `run(part, count, task, signal?)` gives the base64 text of a part to a free worker, and answers with the keys of its elements, its gzip bytes, and the result of `task`. `finish(input, moved)` gives a worker the results of all parts, and answers with what the worker makes of them. The buffers in `moved` leave the page. `inflate(bytes)` decompresses gzip bytes in a worker. `close()` stops the workers. A worker that cannot start or fails rejects the work with a `WorkerError`, whose `answered` is false when no worker has answered, as when the Content Security Policy refuses the workers. |
| `servePartWorker({ run, runBuffers, finish, finishBuffers })` | The side of a worker. It decodes, decompresses and checks a part, steps 3 and 4 above, and gives its keys and elements to `run` with the task. `finish` answers the `finish` of the pool. `runBuffers` and `finishBuffers` name the buffers of a result to move, not copy, to the page. |
| `checkedElementCount(found)` | Checks the root that `takePartsFromDocument` found and that its `data-count` is the sum of the counts of the parts, and gives it, so that a reader can size its arrays before it reads a part. |
| `openStore({ found, pool, task, asElement, onPart, cacheCharacters })` | Reads every part through the pool, two for each worker at a time, and does steps 5 and 6 over the whole document. `onPart(part, read)` takes the keys of each part and the result of `task`. The store owns the pool: a failed open stops its workers, and after an open that succeeds the workers stay to read parts again for `pin`. When a worker fails after that, the workers stay too, and every later `pin` rejects with the `WorkerError`. The store keeps the gzip bytes of each part. `pin(parts)` reads the parts that are not in memory again and keeps them until `release()`. Parts that no pin keeps leave memory, least recently used first, past `cacheCharacters` characters of JSON. |
| `PartsError` | The error of every check. |

A finder gives the root as a `RawRoot`, whose `attributes` are the `data-` attributes of the root script other than `data-version` and `data-count`. The types in these signatures are exported too: `DocumentWriter`, `FoundParts`, `PartsInDocument`, `PartPool`, `PartStore`, `Pin`, `RawRoot`, `RawPart`, `Json` and `JsonObject`.

## In spdx3tohtml

A page of spdx3tohtml stores its document under the name `main`, with the root id `spdx-root`. The older document of `--diff` has the name `base` and the root id `diff-base`, and its root script has one more attribute, `data-name`, the file name of that document.

The groups are the table tabs that show the elements: `packages`, `vulnerabilities`, `files`, `licenses`, `relationships` and `other`. The page reads every part when it opens and does not use the groups yet. They are there so that a later page can read only the parts of one tab.

The writer closes a batch once its JSON reaches 3,300,000 characters, so every part but the last of each group contains at least that much. This is about 256 KB of gzip for the AGL image SBOM. In measurements of a page that reads parts on demand, this size and a part 4 times larger tied for the lowest cost of a full pass, and the smaller one reads 4 times less JSON for one page of rows. A part of 64 KB of gzip was faster on large documents but slower on the small sbom-tool and Yocto documents.

The command compresses at gzip level 9. Export HTML and Export as of the page write the parts again with the gzip of the browser, whose bytes differ, so an exported page is not byte-identical to the page that the command wrote. Its parts contain the same JSON.

The page removes each part script once it has read it, so that its text does not stay in memory. A copy of the open page that the browser saves itself, such as with "Save page as, complete", therefore has the root script but no parts, and the page refuses it with `The parts of the document are incomplete or damaged`. Export HTML and Export as write the parts again.

Before it decodes a part, the page estimates the memory of the whole document as 3 bytes for each character of `data-json`, from `jsonCharacters`.

The heap limit is the JavaScript memory that the browser gives the page, and only Chromium tells a page what it is. A document within the heap limit is decoded and parsed on the main thread into the whole array of elements, as earlier versions did, and the page starts no worker. A document over the heap limit is read only by a pool of workers, into the store and into columns with the tab, the type, the id, and the references of each element.

The page then shows the rows of each tab but Vulnerabilities, the details of one element, and the Document tab. [Convert a large input](cli.md#convert-a-large-input) gives what is left out. Of a `--diff` page over the heap limit, only the newer document is read.
