# Exploration report of 0.10.0

This report records how spdx3tohtml 0.10.0 measured a real large SBOM, compared ways to load it, and chose what ships. It closes with a recommendation for the scope of 0.11.0 and the questions that the owner still decides. The owner set the frame of the round on 2026-12-15: compression is an explicit option that is off by default, validation and the graph load after the first view only when the page shows that they are loading, and chunked loading ships only if its comparison is decisive.

## The document that was measured

The reference document is the SPDX 3 output of the AGL image `agl-ivi-demo-flutter-qemux86-64`, built on 2026-12-13. The repository does not hold it, because its license is not stated. [scripts/measure-samples.json](../scripts/measure-samples.json) names its address and its SHA-256. `node scripts/sbom-shape.mjs <document>` printed every number in this section.

The document has 107,566 elements in 82.7 MB of compact JSON. Relationships are 19.7% of the elements and 51.0% of the bytes. One `contains` relationship lists 75,570 files in its `to`. Files are the largest tab by count, with 72.7% of the elements and 40.9% of the bytes.

| Tab | Elements | Share of elements | Bytes | Share of bytes |
| --- | ---: | ---: | ---: | ---: |
| Relationships | 21,194 | 19.7% | 42.2 MB | 51.0% |
| Files | 78,168 | 72.7% | 33.8 MB | 40.9% |
| Packages | 6,563 | 6.1% | 4.9 MB | 5.9% |
| Licenses | 472 | 0.4% | 1.3 MB | 1.6% |
| Other, Vulnerabilities, Document | 1,169 | 1.1% | 0.5 MB | 0.6% |

By profile, core holds 20,717 elements and 41.8 MB, and software holds 84,732 elements and 38.7 MB. Security, build, and simple licensing together hold 2,117 elements and 2.1 MB.

The package subtrees do not split the document. A subtree is a package with every element that it reaches through relationships. The median subtree has 5 elements, but the 99th percentile has 31,347, and 85,752 elements with 54.1 MB of the bytes belong to more than one subtree. Another 9,026 elements belong to none. The largest connected component holds 99.7% of the elements. In other words, the document is one graph with a few small islands, and the relationships that tie it together are half of its bytes.

## Where the time went before 0.10.0

One Chromium profile of the 0.9.0 page on the AGL document put the first rows of the table at 6.1 seconds. The facts behind the table took 2.6 seconds of that time on the main thread, and the JSON Schema validation took 2.1 seconds. The validation ran before the first view, so the page could not answer a click until it ended. The compilation of the program took another 0.8 seconds.

One cost inside the table facts is quadratic. `resolved()` in `src/model/tables.ts` checks each reached id against an array with `includes`, and the relationship with 75,570 targets makes that array long. A prototype that used a `Set` cut the table facts in Node from 5.0 to 2.8 seconds over three runs. It did not ship, because 0.10.0 does not optimize. It heads the list for 0.11.0.

## The candidates

Each candidate started from the same commit and was built by its own agent. One Fable model judged all of them, so the judge came from another family than the builder for every candidate except b1, which Fable also built. The controls were the same for all: the ceilings of 0.9.0, and a byte-identical page outside the program and the stylesheet by `scripts/compare-pages.mjs`. The judge ran `compare-pages.mjs` on every candidate, and every candidate passed. The ceilings were checked on the build that ships, not on each candidate.

| Candidate | What it did | Result |
| --- | --- | --- |
| a1 | `--compress`: gzip in base64, decoded with `DecompressionStream` | Picked. Save HTML of a compressed page writes a compressed page, with a test. |
| a2 | The same format, a second implementation | Not picked. It had no test of Save HTML. |
| b1 | Validation in slices of 64 members of `@graph`, 12 ms at a time, after the first view | Picked. The page answers a click while validation runs. |
| b2 | Validation in one task after the first view | Not picked. It blocked the AGL page for about 2.4 seconds after the rows appeared. |
| c1 | Chunks by profile | Not picked. The first view needs about 99% of the bytes. |
| c2 | The Files tab deferred, with a stub per file | Not picked. The first view still needs 59% of the bytes, and the page grows by 16%. |
| c3 | Chunks by package subtree, with a shared chunk and an index | Not picked. The shared chunk holds 77% of the bytes, and usable rose from 7.5 to 16.2 seconds in one run. |

