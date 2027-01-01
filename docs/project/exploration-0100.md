# Exploration report of 0.10.0

This report records how spdx3tohtml 0.10.0 measured a real large SBOM, compared ways to load it, and chose what ships. It closes with a recommendation for the scope of 0.11.0 and the questions that the owner still decides. The owner set the frame of the round on 2026-12-15: compression is an explicit option that is off by default, validation and the graph load after the first view only when the page shows that they are loading, and chunked loading ships only if its comparison is decisive.

## The document that was measured

The reference document is the SPDX 3 output of the AGL image `agl-ivi-demo-flutter-qemux86-64`, built on 2026-12-13. The repository does not hold it, because its license is not stated. [scripts/measure-samples.json](../../scripts/measure-samples.json) names its address and its SHA-256. The script `sbom-shape.mjs` printed every number in this section. The repository held it under `scripts/` up to 0.12.0.

The document has 107,566 elements in 82.7 MB of compact JSON. Relationships are 19.7% of the elements and 51.0% of the bytes. One `contains` relationship lists 75,570 files in its `to`. Files are the largest tab by count, with 72.7% of the elements and 40.9% of the bytes.

| Tab | Elements | Share of elements | Bytes | Share of bytes |
| --- | ---: | ---: | ---: | ---: |
| Relationships | 21,194 | 19.7% | 42.2 MB | 51.0% |
| Files | 78,168 | 72.7% | 33.8 MB | 40.9% |
| Packages | 6,563 | 6.1% | 4.9 MB | 5.9% |
| Licenses | 472 | 0.4% | 1.3 MB | 1.6% |
| Other, Vulnerabilities, Document | 1,169 | 1.1% | 0.5 MB | 0.6% |

By profile, core holds 20,717 elements and 41.8 MB, and software holds 84,732 elements and 38.7 MB. Security, build, and simple licensing together hold 2,117 elements and 2.1 MB.

The package subtrees do not split the document. A subtree is a package with every element that it reaches through relationships. The median subtree has 5 elements, but the 99th percentile has 31,347, and 85,752 elements with 54.1 MB of the bytes belong to more than one subtree. Another 9,026 elements belong to none. The largest connected component holds 99.7% of the elements. The document is one graph with a few small separate parts, and the relationships that connect it are half of its bytes.

## Where the time went before 0.10.0

One Chromium profile of the 0.9.0 page on the AGL document put the first rows of the table at 6.1 seconds. The facts behind the table took 2.6 seconds of that time on the main thread, and the JSON Schema validation took 2.1 seconds. The validation ran before the first view, so the page could not answer a click until it ended. The compilation of the program took another 0.8 seconds.

One cost inside the table facts is quadratic. `resolved()` in `src/model/tables.ts` checks each reached id against an array with `includes`, and the relationship with 75,570 targets makes that array long. A prototype that used a `Set` cut the table facts in Node from 5.0 to 2.8 seconds over three runs. It did not ship, because 0.10.0 does not optimize. It heads the list for 0.11.0.

## The candidates

Each candidate started from the same commit and was built by its own agent. One Fable model judged all of them, so the judge came from another family than the builder for every candidate except b1, which Fable also built. The controls were the same for all: the ceilings of 0.9.0, and a byte-identical page outside the program and the stylesheet by `scripts/compare-pages.mjs`. The judge ran `compare-pages.mjs` on every candidate, and every candidate passed. The ceilings were checked on the build that ships, not on each candidate.

