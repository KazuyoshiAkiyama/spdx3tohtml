# Contributing

This file contains the rules of the project for a human and for an agent. Each procedure ends with the check that shows that a contribution followed it. The [glossary](#glossary) defines the project's own terms. The [roadmap](docs/project/roadmap-v1.md) contains the plan, and its [open questions](docs/project/roadmap-v1.md#open-questions) wait for a decision of the owner. Do not settle one in a contribution.

## Working method

The project works with the skills of [pstack](https://github.com/michael-denyer/pstack-claude). Without the skills, do the same steps by hand, in this order.

| Step | Skill |
| --- | --- |
| Name the data shape before you write logic. Sketch the types and the signatures before a change that crosses a function boundary. | `architect` |
| Write tests that check what a user can observe, not how the code works. [TESTS.md](TESTS.md) has the rules. | `principle-test-behavior-not-implementation` |
| Ask for a review that tries to break a contested design. Keep a finding only when a run shows it. | `interrogate` |
| Check each changed document with [suikou](https://github.com/KazuyoshiAkiyama/suikou), and fix its findings in one pass. | `suikou`, `en-style` |
| Replace a rule for an agent with a test or a type where one can enforce it, and delete the sentence. | `no-prose` |
| Remove needless comments from the change. | `no-comments` |
| Remove needless code from the change. | `deslop` |
| Edit the documents and the commit messages. | `unslop`, `technical-writing` |

**The skills of pstack win over suikou.** They run after it for that reason. When they disagree with a finding of suikou, follow them and leave the finding. [.suikou/profile.toml](.suikou/profile.toml) turns off the rules that do not fit a kind of document, with the reason. CI does not run suikou.

```sh
suikou check --fail-on warning --budget 100000 README.md
```

**Verify in the built page or command.** Before you claim a behavior, see it in a page or a command that the build wrote. A passing Node test does not cover the layout or the browser input. The [verify skill](.claude/skills/verify/SKILL.md) gives the setup and the steps for each feature.

**Record decisions.** Add a row to the end of [docs/project/decisions.tsv](docs/project/decisions.tsv) for a choice that a later reader would question.

**Check.** These commands pass, and the last one ends with `SMOKE OK`. [CI](.github/workflows/ci.yml) runs them too, with a second page. `test/docs.test.ts` checks the form of a decision row.

```sh
npm run build
npm test
node dist/cli.js fixtures/yocto-like-sample.spdx.json --lang en -o /tmp/sample.html
node scripts/browser-smoke.mjs /tmp/sample.html /tmp/smoke-sample
```

CI also uses a page for a short time in Firefox and in WebKit, the engine of Safari. To do that on your machine, install the browser and run the script. Firefox has no WebGL without a screen, so on a machine without one `xvfb-run` gives it a virtual one:

```sh
npx --prefix scripts/browser playwright install --with-deps firefox
xvfb-run -a node scripts/other-browsers.mjs firefox
```

The browser commands of this file need the setup of the [verify skill](.claude/skills/verify/SKILL.md#doctor).

## Get the source

```sh
git clone https://github.com/KazuyoshiAkiyama/spdx3tohtml.git
```

The workflow [Pages](.github/workflows/pages.yml) writes the example pages again and publishes them after each push to `main`. No branch contains them. Commit `test/golden/examples.sha256` when `node scripts/gen-examples.mjs` changes it.

**Check.** `test/examples.test.ts` writes `yocto-like-sample.en.html` again and compares its SHA-256 with that file.

## Build the kernel

`kernel/` is a Rust crate that reads an SPDX document and answers the questions of the page. Its build is the WebAssembly module `kernel/kernel.wasm`, which `dist/kernel.wasm.gz` holds compressed. `src/kernel/` holds the TypeScript that calls it. The page and the command both run on it.

`npm run build` and `npm test` build the kernel first. They need [rustup](https://rustup.rs), which installs the version of Rust that `kernel/rust-toolchain.toml` names, with its WebAssembly target. The first build fetches [spdx3-rs](https://crates.io/crates/spdx3-rs) from crates.io, in the version that `kernel/Cargo.toml` names. An install of spdx3tohtml from its git repository runs this build too, so it needs rustup. An install from npm does not.

**Without Rust.** You can change and test everything except `kernel/` in these steps.

1. Download the artifact `kernel.wasm` of the job `kernel` from the last [CI run of `main`](https://github.com/KazuyoshiAkiyama/spdx3tohtml/actions/workflows/ci.yml?query=branch%3Amain), and unpack it to `kernel/kernel.wasm`. The download needs a login to GitHub, and GitHub deletes an artifact after 90 days.
2. Run `npm run build:page` in place of `npm run build`, and `node scripts/tests.mjs` in place of `npm test`.

**Change a rule of the kernel.** `test/today/` contains the TypeScript rules that the kernel replaced, as they were before 0.14.0: the tables, the graph, the comparison of two documents, the removal of elements, the new CreationInfo of an edited document, and `rehash`. No page and no command contains them. A file there with the name of a file of `src/model/` contains the rules that the product no longer uses from it. The tests ask them and the kernel the same questions and compare the answers.

When you change a rule, change it on both sides. `test/support/kernel-documents.ts` lists the documents for which the two differ on purpose.

**Change Rust or spdx3-rs.** The module contains code of the Rust standard library and of other packages. When you change the version of Rust or of spdx3-rs, write their notices again:

```sh
npm run build
node scripts/generate-rust-notices.mjs
npm run build
npm run generate-third-party
node scripts/gen-examples.mjs
```

**Check.** In `kernel/`, `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings`, and `cargo test --locked` pass. `npm test` passes.

## Run the tests

`npm test` builds the kernel, the command, and the page, and then runs the light tests. The heavy tests are each test that alone takes 2 s or more, uses 1 GiB or more, or reads a sample that `scripts/fetch-samples.mjs` fetches. When a file or a group of tests takes 2 s or more together, the light tests keep one case for each behavior, and the heavy tests cover the rest. For example, `test/edit-property.test.ts` runs seeds 1 and 2, and `test/edit-property.heavy.test.ts` runs seeds 3 to 8. A heavy test lives in `test/<name>.heavy.test.ts`. The release workflow runs the heavy tests.

```sh
npm test
node scripts/fetch-samples.mjs
CORPUS=all npm run test:heavy
npm run test:all                    # light and heavy tests
```

`test/manifest.json` gives each test file its categories, and maps each file that git tracks to categories.

`npm run test:changed` runs the light tests that your changed files select, and prints each reason as `file → category → test`. It also lists the steps of the CI job `browser-smoke` that the files select, with the command that runs them, because no light or heavy test runs the browser smoke test. A file of the category `all`, such as `package.json`, selects every test. A deleted or renamed file also selects the tests of `docs`, and each selection includes `test/manifest.test.ts`. The command fails on a file that no rule maps. These options change it:

- `--list` prints the selection and runs nothing.
- `--heavy` adds the heavy tests.
- A commit as the last argument, such as `HEAD~3`, replaces the merge base with `main`.

`node scripts/ci-smoke.mjs --only <category>` runs only the steps of `browser-smoke` that share a category with the one you name.

The selection saves the most on a change to the documents, to a configuration, or to tests alone. A change under `src/app` or `src/model` selects about four fifths of the light tests, because most light tests read the built bundle or mount the page. CI runs all light tests on each pull request, so a selection that misses a test still fails there.

**Check.** `npm test` passes. It includes `test/manifest.test.ts`, whose rules fail when the manifest no longer matches the code, and whose messages name each file and the fix.

## Renew the expected answers

[test/expected/](test/expected) holds the answers of the program about the fixtures. Three documents have them as text, and most other answers are SHA-256 hashes. `test/expected.test.ts` compares them with the answers of the code. A changed answer is a fault, unless the change is the purpose of the commit.

1. Read the message of the test. It names the document, the question, and the file with the new answer. To see the former answer, run this command on the commit before, with the document and the question of the message, each in quotation marks.

```sh
node scripts/expected.mjs 'before>after' 'rows'
```

2. If the new answer is right, write the files again, and give the reason in the commit message.

```sh
node scripts/expected.mjs --write
```

The script keeps the edits of the files and writes only their results again. It chooses edits for a document that has none, so a new fixture gets its own. The AGL answers change only if the image is there. [Its fetch command and its limits](#measure-large-documents) are below.

**Check.** `npm test` passes. If you wrote the AGL answers, run `npm run test:heavy` too. `git diff test/expected` shows only the answers that you meant to change. A hash shows only that an answer changed: compare the texts of step 1.

## Compatibility

The [compatibility promise](docs/project/roadmap-v1.md#the-compatibility-promise-of-10) of the roadmap is the policy. It lists the items that are promised from 1.0 and what is not promised. This file repeats only the deprecation procedure.

**Deprecation.** A promised item is removed only in a major release. Before the removal, at least one minor release warns about it. The warning is one line on standard error, and the changelog entry of that release names the item.

**Check.** `test/cli-contract.test.ts` checks the options and the exit codes. `test/promise.test.ts` names the tests of each promised item, so a new option or exit code needs a row there. `test/corpus.test.ts`, `test/corpus.heavy.test.ts`, `test/edit-property.test.ts`, and `test/edit-property.heavy.test.ts` compare the meaning of exported documents.

## Add a theme

A theme is a color scheme and nothing else. It has no stylesheet of its own.

1. Add the colors to `src/html/themes.ts`.
2. Find the license of the color scheme, and add the credit to `THEME_CREDITS` in `src/notice/declared.ts`. Its `scheme` is the name of the theme.
3. Add a row to [docs/command/themes.md](docs/command/themes.md), and add the name to the list in `test/theme.test.ts`. Update the number of combinations in `test/cli-contract.heavy.test.ts`.
4. Run these commands. The last one draws the pictures of all themes. Commit only the new picture.

```sh
npm run build
npm run generate-third-party
node dist/cli.js --help > test/golden/help.txt
node scripts/gen-examples.mjs
node scripts/shoot-themes.mjs
```

**Check.** `npm test` passes. `test/theme.test.ts` checks the contrast and the distance between the colors, and `test/notices.test.ts` checks the credit.

The theme names are part of the [compatibility promise](docs/project/roadmap-v1.md#the-compatibility-promise-of-10). Do not remove or rename a theme.

## Add support for an SPDX profile

The page supports every profile of SPDX 3.0.1 that has classes. The classes of the Extension profile are shown, but they are not in the palette. A new profile therefore needs a newer schema, and the owner decides on a move to another SPDX version first.

1. Replace the SPDX schema in `schema/`, and then do these steps.
   - Change its file name in `scripts/validator-source.mjs` and `scripts/model-cardinality.mjs`.
   - Change the version in `MODEL_TAG` of `scripts/model-cardinality.mjs`.
   - Change the credit in `DATA_CREDITS` of `src/notice/declared.ts`.
   - Run `npm run generate-validator` and `node scripts/model-cardinality.mjs`. The second command fetches the SPDX model.
2. Add the profile to `PROFILES` in `src/model/classify.ts` and to `MAJOR_PROFILES` in `src/model/catalog.ts`. `npm run build` then fails at each table that needs an entry.
3. Give its nodes a color. A color family is a group of classes whose nodes have one color. Add the family to `FAMILIES` in `src/app/theme.ts`, and add its variable to `src/app/style.css` and to `src/html/themes.ts`.
4. Give each new relationship type a color in `EDGE_COLOR` of `src/model/presentation.ts` and a rule in `src/model/relationship-rules.ts`. Without a rule, the page allows the type between any two elements, and no test finds that.
5. Add one element of each class to `scripts/gen-yocto-like-sample.mjs`. Run the script, and then run `npm run generate-columns`, `npm run build`, `npm run generate-third-party`, and `node scripts/gen-examples.mjs`.
6. Run `npm test`. Some tests expect the exact version, the classes, or the number of schema issues, so they fail. Check each difference against the new schema before you update the expected value.

**Check.** `npm test` passes. `test/yocto-like-sample.test.ts` requires one element of each class in the Yocto-like sample, and `test/connect.test.ts` creates each class of the palette and validates the document. `test/view.test.ts` requires that no class that the Yocto-like sample draws has the color of the other family, and it checks the color of one class of each family that the Yocto-like sample draws and of the extension family. It also requires a color of its own for every relationship type of the schema, apart from other and otherRelationship. `test/rules.test.ts` requires that each relationship rule names a class of the schema, and that each class and property in the SPDX 2.3 name table is in the schema. `test/theme.test.ts` checks the colors.

## Add a corpus entry

[fixtures/corpus/manifest.json](fixtures/corpus/manifest.json) lists every document that the tests read, and [docs/project/sample-sources.md](docs/project/sample-sources.md) sums up the sources.

1. Find the license that the source states for the document, and quote the statement in `licenseBasis`. If the source states none, the license is `NOASSERTION`, and `licenseBasis` says where you looked.
2. Commit the file under `fixtures/corpus/` only if it is small and the license permits redistribution. `scripts/fetch-samples.mjs` fetches any other file. Its path in the manifest is `fixtures/external/<file>`, and git ignores that folder.
3. Add the file to its source in the manifest with its `url`, its `sha256`, and the expected result. Explain a schema or model issue before you record it as expected. A new source also needs an `id`, an `origin`, and the `revision`, if it has one. The `url` names a fixed revision. A document that you wrote for this project belongs to the source `spdx3tohtml` and needs no `url` and no `sha256`.
4. Update the row of the source in `docs/project/sample-sources.md`, or add one.
5. Run these commands.

```sh
npm run build
node scripts/fetch-samples.mjs
CORPUS=all node scripts/tests.mjs test/corpus.test.ts test/corpus.heavy.test.ts
```

**Check.** `test/corpus.test.ts` and `test/corpus.heavy.test.ts` pass. They fail for a file without an entry, an entry without a license, a committed file whose source states no license, a wrong SHA-256, and a result that differs from the expected one.

## Update the SPDX License List

1. Set the version and the commit of the release tag in `LICENSE_LIST` of `src/notice/declared.ts`.
2. Run these commands. The first one needs the network.

```sh
node scripts/generate-license-texts.mjs
npm run build
npm run generate-third-party
node scripts/gen-examples.mjs
```

3. Write the new version and the commit in `docs/command/cli.md` and `docs/project/sample-sources.md`.

**Check.** `npm test` passes. `test/license-texts.test.ts` compares the version of the file with `LICENSE_LIST`, and `test/size-limit.test.ts` checks that the page tail with every text fits in one string. [Size limits](docs/project/size-limits.md) derives each limit of that test and says how to measure its costs again.

## Measure large documents

[docs/project/measurements.tsv](docs/project/measurements.tsv) records the time and the memory that large documents need, with the machine and the versions. `scripts/measure.mjs` defines each metric at its top, including `validated`, the time until the validation section shows its result (`data-state="done"`). Close other programs first, because they change the times.

To measure a page that the command writes with a flag, add `--option <arg>`, for example `--option --lang --option ja`. The option can be repeated, and the `document` column records it. `scripts/compare-pages.mjs <a.html> <b.html>` exits 1 and prints the first difference when two pages differ outside the stylesheet, the kernel, and the text of the app script, the graph code and the validator. A page that has none of one of these texts differs from a page that has it. It compares each document as its JSON, so the data that the command compresses compares with the data that the page compresses.

1. Run these commands. The second one writes the document of 10,000 objects, the third one writes an older version of it for `--diff`, and the fourth one fetches the real documents.

```sh
npm run build
node scripts/gen-large-fixture.mjs /tmp/large-10000.json 10000
node scripts/gen-large-fixture.mjs /tmp/large-10000-old.json 10000 old
node scripts/fetch-samples.mjs scripts/measure-samples.json
node scripts/measure.mjs --runs 7 --record docs/project/measurements.tsv /tmp/large-10000.json fixtures/external/syft/*.jsonld fixtures/external/agl/*.json
node scripts/measure.mjs --runs 7 --record docs/project/measurements.tsv --diff /tmp/large-10000-old.json /tmp/large-10000.json
```

2. Commit the new rows. Do not delete an old row.

A change to the page must not make small documents slower. `scripts/compare-speed.mjs` checks this against a built checkout of main. It converts and opens 7 documents with each build in turn, 9 times by default, and fails a metric (`rows`, `usable`, `validated`, `heap`, `html`) when the median of the branch is more than 5 % and more than the larger interquartile range above the median of main. It prints the load average, because a loaded machine makes every run slower:

```sh
git worktree add --detach ../main-build main
(cd ../main-build && npm ci && npm run build)
npm run build
node scripts/compare-speed.mjs --base ../main-build
```

To open a page larger than any real sample, `scripts/gen-repeated-document.mjs` writes copies of a document with new ids to standard output, and the command reads them from standard input, so no large file is written. `--page` measures a page that exists, up to its first table rows:

```sh
node scripts/gen-repeated-document.mjs fixtures/external/agl/*.json 14 | node dist/cli.js -o /tmp/agl-14.html
node scripts/measure.mjs --runs 1 --page /tmp/agl-14.html
```

CI measures the generated document, and a diff of its two versions, in the job `measure`. To record its numbers, copy the rows from the artifact `measurements` of the run, which needs a login. The job also writes them as annotations, without the header row, and the public API serves these without a login. The first command gives the `id` of the job `measure`:

```sh
curl -s https://api.github.com/repos/KazuyoshiAkiyama/spdx3tohtml/actions/runs/<run>/jobs
curl -s https://api.github.com/repos/KazuyoshiAkiyama/spdx3tohtml/check-runs/<id>/annotations
```

The job `measure` fails when the median of a measurement passes its limit in [scripts/measure-limits.json](scripts/measure-limits.json). Make the code faster, or ask a maintainer to raise the limit.

The AGL server keeps an image for about a week. After that, the fetch fails. Use the file of an earlier fetch, or pin a newer image in `scripts/measure-samples.json` and measure both versions of the command on it.

**Check.** `test/measurements.test.ts` checks the form of the rows, and `test/large-fixture.test.ts` checks the generated document.

## License a new file

[REUSE.toml](REUSE.toml) gives the copyright holder and the license of each file, by path.

1. Install [reuse](https://github.com/fsfe/reuse-tool) in an environment outside the repository.

   ```sh
   python3 -m venv /tmp/reuse
   /tmp/reuse/bin/pip install reuse==6.3.0
   ```

2. For a file from another source, find the copyright notice and the license that the source states. Add the path to the table of that source, or add a table at the end of `REUSE.toml`. If the source names no copyright holder, write `NOASSERTION`. If it states no license, do not add the file, and ask the owner. `reuse lint` does not find a missing table for such a file in a folder that the first table lists, because that table declares it as ours.
3. For a license that is not in `LICENSES/`, run `/tmp/reuse/bin/reuse download <identifier>`. Delete a license text that no file uses. The licenses of dependencies stay in `THIRD-PARTY.md`, because the repository does not contain their files.
4. Run `/tmp/reuse/bin/reuse lint`. If it names a file of your own, add the path to the first table.

The tool does not check `LICENSE`, `LICENSES/`, `REUSE.toml`, an empty file, or a file named `*.spdx.json`. `LicenseRef-No-License-Stated` marks the two files whose source states no license: `src/cli/license-texts.json.br` and `TESTS.md`. Add another one only if the owner decides it.

**Check.** `reuse lint` reports that the project is compliant, and CI runs it. `node scripts/tests.mjs test/notices.test.ts` passes.

## Add or update a dependency

1. Install the package, and commit `package-lock.json`.
2. Run `node scripts/check-licenses.mjs`. If it names a license that is not accepted, choose another package or ask the owner. Only the owner extends `ACCEPTED_LICENSES` and `BUILD_ONLY_LICENSES` in `src/notice/declared.ts`.
3. Run `npm run build`, `npm run generate-third-party`, and `node scripts/gen-examples.mjs`. The notices name the version of each bundled package, and `THIRD-PARTY.md` gets a newly accepted license.

**Check.** `node scripts/check-licenses.mjs` and `npm test` pass.

## Let the workflow update the dependencies

The [dependency update workflow](.github/workflows/dependency-update.yml) runs each day. It scans the lock files with Trivy, updates the packages that `package.json` allows, and runs the light, heavy and browser tests. A second scan checks that the vulnerabilities are gone from the updated lock files.

If all tests and the scan pass, the workflow pushes one commit to `main`, and then waits for CI. If CI does not pass, it pushes a revert commit. When a later commit prevents the revert, the update stays on `main`. After a revert, the scheduled runs push nothing until a person starts the workflow with **dry-run** off.

The workflow pushes these updates without a question.

- A patch, and a minor update of a package that only builds or tests the project.
- A minor update of a shipped package, if it fixes a known vulnerability.

A version waits until it is 3 days old, except when it fixes a known vulnerability. Except for the version of a release, the workflow never changes `package.json` or a source file. If `main` moves during the tests, the workflow pushes nothing, and the next run starts from the new `main`.

No update waits for a model. Only when a vulnerability stays, because no allowed version fixes it or because its update was stopped, Claude Haiku reads the advisory and the uses in the code. It then drafts a judgment for the owner. It cannot change or stop an update, and it cannot write to the repository. If the model does not answer, only the draft is missing.

An update that fixes a vulnerability of the npm package also makes a release. The same commit sets the next patch version and writes the changelog entry. The entry takes over everything under **Unreleased**, so a change that waits on `main` goes out with the fix.

After CI passes on `main`, the job **release** tags the commit, starts the [release workflow](#release), and waits for it. `scripts/check-patch-release.mjs` stops the release if the commit changes anything else, or if the version is not the next patch version.

The workflow makes no release if a vulnerability is left in the npm package, if `npm audit` finds a severe one in any locked package, or if `package.json` does not have the version of the last tag. The summary of the run then names the fix that needs a release.

Every other update of a direct dependency gets a pull request from [Dependabot](.github/dependabot.yml), for example one that `package.json` does not allow. The pull request changes the range and the lock file, and CI runs on it. The owner merges or closes it. If CI says that a derived file is stale, write that file again on the branch: run `npm run build`, `npm run generate-third-party`, and `node scripts/gen-examples.mjs`.

No workflow opens an issue. When something waits for the owner, the run fails, and GitHub notifies the owner as it does for each failed run. The name of the last job says what waits, for example **Action needed: Vulnerabilities without an update**. The summary of the run has the same title, the details, and the open pull requests.

A failed job, an update that failed on `main`, or an update that is 7 days old and has no pull request also counts. A vulnerability without an update, or an update without a pull request, fails the scheduled run each day until it is settled. A failed release and an update that failed on `main` fail only the run in which they happen. The owner decides about each draft of a judgment.

1. To try the workflow, start **Dependency update** on GitHub. The option **dry-run** is on, and the run then pushes nothing. It still writes the summary.
2. To try a fix, start the workflow with **rehearse**. The run starts from an old `ajv` with a known vulnerability, updates it without the model, and pushes nothing. The job **rehearse-release** makes the commit of a release, and checks that the gate stops it after a change to a source file, to a workflow, and to a minor version.
3. To check the key of the model, start the workflow with **rehearse** and **unfixable**. No other `ajv` is then allowed, so the run asks the model, and ends as failed because a vulnerability stays. The artifact `verdict` holds the answer.
4. To stop the workflow, select **Disable workflow** in its menu on GitHub.

**Settings outside the repository.** The environment `triage` holds the secret `ANTHROPIC_API_KEY`, and only the owner sets it. Without the secret, the updates and the releases go on, and the summary has no drafts.

**Check.** `test/dependency-update.test.ts` covers the rules, the push, and the revert. `test/check-patch-release.test.ts` covers the gate, the tag, and the choice to publish.

## Release

The [release workflow](.github/workflows/release.yml) publishes to npm. A pushed tag `v<x.y.z>` on `main` starts it. The workflow runs the checks and the heavy tests, packs the command, publishes to npm with provenance, and creates the GitHub release. The tag is the approval. Nobody is asked again before the publish. Nobody publishes by hand, and no npm token exists.

1. Run `node scripts/draft-changelog.mjs`. It prints the commits since the last tag, sorted by type. Use the draft to write the entry of `CHANGELOG.md`, and name it `<x.y.z> - <yyyy-mm-dd>`. Write for a user of the command, and name each break and each deprecation.
2. Run `npm version <x.y.z> --no-git-tag-version`, and set `TOOL_VERSION` in `src/model/version.ts` to the same version.
3. Run `npm run build`, `npm run generate-third-party`, `node scripts/gen-examples.mjs`, and `npm test`. Commit the result. Then run `node scripts/fetch-samples.mjs` and `CORPUS=all npm run test:heavy`.
4. Run `node scripts/check-release.mjs v<x.y.z>` and `npm publish --dry-run`. The second command lists the contents of the package. Then run `node scripts/ci-smoke.mjs`. It runs each step of the CI job `browser-smoke` on your machine, and ends with `CI SMOKE OK`. It removes the folder of its pages when every step passes, and keeps it after a failure.
5. Push `main`, and wait for CI. Then tag the commit `v<x.y.z>`, and push the tag.
6. Open the run of the workflow **Release** on GitHub. Its summary shows the release notes and the package contents.
7. To stop the release, cancel the run before the job **publish** starts. A publish to npm cannot be undone.

Any other tag that starts with `v` is a dry run, and so is a run that is started by hand. A [fix of a vulnerability](#let-the-workflow-update-the-dependencies) is released by the dependency update workflow.

**Settings outside the repository.** The workflow needs these settings, and only the owner changes them.

- On GitHub, only a tag that matches `v*` can use the environment `npm`. It has no required reviewer. A tag rule lets only an administrator move or delete a tag that matches `v*`.
- On npm, the trusted publisher of the package names this repository, the workflow `release.yml`, and the environment `npm`, and it allows `npm publish`. A new trusted publisher expires if it does not publish within 2 days.

**Check.** `node scripts/check-release.mjs v<x.y.z>` prints the release notes. It fails when the tag, `package.json`, `package-lock.json`, `TOOL_VERSION`, and the first entry of `CHANGELOG.md` do not have one version. `test/release.test.ts` covers the release scripts.

## Glossary

The project uses these words with one meaning each, in the page, the code, and the documents.

| Term | Meaning |
| --- | --- |
| Built-in column | A column that [docs/command/config-reference.yaml](docs/command/config-reference.yaml) lists. Its code gives it a label, a kind of cell, and a default width. |
| Card | The packages that one maker (a recipe or a build) produced, with the maker and its sources. The package tree draws it as one box. |
| Chip | A small rounded label. It names an element, a license relationship, a vulnerability finding, or the scope, or it counts the findings that do not fit. A click selects the element or the relationship, shows the findings, or clears the scope. A chip whose target is not in the document has no click. |
| Claim | The status that one OpenVEX statement or one assessment in the document gives for one vulnerability in one product. The last claim is the one that counts. |
| Column strip | The thin button in the place of a hidden column. A click on it shows the column again. |
| Depth | The number of steps from the SpdxDocument to a node of the graph. Without an SpdxDocument, the steps start at the nodes that no edge points to. |
| Depth limit | The greatest depth that the simplified graph draws. Expand shows nodes below it. |
| Derived column | A built-in column whose value the page computes, such as the number of files. No SPDX property stores it. |
| Element, object | An object is a JSON object with an SPDX type, usually a member of `@graph`. An element is an object of the SPDX class Element or of a class below it, so a CreationInfo is an object and not an element. |
| Finding | One pair of a vulnerability and a product with every claim about it, or a vulnerability without a product. It is one row of the Vulnerabilities tab. |
| Heavy test | A test that alone takes 2 s or more, uses 1 GiB or more, or reads a fetched sample. It runs before a release. Every other test is a light test. |
| Image | The bytes in which spdx3-rs stores a document that was read. The kernel opens them without JSON. |
| Level | How much a missing value of a column matters in an SBOM: required, recommended, or optional. The color of the heading shows it. |
| Model issue | A property with fewer or more values than the SPDX 3.0.1 model allows, which the JSON Schema does not report. |
| New identity | The new CreationInfo, and the new identifiers of the SpdxDocument and its SBOMs, that an export gives to an edited document. |
| Package tree | The view that shows the cards and the cards that they depend on. |
| Property column | A column that a configuration adds for an SPDX property without a built-in column. |
| Schema issue | A place where the document does not match the SPDX 3.0.1 JSON Schema. |
| Scope | The package, file, or license that the graph is limited to. A package can also be the scope of the tables. |
| Screen | The state that Back and Forward of the browser restore: the view, the tab, the selected element, the filters, the scope, and the breadcrumb. |
| Unmatched product | A product of an OpenVEX file whose package URL no package of the document has. |
| Yocto-like sample | `fixtures/yocto-like-sample.spdx.json`, a document that `scripts/gen-yocto-like-sample.mjs` writes with at least one element of each supported class. |

**Check.** `test/docs.test.ts` fails when a document or a message of the page uses a word that the project replaced. Its list `REPLACED_WORDS` gives the word to write instead. To replace another word, add it to that list.

## Not doing

The [roadmap](docs/project/roadmap-v1.md#not-doing) is the source of this list.

| Item | Reason |
| --- | --- |
| Conversion from SPDX 2.3 | bomsmith does that job. |
| CSAF | It waits until demand is visible. |
| The Functional Safety profile | It waits until SPDX 3.1 is final. |
| Backward compatibility of the internals of the generated HTML | The HTML is a deliverable and not an edit target. |
