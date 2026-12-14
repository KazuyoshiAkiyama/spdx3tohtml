# Changelog

Each release has an entry here. The releases up to 0.6.0 have none. [CONTRIBUTING.md](CONTRIBUTING.md#release) says how an entry is written.

## 0.7.0 - 2026-12-14

The page shows which vulnerabilities affect each package, from the SBOM itself and from OpenVEX files.

### Breaking changes

- A configuration file that sets `publishedTime`, `modifiedTime`, or `withdrawnTime` under `tables.other.columns` stops the command with exit code 2. Vulnerabilities have a table of their own. Write the property under `tables.vulnerabilities.columns`. The error message names the place.
- The page shows the elements of the Security profile, and you can no longer create, edit, or delete one. If you delete a package, the page still takes it out of the assessments that name it, and it removes an assessment that names no other product.

### Added

- `--vex <file>` reads OpenVEX 0.2.x statements and matches them to the packages of the document by package URL. Repeat the option to read several files. [docs/cli.md](docs/cli.md#add-openvex-statements) has the rules.
- The page has a **Vulnerabilities** tab. It lists each vulnerability with the product, the status, and the source of each statement, and it marks statements that disagree.
- The Packages table has a VEX column with the number of vulnerabilities in each status.
- [CONTRIBUTING.md](CONTRIBUTING.md) holds the rules and the procedures for a contribution, and this file records the changes of each release.

### Changed

- Elements of the Security profile moved out of the **Other** tab. The vulnerabilities are in the **Vulnerabilities** tab.
- `THIRD-PARTY.md` lists the licenses that the dependencies of the build may have.

### Checks

- The tests run on Node.js 22 and 24.
- The tests read the official SPDX 3.0.1 examples, real SBOMs of several tools, and broken inputs. They also apply random edits and compare the saved documents.
- CI runs the page in Chromium. It also fails on a page script or stylesheet that exceeds its size limit, and on a dependency with a license that is not accepted.
