# Sources and licenses of the bundled data

The MIT License of spdx3tohtml does not cover this data. Each item keeps the terms of its source.

| Item | Files | Source | Terms |
| --- | --- | --- | --- |
| SPDX 3.0.1 JSON Schema, unmodified | `schema/spdx-json-schema-3.0.1.json` | <https://spdx.org/schema/3.0.1/spdx-json-schema.json> | Community Specification License 1.0. Earlier parts of the SPDX specification: CC-BY-3.0. |
| OpenVEX 0.2.0 JSON Schema, unmodified | `schema/openvex_json_schema_0.2.0.json` | <https://github.com/openvex/spec/blob/93139bd2c65390b504e47f82f11c50451289f93a/openvex_json_schema.json> | CC0-1.0 |
| Cardinality rules of the SPDX 3.0.1 model, extracted | `src/model/model-cardinality.generated.ts` | <https://github.com/spdx/spdx-3-model/tree/a745f63e8643d5ae0f0851fcfa6836085308f80b/model> | Community Specification License 1.0 |
| SPDX 2.3 field names, selected, and the levels, the order, and the heading colors of the default table columns, with changes | `src/model/spdx2-fields.ts`, `config/default.yaml`, `docs/command/config-reference.yaml`, `src/config/default-config.generated.ts`, and the colors in `src/app/style.css` | <https://github.com/TakashiNinjouji/spdx3-spreadsheet/blob/1cbb043e2b2331cf8688c0be3a53a36ef7bb9793/docs/columns.md> | Copyright 2026 Takashi Ninjouji, CC-BY-4.0 |
| Texts of the SPDX License List 3.29.0, unmodified | `src/cli/license-texts.json.br` | <https://github.com/spdx/license-list-data/tree/31ba1a50e5397e00a304dbadc76531740e89ee48/json/details> | The SPDX project states no license for the list. Each text is the text of the license that it names, and the rights stay with its author. |

## Corpus of test documents

The tests run the command and the page on a corpus of SPDX documents. [fixtures/corpus/manifest.json](../../fixtures/corpus/manifest.json) gives the origin, the license, and the basis for the license of every document, with its URL and its SHA-256. `spdx-spec/package_sbom.json` and `zephyr/app.jsonld` differ from the file at their URL in one mail address each, replaced by one at example.com. No document of the corpus is in the published package.

