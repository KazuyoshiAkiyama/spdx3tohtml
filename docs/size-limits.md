# Size limits of the page bundles

`test/size-limit.test.ts` limits the files that the command embeds in each page. Each limit comes from a cited threshold of a specification or an engine, converted with a cost that `scripts/size-cost.mjs` measures. No limit follows a measured size, and none has a margin or a round number. A limit changes only when its source changes, or when the build changes how Chromium stores the script. When a file goes over a limit, cut code.

Labels in this page: **cited** means a primary source that the [sources](#sources) list quotes. **Measured** means a run of `scripts/size-cost.mjs` on the [reference machine](#the-reference-machine). **Computed** means arithmetic that this page shows.

## The limits

| File | Check in `test/size-limit.test.ts` | Binding constraint |
|---|---|---|
| `app.js`, `app.css`, `graph.js`, `validator.js` | k(js) × S(app.js) + k(css) × S(app.css) + k(graph) × S(graph.js) + k(validator) × S(validator.js) + t(fixed) ≤ 50,000,000 ns | the 50 ms long task, S9 |
| `app.js`, `graph.js`, `validator.js` | every byte is ASCII | the costs k(js), k(graph) and k(validator) were measured on one-byte text |
| `license-texts.json.br` | the page tail with every license text has at most 536,870,888 characters | the V8 string length, S1 |
| `part-worker.js` | the worker bundle leaves out the table, catalog and validator modules | none binds on its size |

S(file) is the size of `dist/<file>` in bytes. k is the measured main-thread time per byte. t(fixed) is the measured time that does not depend on the length of the validator.

## The reference machine

The owner chose this machine without CPU throttling on 2026-12-23. No specification chooses a machine. Under the 4x CPU slowdown that Lighthouse documents (S10), the same rule gave 363,514 bytes at 5d7989e, from a run of 262.5 ms (`size-cost.mjs app4x`).

| Part | Value |
|---|---|
| CPU | Intel Core i7-12700K, 20 logical CPUs, L2 1.25 MiB per core, L3 25 MiB (`lscpu`) |
| Memory | 15 GiB, OS page 4,096 bytes (`getconf PAGESIZE`) |
| System | WSL2, kernel 6.18.58.1-microsoft-standard-WSL2, inside Docker |
| Browser | Chrome for Testing headless shell 160.0.8195.19, from Playwright 1.66.0 in `scripts/browser` |
| Node.js | v22.24.0 |

The machine does not keep one speed. On 2026-12-23 between 10:58 and 11:56 UTC, the same page of commit 5d7989e took between 62.6 ms and 104.6 ms. A fixed synthetic script took between 31.0 and 62.9 ms. All 20 logical CPUs ran a fixed loop at the same speed, the VM was 91% idle, and the cgroup showed no throttling. The cause is outside the VM and was not identified.

So the reference machine is defined in a *reference state*: the state in which the probe of `scripts/size-cost.mjs` takes 31.0 ms (29.9 to 31.9, n = 15, measured at 5d7989e). The probe is a fixed script of 1,048,576 bytes of small functions, the `inline-code` point of that size. `size-cost.mjs` times it after each run of a bundle. The ratio of a bundle to the probe stays steady when the machine changes state (below), so a cost is the ratio times 31.0 ms.

## app.js, app.css, graph.js and validator.js: one long task

The page runs the app script and its style on the main thread before the first paint. Chromium compiles an inline script on the main thread (S4) and keeps no code cache for it (S3), so each load pays the whole cost. A task longer than 50 ms is a long task (S9). The check keeps the sum of the app script, the style, the text of the graph code and the text of the validator within the length of one long task on the reference machine. That sum is the stricter reading, because Chromium can divide this work into more than one task.

The graph code is sigma, graphology, dagre and the modules that draw the graph. It is not in the app script. The page contains it as `dist/graph.js` in a `<script type="text/plain" id="graph-script">` element, which the parser reads as text and does not run. The page runs that text in a new script element when the graph is first drawn: on the first opening of the Graph view, on a move from the table to the graph, or at load on a page written with `--view graph` or opened with `#page=graph`.

At load the parser reads the text of the graph code, which costs k(graph). On a page that opens on the graph, the page also compiles and runs the graph code during load, but in a later task than the app script, because `start()` in `src/app/main.ts` waits for the parts first. That task falls outside the task that the check bounds.

The validator is the function that ajv generates from the SPDX JSON Schema. The page contains it as `dist/validator.js` in a `<script type="text/plain" id="validator-script">` element, and runs that text for the first validation. The first validation waits for two frames, by which the table has painted its rows, or for 500 ms in place of a frame that does not come. So its cost falls outside the task that the check bounds.

### Measured inputs

`scripts/size-cost.mjs app` and `style` load a page of `fixtures/minimum-elements.spdx.json` in a new browser context for each run. They take `performance.now()` in an inline script before and after the element. Inline scripts run in parser order, so the difference covers the tokenization, the compilation and the run of that element. The timer resolution is 0.1 ms.

Before both splits, with the graph code and the validator in `app.js`, measured at fb3ee5d, the ASCII build. fb3ee5d is on no branch: it is commit 662f03a with the `vite.config.ts` change of commit 3ed1528, and that pair builds the same files. Its sizes: `app.js` 1,810,217 bytes, `app.css` 61,395 bytes.

| Run | app script, median (q1 to q3) | probe, median (q1 to q3) | ratio |
|---|---|---|---|
| 1 | 62.8 ms (61.2 to 66.5) | 36.2 ms (34.9 to 38.6) | 1.735 |
| 2 | 62.5 ms (61.9 to 64.0) | 35.1 ms (34.3 to 36.4) | 1.781 |
| 3 | 68.0 ms (63.4 to 69.8) | 41.1 ms (38.2 to 43.0) | 1.655 |
| 4 | 64.4 ms (61.7 to 66.4) | 37.1 ms (35.6 to 39.6) | 1.736 |
| 5 | 84.3 ms (68.6 to 96.0) | 48.0 ms (40.0 to 62.9) | 1.756 |
| 6 | 75.8 ms (70.2 to 78.4) | 43.7 ms (39.4 to 53.5) | 1.735 |
| 7 | 65.2 ms (62.2 to 67.3) | 37.2 ms (35.3 to 38.2) | 1.753 |

Each run is `node scripts/size-cost.mjs app 21`, so n = 21 per run. The app script ran with no page error and drew the table rows in each run. No run had its probe inside the reference range, so no run measures the reference state directly. The style was measured once: 1.9 ms (1.7 to 2.3), probe 36.1 ms, a ratio of 0.0526, n = 21.

After the split of `graph.js`, measured at commit b883ebc: `app.js` 1,309,726 bytes, `graph.js` 564,760 bytes, `app.css` unchanged. Measured on 2026-12-23 between 14:22 and 14:23 UTC, load average 2.8 to 3.2.

| Run | app script, median (q1 to q3) | probe, median (q1 to q3) | ratio |
|---|---|---|---|
| 1 | 41.1 ms (40.2 to 43.1) | 31.5 ms (30.3 to 32.3) | 1.305 |
| 2 | 43.3 ms (41.3 to 44.4) | 32.0 ms (30.5 to 33.6) | 1.353 |
| 3 | 41.4 ms (40.5 to 43.9) | 31.5 ms (30.3 to 32.9) | 1.314 |
| 4 | 38.2 ms (37.6 to 38.6) | 28.5 ms (28.1 to 29.0) | 1.340 |
| 5 | 38.7 ms (37.9 to 39.7) | 29.4 ms (28.7 to 29.9) | 1.316 |
| 6 | 40.6 ms (37.0 to 42.5) | 30.0 ms (28.0 to 32.5) | 1.353 |
| 7 | 38.5 ms (37.3 to 39.8) | 29.4 ms (27.6 to 31.9) | 1.310 |

The probe of these runs is near the reference state, 28.5 to 32.0 ms. The text of `graph.js` (`node scripts/size-cost.mjs graph 21`) took 2.6 ms (2.5 to 2.7), probe 29.1 ms, a ratio of 0.0893, n = 21. The style took 1.4 ms with a probe of 30.1 ms in the same session, a ratio of 0.0465. The style did not change between the two sessions, so the check keeps the larger ratio, 0.0526 of fb3ee5d, by step 4 of [Measure the costs again](#measure-the-costs-again).

After the validator also left `app.js`, measured at commit a0cb142: `app.js` 816,363 bytes, `validator.js` 516,562 bytes, `graph.js` 546,776 bytes, `app.css` 61,115 bytes. Measured on 2026-12-26 at 03:44 UTC, load average 1.4 to 1.7.

| Run | app script, median (q1 to q3) | probe, median (q1 to q3) | ratio |
|---|---|---|---|
| 1 | 25.7 ms (25.2 to 26.1) | 29.1 ms (28.7 to 29.5) | 0.8832 |
| 2 | 25.6 ms (25.0 to 26.1) | 29.3 ms (28.9 to 29.8) | 0.8737 |
| 3 | 25.4 ms (25.1 to 26.0) | 29.2 ms (28.5 to 29.6) | 0.8699 |
| 4 | 25.6 ms (25.3 to 26.3) | 29.7 ms (28.8 to 30.1) | 0.8620 |
| 5 | 25.7 ms (25.1 to 26.0) | 29.1 ms (28.6 to 29.6) | 0.8832 |
| 6 | 25.6 ms (25.3 to 26.1) | 29.3 ms (29.0 to 29.8) | 0.8737 |
| 7 | 25.5 ms (25.1 to 26.0) | 29.8 ms (29.5 to 30.5) | 0.8557 |

The validator is measured by its growth. `scripts/size-cost.mjs validator` takes the time from before the text of `graph.js` to after the app script, on pages with 0, 1 and 2 copies of the text of `validator.js`. Growth is half of the difference between 2 and 0 copies. The fixed part is the time with 0 copies, less the app script and the text of `graph.js`, each measured alone right after it. Measured at commit bb2527cc on 2026-12-26 between 04:51 and 04:54 UTC, load average 2.5 to 3.7. All figures are medians of 21, and a ratio is a median divided by the median of its probe.

| Run | 0 copies | 1 copy | 2 copies | probe | growth, ratio | app script, ratio | `graph.js`, ratio | fixed part, ratio |
|---|---|---|---|---|---|---|---|---|
| 1 | 47.9 ms | 53.9 ms | 60.5 ms | 44.3 ms | 0.1422 | 0.8269 | 0.0829 | 0.1714 |
| 2 | 48.6 ms | 53.5 ms | 60.5 ms | 44.2 ms | 0.1346 | 0.8307 | 0.0800 | 0.1889 |
| 3 | 47.5 ms | 53.3 ms | 58.5 ms | 43.4 ms | 0.1267 | 0.8394 | 0.0778 | 0.1772 |
| 4 | 48.9 ms | 55.0 ms | 61.4 ms | 44.5 ms | 0.1404 | 0.8180 | 0.0783 | 0.2026 |
| 5 | 49.7 ms | 55.0 ms | 62.2 ms | 46.0 ms | 0.1359 | 0.8253 | 0.0800 | 0.1751 |
| 6 | 47.0 ms | 53.1 ms | 58.3 ms | 43.5 ms | 0.1299 | 0.8447 | 0.0786 | 0.1572 |
| 7 | 47.2 ms | 53.7 ms | 59.3 ms | 43.6 ms | 0.1388 | 0.8326 | 0.0845 | 0.1655 |

The first copy added a ratio of 0.1354 and the second one 0.1438 (medians of the 7 runs), so the time grows with the length of the text. The cause of the fixed part was not identified. The machine was in a slower state than the reference state, and the ratio of the app script was 5% below the 0.8737 of the runs above. The check keeps the larger one, by step 4 of [Measure the costs again](#measure-the-costs-again).

At a0cb142 the text of `graph.js` had a ratio of 0.0859 and the style 0.0486, n = 21 each. The split of `validator.js` changed neither file, and their earlier ratios are larger for each byte, so the check keeps those.

Check of the ratio: the page of the two-byte build of 5d7989e took 62.6 ms with a probe of 31.0 ms in the reference state, a ratio of 2.019. Right after run 1 of the runs before both splits it took 75.1 ms (73.5 to 80.3, n = 21) which is 2.075 times the probe of run 1, 36.2 ms. The two states agree within 2.8%.

### Arithmetic

Before both splits, at fb3ee5d:

```
t(js)  = 1.736 × 31.0 ms                     = 53.82 ms     (ratio median of 7 runs; range 1.655 to 1.781 gives 51.30 to 55.21 ms)
k(js)  = 53.82 ms / 1,810,217 B              = 29.729 ns/B
t(css) = 0.0526 × 31.0 ms                    = 1.631 ms
k(css) = 1.631 ms / 61,395 B                 = 26.559 ns/B
check  : 53.82 + 1.63                        = 55.45 ms     over by 5.45 ms
app.js limit at that app.css = (50,000,000 − 1,630,600) / 29.729 = 1,627,008 B, 183,209 B less than the file had
```

After the split of `graph.js`. The cost per byte of `app.js` changed when the graph code left it, so k(js) is measured again by the same method:

```
t(js)    = 1.316 × 31.0 ms                   = 40.80 ms     (ratio median of 7 runs; range 1.305 to 1.353 gives 40.46 to 41.95 ms)
k(js)    = 40.80 ms / 1,309,726 B            = 31.148 ns/B
t(graph) = 0.0893 × 31.0 ms                  = 2.768 ms
k(graph) = 2.768 ms / 564,760 B              = 4.902 ns/B
t(css)   = 1.631 ms                          (as before)

check  : 31.148 × S(app.js) + 26.559 × S(app.css) + 4.902 × S(graph.js) ≤ 50,000,000 ns
sum    : 40.80 + 1.63 + 2.77                 = 45.19 ms     4.81 ms under (3.66 to 5.15 ms under across the range of the ratio)
app.js limit at that app.css and graph.js = (50,000,000 − 1,630,600 − 2,768,300) / 31.148 = 1,463,990 B, 154,264 B more than the file had
```

After the split of `validator.js`, the figures that the check uses now:

```
t(js)        = 0.8737 × 31.0 ms              = 27.08 ms     (ratio median of 7 runs; range 0.8557 to 0.8832 gives 26.53 to 27.38 ms)
k(js)        = 27.08 ms / 816,363 B          = 33.177 ns/B
k(validator) = 0.1359 × 31.0 ms / 516,562 B  = 8.156 ns/B   (growth ratio median of 7 runs; range 0.1267 to 0.1422 gives 7.604 to 8.534 ns/B)
t(fixed)     = 0.1751 × 31.0 ms              = 5.428 ms     (ratio median of 7 runs; range 0.1572 to 0.2026 gives 4.87 to 6.28 ms)
t(validator) = 8.156 ns/B × 516,562 B        = 4.213 ms
t(css)       = 26.559 ns/B × 61,115 B        = 1.623 ms
t(graph)     = 4.902 ns/B × 546,776 B        = 2.680 ms

check  : 33.177 × S(app.js) + 26.559 × S(app.css) + 4.902 × S(graph.js) + 8.156 × S(validator.js) + 5,428,100 ns ≤ 50,000,000 ns
bb2527cc : 27.09 + 1.62 + 2.68 + 4.21 + 5.43 = 41.03 ms     8.97 ms under, with app.js at 816,460 B
app.js limit at those other files = 816,460 + 8,967,771 / 33.177 = 1,086,759 B, 270,299 B above the file
```

The two-byte build of 5d7989e took 62.6 ms, and the same script escaped by hand took 54.8 ms. The ASCII build of fb3ee5d is 112,180 bytes shorter than that escaped script, and 54.8 × 1,810,217 / 1,922,397 = 51.6 ms agrees with 53.82 ms within 4%.

### Constraints that were considered

| Constraint | Value | Source or method | Label | Adopted | Reason |
|---|---|---|---|---|---|
| Long task | 50 ms per task | S9 | cited | yes | the only cited figure that binds near the size of `app.js` |
| Cost of the app script | k(js) | `size-cost.mjs app` | measured | yes, as the conversion | |
| Cost of the style | k(css) | `size-cost.mjs style` | measured | yes, as the conversion | |
| One-byte or two-byte source text | one character above U+00FF makes the whole script two-byte | `size-cost.mjs inline-pad2`, and the script of 5d7989e escaped by hand | measured | as the ASCII check | at 5d7989e the escaped script took 54.8 ms against 62.6 ms, for 13,948 more bytes. The step depends on the content, not the size, so it is a check and not a limit |
| V8 string length | 536,870,888 UTF-16 units | S1 | cited | no | 658 times the length of `app.js` |
| Firefox and WebKit string length | 1,073,741,822 and 2,147,483,647 | S13 | cited | no | above V8 |
| V8 large object, V8 page | 131,072 and 262,144 bytes | S2 | cited | no | no step was measured. `inline-pad1` at 131,008, 131,072 and 131,136 bytes took 0.8, 0.7 and 0.8 ms; at 262,080, 262,144 and 262,208 bytes, 1.4, 1.5 and 1.6 ms, with an interquartile range of 0.1 ms |
| OS page | 4,096 bytes | `getconf PAGESIZE` | measured | no | no step: 4,032 and 4,160 bytes both took 0.1 ms |
| L2 per core, L3 | 1,310,720 and 26,214,400 bytes | `lscpu` | measured | no | no step at L2 (1,308,672, 1,310,656, 1,310,784 and 1,312,768 bytes took 9.6, 9.9, 10.0 and 9.6 ms). L3 was not swept, because the sweep stops at 5.9 MiB. A cache size belongs to one machine and is not a specification |
| Script that crosses the 1 MiB offset of the file | +2.0 ms once | `size-cost.mjs split` | measured | no | the offset depends on the document parts before the app script, so the size of a bundle cannot avoid it |
| Code cache minimum, streaming | 1,024 bytes | S3, S4, S5 | cited | no | not on the load path of an inline script |
| Deflate window and stored block | 32,768 and 65,535 bytes | S12 | cited | no | the bundles are inline text. Only the document parts are gzip and base64 |
| Disk cache entry | 5 MiB or more | S8 | cited | no | the bundle is inside one `file:` page and has no cache entry of its own |
| `file:` loader pipe | 65,536 bytes | S14 | cited | no | no step at 64 KiB was measured |
| JavaScript heap | 4.6 MB used of a limit of 3.76 GB | `Runtime.getHeapUsage`, `performance.memory` | measured | no | 0.12% of the limit |
| Lighthouse bootup time, p10 at 4x | 1,282 ms | S10 | cited | no | above the long task |
| Largest Contentful Paint | 2.5 s | S11, `size-cost.mjs lcp` and `fcp` | cited, measured | no | the owner chose the long task. The app script ends before the first contentful paint in 11 of 11 runs, and Lighthouse's Total Blocking Time counts only tasks after it. At 5d7989e the LCP reading gave 16,216,363 bytes |
| Lighthouse total byte weight | 2,731,008 bytes, p10 | S10 | cited | no | a score for network transfer, and a `file:` page transfers nothing |

The style has no limit of its own. The cited threshold covers the main-thread time before the first paint, and no source splits that time between the style and the script. Whether the style shares the task of the app script was not established. The joint inequality needs no split.

## part-worker.js

The bytes of the worker are inside `app.js` as a JSON string, so the check of `app.js` counts them already. The worker evaluates the code on its own thread, where the long task does not apply.

| Constraint | Value | Source or method | Label | Adopted | Reason |
|---|---|---|---|---|---|
| Long task | 50 ms | S9 | cited | no | the worker runs off the main thread |
| Blob in memory | 2 GiB | S7 | cited | no | 211,013 times the worker of 10,177 bytes |
| Blob embedded in the registration message | 256,000 bytes | S6, `size-cost.mjs worker` with `WDENSE=1` | cited, measured | no | a step exists: 254,000 bytes took 4.2 ms, exactly 256,000 bytes 6.8 ms, and 258,000 bytes 3.7 ms, n = 31. Above the threshold the start is faster, so the threshold is no reason to stay below it |
| Step above 2 MiB | +1.4 ms | `size-cost.mjs worker` with `WDENSE=1` | measured | no | 2,097,152 bytes took 10.3 ms and 2,099,200 bytes 11.7 ms. The mechanism was not identified |
| Pages from 4 KiB to 128 KiB | | `size-cost.mjs worker` | measured | no | the start stays between 3.0 and 4.4 ms up to 131,136 bytes |
| V8 string length | 536,870,888 | S1 | cited | no | 52,753 times the worker |

The check that remains keeps the table, catalog and validator modules out of the worker bundle.

## license-texts.json.br

`pageTail` in `src/html/page.ts` writes the notices, the license texts, the graph code, the validator and the app script into one string, and `src/assets.ts` decompresses the file into one string. A V8 string has at most 536,870,888 characters on 64-bit (S1). Node.js reports the same figure as `buffer.constants.MAX_STRING_LENGTH`.

The test calls `pageTail` with `dist/app.js`, `dist/graph.js`, `dist/validator.js`, `dist/notices.json` and every license text, and checks the length of the result. After the split of `validator.js` it had 6,997,678 characters, 76.7 times below the limit.

The columns and the VEX statements of a run share that string. They come from the user, so this check cannot bound them.

| Constraint | Value | Source or method | Label | Adopted | Reason |
|---|---|---|---|---|---|
| Page tail as one string | 536,870,888 | S1 | cited | yes | the one hard limit on this path |
| Deflate, base64 | | S12 | cited | no | the file is brotli inside the npm package, and the page embeds JSON text |
| Size of the npm package | | | | no | no browser or JavaScript constraint applies. A registry limit is not a specification |

## What cannot be derived

- **The share of start-up code.** The conversion assumes that the cost grows in proportion to the bytes. The split of `graph.js` tested this. The proportional model gave 53.82 × 1,309,726 / 1,810,217 = 38.94 ms for the new `app.js`, and the measurement gave 40.80 ms, 4.8% more. So the bytes that left cost less than the average byte, or part of the start-up does not shrink with the bytes. The measurement cannot tell the two apart. Because k(js) is measured again on each build that moves code out, the check uses the measured figure and not the model. A future split must measure k(js) again in the same way. For the split of `validator.js` the model gave 25.43 ms and the measurement 27.08 ms. The two are not comparable, because it was not measured whether the figure before that split contains the fixed part.
- **The style and the script in one task.** No source says whether Chromium parses the style in the task of the app script. The joint inequality is the stricter reading.
- **The fixed part on other pages.** It was measured only on the page of `fixtures/minimum-elements.spdx.json`, where the document parts before the scripts are small.
- **The state of the machine.** The reference state rests on one probe figure, 31.0 ms, measured at 5d7989e. The machine was not in that state at any time between 10:58 and 11:56 UTC on 2026-12-23, so the costs come from the ratio, not from a direct run in the reference state. If a later run in the reference state gives a different cost, that run replaces these figures. A slower state never does.
- **The content of the bytes.** A byte of a string literal, for example the worker bundle inside `app.js`, costs less than a byte of code. The check counts bytes, so moving code into a string does not show as a saving, even when the measured time falls.

## Measure the costs again

Measure again only when the build changes how Chromium stores the script, for example a new `charset`, when the reference machine changes, or when a cited source changes. Do not measure again because a file grew.

1. Stop other work on the machine, and check the load average with `uptime`.
2. Build the page.

   ```sh
   npm run build
   ```

3. Measure each bundle 21 times.

   ```sh
   node scripts/size-cost.mjs app 21
   node scripts/size-cost.mjs style 21
   node scripts/size-cost.mjs graph 21
   node scripts/size-cost.mjs validator 21
   ```

4. Divide the `median` of each line by its `probe` median. Run `validator`, `app` and `graph` one after the other at least 7 times. Take the median ratio of `app`. For the growth of the validator, take half of the ratio of 2 copies less that of 0 copies. For the fixed part, take the ratio of 0 copies less those of `app` and `graph`. Take the median of each over the runs. Run `style` once and take the ratio of that run. If a bundle has not changed since its last measurement, keep the larger of the old and the new ratio, because the larger ratio gives the stricter limit.
5. Write each ratio, the size of the bundle that it was measured on, and the commit of that build into `COST` of `test/size-limit.test.ts`, and the ratio of the fixed part into `FIXED_NS`. The test multiplies each ratio by `REFERENCE_PROBE_NS`, 31.0 ms, the probe in the reference state. Write the new figures into this page.

The other modes measure the sweeps of this page: `inline-pad1`, `inline-pad2`, `inline-code`, `worker` and `split`, and `app4x`, `lcp` and `fcp` for the readings that were not adopted. `scripts/size-cost.mjs` lists them at the top. The normal test suite does not run the script.

The sweeps in the tables above were measured at commit 5d7989e on 2026-12-23. They use synthetic pages and do not depend on the build. The sweep sizes are a √2 log grid from 2 KiB to 5.9 MiB, plus points at -2 KiB, -64 bytes, +64 bytes and +2 KiB around each boundary. Each point has 15 runs, and the dense worker points have 31.

## Sources

All sources were fetched on 2026-12-23 from the main branch. V8 was at 68b3fd7036c0e6fde670c561700b9a028d267b17 and Chromium at 9c0a94c78f1c7ba4180d6b219e5ca79ad4b07c4c. The tag of Chromium 160 was not checked, so a constant can differ in the measured build. The measurements are the check.

| # | Constant | Source and text |
|---|---|---|
| S1 | V8 string length | v8 `include/v8-primitive.h`: `static constexpr int kMaxLength = internal::kApiSystemPointerSize == 4 ? (1 << 28) - 16 : (1 << 29) - 24;`, which is 536,870,888 on 64-bit |
| S2 | V8 page and large object | v8 `src/base/build_config.h`: `constexpr int kPageSizeBits = 18;`, a regular page of 262,144 bytes. `src/common/globals.h`: `kMaxRegularHeapObjectSize = (1 << (kPageSizeBits - 1))`, 131,072 bytes |
| S3 | No code cache for inline scripts | blink `bindings/core/v8/script_streamer.cc`: "We don't generate code caches for inline scripts". `common/features.cc`: `BASE_FEATURE(kInlineScriptCache, base::FEATURE_DISABLED_BY_DEFAULT)` |
| S4 | No compilation of inline scripts off the main thread | blink `common/features.cc`: `BASE_FEATURE(kPrecompileInlineScripts, base::FEATURE_DISABLED_BY_DEFAULT)` |
| S5 | Code cache minimum for other scripts | blink `bindings/core/v8/v8_code_cache.cc`: `kMinimalCodeLengthForNonInlineScript = 1024` |
| S6 | Blob embedded in the registration message | blink `public/mojom/blob/data_element.mojom`: `const uint64 kMaximumEmbeddedDataSize = 256000;` |
| S7 | Blob limits | `storage/browser/blob/blob_memory_controller.cc`: `limits.max_blob_in_memory_space = base::GiB(2).InBytes();` on 64-bit desktop |
| S8 | Disk cache entry | `net/disk_cache/simple/simple_backend_impl.cc`: `kMaxFileRatio = 8`, `kMinFileSizeLimit = 5 * 1024 * 1024` |
| S9 | Long task | Long Tasks API, editor's draft of 2026-11-23: "Long task refers to any of the following occurrences whose duration exceeds 50ms" |
| S10 | Lighthouse | `core/audits/bootup-time.js`: `p10: 1282, median: 3500`. `total-byte-weight.js`: `p10: 2667 * 1024`. `docs/throttling.md`: "a constant 4x CPU multiplier" |
| S11 | Largest Contentful Paint | web.dev/articles/lcp: "Largest Contentful Paint of 2.5 seconds or less" |
| S12 | Deflate | RFC 1951: distances "limited to 32K bytes", "non-compressible blocks are limited to 65,535 bytes" |
| S13 | Other engines | Firefox `js/public/String.h`: `MaxStringLength = (1 << 30) - 2`. WebKit `StringImpl.h`: `MaxLength = std::numeric_limits<int32_t>::max()` |
| S14 | `file:` loader pipe | `content/browser/loader/file_url_loader_factory.cc`: `kDefaultFileDirectoryLoaderPipeSize = 65536` |
