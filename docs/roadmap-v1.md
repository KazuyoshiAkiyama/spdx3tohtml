# Roadmap to 1.0

This document plans the work between spdx3tohtml 0.5.4 and 1.0. The owner made the decisions in it on 2026-12-12. A point that the owner did not decide is listed under [Open questions](#open-questions) and is not settled here.

The plan has two releases.

- **0.6** holds all the work: VEX, the deterministic checks, `CONTRIBUTING.md`, the performance ceilings, the jump from a validation issue to its element, the fuzz-and-fix period, and the release automation.
- **1.0** declares compatibility. It adds no feature. It holds only the fixes that the compatibility audit finds after 0.6 ships.

0.5.x releases can still carry fixes while 0.6 is in progress.

## The compatibility promise of 1.0

From 1.0, a minor or patch release does not break the items in the first table.

| Promised | What the promise covers |
| --- | --- |
| The command line | The options, their defaults, and the exit codes that [docs/cli.md](cli.md) lists. |
| The meaning of saved JSON-LD | A document that the page saves means the same when spdx3tohtml or another SPDX 3 tool reads it again. |
| SPDX 3.0.1 | The command reads SPDX 3.0.1 JSON-LD and the page validates against it. |
| Node.js 22 or later | The command runs on Node.js 22 and on every later release line. |

| Not promised | What can change in any release |
| --- | --- |
| The DOM and the internals of the generated HTML | Element structure, `data-` attributes, class names, the embedded script, and the embedded stylesheet. |
| The exact look | The look and the features of the page stay broadly the same. No release note treats a visual change as a break. |

The generated HTML is a deliverable. A person edits the SBOM through the page and saves it. No person or tool is expected to edit or parse the HTML source, so its internals can change between versions.

**Deprecation.** A promised item is removed only in a major release. Before the removal, at least one minor release warns about it.

## 0.6: the workstreams

0.6 is one release with eight workstreams. Each workstream has its own exit criteria, and each exit criterion is a check that a machine runs. 0.6 ships when every workstream meets its exit criteria.

| | Workstream | Result |
| --- | --- | --- |
| A | [Check foundation](#a-check-foundation) | CI runs a deterministic browser smoke, the CLI contract tests, and the reproducibility test. |
| B | [Corpus and round trip](#b-corpus-and-round-trip) | Real and broken documents, the round trip, and random edits are tested. |
| C | [VEX](#c-vex) | The page shows and edits vulnerability statements, and `--vex` reads OpenVEX. |
| D | [Jump from a validation issue](#d-jump-from-a-validation-issue-to-its-element) | A validation row brings its element into view. |
| E | [Performance and size ceilings](#e-performance-and-size-ceilings) | CI fails when the bundle or a 10,000-element document passes a ceiling. |
| F | [Fuzz and fix](#f-fuzz-and-fix) | Each defect that fuzzing finds is fixed and pinned by a regression test. |
| G | [CONTRIBUTING.md](#g-contributingmd) | The rules of the project are written down for contributors. |
| H | [Release automation](#h-release-automation) | One tag publishes to npm and to GitHub. |

### Order of execution

1. **A** goes first. Every later workstream relies on its gates, and the browser smoke must stop failing at random before a new tab is added to it.
2. **B** follows. The round-trip tests and the edit property tests must exist before VEX changes what the page saves.
3. **E** measures its baseline here, before VEX, and sets no ceiling yet.
4. **C** is the largest workstream. **D** is independent of C and can run beside it.
5. **E** sets its ceilings after C and D, because both add code to the bundle.
6. **F** runs when the features are complete. A fuzz run against a page that still changes finds defects that the next commit removes or moves.
7. **G** is written when A to F have fixed the procedures that it describes.
8. **H** goes last and ends with a dry run. The 0.6 release itself is the first real run.

### A. Check foundation

**Goal.** A green CI run means the same thing on every run.

In scope:

- Make `scripts/browser-smoke.mjs` deterministic. Replace each fixed `waitForTimeout` with a wait on a state of the page. The property card check on the rich sample fails under load today, and `docs/decisions.tsv` records that the cause is not found. Find the cause and remove it.
- Run the browser smoke in CI. `.github/workflows/ci.yml` runs only the build and `npm test` today.
- CLI contract tests. A table drives every combination of `--edit`, `--view`, and `--lang` with each theme. Each invalid value exits with a code other than 0. A snapshot pins the text of `--help` and of `rehash --help`.
- Reproducibility test. The same input with the same options gives a byte-identical HTML file.

Out of scope:

- Visual regression, which is a set of screenshots for each theme and tab. It is welcome and does not block 1.0.

Exit criteria:

- The browser smoke contains no fixed-time wait and passes 20 consecutive runs on the rich sample while the machine is loaded.
- CI runs the browser smoke, the contract table, the `--help` snapshots, and the reproducibility test on every pull request.
- The row of `docs/decisions.tsv` about the property card failure is closed with the cause.

Risks:

- The cause of the property card failure can be in the graph renderer and not in the smoke script. Then the fix is a product change, and it needs its own regression test.
- The contract table has 3 × 2 × 2 × 18 = 216 combinations before `--vex`. Keep it in Node without a browser so that it stays fast.

### B. Corpus and round trip

**Goal.** The command and the page handle documents that this project did not write, and an edit never damages a document.

In scope:

- A corpus of valid documents: every official SPDX 3.0.1 example and a set of real-world SBOMs. Each one generates, and the page validation gives the expected result.
- A corpus of broken inputs. Each one produces an error message or a validation issue. None crashes the command or the page.
- Round-trip meaning tests. A document that is read, saved as JSON-LD, and read again means the same.
- Edit property tests. A seeded generator applies random edits. After a save and a reload, validation passes and every reference still resolves.

Out of scope:

- SPDX 2.3 inputs. See [Not doing](#not-doing).

Exit criteria:

- Every corpus entry has a recorded source and license, and a test fails when an entry has none.
- All valid entries generate with exit code 0. All broken entries end with a documented exit code or with validation issues, and none ends with an uncaught exception.
- The property test runs a fixed list of seeds in CI and prints the seed of a failure.

Risks:

- The license of a real SBOM can forbid redistribution. Such a file cannot be committed. `fixtures/external/` is ignored by git today, and `scripts/fetch-samples.mjs` fetches into it.
- The validation lists exist only in the page. `docs/decisions.tsv` records that the CLI prints neither list. The corpus test must call the validator from the test code and must not add a CLI option for it.
- Random edits can produce documents that are invalid by design, for example an element with a mandatory property removed. The generator must apply only edits that the page allows and that keep the document valid, or the test must state which issues it accepts.

### C. VEX

**Goal.** A reader sees, for each package, which vulnerabilities affect it and which do not, in the same HTML file as the SBOM.

VEX is part of the page and not a separate command. The value of a VEX statement is its binding to a product or a package. A separate tool leaves the reader to make that binding from memory.

In scope:

- Display and editing of the SPDX 3 Security profile: `security_Vulnerability` and the vulnerability assessment relationships, with the four VEX relationship classes first.
- OpenVEX ingestion. `--vex <file>` can be given more than once beside the SPDX 3 input. The command matches each OpenVEX product to SPDX packages by package URL.
- A **Vulnerabilities** tab in the table, with a filter on the four statuses `affected`, `not_affected`, `fixed`, and `under_investigation`.
- A jump from a row of the Vulnerabilities tab to the package that it names. The jump reuses the link on a package name.
- A status badge on each package that a statement names.
- `--vex` in [docs/cli.md](cli.md) and in the README. `test/docs.test.ts` fails until `docs/cli.md` names the option.

Out of scope:

- CSAF. See [Not doing](#not-doing).
- A graph view of VEX. The table comes first, and the graph is not needed.
- Fetching a VEX document from a URL. `docs/decisions.tsv` records that the page and the command fetch no resource.
- Writing OpenVEX.

Exit criteria:

- A fixture pair of one SPDX 3 document and one OpenVEX document covers all four statuses, a product that matches no package, and two `--vex` files.
- Node tests prove the matching, the status filter, and the badge data from that pair.
- The browser smoke opens the Vulnerabilities tab, filters by one status, and follows a row to its package.
- The round-trip and property tests of workstream B pass with Security profile elements in the document.
- The CLI contract table of workstream A includes `--vex`, with a missing file and a file that is not OpenVEX.
- The verify skill under `.claude/skills/verify/` has a feature file for VEX.

Risks:

- The matching rule decides whether the feature can be trusted. A rule that is too loose shows a status on the wrong package. A rule that is too strict shows nothing. The rule is an open question and must be decided before the code.
- How ingested statements are stored decides what Save JSON-LD writes, and that is part of the compatibility promise. This point is an open question too.
- The table has six tabs modeled on the SPDX 2.3 spreadsheet of spdx/tools-java, by an earlier decision. A seventh tab extends that model. The README and the verify skill name the number of tabs.