The chunk candidates failed for the reason that the shape predicts. For example, the Packages table shows dependencies, license chips, and file counts, and each of them reads relationships. As a result, the first view needs the relationships, which are half of the bytes, and a chunk that leaves them out shows wrong counts until the rest arrives. Most of the early rows that c1 and c3 gained came from deferring validation, which b1 also does without chunks. c1 measured this: with every profile in its first chunk, its rows came 0.25 seconds later than with its real split.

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

The AGL page is usable 29% sooner, because validation no longer runs before the first view. The load event moves by the same 2.2 seconds, which is the cost of the validation that 0.9.0 ran inside the start of the program. Validation itself ends 0.8 seconds later, because it yields to the page every 12 ms. That delay is the price of a page that answers: the longest task while validation runs is 39 ms.

`--compress` makes the AGL page 8.6 times smaller and usable 0.4 seconds sooner again, because the browser parses 10.9 MiB of HTML instead of 93.8 MiB. The command takes 0.3 seconds longer to compress. The graph opens 1.1 seconds later on a compressed page, and no measurement of this round explains why. 0.11.0 has to find the cause before it trusts the option on a large document.

The ceilings of 0.9.0 still pass: `node scripts/check-ceilings.mjs` exits 0 on these runs and on three runs of the 10,000-element diff page.

## What the user sees while the page loads

The validation pane says "Validating", with three dots that move, and shows no progress bar. The dots hold still when the system asks for reduced motion. The pane carries `aria-busy="true"` and `data-state="pending"`, and it lists no issue and no "0 issues" line until the result is known. A status line with `role="status"` announces the counts when validation ends. An edit starts validation again.

The first opening of the graph paints a notice that the graph is being prepared and then draws it. On the AGL document the preparation is one task of about 7 seconds, so the notice stays on a page that does not answer. Question 44 of the roadmap asks whether 0.11.0 splits that task.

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
2. Split the preparation of the graph into slices, as validation now is. It is the longest task that is left, at about 7 seconds.
3. Find why the graph opens 1.1 seconds later on a compressed page, and fix it or document it in `docs/cli.md`.
4. Measure the JSON Schema validation alone. It took 2.1 seconds in one task before 0.10.0, and it now ends 0.8 seconds later in slices.

Chunked loading is not on the list. The shape of the document is the reason: the first view needs the relationships, and the relationships tie 99.7% of the elements into one component.

## Defects found during the round

An adversarial review of the change found two defects. Both were reproduced before anything was changed.

- Undo and redo during validation started one more run each time they brought back a document whose validation was still running. In the run of the review, six returns made the validation of a damaged AGL document take 14.8 seconds instead of 2.5. A second run took 10.4 seconds after three returns. Commit `11c3f40` ends a run when another one starts, with a test, and the same six returns then take 3.1 seconds. The page still blocks for up to 0.43 seconds during these returns. The cause was not measured. The likely cause is the redraw of the table after each undo and redo.
- `validateDocument` depends on the documents that it validated before, and this was already true in 0.9.0. For example, one damaged document gave 739 issues on its first validation and 736 on the next ones in the same process. The cause is not known. The document is a random mutation of `fixtures/rich-sample.spdx.json`, and `test/validate-history.json` keeps it for a test that is marked to do. 0.11.0 has to find the cause, because a list of issues must not depend on what the page validated before.

## What this round did not verify

The round ran every browser check in Chromium. Safari and WebKit were not available, so nothing in this report was measured on them.

`scripts/browser-smoke.mjs` reads `#spdx-data` as JSON, so it cannot drive a page written with `--compress`. A script outside the repository drove the compressed AGL page instead, and `test/compress.test.ts` checks the saves in Node. The smoke needs to read a compressed page before 0.11.0 relies on it.

## Open questions

The open questions of this round are numbered with the other questions of [the roadmap](roadmap-v1.md#open-questions).

- Question 43 asks what a save does before validation ends. The recommendation is to keep the behavior that 0.10.0 ships: save, and say that the result was not known.
- Question 44 asks whether 0.11.0 splits the preparation of the graph. The recommendation is yes.
- Question 45 asks whether chunked loading is dropped. The recommendation is to drop it. A future document that the measurements of this round do not describe, such as one with a million elements and no giant component, would reopen it.

The name of the option is `--compress`. The owner left the name to this round, and the name says what the option does to the page.