| Source | Documents | Revision | License | Where the file is |
| --- | --- | --- | --- | --- |
| [spdx-examples](https://github.com/spdx/spdx-examples), the official examples | 26 | commit `08a3552c7a53` | CC0-1.0 | In this repository |
| [spdx-spec](https://github.com/spdx/spdx-spec) | 1 | tag `3.0.1`, commit `61a649da8ca2` | Community-Spec-1.0 | In this repository |
| [spdx-3-model](https://github.com/spdx/spdx-3-model), not valid SPDX 3.0.1 | 2 | tag `3.0.1`, commit `a745f63e8643` | Community-Spec-1.0 | In this repository |
| Zephyr, West SPDX generator | 4 | [spdx3_viz](https://github.com/kartben/spdx3_viz) commit `a651dc51b204` | CC0-1.0 | 2 in this repository, 2 fetched |
| Syft, Ubuntu 24.04 image | 1 | spdx3_viz commit `a651dc51b204` | CC0-1.0 | Fetched |
| Microsoft sbom-tool, Windows 11 media | 1 | spdx3_viz commit `a651dc51b204` | CC0-1.0 | Fetched |
| Pitloom, [sentimentdemo](https://github.com/bact/sentimentdemo) | 1 | commit `4a06af6e5359` | CC0-1.0 | Fetched |
| [Microsoft sbom-tool](https://github.com/microsoft/sbom-tool), its own sample | 1 | commit `b4b88061abbb` | CC0-1.0 | Fetched |
| [Yocto Project](https://downloads.yoctoproject.org/releases/yocto/), core-image-minimal | 2 | releases 5.2 and 6.1.1 | None stated | Fetched |
| Trivy, cdxgen, spdx-maven-plugin, and Linux kernel documents | 4 | spdx3_viz commit `a651dc51b204` | None stated | Fetched |
| Xen 4.23-unstable, KernelSbom with [parsers for Xen](https://github.com/harunobukurokawa/sbom-generate-workspace), not by the Xen Project | 1 | commit `eb88427583ae` | None stated | Fetched |
| [Kubernetes](https://dl.k8s.io/release/v1.38.0/kubernetes-release.spdx3.json), its tool bom | 1 | release `v1.38.0` | None stated. The SPDX 2.3 document of the release states CC0-1.0 | Fetched |
| [Bazel Supply Chain Tools](https://github.com/bazel-contrib/supply-chain), an example application | 1 | commit `5fbeda7e2768` | CC0-1.0 | Fetched |
| FOSSology and Trivy, [license scans of the Linux Foundation](https://github.com/lfscanning/spdx-aswf), MaterialX | 1 | commit `f00623da4af7` | CC0-1.0 | Fetched |
| Synthetic, written for this project | 30 | | MIT | In this repository |

Only a small document whose license permits redistribution is committed.

`node scripts/fetch-samples.mjs` fetches the other documents into `fixtures/external/`, which git ignores, and checks each one against its SHA-256. Only the heavy tests, `npm run test:heavy`, read them. Without them, it skips the tests that need them. With the environment variable `CORPUS=all`, a missing document is a failure.

The demo has a page for twelve of the fetched documents. The browser of the reader loads each one from the address in the manifest, through [examples/originals.js](../../examples/originals.js), and the site holds no copy. Each address has a commit in it, so the document stays the same, except the one of Kubernetes, which has a release. If a publisher removes a document, the page shows the error of the server.

The sample pages of [the adapter](../integration/adapter.md) show the SBOM of the image `agl-ivi-demo-flutter` for `qemux86-64`, from release 22.0.1 (Vibrant Vimba) of Automotive Grade Linux. The project publishes it at [this address](https://download.automotivelinux.org/AGL/release/vimba/22.0.1/qemux86-64/deploy/images/qemux86-64/agl-ivi-demo-flutter-qemux86-64.spdx.json). Neither the document nor the download server states a license for it, and the rights stay with their owners. The owner of spdx3tohtml decided on 2026-12-30 to publish a copy as a demo sample all the same. The decision is for this sample alone.

The workflow [Pages](../../.github/workflows/pages.yml) fetches the document each time it publishes, and compresses the copy without another change. Automotive Grade Linux moves an old release to <https://archive.automotivelinux.org/>. The workflow then stops with an error until somebody sets the new address.

The Android sample shows the SBOM that Google publishes on [Android CI](https://ci.android.com/) with each build of the Android Open Source Project. It is the file `sbom/sbom.spdx.json` of the target `aosp_cf_x86_64_only_phone-userdebug` on the branch `aosp-android-latest-release`. The document is SPDX 2.3 and states the data license CC0-1.0. The license texts that it quotes keep the rights of their authors.

[scripts/gen-android-sample.mjs](../../scripts/gen-android-sample.mjs) fetches the document of the latest build each time the workflow Pages publishes. [bomsmith](https://github.com/KazuyoshiAkiyama/bomsmith) converts it to SPDX 3.0.1. The title of the page gives the build number and the day. The script stops when the document has another data license, or when the conversion loses data that its loss list does not hold. The document is never committed.

Two documents are for measurements, and [scripts/measure-samples.json](../../scripts/measure-samples.json) lists them. One is the Syft document of the table. The other is the SBOM of the AGL image `agl-ivi-demo-flutter`, snapshot `2026-12-13-b3952`, with 107,566 objects and no stated license. It is fetched and never committed.

A revision changes only by a decision, because it changes what the tests check. To change one, edit the URL, the SHA-256, and the expected result in the manifest.
