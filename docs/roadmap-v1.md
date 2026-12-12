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