| Candidate | What it did | Result |
| --- | --- | --- |
| a1 | `--compress`: gzip in base64, decoded with `DecompressionStream` | Picked. Save HTML of a compressed page writes a compressed page, with a test. The owner later made it the only format. See [Compression in every page](#compression-in-every-page). |
| a2 | The same format, a second implementation | Not picked. It had no test of Save HTML. |
| b1 | Validation in slices of 64 members of `@graph`, 12 ms at a time, after the first view | Picked. The page answers a click while validation runs. |
| b2 | Validation in one task after the first view | Not picked. It blocked the AGL page for about 2.4 seconds after the rows appeared. |
| c1 | Chunks by profile | Not picked. The first view needs about 99% of the bytes. |
| c2 | The Files tab deferred, with a stub per file | Not picked. The first view still needs 59% of the bytes, and the page grows by 16%. |
| c3 | Chunks by package subtree, with a shared chunk and an index | Not picked. The shared chunk holds 77% of the bytes, and usable rose from 7.5 to 16.2 seconds in one run. |

The chunk candidates failed for the reason that the shape predicts. For example, the Packages table shows dependencies, license chips, and file counts, and each of them reads relationships. As a result, the first view needs the relationships, which are half of the bytes, and a chunk that leaves them out shows wrong counts until the rest arrives. Most of the early rows that c1 and c3 gained came from deferring validation, which b1 also does without chunks. c1 measured this. With every profile in its first chunk, its rows came 0.25 seconds later than with its real split.

## The measurements of what ships

`scripts/measure.mjs` measured three builds on 2026-12-15, one run of each in turn, five times over: 0.9.0 at `fb717f8`, the 0.10.0 change without `--compress`, and the same change with `--compress`. The machine was an Intel Core i7-12700K under WSL2 with Node.js 22.24.0 and Chromium 160. Its load average stayed between 1.5 and 4. Each cell is the median of five runs in milliseconds, with the smallest and largest run in brackets.

| AGL document | 0.9.0 | 0.10.0 | 0.10.0 with `--compress` |
| --- | ---: | ---: | ---: |
| Page size | 93.8 MiB | 93.8 MiB | 10.9 MiB |
| Command | 2119 [2069–2151] | 2130 [2108–2165] | 2433 [2390–2484] |
| Load event | 5915 [5884–5920] | 3720 [3698–3726] | 176 [175–182] |
| First rows | 5922 [5891–5926] | 3741 [3719–3763] | 3344 [3301–3377] |
| Usable | 6042 [6009–6065] | 4297 [4269–4312] | 3862 [3806–3878] |
| Validated | 5917 [5885–5921] | 6710 [6667–6734] | 6275 [6179–6285] |
| Longest block while validating | none | 39 [37–42] | 38 [35–39] |
| Graph | 7007 [6916–7059] | 7087 [6959–7235] | 8137 [8104–8596] |
| Renderer memory | 903 MiB | 905 MiB | 795 MiB |

| 10,000 elements | 0.9.0 | 0.10.0 | 0.10.0 with `--compress` |
| --- | ---: | ---: | ---: |
| Page size | 5.4 MiB | 5.4 MiB | 2.0 MiB |
| Command | 227 [224–232] | 225 [223–230] | 235 [231–238] |
| Usable | 508 [507–519] | 449 [440–464] | 403 [387–410] |
| Validated | 438 [431–439] | 546 [540–575] | 533 [531–551] |
| Graph | 1131 [1123–1144] | 1157 [1139–1170] | 1153 [1130–1173] |

The AGL page is usable 29% sooner, because validation no longer runs before the first view. The load event moves by the same 2.2 seconds, which is the cost of the validation that 0.9.0 ran inside the start of the program. Validation itself ends 0.8 seconds later, because it yields to the page every 12 ms. In return, the page answers during validation. The longest task while validation runs is 39 ms.

`--compress` makes the AGL page 8.6 times smaller and usable 0.4 seconds sooner again, because the browser parses 10.9 MiB of HTML instead of 93.8 MiB. The command takes 0.3 seconds longer to compress. The graph opens 1.1 seconds later on a compressed page, and no measurement of this round explains why. 0.11.0 has to find the cause before it trusts the option on a large document.

The ceilings of 0.9.0 still pass: `node scripts/check-ceilings.mjs` exits 0 on these runs and on three runs of the 10,000-element diff page.

## What the user sees while the page loads

The validation pane says "Validating", with three dots that move, and shows no progress bar. The dots hold still when the system asks for reduced motion. The pane carries `aria-busy="true"` and `data-state="pending"`, and it lists no issue and no "0 issues" line until the result is known. A status line with `role="status"` announces the counts when validation ends. An edit starts validation again.

The first opening of the graph paints a notice that the graph is being prepared and then draws it. On the AGL document the preparation was one task of about 7 seconds before the fix of `depthOf`, and it takes about 1.7 seconds after it, so the notice stays on a page that does not answer for that time. Question 44 of the roadmap asks whether 0.11.0 splits that task.

## A save before validation ends

A save while validation runs has four possible behaviors. The owner did not decide among them, so the table records them with a recommendation, and question 43 of the roadmap keeps the decision open.

| Behavior | What happens | Assessment |
| --- | --- | --- |
| Save and say so | The save writes the same bytes as always, and the page says that the result of validation was not known. The message goes away when validation ends. | Recommended, and shipped in 0.10.0. The user loses no work and learns what the file has not been checked against. |
| Save silently | The save writes the file and says nothing. | Not recommended. A user who saves at once can take the file for a checked one. |
| Refuse | The save does nothing until validation ends, and says why. | Not recommended. On the AGL document every edit restarts validation, so every save waits several seconds. |
| Wait, then save | The page waits for validation and then saves. | Not recommended. A browser can refuse the file picker of Save as after the wait, because the click that asked for it is too old. |

## Recommendation for 0.11.0

The measurements name the targets of 0.11.0, in the order of their expected gain on the AGL document.

1. Replace the array in `resolved()` with a `Set`. The prototype cut the table facts in Node from 5.0 to 2.8 seconds.
2. Split the preparation of the graph into slices, as validation now is. Before the fix of `depthOf` it was the longest task that was left, at about 7 seconds.
3. Measure the JSON Schema validation alone. It took 2.1 seconds in one task before 0.10.0, and it now ends 0.8 seconds later in slices.

The 1.1 seconds by which the graph opened later on a compressed page came from `depthOf` in `src/model/depth.ts`. For each node that the first passes did not reach, it walked every level again, so its time grew with the square of the number of small components. On the AGL document that walk took 6 to 10 seconds of the graph opening. Commit `b38cb2e` walks each node once per pass. Three interleaved runs under a CPU profile opened the graph as follows.

| AGL document | Before the fix | After the fix |
|---|---|---|
| Plain page | 7.7 to 8.7 s | 1.9 to 3.2 s |
| Compressed page | 9.0 to 12.4 s | 1.7 to 2.1 s |

Why the old walk was slower on a compressed page was not proven. A test that timed `Map` lookups of the identifiers after each way of decoding found no difference.

Prototypes of the first and third items exist on the branch `wasm-js`, together with a dispatch of the validator by the `type` of each member. With all of them, the AGL page was usable after 2.2 seconds instead of 4.4, and validation ended after 2.9 seconds instead of 7.1, in five interleaved runs of `scripts/measure.mjs` each. An adversarial review compared the branch with the main line on 80,000 damaged documents, 576,420 cases of class and property, 30,000 random graphs, and 55 samples, and found no difference.

### WebAssembly

The owner asked whether WebAssembly would be faster, and asked for the known optimizations of JavaScript first. After them, validation was the largest cost of JavaScript that was left, so one prototype compiled it to WebAssembly. The prototype used the Rust crate `jsonschema` 0.66.1 with `serde_json`. It lost on every document.

| Time of validation, Chromium | AGL document | 10,000 elements | yocto-like-sample | Average |
|---|---|---|---|---|
| Ajv after the optimizations | 771 ms | 80 ms | 34 ms | 295 ms |
| WebAssembly, built for speed | 2,676 ms | 264 ms | 96 ms | 1,012 ms |

The WebAssembly time includes the compilation, the transfer of the text, and the parse of the JSON again inside WebAssembly. The build for speed is 3.5 MB, and the smallest build is 2.1 MB and took 4,081 ms on the AGL document. Either is over the size limit of the program. Its list of issues differs from that of Ajv on damaged documents, it runs as one call that would freeze the page, and it needs `'wasm-unsafe-eval'` in the policy of the page. JavaScript stays, and WebAssembly is not a candidate for 0.11.0.

Chunked loading is not on the list. The shape of the document is the reason. The first view needs the relationships, and the relationships connect 99.7% of the elements into one component.

## Defects found during the round

An adversarial review of the change found two defects. Both were reproduced before anything was changed.

- Undo and redo during validation started one more run each time they brought back a document whose validation was still running. In the run of the review, six returns made the validation of a damaged AGL document take 14.8 seconds instead of 2.5. A second run took 10.4 seconds after three returns. Commit `11c3f40` ends a run when another one starts, with a test, and the same six returns then take 3.1 seconds. The page still blocks for up to 0.43 seconds during these returns. The cause was not measured. The likely cause is the redraw of the table after each undo and redo.
- `validateDocument` depends on the documents that it validated before, and this was already true in 0.9.0. For example, one damaged document gave 739 issues on its first validation and 736 on the next ones in the same process. The cause is not known. The document is a random mutation of `fixtures/yocto-like-sample.spdx.json`, and `test/validate-history.json` kept it for a test that was marked to do. Two copies of it are now the corpus document `fixtures/corpus/synthetic/validate-history.json`. 0.11.0 has to find the cause, because a list of issues must not depend on what the page validated before.

## What this round did not verify

The round ran every browser check in Chromium. Safari and WebKit were not available, so nothing in this report was measured on them.

`scripts/browser-smoke.mjs` decodes `#spdx-data` in the page, so it drives every page, and every page is compressed. Since 2026-12-22 a page holds its document in parts, and the script reads them through `readParts`. 0.14.0 removed that format.

## Open questions

The open questions of this round are numbered with the other questions of [the roadmap](roadmap-v1.md#open-questions).

- Question 43 asks what a save does before validation ends. The recommendation is to keep the behavior that 0.10.0 ships: save, and say that the result was not known.
- Question 44 asks whether 0.11.0 splits the preparation of the graph. The recommendation is yes.
- Question 45 asks whether chunked loading is dropped. The recommendation is to drop it. A future document that the measurements of this round do not describe, such as one with a million elements and no giant component, would reopen it.

## Compression in every page

On 2026-12-15 the owner decided that every page stores its documents compressed, in one format, with no option. The decision replaced the explicit option `--compress`, which was off by default. The command, Save HTML, Save as, and the `--diff` page all write gzip in base64, and the page decodes it with `DecompressionStream`. The command compresses with `gzipSync` of Node at level 6, which gives the same bytes as the `CompressionStream` of the page and is faster.

The owner set the rule for the format. The format that is fastest on average over the AGL document, the 10,000-element document, and the small samples wins, and a small margin goes to the simpler format. Three candidates were measured end to end, as the time of the command plus the usable time of `scripts/measure.mjs`, five interleaved runs each, with Save HTML. The scripts and the rows are kept outside the repository in the scratch folder `codecs` of the round.

| Document | Plain | gzip, `gzipSync` | zstd 3 | zstd 3 without checksums |
|---|---|---|---|---|
| incomplete-sample | 304 ms | 298 ms | 361 ms | 306 ms |
| yocto-like-sample | 435 ms | 446 ms | 487 ms | 445 ms |
| 10,000 elements | 711 ms | 664 ms | 727 ms | 676 ms |
| AGL document | 7,345 ms | 6,572 ms | 6,552 ms | 6,397 ms |

gzip is 2,536 ms on average. zstd without checksums is 53 ms faster on average, but all of that comes from the AGL document. It skips the integrity check that gzip makes, and with Save HTML its interval of confidence crosses zero.

brotli at quality 5 was 2,789 ms on average in the first round, and its decoder adds 1.41 MB to a program whose limit is 1.87 MB. Both zstd and brotli also need `'wasm-unsafe-eval'` in the policy of the page for their fast paths. gzip therefore stays. On the small samples, a compressed page is as fast as a plain one within the spread of the runs.

The repetition in SPDX is real, but a window of 32 KiB already captures most of it. On the AGL document, references by spdxId are 67% of the bytes. gzip makes the document 14.2 times smaller, and zstd with a window of 1 MiB makes it 16.7 times smaller.

Sorting `@graph` before compression was also measured, after an analysis of the data. The order of `@graph` decides the order of the rows, ties in the graph layout, and the first of two equal identifiers, so a sort needs a stored permutation. With that permutation, a sort by type made the two large documents smaller after compression and the small samples larger, and the mean of the four changes was +1.4% to +1.5%. A gain under 2% of the compressed AGL document is under 2% of its decompression, about 0.3 seconds. The study did not run the browser for this reason. Sorting was left out.

A second study measured sorting together with zstd, and a sort with no permutation that makes the canonical order the display order. Each arm ran five times, interleaved, against unsorted gzip, and the total is the command plus the usable time.

| Arm, mean ratio to unsorted gzip | Bytes | Total | Command and first rows |
|---|---|---|---|
| gzip, sorted, no permutation | 0.974 | 0.990 | 1.007 |
| zstd 3 with long range, unsorted | 0.935 | 1.032 | 1.002 |
| zstd 3 with long range, sorted, no permutation | 0.927 | 1.031 | 1.017 |

The total of a sorted page looks 1% better only because the sort puts another element in the first row, whose inspector the usable time measures. The time to the first rows is slightly worse with a sort. zstd decodes the AGL document in 265 ms against 150 ms for gzip. No arm wins clearly, so unsorted gzip stays.

A sort with no permutation would also change what the page shows. The rows follow the order of `@graph` and the user cannot sort them again, and the graph layout changes. When two elements share an identifier, the first one wins. A sort can flip the winner, and the page's own `--diff` then reports no change.

JSON-LD 1.1 says arrays are unordered by default, so the reordered file is the same document. However, `git diff` shows 8,561 of the 11,334 lines of yocto-like-sample as changed. A total canonical order exists: type, name, identifier, and then the canonical JSON of the element.

A page needs `DecompressionStream`: Chrome and Edge 80, Firefox 113, or Safari 16.4, by the browser compatibility data of MDN. A browser without it shows a message in the page that says it cannot decompress the embedded data. Since 2026-12-22 that message is gone, and such a browser shows that a part is not valid gzip+base64. The page carries no decoder of its own, because those versions are from 2023 or earlier and a decoder in JavaScript would add to every page.
