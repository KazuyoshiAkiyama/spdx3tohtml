# The parts format

This document describes how a page of spdx3tohtml holds a document: in parts, each compressed on its own. A browser cannot read a string longer than 536,870,888 characters in Chromium, and the indented JSON of a large SBOM passes that. The page therefore never holds the document as one string. The code is in `src/parts/`, which imports nothing else from the project.

This is version 1 of the format.

## Scripts on the page

A document is one root script and any number of part scripts. Every part script comes before the root script of its document.

```html
<script type="application/octet-stream" class="spdx-chunk" data-doc="main" data-group="files"
        data-count="4021" data-json="3301234" data-encoding="gzip+base64">H4sI…</script>
<script type="application/json" id="spdx-root" data-version="1" data-count="107566">{"@context":…,"@graph":[]}</script>
```

| Attribute | Element | Value |
| --- | --- | --- |
| `data-doc` | part | `main` for the document of the page, `base` for the older document of `--diff`. |
| `data-group` | part | The group of the elements of the part. See [Groups](#groups). |
| `data-count` | part | The number of elements in the part. |
| `data-json` | part | The length of the JSON text of the part, in UTF-16 units, before compression. |
| `data-encoding` | part | `gzip+base64`, the only encoding of version 1. |
| `id` | root | `spdx-root` for `main`, `diff-base` for `base`. |
| `data-name` | root | Only on `diff-base`: the file name of the older document. |
| `data-version` | root | The version of the format, `1`. |
| `data-count` | root | The number of elements of the document, the sum of `data-count` over its parts. |

The root script holds the root object of the document as compact JSON, with `"@graph": []` at the place of `@graph`. The other keys of the root keep their order. The text is escaped for a script element: `<`, `>`, `&`, U+2028 and U+2029 are written as `\u` escapes.

## The body of a part

The compressed text of a part is a compact JSON array:

```json
[[0,3,1,5],{"type":"software_File",…},{…},{…},{…}]
```

The first item is the list of gaps. The order key of the first element is its gap. The order key of each next element is the key before it plus its gap. The other items are the elements, in the order of their keys. The array has one gap for each element.

## Order keys and input order

The order key of an element is its place in `@graph`. Keys rise in the order of the input. Version 1 writers give the keys 0 to n − 1. A reader accepts any keys that rise, so that a later writer can leave gaps.

The parts of one group appear on the page in key order. Parts of different groups can come in any order between each other. A reader restores the input order with a merge: it takes the parts of each group in page order, joins their keys and elements, and then takes again and again the element with the lowest next key across the groups.

## Groups

A group is a name that the writer chooses for each element. spdx3tohtml uses the table tab that shows the element: `packages`, `vulnerabilities`, `files`, `licenses`, `relationships` or `other`. A reader does not need to know the names. It only keeps the elements of one group together.

## Size of a part

A writer keeps one open batch for each group. It adds each element as compact JSON and closes the batch once its JSON passes 3,300,000 characters. A part therefore always ends at the end of an element, and one large element makes a larger part. At the end of the input, the writer closes every open batch.

## Encoding

`gzip+base64` is the gzip of the UTF-8 bytes of the body, written in base64. The command compresses at level 9. A page that writes parts again, with Save HTML or Save as, uses the gzip of the browser, whose bytes differ, so a saved page is not byte-identical to the page that the command wrote. Its parts hold the same JSON.

## What a reader must do

1. Read `data-version` of the root script. If it is not a version that the reader knows, refuse the page.
2. For each part script of the document, in page order, check `data-encoding`, decode the base64, decompress the gzip, and parse the JSON. A text that is not valid in any of these steps makes the document damaged.
3. Check the body: an array whose first item is an array of safe integers with one entry for each element, and elements that are JSON objects.
4. Restore the input order with the merge of [Order keys and input order](#order-keys-and-input-order). Keys that do not rise make the document damaged.
5. Check that the number of elements equals `data-count` of the root script. A part that is missing makes the document incomplete.
6. Put the elements into `@graph` of the root object.

spdx3tohtml removes each part script once it has read it, so that its text does not stay in memory. A copy of the open page that the browser saves itself, such as with "Save page as, complete", therefore has the root script but no parts. Step 5 refuses it with `The embedded document is incomplete or damaged`. Save HTML and Save as of the page write the parts again.

Before step 2, spdx3tohtml estimates the memory of the document as 3 bytes for each character of `data-json` and refuses a document that would pass the JS heap of the page. Only Chromium tells a page its heap limit.
