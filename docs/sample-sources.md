# Where the real sample came from

The real SPDX 3 samples are in the Yocto build output that AGL (Automotive Grade Linux) publishes. Fixtures should use this real data as well as the official sample. A large real document is a good test that every Element and Relationship survives a round trip.

Yocto output is large. When a file is too heavy for the tests, a fixture may keep a subset of the Elements, because the execution environment has a memory limit. The reduced fixture must keep the structure of the real data, including the real `@context` and the real shape of Relationship.

The file that was fetched is the qemux86-64 build in AGL master snapshot `2026-12-08-b3947`. The image-wide `agl-ivi-demo-flutter-qemux86-64.spdx.json` is 82,453,412 bytes.

The fixture stores the package document from the same snapshot, unmodified, as `fixtures/agl-base-files.spdx.json`. That document is a complete SPDX 3.0.1 JSON-LD file of 22 objects. Its `@context` is `https://spdx.org/rdf/3.0.1/spdx-context.jsonld`.

Relationship `from` is a string, and `to` is an array of strings. `relationshipType` includes `contains` and `hasDeclaredLicense`. `LifecycleScopedRelationship` has `scope` set to `build`. Extensions remain under `extension` and under keys that start with `https://rdf.openembedded.org/spdx/3.0/`.

The file was fetched from this URL.

```text
https://download.automotivelinux.org/AGL/snapshots/master/2026-12-08-b3947/qemux86-64/deploy/spdx/3.0.1/qemux86_64/packages/package-base-files.spdx.json
```
