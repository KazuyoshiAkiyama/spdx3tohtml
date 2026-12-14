# Changelog

Each release has an entry here, and the entry is the text of its GitHub release. The releases up to 0.6.0 have none. [CONTRIBUTING.md](CONTRIBUTING.md#release) says how an entry is written.

## Unreleased

### Breaking changes

- A configuration file that sets a property of a vulnerability under `tables.other.columns`, such as `publishedTime`, stops the command with exit code 2. Vulnerabilities have a table of their own. Write the property under `tables.vulnerabilities.columns`.
- The page shows the elements of the Security profile, and you can no longer create, edit, or delete one. If you delete a package, the page still takes it out of the assessments that name it, and it removes an assessment that names no other product.

### Added

- `--vex <file>` reads OpenVEX 0.2.x statements and matches them to the packages of the document by package URL. Repeat the option to read several files.
- The page has a **Vulnerabilities** tab. It lists each vulnerability with the product, the status, and the source of each statement, and it marks statements that disagree.
- The Packages table has a VEX column with the number of vulnerabilities in each status.

### Changed

- Elements of the Security profile moved out of the **Other** tab. The vulnerabilities are in the **Vulnerabilities** tab.
