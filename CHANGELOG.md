# Changelog

Each release has an entry here. The releases up to 0.6.0 have none. [CONTRIBUTING.md](CONTRIBUTING.md#release) says how an entry is written.

## 0.18.0 - 2027-01-03

The package tree follows each type of dependency, also between files and for the build. The graph of a package and the impact of a vulnerability follow the same dependencies. The command has two breaking changes: another exit code for wrong arguments, and a ring in a document is an error.

### Added

- The package tree shows a dependency on an id that is not in the document, as a card with a dotted border and the note "not in this document". It counts as a dependency, and the saved document does not have it. In Edit mode, **Create a package with this id** makes it a package of the document.
- The validation has a third list, **Hints**, for relationships that the schema and the model allow but that probably do not say what is meant: a VEX class with the relationship type of another status, a license that `hasDeclaredLicense` or `hasConcludedLicense` a package, a relationship from an element to itself, and `NoneElement` beside other elements. A document with hints is still valid.
- **Create relationship** has a field for the scope, such as build or test, and says if the chosen ends are unusual for the relationship type.
- The package tree shows an AI model with what it depends on: the datasets of `trainedOn`, and for a dataset those of `hasInput`, which it was made from. An application depends on the AI model or the dataset that it loads with `hasDataFile`; a log or another data file is no dependency. A dataset of `testedOn` is no dependency.

### Changed

- **Break:** the command ends with exit code 2, and no longer with 1, for wrong arguments. Examples are an unknown option, an option with a missing or wrong value, and an output path that is the input file. An error in the input document already gave exit code 2. A script that checks for 1 must check for 2.
- **Break:** the command refuses a document in which relationships, or elements without a name, refer to each other in a ring, with exit code 2 and the ids of the ring. SPDX allows such a ring, but a comparison cannot always tell its elements apart. A ring through the root is accepted if the document has only one and that is a collection, such as an SBOM without a name that lists an annotation about itself. None of the real SBOMs that we tested has one. This applies to the input, to the older document of `--diff`, and to `convert` of the library. A page whose adapter loads the document accepts it.
- The documents are in folders now: `docs/command`, `docs/integration`, `docs/page`, and `docs/project`. [docs/README.md](docs/README.md) lists them. A new one explains with diagrams [what a card of the package tree bundles](docs/page/package-tree/cards.md), also in Japanese. The links in older READMEs still work: each old path has a file that names the new path.
- The package tree follows the dependencies between files. If a file statically or dynamically links another file, or depends on it in another way, the package of the first file depends on the package of the second. A file belongs to the package that generates it, or else to the packages that contain it, and a package depends on the packages that generate its files. The SBOM of Android, which has such relationships only, is a tree now. The impact of a vulnerability goes only to the packages whose files need the affected one.
- The package tree shows two packages with a `hasVariant` relationship as one card. In the SBOM of Android, one is a package of the Android source, and the other is the upstream package with the same name. The card has the name, the version, and the details of the package in the `from` of `hasVariant`. In that SBOM it is the upstream package, so the card no longer shows the version of the Android build.
- The package tree shows what recipes and Builds depend on, as in the SBOMs of Yocto. Such a dependency has the note **only for the build** and comes after the others. So does one between packages with the scope `build`, `development`, `test`, or `design`, with a note for its scope. Linked code never has such a note, because it is in the product. A package that `usesTool` names is a dependency for the build, and one of `hasRequirement` is none. A package that an image contains is also directly below the image if only such dependencies lead to it. A tool that is not in the product, such as `bison-native`, has a card with its recipe, its Build, and its sources. The impact of a vulnerability goes through these dependencies too, so a card can show an impact that comes from a tool that built it.
- **The impact of a vulnerability in the product and that of the build are apart.** A card says `from dependencies` if the vulnerability reaches it through the product, and `from the build or tests` if each way leads through a dependency that is not in the product, such as the tool `bison-native`. The range of a vulnerability and the details of a card tell them apart in the same way.
- If you delete an element that a relationship lists as a target, and the relationship has `completeness: complete`, the page sets that to `incomplete`. Undo brings back both.
- **The graph of a package follows the same dependencies as the package tree**: each type of dependency, also through files, recipes, and builds. The graph of an image shows the packages that it contains and what they need. Before, it followed only `dependsOn`, so an image of Yocto or Android showed only its files.
- The column **Depends on** lists what the relationships of the package itself name, by each type of dependency, also an id that is not in the document. Before, it listed only `dependsOn`.
- A file belongs to the package that generates it and then to the packages that contain it, in the tables as in the package tree. The column **Package** of the Files table lists them in this order, and the files of a package include those that it generates: in the column **Files**, in the details of a card, and when the package is the scope. Before, the tables followed only `contains`.
- A vulnerability of a file or a snippet shows on the card of the packages that generate the file, or else of those that contain it, with the name of the file in the details. Before, it was on no card.
- The column **Dependencies** of the Packages table counts what the package tree shows: the other cards that the package depends on, with every type of dependency, and also through its files, its recipe, and its build. It counted only `dependsOn` relationships of the package itself before. Several packages from one recipe or build are one card, so a number can also be smaller than before.
- The package tree shows a product and the source that it was generated from as one card, also if both are root elements of the document. The card has the contents and the dependencies of both. A vulnerability of a package that only the source needs, such as a tool for the tests, therefore shows on the card as an impact from the build or tests.

### Fixed

- The comparison with an older document no longer fills the memory if many relationships or unnamed elements lead to each other. Before, it could run for minutes and then stop. In a page whose adapter loads the document, unnamed elements that refer to each other in a ring can now match a ring of another length.
- The details of a card in the package tree list a package with the purpose `source` under **Sources: source code**, also if a `generates` relationship joins it to the product. It was under **Build** before.
- When you connect a vulnerability to a package in the graph, the page no longer offers `affects`, `doesNotAffect`, `fixedIn`, `underInvestigationFor`, and `hasAssessmentFor`. SPDX allows them only in the classes of assessments, and a plain relationship with them gave the package no status. **Add judgment** in the details of the package writes the right class.
- In the graph you can connect a package to any element with `usesTool`, such as to a file that is the compiler. The page offered this type only for a `Tool` element before, which SPDX does not demand.
- The dialog before the deletion of the `SpdxDocument` says how many entries of its import map go with it. These entries say where the elements outside of the document are. The page deleted them without a word before.
- One version of the command writes the same bytes for a page on Linux, Windows, and macOS. Before, the pages of the three differed in the bytes that name the operating system in the compressed parts.
- A page opens when the `security_percentile` of an EPSS assessment is an object. With some property names in that object, such as `toString`, the page did not open before.
- The validation reports a property that SPDX does not define when its name is `toString`, `constructor`, or another method that every JavaScript object has. It missed these names before.
- The search of the table **Relationships** no longer reads a relationship again for each of its rows. With one relationship to 6,000 elements and a comment of 1 MB, it took about 2 s.

## 0.17.0 - 2026-12-31

You can edit the judgments about vulnerabilities on the page, and see the files of a package in the package tree. You can cancel the drawing of a large graph. A page can load its document from your server and save it there.

### Added

- **An adapter for your server.** `--adapter <file>` embeds a JavaScript file whose `load` and `save` functions get the document and store it. The page then shows **Save**, which Ctrl+S presses, and the mark **Not saved**. `--adapter-connect <source>` names each server that the page can reach. The page contains every text of the SPDX License List, for the documents that it will load, so it is 1.3 MB larger. The interface is part of the compatibility promise. [docs/adapter.md](docs/integration/adapter.md) describes it and says how to keep your server safe. A page without the option still reaches no server.
- **Edit a judgment.** In the details of a card of the package tree, or in the details of a vulnerability, change the status that a package has for a vulnerability. The fields follow the status: a justification or an impact statement if the package is not affected, and an action statement if it is affected. The colors, the range, and the impact from dependencies change at once, and **Undo** takes the judgment back. If the document has several judgments of the two with one status, the edit changes all of them. If their statuses differ, it changes the last one, which the page shows.
- **Files in the package tree.** In the details of a card, press the number of files below a package to see their names. Numbers in the names count as numbers, so `lib2` comes before `lib10`. The list has a search field if there are more than 5, and **Go to row** leads to the row of a file. A source package has such a list too, if the document names its files.
- **Cancel the drawing of a graph.** The page answers while it draws a large graph. The nodes appear little by little, except on a computer that paints slowly, such as one without a GPU. **Cancel** goes back to the graph before, or open the table or the package tree at any time.
- **Make a judgment.** A vulnerability and a package that have no judgment can get one, also from a vulnerability that comes from a dependency.
- **Edit a vulnerability.** The details panel edits the properties of a `security_Vulnerability`. You can add an external identifier, such as a CVE identifier, at any time.

### Changed

- The details of a card show the sources in three lists: source code, patches, and other.
- A large graph is drawn sooner.
- **Export JSON-LD** writes each judgment that you edit or make, as an element of the SPDX 3 Security profile. Its creation information then says that it was edited with spdx3tohtml. Statements of `--vex` files that you do not edit are still not written.
- If you give the same `--vex` file again with the saved document, your judgment wins over the older statement. A statement that is newer than your judgment wins. With several files, the last statement about the two is the one that is compared. The row shows a conflict mark if the two differ.

### Fixed

- The home page of a package is a link in the table and in the details panel, as the download location is.
- A download location that starts with `git+https` or `git+http` is a link. It leads to the page of the commit if the location has the hash of one, and otherwise to the repository. The page knows the addresses of commits on GitHub, GitLab, Bitbucket, Codeberg, SourceHut, and some other hosts. A location on the Gerrit server of Automotive Grade Linux leads to `git.automotivelinux.org`, which shows the same commit. On any other host it adds `/commit/` and the hash, so the link can fail there.
- A search finds a word that ends in `Σ`, also where a longer word goes on after it.
- If you choose a vulnerability in the package tree, the first affected card comes to the top of the tree, not to its bottom.
- After an edit, the package tree keeps the branches that you opened, and the card stays in the place where you chose it.

### Known limits

- An edit of a judgment that covers several packages makes a new judgment for the package that you edit. The new one takes over the comment, the supplier, and the assessed element of the old one, but no other property, such as the time of publication. The old one keeps all of them for the other packages.
- The page compares the date of a `--vex` statement with the time of your edit. A statement that has a later date than the edit wins when you open the saved document with that file.
- The page sets no limit on the length of a document that an adapter loads. A document that needs more memory than the browser has stops the page.
- Judgments and adapters were tried in Chromium, Firefox, and WebKit on a desktop computer, and not on a phone or in Safari itself.

## 0.16.0 - 2026-12-30

The package tree shows which packages the vulnerabilities of the document affect, and where the impact comes from.

### Added

- **Colors for vulnerabilities in the package tree.** A card has the color of its most severe vulnerability, with the status and the number of vulnerabilities in words. A package that is not affected has one of three colors for the justification: what is vulnerable is not there, it cannot be exploited, or it is mitigated. Without a justification, it has a color of its own. A legend explains the colors. The statements come from the document and from the files of `--vex`.
- **Impact from dependencies.** If `appA` depends on `libB` and `libB` is affected, the card of `appA` says `from dependencies` and names `libB`. The details of the card list each vulnerability that comes from a dependency, with the shortest way to it, such as `appA → libB`, and **Go to card** leads there. A card that is itself not affected or fixed shows this too.
- **The range of one vulnerability.** Choose a vulnerability in the field above the tree, or press **Show range** beside it in the details of a card. Each card that needs or contains an affected package then says `in the range`, and from which card.
- The package tree says how many vulnerabilities belong to no card, with a link to the Vulnerabilities tab.

### Changed

- The details of a card list a vulnerability without a status above one that is fixed.
- The larger demo has several root packages.

### Known limits

- The field above the tree lists every vulnerability. With 100,000 of them, the tree takes about 3 s to open, and an edit takes about 3 s in place of 0.5 s. The document with the most that was tried, the SBOM of an AGL image, has 313.
- When all rows of a chain of 10,000 dependencies are open, a choice in the field takes about 3 s.
- The choice of a vulnerability is not in the address of the page. A reload or a shared link shows the tree without it.
- Safari itself, and a real phone, were not tried. The package tree was checked in Chrome, in Firefox 162, and in WebKit 27.2, the engine of Safari, all on Linux.

## 0.15.0 - 2026-12-29

The page has a third view, the package tree. It shows which packages belong together and what they depend on.

### Added

- **Package tree**, a third view beside the table and the graph. It shows the packages that one recipe or build produced as one card, and the cards that each card depends on below it. A click on a card shows the facts that the document has about its package, such as the description, the supplier, the licenses, and the package URL. It lists the cards that it depends on and those that need it, with the types and the scopes of the relationships, and each of them leads to its card. The vulnerabilities of its packages and of its recipe follow, with their VEX status. It also lists what is installed with the number of files, its build with the type, its sources with the place they come from, and its distribution files, and each of them leads to its row in the table. The search field of the header searches the cards. **Show in package tree** in the row menu, the details panel, and the popup of the graph leads to the card of a package. The tree itself edits nothing. In Edit mode, the details panel edits the element of the chosen card. A page of `--view table` or `--view graph` does not have the view.

### Fixed

- A quick **Back** of the browser after a filter with more than 1,000 values goes back one step. It went back two.
- To open the menu of a column heading on a touch screen, touch and hold the heading for half a second. The menu needed a right click before, and iOS Safari sends none.
- Two fingers that zoom the page open no menu. The menu of a row could open when the second finger touched another row.
- When a long press opens the menu of a row under the finger, lifting the finger chooses nothing. Near an edge of the screen it could choose the item under the finger.
- A second right click on a heading keeps the menu of the page. Near the right edge, the menu of the browser could open over it.
- The focus stays on the row of a table when the window or the panel changes its size.
- Only the main mouse button starts a relationship on the button that connects two nodes. The right and the middle one did too.
- In Safari, the first press on the button that connects two nodes starts a relationship after an element was dragged from the palette. The press did nothing.
- A screen reader says the name of each field of the dialogs that create relationships. Three fields had none.
- In Firefox and Safari, a copy of a hidden column alone leaves the clipboard as it is. It could empty the clipboard.
- When you delete a row at the end of a long table, the table stays at its end. It stopped a little above, with the last row out of view.

### Known limits

- While a filter with many thousand values is set, a step takes longer than in 0.14.0, because the page stores the whole filter with each step. With 78,000 values, a click on a row takes 0.17 s in place of 0.04 s.
- If thousands of root packages share their contents, the package tree shows below each package only what it contains itself, and not all that is inside at any depth. Listing everything everywhere would stop the page. A chain of 1,000 root packages is still listed in full. None of the 62 real documents that were tried has such roots.
- A document in which thousands of packages each contain the same thousands of nested files can be too large for the memory of the page. With 10,000 packages over 15,000 nested files, the page does not open. With 5,000 packages it does.
- Safari itself, and a real phone, were not tried. The page was checked in Chromium, in Firefox 162, and in WebKit 27.2, the engine of Safari, all on Linux.

## 0.14.0 - 2026-12-28

The page and the command run on a kernel in WebAssembly, written in Rust. The page of the AGL image SBOM, 83 MB, shows its rows in a third of the time, and the command converts it in half the time and memory. A document of up to the 4 GB of memory of WebAssembly opens with every feature. The page, the command, and the documents use one plain word for each thing, in English and in Japanese. The menu of a column heading sorts, copies, and clears a column.

### Breaking changes

- The page needs WebAssembly. Every browser that 0.13.0 supported has it, unless a policy turns it off. The page then says so. If a server sends a `Content-Security-Policy` header with the page, that header must allow `'wasm-unsafe-eval'` in `script-src`. The page no longer needs `worker-src blob:`.
- The command and `convert` need WebAssembly in Node.js. They do not run with `--jitless`. Under a limit of the address space (`ulimit -v`), allow about 12 GB for each conversion that runs at once. Where the kernel cannot start, the command says why and exits with code 3.
- The command refuses these inputs with exit code 2. 0.13.0 converted them.
  - An object in `@graph` that has a property twice. 0.13.0 kept the last value without a warning.
  - More than 64 levels of objects and arrays inside each other. The limit was 2,000.
  - More than 4 MiB in one property, 32 KiB in an id, 64 characters in a number, or 1,024 bytes in a property name.
  - More than 256 properties or 100 types in an object, 4,096 different property names in a document, or 512 MB in one object of `@graph`.
  - Two byte order marks at the start.
- A page stores its document in an internal form, which can change with each version. The parts format of 0.12.0 and 0.13.0 is gone, and so is its description. A program that read the parts of a page can read the file of **Export JSON-LD**.
- A document that needs more than the 4 GB of memory of WebAssembly does not open. 0.13.0 opened such a page in Chromium with tables only. Divide the document into smaller ones.
- The names in the markup of the page follow the words on the screen. No old name is kept, so a script or a stylesheet that finds a part of the page by one of these names needs the new name. The markup of the page is not promised, and its names can change between versions, as [the roadmap](docs/project/roadmap-v1.md#the-compatibility-promise-of-10) says.

  | Kind | 0.13.0 | Now |
  | --- | --- | --- |
  | `data-role` | `view-human` | `graph-simplified` |
  | `data-role` | `view-graph` | `graph-full` |
  | `data-role` | `drill-down` | `show-neighbors` |
  | `data-role` | `trail` | `breadcrumb` |
  | `data-role` | `trail-root` | `breadcrumb-root` |
  | `data-role` | `trail-step` | `breadcrumb-step` |
  | `data-role` | `popup-jump` | `popup-go-to` |
  | `data-role` | `popup-jump-choice` | `popup-go-to-choice` |
  | `data-role` | `inspector-jump` | `details-go-to` |
  | `data-role` | `inspector-jump-choice` | `details-go-to-choice` |
  | `data-role` | `inspector-expand` | `details-expand` |
  | `data-role` | `inspector-expand-type` | `details-expand-type` |
  | `data-role` | `inspector-collapse` | `details-collapse` |
  | `data-role` | `inspector-type` | `details-type` |
  | `data-role` | `inspector-relations` | `details-relationships` |
  | `data-role` | `inspector-changes` | `details-changes` |
  | `data-role` | `inspector-licenses` | `details-licenses` |
  | `data-role` | `popup-relations` | `popup-relationships` |
  | `data-role` | `shown-only` | `read-only` |
  | `data-role` | `class-field` | `class-property` |
  | `data-role` | `class-fields` | `class-properties` |
  | `data-role` | `document-panel` | `document-tab` |
  | `data-role` | `pages` | `views` |
  | `data-role` | `page-table` | `table-view` |
  | `data-role` | `page-graph` | `graph-view` |
  | `data-role` | `menu-page-table` | `menu-table-view` |
  | `data-role` | `menu-page-graph` | `menu-graph-view` |
  | `data-role` | `side-bar` | `details-panel-bar` |
  | `data-role` | `side-label` | `details-panel-label` |
  | `data-role` | `side-collapse` | `details-panel-collapse` |
  | `data-role` | `side-toggle` | `details-panel-toggle` |
  | `data-role` | `side-toggle-label` | `details-panel-toggle-label` |
  | Class | `trail` | `breadcrumb` |
  | Class | `trail-gap` | `breadcrumb-separator` |
  | Class | `trail-host` | `breadcrumb-host` |
  | Class | `cell-jump` | `cell-link` |
  | Class | `node-jump` | `node-go-to` |
  | Class | `grip` | `cell-handle` |
  | Class | `patch-line` | `diff-line` |
  | Class | `inspector-actions` | `details-actions` |
  | Class | `inspector-changes` | `details-changes` |
  | Class | `inspector-license-comment` | `details-license-comment` |
  | Class | `inspector-licenses` | `details-licenses` |
  | Class | `inspector-relations` | `details-relationships` |
  | Class | `inspector-type` | `details-type` |
  | Class | `popup-relations` | `popup-relationships` |
  | Class | `document-panel` | `document-tab` |
  | Class | `graph-stage` | `graph-area` |
  | Class | `side-bar` | `details-panel-bar` |
  | Class | `side-label` | `details-panel-label` |
  | Class | `side-links` | `details-panel-links` |
  | Class | `class-fields` | `class-properties` |
  | `id` | `inspector` | `details-panel` |
  | `id` | `graph-pane` | `graph-view` |
  | `id` | `table-wrap` | `table-view` |
  | Attribute | `data-sheet` | `data-menu-tab` |
  | Attribute | `data-page` | `data-shown-view` |
  | Attribute | `data-root-field` | `data-root-property` |
  | Value of an attribute | `data-group="pages"` | `data-group="views"` |
  | Value of an attribute | `data-group="sheets"` | `data-group="tabs"` |
  | Value of an attribute | `data-header="folded"` | `data-header="collapsed"` |
  | Value of an attribute | `data-copy="menuPages"` | `data-copy="menuViews"` |
  | Value of an attribute | `data-copy="menuSheets"` | `data-copy="menuTabs"` |
  | Value of an attribute | `data-copy="pageTable"` | `data-copy="tableView"` |
  | Value of an attribute | `data-copy="pageGraph"` | `data-copy="graphView"` |

### Added

- Packages, Vulnerabilities, Files, Licenses, and Other show the comment of the element in a column, as Relationships did. The cell shows the first line. The details panel and a copy of the cell have the whole comment. A configuration file that lists the columns of a table shows the column only when it lists `comment`.
- The menu that a right-click on a column heading opens has **Sort ascending**, **Sort descending**, **Copy column**, and **Show or hide columns**, and **Clear filter** when the column has a filter. **Copy column** copies the values of all pages of the table, as **Select column** and Ctrl+C do.
- In Edit mode, the same menu has **Clear values**. It removes the values of the column from the rows that the table shows, on all pages. The page asks first and says how many elements lose a value. Names, ids, types, required values, and read-only elements stay. The menu has it for a column that shows one property of the element of the row, so not for licenses, counts, package URLs, or CPE. One **Undo** brings all values back.
- In Edit mode, the same menu has **Add row**. It does the same as the **Add row** icon of the status line, also on a tab with no rows.

### Changed

- These labels of the page have new words. A Japanese label is in brackets.

  | 0.13.0 | Now |
  | --- | --- |
  | **Human** and **Graph**, the two drawings of the graph (見やすく, 厳密) | **Simplified** and **Full** (簡略, 完全) |
  | **Drill down** (詳細グラフ) | **Neighbors** (隣接ノード) |
  | **Parents** and **Children** (親, 子) | **Referenced by** and **References** (参照元, 参照先) |
  | **Relate** (関係を追加) | **Create relationships** (選択要素の関係を作成) |
  | **Connect** (接続) | **Create relationship** (関係を作成) |
  | **Create Element** and **Create Relationship** (Element を作成, Relationship を作成) | **Create element** and **Create relationship** (要素を作成, 関係を作成) |
  | The columns **Notice**, **Dependencies #**, and **Used by** | **Copyright and attribution**, **Dependencies**, and **Reference count** |
  | **ID** | **Identifier** |
  | **Unowned** (未所属) | **No package** (パッケージなし) |
  | **Package: <name>**, the scope (パッケージ: <name>) | **Scope: <name>** (表示範囲: <name>) |
  | **Show only this package in the tables** (表をこのパッケージに絞り込む) | **Use this package as the scope** (このパッケージを表示範囲にする) |
  | **Clear the package scope** (パッケージの絞り込みを解除) | **Show the whole document** (文書全体を表示) |
  | **Relationships** and **Elements**, the two parts of the legend (関係, 要素) | **Relationship types** and **Object types** (関係の種類, オブジェクトの型) |
  | **Pages** and **Sheets** in Menu | **Views** and **Tabs** |
  | The rule `root SBOM` in the Change column | `both are the root SBOM` |
  | **View** in Japanese, 表示 | 閲覧 |
  | **Palette** in Japanese, 部品 | パレット |
  | **Supplier** in Japanese, 供給者 | サプライヤー |

- Japanese text says 文書, 要素, 関係, プロパティ, and 詳細パネル in place of ドキュメント, Element, Relationship, Property, and 詳細欄. The names of SPDX properties and classes stay in English.
- While the page opens, it names each step, such as `Preparing the tables… (step 2 of 2)`, in place of `Reading part 3 of 40…`.
- A page that is damaged or cut off says `Cannot read the input. The file is damaged or cut off. Get it again`. In 0.13.0 a file that was cut off said that it was loading, without end. A page that comes straight from a server whose connection breaks still says so.
- The details panel of a page with `--view table` lists the names of the related elements, and a click on one goes to it. In 0.13.0 it gave only their number for each type of relationship.
- An error in the input gives its place, such as `The input is not JSON, at byte 67` or `Each item of @graph must be an object, and item 2 is not`. The place follows the text of 0.13.0, except for a repeated key of the root, whose message is new.
- A root key that is a whole number is accepted after other keys. It goes before them in the page and in each export, as in `JSON.parse`.
- Messages of the command have new words. A script that searches standard error for the old text needs the new text. The exit codes do not change.

  | 0.13.0 | Now |
  | --- | --- |
  | `the input held invalid UTF-8` | `the input contained invalid UTF-8` |
  | `cannot be carried exactly, and the page holds a different value` | `cannot be stored exactly, and the page contains a different value` |
  | `An element of @graph is too large` | `An item of @graph is too large` |
  | `Known columns:` | `Built-in columns:` |
  | `is the property of the known column` | `is the property of the built-in column` |
  | `write the bare name attributionText` | `write attributionText, without the profile prefix` |

- The columns **Files** and **Dependencies** of Packages are wider by default, 120 and 164 pixels in place of 72 and 110, so that their headings fit. A configuration file that sets a width keeps it.
- A configuration that lists `comment` now gets the built-in column in every table. Its cell shows the first line of the comment.
- The icons of **Undo** and **Redo** are drawn anew, because their paths nearly matched those of another icon set.
- Large documents open and convert faster, with less memory. The times are medians of 7 runs, and of 5 runs for the 300,000 objects, in Chromium and in Node.js 26 on an AMD Ryzen 7 PRO 4750G. The AGL image SBOM has 83 MB, and the 300,000 objects come from `scripts/gen-large-fixture.mjs`.

  | Step | 0.13.0 | Now |
  | --- | --- | --- |
  | Open the page of the AGL image SBOM until the rows show | 1,999 ms | 655 ms |
  | Convert the AGL image SBOM | 1.37 s, 352 MiB | 0.74 s, 164 MiB |
  | `rehash` of the AGL image SBOM | 1.66 s, 390 MiB | 0.63 s, 175 MiB |
  | Convert 300,000 objects, 85 MB | 1.76 s, 315 MiB | 1.05 s, 187 MiB |
  | Size of the page of the AGL image SBOM | 10.9 MB | 8.6 MB |

  Small documents are a little slower and larger, because each page contains the kernel. The rows of `fixtures/yocto-like-sample.spdx.json` show after 304 ms in place of 283 ms, and its page has 2.5 MB in place of 2.1 MB. The command takes about 10 ms longer for a document of 8 KB. On a document of 1.4 GB, the longest stop while the page opens and a jump to a related element take 7 to 11 ms longer.
- [REUSE.toml](REUSE.toml) gives the copyright holder and the license of each file, and the npm package contains the texts in `LICENSES/`. The dialog **Licenses** of the page and [THIRD-PARTY.md](THIRD-PARTY.md) now credit spdx3-spreadsheet under CC-BY-4.0, the cardinality rules of the SPDX 3.0.1 model, and the OpenVEX schema. The front page of the examples states the licenses of the pages.

### Fixed

- A table with rows of unequal height, such as rows with and without a chip, no longer goes blank when you scroll back up.
- A type that you choose in the type filter less than 200 ms after you type in the search field is no longer lost.
- A table keeps its sideways place when two columns are hidden in quick succession.
- A relationship with very many licenses no longer slows the tables. One with 50,000 declared licenses took 3.7 s.
- When you choose the root elements of a collection after a delete, the page no longer replaces a `rootElement` that has a read-only element written inside it. The page keeps the value and says that elements of the Security profile are read-only. In 0.13.0 the page replaced the value, and that element was lost without a message.
- An export that fails says so, with the reason. Before, nothing happened on the page. When the chosen file cannot be written, the page also says that the browser was asked to download the page instead.
- The table stays at its place when an edit or its Undo changes the rows. Before, a table went back to its first row when the focus was outside it, such as after a click on **Undo**. The active cell stays in view too: a jump to a row, such as from a vulnerability of a package, moves it to that row, so the Tab key and the arrow keys go on from there. If you scrolled the active cell out of view, the Tab key into the table brings it back into view. The table stays where it is when the focus only returns to it, such as from a closed dialog or another window.

## 0.13.0 - 2026-12-25

The Save commands of the page are called Export, and the package has a JavaScript API. A page in a frame of another web page asks before a delete and keeps the **Not exported** mark until you confirm that the file arrived. `rehash` and the older document of `--diff` are read in parts, and `rehash` writes through a temporary file. Large pages search, open their tabs, and validate faster, and a page of 1.4 GB no longer crashes when you open its large tabs.

### Breaking changes

- `rehash` writes its output to a temporary file in the folder of the output and renames it when the output is complete, as the conversion does. In 0.12.0 it wrote over the output file in place. So the folder of `-o` must be writable, also when the output file exists and is writable. Otherwise `rehash` ends with exit code 3 and `Cannot create a temporary file next to <output>`, and an old output file stays as it was. A missing folder also ends with exit code 3, as in 0.12.0, now with this message in place of `Cannot write the output`. A failed or stopped write leaves no partial file.
- `rehash` with standard output, or with an output that is not a regular file such as `/dev/null`, writes the JSON to a temporary file in the folder that `TMPDIR` sets (`/tmp` when `TMPDIR` is not set), and copies it when it is complete. That folder needs room for the whole JSON. When that folder is missing or cannot be written, `rehash` ends with exit code 3 and `Cannot create a temporary file in <folder>. Set TMPDIR to a folder that can be written`, and writes nothing.
- The rename breaks a hard link to the output file of `rehash`. Only the output path gets the new JSON, and the other names keep the old content. The new file belongs to the user who runs the command. It keeps the mode of the file that it replaces, but not the owner, the ACL, or the extended attributes.
- With standard output, `rehash` writes its warnings and its summary line, such as `Recomputed 2 package verification codes, 1 changed, 0 skipped`, on standard error before the JSON. In 0.12.0 it wrote them after the JSON. With a file output, they still come after the file is written.
- `package.json` has an `exports` map, which exports only the API that the section Added describes, as an ES module. A deep import such as `spdx3tohtml/dist/cli.js` fails with `ERR_PACKAGE_PATH_NOT_EXPORTED`. The command `spdx3tohtml` does not change.
- The markup of the page follows the new names of the export commands. A script or a stylesheet that finds a control of the page by its `data-role` or its class needs the new name. A script that answered the confirm box of the browser before a delete now clicks `confirm-yes` or `confirm-cancel` in `dialog[data-role="confirm-dialog"]`. The `data-` attributes and the class names of the page are not promised, as [the roadmap](docs/project/roadmap-v1.md#the-compatibility-promise-of-10) says.

  | Kind | 0.12.0 | 0.13.0 |
  | --- | --- | --- |
  | `data-role` | `save-json`, `save-html`, `save-as` | `export-json`, `export-html`, `export-as` |
  | `data-role` | `menu-save-json`, `menu-save-html` | `menu-export-json`, `menu-export-html` |
  | `data-role` | `unsaved` | `not-exported` |
  | `data-role` | `save-notice`, `save-notice-text`, `save-notice-close` | `export-notice`, `export-notice-text`, `export-notice-close` |
  | `data-role` | `saved-dialog`, `saved-text`, `saved-open`, `saved-decline` | `exported-dialog`, `exported-text`, `exported-open`, `exported-decline` |
  | `data-group` | `save` | `export` |
  | `data-copy` | `menuSave`, `saveJson`, `saveHtml` | `menuExport`, `exportJson`, `exportHtml` |
  | Class | `unsaved`, `save-notice` | `not-exported`, `export-notice` |

### Added

- The package exports a JavaScript API for Node.js 22 or later: `convert(input, write, options)` and `InputError`. `convert` writes the page that the command writes for the same input and options, in pieces, and resolves to `{ warnings }`, the lines that the command prints after `Warning: `. It takes the input and the older document of `diff` as a stream or as pieces, and the contents of the files of `--config`, `--vex`, and `--icon` in place of their paths. Where the command would refuse the input or an option, `convert` rejects with an `InputError`, whose message is the line that the command prints. It also checks the type of each argument and each option before `write` gets its first piece. The API is experimental in 0.x, so a minor release can change it. [The JavaScript API](docs/integration/api.md) describes it.
- [Embedding in a web page](docs/integration/api.md#embedding-in-a-web-page) shows the page in a sandboxed `<iframe>` of a web application. It gives the attributes of the frame, and a table says what works in Chromium with each token of `sandbox`.
- In a frame, the notice after an export of an edited document has the button **I have the file**, in Japanese **ファイルを受け取りました**. A frame cannot tell whether the embedding page blocked its download, so the page keeps the **Not exported** mark after the download, as the section Fixed says. A click on **I have the file** clears the mark, and the browser no longer warns when you leave the page. **Close** hides the notice and keeps the mark.

### Changed

- The commands that write a copy of the document are called Export. **Save JSON-LD**, **Save HTML**, and **Save as** are now **Export JSON-LD**, **Export HTML**, and **Export as**, and the **Unsaved** mark reads **Not exported**. In Japanese they are **JSON-LD をエクスポート**, **HTML をエクスポート**, **名前を付けてエクスポート**, and **未エクスポート**. The help of the command and the documents use the same words. Ctrl+S, the names of the exported files, and the bytes of an exported JSON-LD stay as they were. **Export as** can still write over the file that you opened, and its dialog then says so.
- A browser without `CompressionStream` or `DecompressionStream` shows `This browser cannot open or export this page. Open it in a newer browser`. In 0.12.0 the message said save.
- A delete that removes or changes relationships, and **Delete all N rows**, ask in a dialog of the page, not in the confirm box of the browser. The dialog has the heading **Delete <name>** or **Delete all N rows**, and the buttons **Cancel** and **Delete**. **Cancel** comes first and has the focus, so Enter on the opened dialog cancels. In the confirm box of the browser, Enter confirmed the delete. Escape also cancels, and the focus goes back to the control that had it.
- On the table, the Delete key and Backspace on a row of an element that the tab shows in several rows, such as a relationship to several elements, ask **Delete all N rows** as the row menu does. Before, the key deleted the element at once. In the graph, the key deletes as before.
- The search field of a table waits until you pause typing for 200 ms, as the search field of the header does. Before, each key searched every row of the tab, which took 0.8 to 1.6 s for each key on the large tabs of a page of 1.4 GB. In both fields, Enter and an empty field apply at once. Before, the header search waited 200 ms after you cleared it before it showed every row again.
- The notice after an export speaks of one document. It hides while Undo shows another document, and Redo back to the exported document shows it again. An edit still closes it. Before, an Undo after an export brought back the **Not exported** mark and left the notice of the exported file.
- The sentences of the export notice about the new creation information describe the file, as in `The file is an edited document with new creation information, created now with spdx3tohtml.` Before, they began with `Saved as an edited document`.
- The buttons of a notice wrap as one group below its text in a narrow window or frame, and the label of a button stays on one line.
- `rehash` and the older document of `--diff` are read in parts by the reader of the conversion. So they have the checks, the limits, the error messages, and the exit codes of the input of a conversion. They no longer have the limit of 536,870,888 bytes. Both still hold the whole document in memory. For the AGL SBOM 7 times by `scripts/gen-agl-scale.mjs`, 591 MB, `rehash` took 11.4 s with a peak of 1,465 MiB in one run. In 0.12.0 a whole read needed memory of about 10 times the input. The error `The indented JSON of the document is too large for one string` is gone. Only one element of `@graph`, and the root without `@graph`, must each fit in one string when indented. A larger one ends with exit code 2 and `An element of @graph or the root without @graph is too large to write as one string. A string holds at most 536870888 characters`.
- In the warning that a product of `--vex` matches no package, a control character in the name of the OpenVEX file is written as `\u` and four hexadecimal digits, as the name of the product already was. Before, a line break or an ANSI escape in the file name reached standard error as it was.
- The command converts faster. It compresses up to four parts at once while it reads the input, and it builds the chain of each SPDX class once. It looks for a number that can change in `JSON.parse` only in an element that has a number with an exponent or with 8 digits in a row. It loads `node:http` only for `--serve`, so a run on a document of 17 kB takes 62.3 ms in place of 74.8 ms. The AGL SBOM of 83 MB takes 1.32 s in place of 1.99 s, with a peak of 286 MiB in place of 305 MiB. [Convert a large input](docs/command/cli.md#convert-a-large-input) has the table.
- The page searches and switches tabs faster on a large document. A longer query filters the rows that the shorter query left. Each tab keeps its shown rows, so a switch back to a tab with a search set does not search again. Before, that switch took 2.0 s on the Files tab of a page of 1.4 GB. The type filter of the graph lists the types of a document once. Before, it took 80 to 95 ms at each key, tab switch, and row click on a page of 3.66 million elements. In the model code of the page in Node.js, on the AGL SBOM, the header search for `openssl` takes 78.8 ms in place of 118.0 ms.
- A jump from a row to its graph is faster after the first one. The page keeps the graph of the whole document for the shown view and cuts each scope from it. Before, each jump built that graph again. On a page of 1.4 GB, the second jump after the Files tab takes 1.2 s in place of 18.3 s, and the third takes 1.8 s in place of 17.9 s. On the AGL SBOM, the second jump takes 99 ms in place of 352 ms. The first jump takes as long as before. The page lets the kept graph go when a table builds its cells, so a jump after you open another large tab builds it again. On the page of 1.4 GB, the largest heap of a tour of tabs, jumps, and a sort is 3,529 MiB in place of 3,424 MiB. Chromium allows 4,192 MiB.
- A tab builds the cells of a row when the page first reads them, for the shown page, a sort, a search, a filter, or a copy. So the first visit to a tab is faster, and its first sort is slower. In CPU time of the page of the AGL SBOM in Chromium 160, the first visit to Files takes 53 ms in place of 176 ms. The first sort by name takes 226 ms in place of 74 ms. The two together take 282 ms in place of 254 ms. The owner accepted the slower first sort for the page of 1.4 GB, which this change keeps from crashing, as the section Fixed says.
- Validation checks a reference before the classes that a property can hold inline, and the findings stay the same. On the page of 1.4 GB in Chromium 160, validation ran 16 long tasks, the longest of 267 to 312 ms, while the tables were shown, so a scroll stalled. It now runs no task over 50 ms, and it ends 6.1 s after the tabs show their counts, in place of 19.1 s.
- The page bundles sigma 4.1.2, @dagrejs/dagre 3.1.5, and @dagrejs/graphlib 4.1.0, in place of 4.0.6, 3.1.4, and 4.0.8. `THIRD-PARTY.md` lists them.

### Fixed

- The header search hung on a document with a relationship of many targets. A relationship with k targets shows as k rows, and the search tested its element once for each row. On the page of the AGL SBOM, 83 MB, whose largest relationship has 75,570 targets, the search for `openssl` on the Relationships tab took 45 s, and it ran again at each visit to the tab while the search was set. The search now tests each element once. In the model code of the page in Node.js, the same search takes 84 ms in place of 42 s.
- A command that you gave within 200 ms after you typed in the header search ran before the search. Undo then undid the step before the search, and the search emptied the Redo stack. A jump to a row, such as from the validation list, cleared a search that hid the row, and the late search hid the row again. **Add row** showed the new row, and the late search hid it. The page now applies the typed text first, as if you had paused, and then runs the command. The same holds for the search field of a table.
- A page of 1.4 GB, the AGL SBOM 17 times, crashed in Chromium 160 when you opened Relationships after Files. The page built every cell of every row of a tab at its first visit and kept the cells of every visited tab, 1,169 MiB for Files alone. The page now keeps the cells of the tables that it read last until they hold more than 1,000,000 rows, and lets the cells of the other tables go. A document of fewer rows, such as the AGL SBOM with 275,000, keeps the cells of every tab. On the page of 1.4 GB, the first visit to Files takes 410 ms in place of 3,467 ms.
- In a frame sandboxed without `allow-modals`, a delete that asks first did nothing and showed nothing, because the browser answered its confirm box with no. The question is now a dialog of the page, so it works in every frame.
- In a frame, the page cleared the **Not exported** mark after a download, also when a sandbox without `allow-downloads` had blocked the download without a message. So you could close the page and lose the edits. The page cannot see such a block, so in a frame a download of an edited document now keeps the mark. The notice names the file that the browser was asked to download, says that the embedding page can block downloads, and asks you to check that the file arrived. It also says what the export changed in the file. After **Export as** downloads an edited document in a frame, the page does not ask whether to open the exported file. A page that is not in a frame behaves as before.
- In **Menu**, the headings **About** and **Shortcuts** lost their bold when the page loaded and when the language changed. They are bold again.

## 0.12.0 - 2026-12-24

Every page holds its document in parts and reads it part by part, so a page far larger than before opens. Each table shows 1,000 rows a page. The release fixes 13 of the 14 defects that a bug hunt found. The fourteenth is that an edited text gets LF line breaks. It stays by the owner's decision.

The release also has changes that came after 0.11.0 was tagged: every conversion streams its input, a node of the graph can collapse, and a jump goes to a parent or a child of a node. The entry of 0.11.0 listed some of these changes, but the package of 0.11.0 does not have them. That entry now lists only what 0.11.0 contains.

### Breaking changes

- Every page holds its documents in parts. A part holds elements of one tab of the table, compressed with gzip and written in base64, and the root script `#spdx-root` holds the rest of the document. [The parts format](https://github.com/KazuyoshiAkiyama/spdx3tohtml/blob/v0.13.0/docs/parts-format.md) describes them. `#spdx-data` is gone, so a script that read the document from it has to read the parts. The older document of `--diff` is in parts too, and its root script is `#diff-base`. The page removes each part once it has read it. So a copy that the browser saves on its own, such as with "Save page as, complete", has no parts and shows `Cannot read the input: The parts of the document are incomplete or damaged`. Use **Save HTML** or **Save as** instead.
- **Save HTML** and **Save as** no longer write the bytes that the command wrote. The browser compresses the parts again with its own gzip, so the saved page holds the same document in different bytes, even when you made no edit. **Save JSON-LD** writes the same bytes as in 0.11.0: the document with an indent of 2 spaces, which is not a copy of the input file.
- The Content Security Policy of every page also allows `worker-src blob:`. A page starts its background threads (Web Workers) from its own script, and it still makes no network request. A page that a server sends with a policy that does not allow `worker-src blob:` cannot open a document past the heap guard, which the section Added describes. The page then says that the Content Security Policy must allow `worker-src blob:`.
- The command writes every file output to a temporary file in the folder of the output and then renames it over the output. In 0.11.0 only an input of 256 MiB or more took this path, and the command wrote a smaller input over the output file in place. So the folder of the output must be writable, even when the output file exists and is writable. Otherwise the command ends with exit code 3 before it converts, and the error is `Cannot create a temporary file next to <output>`. A file that a container mounts on its own, such as with `docker run -v "$PWD/out.html:/out.html"`, cannot be replaced either, and the command ends with exit code 3 and `Cannot write the output`. Mount the folder of the file instead. In both cases the old file stays as it was. When the output file has other hard links, only the output path gets the new page. The other names keep the old content.
- `-o -`, a device such as `/dev/null`, and a named pipe get the page through a temporary file in the folder that `TMPDIR` sets. The command copies the page to them only when it is complete, so a failure writes nothing to them. In 0.11.0 the command wrote to them while it read, so a failure left the part that was written. The reader of a named pipe now waits for the whole conversion. The folder of `TMPDIR` needs room for the page. When the folder is missing or cannot be written, the command ends with exit code 3 before it converts, and the error is `Cannot create a temporary file in <folder>. Set TMPDIR to a folder that can be written`. When it fills up, the command ends with exit code 3 and `Cannot write the output`, and writes nothing.
- The output path cannot be a hard link to the input file. The command ends with exit code 1 and writes nothing. In 0.11.0 such a conversion replaced the link and left the input as it was.
- A value nested more than 2,000 levels deep, with the root object as level 1, is an error with exit code 2 and no output. The error is `A value in the input is nested more than 2000 levels deep. At most 2000 levels can be read`. The limit holds for the conversion, `rehash`, and the older document of `--diff`. Before, the command converted a deeper value, and the page of such a value could fail to open. In Chromium, the deepest page that opened had 2,613 to 2,903 levels, so the limit leaves a margin.

### Added

- Every conversion reads the input in parts and writes the parts of the page while it reads, so no step holds the document or the page as one string. This holds for a file and for standard input, also with `--diff` or `--serve`. The older document that `--diff` names is the exception, as the next item says. In 0.11.0 only an input of 256 MiB or more took this path. For the AGL SBOM of 83 MB, the command takes 1.73 s and 295 MiB, where 0.11.0 takes 1.61 s and 822 MiB. Both were measured in one session, and the table of [Convert a large input](docs/command/cli.md#convert-a-large-input) has the other inputs. `--serve` serves a page smaller than 2 GiB. With a page of 2 GiB or more, it writes the output file and ends with exit code 3 and `Serving failed`.
- `rehash` and the older document of `--diff` are still read whole. They can be up to 536,870,888 bytes, from a file and from standard input. A larger one ends with exit code 2 and no output, and the error names the command or option, the size, and the limit. The older document of `--diff` no longer needs its indented JSON to fit in one string. For the conversion, only the root without `@graph` and each element of `@graph` must fit in one string.
- The page reads its document part by part, so the longest string of the browser, 536,870,888 characters in Chromium, no longer limits the size of the document. In 0.11.0 the page of 466 MB of AGL input did not open. In Chromium 160, the page of the AGL SBOM repeated 14 times by `scripts/gen-agl-scale.mjs`, with 1,505,912 elements in a page of 125 MB, showed its first rows in 15 s, with a peak of 2.6 GB of JS heap. While it reads, the page says `Loading the document…` and then a count such as `Reading part 3 of 40…`.
- Before it reads the parts, the page estimates the memory of the whole document at 3 bytes for each character of JSON. The page compares the estimate with the JS heap that Chromium lets a page use, and this entry calls that check the heap guard. A document within the heap guard opens as before, with every view. A larger document is read in background threads, one fewer than the computer has cores and at most 8. Its tabs show their rows, except the Vulnerabilities tab, and the Document tab shows the document. A page of a table reads only the parts that hold its rows and the elements that they name. The columns that need the relationships of the whole document, such as the files of a package and its licenses, are left out. Sort, filter, search, the details of a row, the graph, and the comparison of `--diff` are not available for such a document yet, and the page says so. **Select column** and a copy cover only the rows of the shown page. In Chromium 160, the page of the AGL SBOM repeated 223 times, with 23,986,552 elements in a page of 1.9 GB, opened in 45 to 55 s, with a peak of 5.6 GB of memory for the tab. A computer without that much free memory cannot open such a page, because the tab crashes. Firefox and Safari tell a page no heap limit, so they open every document whole.
- On the Graph page, a node that Expand opened has a **Collapse this node** icon, a minus sign, beside Expand in its card and in the details panel. The icon is there while the Human view draws what Expand opened, and not in the Graph view, under a search or a type filter, or in a drill-down. It hides again the nodes that the expansions of that node drew, also the ones limited to one relationship type and direction. So the graph looks as if you had never expanded that node. A node that only those expansions drew is hidden again, also when it has an arrow to another drawn node. A node that is drawn for another reason stays: it is within the depth, another node's Expand drew it, or it is pinned. A node is pinned when the Human view with no filter, at the depth limit, would not draw it and you select it some way other than a click on the graph. Such ways include the table, Enter in the search, Back, a jump from the validation list, and the jump to a parent or a child. Collapse also takes the nodes that it hides out of the box selection. Collapse is one step of Undo, and Back and Forward leave it as it is. Its tooltip says what it hides.
- The card of a node and the details panel have one jump control for the parents and the children of the element: an icon and a list. A parent is an element that points at the element through a relationship, or through `rootElement` or `subject`, as the arrows of the Human view show. For example, the SpdxDocument is the parent of a root package that it names. A child is the mirror of a parent. The list has a group **Parents**, which names each one as `↖︎ <relationship type>: <name>`, and a group **Children**, which names each one as `↘︎ <relationship type>: <name>`. Each group lists at most 50 and says how many more there are. Choosing an entry in the list does not move the selection. The icon goes to the chosen element, or to the first one when you chose none. The control stays in one place between selections. An element with no parent and no child has no jump control. On the Graph page the icon selects and centers the element. An element that the Human view with no filter, at the depth limit, would not draw is pinned, and the pin is one step of Undo. When the package scope, the drill-down, or a filter hides the element, the jump ends it, and Undo brings it back. On the Table page, the icon of the details panel selects the row of the element. The name that a screen reader reads is **Go to the chosen parent or child**.
- In Edit, every tab of the table has an **Add row** icon, a plus sign, in its status line. The icon is there when the tab has rows, when it has none, and when a search or a filter hides every row. Its tooltip and the name that a screen reader reads are both **Add row**. A search or a filter that would hide the new row is cleared. In 0.11.0, only a tab with no rows showed **Add row**, at its center.
- **Add row** on Vulnerabilities, from the icon or from the row menu, opens the element dialog on `security_Vulnerability`, so a document with no vulnerability can get one. Before, the page created no element of the Security profile. The dialog needs a name for the vulnerability, because the page cannot add one later. Like every Security element, a new vulnerability is read-only. You cannot change or delete it, and Undo takes it away. The dialog still refuses every other class of the Security profile, and Vulnerabilities still has no **Delete row**.

### Changed

- Every tab of the table shows 1,000 rows a page. A tab with more rows has a page field and buttons for the previous and the next page, beside the count of rows. Before, a tab scrolled through all of its rows. A sort, a filter, a search, or a scope goes back to the first page, and when the page selects a row on another page, the table turns to that page. Down on the last row of a page and Up on the first row turn the page, so the arrow keys move through the rows as before. **Select column** and a copy of it cover every row of the tab, not only the shown page, except for a document past the heap guard.
- A browser without `DecompressionStream` or `CompressionStream` shows `This browser cannot open or save this page. Open it in a newer browser` in place of the page. In 0.11.0 the message was `Cannot read the input: This browser cannot decompress the embedded data. Open the page in a newer browser`. Every engine shipped both streams in the same release: Chrome or Edge 80, Firefox 113, and Safari 16.4. So the page needs no newer browser than 0.11.0 did, and a page that opens can also save.
- The page runs the code of the graph only when it first draws the graph, so less code runs when a page opens. [Size limits](docs/project/size-limits.md) gives the measurements.

### Fixed

- A change of the `spdxId` or `@id` of an element in the page left every reference on the former identifier. The references now move to the new identifier, unless another object still has the former one. The element keeps its CreationInfo, where before the save gave it a new one. The message after a save gives the number of references to a changed identifier.
- A save of an edited document gave the new identifier of the document to every value that equaled the identifier of the document or of an SBOM, such as a home page or a locator. Now only references take the new identifiers.
- A save of an edited document without an `SpdxDocument` element kept only the CreationInfo of the input, also for an element that the page created. Now an element that the page created takes a new CreationInfo, and no identifier changes. When the page created no element, the save adds no CreationInfo. The message after the save says which case applies.
- `rehash` replaced a correct verification code with a wrong one when a package contains a directory that holds files. A code now covers every file that the package contains, also a file inside a directory of the package. A file that contains files, such as a JAR file, counts as one file. A file of a nested package does not count.
- The output path could name the file of `--config`, `--vex`, or `--icon`, and the command replaced that file with the page. `rehash -o` through a hard link to its input changed the input. Each of these now ends with exit code 1, writes nothing, and names the option, as in `The output path is the file that --config names`.
- A dangling symbolic link as the output path was replaced with a regular file. The command now follows the link and creates the file that it names. A loop of symbolic links ends with exit code 3 and `Cannot write the output`.
- SIGINT (Ctrl+C) and SIGTERM did not stop a conversion. The command ran on until its input ended and wrote the page. They now stop a conversion and `rehash`, also while the command waits for standard input. The command writes no output, leaves no temporary file, and ends with exit code 130 for SIGINT or 143 for SIGTERM. `--serve` still stops the server with exit code 0 after the page is written.
- An option without its value, such as `-o` at the end, was reported as `Unknown option`. The error now names the option, as in `-o needs a value`. For a value that starts with `-`, it shows the form `--title=-x`. The exit code stays 1.
- Ctrl+C on one selected cell copied the text in the quotes of TSV, so `2.0 "beta"` became `"2.0 ""beta"""`, and **Paste into cell** stored the quotes. Ctrl+C on one cell now copies its text, as **Copy cell** does. A block of two cells or more is still quoted tab-separated text with an HTML table.
- The command warned only about whole numbers of 16 digits or more and numbers that overflow. A decimal such as `0.12345678901234567890123`, or `1e-400`, changed without a warning. Now every number whose decimal value changes in `JSON.parse` counts in the warning of the conversion, such as `Warning: 2 numbers in the input cannot be carried exactly, and the page holds a different value`, and in the same warning of `rehash`. The page refuses such a number in a cell, in a field of the details panel, in a JSON field, and in a paste, and it keeps the old value. A number cell and a number field take only a decimal, so `0x10` is no longer read as 16.
- An `externalIdentifier` or a `verifiedUsing` that a package names by its `@id`, as an object of `@graph`, was ignored. So `--vex` said that such a package URL matches no package, and the columns of the package URL, the CPE, and the hashes were empty. The match, the columns, and the details panel now follow the reference. `rehash` reads a file hash that is written as a reference. It skips a verification code that is written as a reference, with a warning that names the package. Before, it skipped such a code without a warning.
- An `externalIdentifier` of the type `purl` was not read as a package URL. It now is. The type is not an SPDX value, but some tools, such as sbom-tool, write it. Validation still reports `purl` as a value outside the SPDX vocabulary. The Package URL column, the match of `--vex`, and the package URL rule of `--diff` read it. Before, the Package URL column of every package of the sbom-tool sample was empty, and `--vex` warned that each of its products matches no package.
- A `verifiedUsing` cell with two or more hashes cut its `+N` count to a narrow strip at its right edge. The count now stays whole, also in a notice column and a property column of several values.
- When the toolbar was folded, the control that folds it moved from the right end of the header to the left end. It now stays at the right end. A long title in the folded header ends in an ellipsis.
- Undo after a jump from the validation list could leave the element of the jump selected where the page no longer showed it. This happened when the jump ended a package scope on the Table or the Graph page, or a drill-down or a search or type filter on the Graph page, that hid the element. Undo brought the scope, the drill-down, or the filter back but kept the selection. Undo now also selects the element that was selected before the jump. A jump pins its node when the Human view with no filter, at the depth limit, would not draw it, whatever view the page shows, and that jump is one step of Undo too. Versions 0.8.0 through 0.11.0 have this defect.

## 0.11.0 - 2026-12-17

An input of 256 MiB or more converts as a stream, the browser Back and Forward buttons move between screens, and in Edit you can add and delete rows and move a node of the graph.

### Breaking changes

- The root of the input is strict. A root key that appears twice, a second `@graph` included, is an error with exit code 2 and no output. So is a root key that is a whole number from 0 to 4294967294 without a leading zero, such as `"5"`, unless it stands before the other keys in ascending order. The rule exists because JavaScript lists such a key first. The error names the key. Before, the last value of a repeated key counted, and such a whole-number key moved to the front without a message. The rule holds for the conversion, `rehash`, and both documents of `--diff`, at every size. A key inside an element or inside any other value still follows `JSON.parse`, so the last value counts. No document of `fixtures/`, the corpus, or the fetched samples has such a root key.
- The `--vex` warnings that a product matches no package come in a new order. The lines follow the files in the order given, each file in the order of its statements, and each statement in the order of its products. The usual path and the stream path write the same lines. Each line names the product as its statement wrote it. Version 0.10.0 wrote the lines in the order of the rows of the Vulnerabilities tab. It also gave two spellings of one package URL within one vulnerability, such as `pkg:npm/Foo@1` and `pkg:npm/foo@1`, a single line with the first spelling. Now each spelling has its own line. The same holds for a package URL that cannot be decoded, such as `pkg:npm/f@1%x`, and a valid one that decodes to the same text. A script that reads these lines in order, or counts them, can see the change. The page does not change, and the Vulnerabilities tab still joins the two spellings in one row.

### Added

- An input of 256 MiB (268,435,456 bytes) or more is written as a stream. The command chooses this path by the size of the input, and there is no option. The stream path writes the same page, byte for byte, as the usual path. An input of 2.5 GB with 3.3 million elements took 27.7 s and 306 MiB of memory from a file, and 26.8 s and 655 MiB from standard input. One element of `@graph` must still fit in one string. [Convert a large input](docs/command/cli.md#convert-a-large-input) gives the measurements behind the threshold and the other limits of the stream path.
- `rehash`, `--diff`, and `--serve` have no stream path. They read an input of up to 536,870,888 bytes, the most that decodes to one string, from a file and from standard input. A larger input ends with exit code 2 and no output, and the error names the command, the size, and the limit. These three need memory of about 10 times the input. When the heap limit of Node.js is lower, the process aborts with exit code 134, as in 0.10.0. `NODE_OPTIONS=--max-old-space-size=<MiB>` raises the limit.
- The Back and Forward buttons of the browser move between the screens that you opened: a tab, the Table or Graph page, a selected element, a filter, and a jump from the validation list. The Graph page comes back with its package scope and its drill trail. The address holds the screen, so a reload or a shared link opens the same screen, also from a file. An edit, a search, a sort, and the arrow keys add no step. Back and Forward never change the document and never lose an edit, and they are not Undo. One press of Back shows another screen, also after a delete or an undo. **Back to the table** of a package graph stays after a reload and after Back and Forward.
- A small square at the bottom-right corner of a selected block of cells extends the block when you drag it, with the mouse or a finger. It selects only and never changes a value.
- Right-click inside a selected block and choose **Copy selected cells** to copy the whole block. Before, the row menu copied only the cell under the pointer. The copy, by the menu or by Ctrl+C, is tab-separated text and, for two cells or more, also an HTML table. A paste of that table into an editable box in Chromium makes a table. A paste into Excel or Google Sheets was not tried.
- In Edit, on the Graph page, drag a node to move it. The node stays where you drop it until you reload the page, also after a new layout, a filter, or a drill-down. **Fit** brings a node that you dropped far away back into view. A move is not an edit. It adds no step to Undo, does not mark the document as unsaved, and is not saved.
- In Edit, the row menu has **Add row** and **Delete row**, and a tab with no rows shows **Add row**. **Add row** makes a package on Packages and a file on Files. Licenses and Other open the element dialog, and Relationships the relationship dialog. **Delete row** asks as the Delete key does, and Undo brings the row back. A relationship that shows as several rows reads **Delete all N rows** and removes them all. The Vulnerabilities tab offers neither.

### Changed

- A diff page writes each change as patch lines. A changed value is a `-` line with the old value and a `+` line with the new one, and a relationship and a VEX status take the same form. An added line has a green background and a removed line a red one, in every theme. The Change column shows the lines of the first change and the number of the others, and its popup and the details panel list every line.
- The Change column names the matching rule after the state of the row, for example `Changed: package URL match` in place of `matched by package URL`.
- Copy and paste in the details panel and in the graph, and the delete of a property, show as icons. Each icon keeps its name for a screen reader and as a tooltip.
- Large documents convert and open faster. The table gives the medians of 7 runs of 0.10.0 and 0.11.0, measured on one machine in one session with `scripts/measure.mjs`. The embedded document has the same size. The program in each page is about 27 kB larger, because of the new features.

  | Measurement | AGL image SBOM, 107,566 elements | Generated document, 10,000 elements |
  | --- | --- | --- |
  | Command | 2.19 s, now 1.40 s | 227 ms, now 159 ms |
  | Peak memory of the command | 1,070 MiB, now 822 MiB | |
  | Packages table usable | 3.9 s, now 1.6 s | 408 ms, now 374 ms |
  | Validation done | 6.3 s, now 2.3 s | 543 ms, now 330 ms |

  Two changes of the command have their own measurement on the AGL image SBOM. The command parses without a reviver unless a number in the text can change in `JSON.parse`. That change cut the parse from 691 ms to 241 ms. Without `--vex`, it skips the check of unmatched products, which took about 0.48 s. The validator and the tables of the page also do less work, and the findings and the tables stay the same.

### Fixed

- A document whose indented JSON passes 536,870,888 characters ended with exit code 3 and the bare message `Invalid string length`. It now ends with exit code 2 and no output, and the error says that the indented JSON is too large for one string. For AGL input this happens between 461 and 466 MB.
- A page whose document passes the string limit of the browser said that the embedded data was not valid gzip+base64. It now says that the document is too large to open, with the size of the document and the length at which the browser stopped.
- The validation list of a page could leave out `must NOT have unevaluated properties` issues of a member. This happened when an earlier member had used the same part of the schema, in the same validation or in an earlier validation of the same page. Even the first validation of a page could miss some of these issues. The page validates again after each edit, so an edit made a miss likely. In one test document, a second validation dropped 3 issues. Versions 0.4.0 through 0.10.0 have this defect.
- The validation list of a page left out some `must NOT have unevaluated properties` issues of a member of `@graph` that fails the schema of its class, or whose type is not an SPDX class. Examples are a Relationship without `to` and a member with a misspelled type. The validator checked such a member against the properties of the last member before it that passed the schema of its class. So the list missed each property that the class of that earlier member defines. The validator now checks each member on its own, and the list names every property of such a member, as JSON Schema 2020-12 requires. The list gains these issues. For example, `fixtures/incomplete-sample.spdx.json` had 15 issues and now has 37. When such a member had only general issues, such as `must match a schema in anyOf`, its specific issues now replace them. So the count can also fall, as in `fixtures/corpus/synthetic/wrong-types.json`, from 279 to 141. The messages and the exit code of the command do not change. Versions 0.4.0 through 0.10.0 have this defect.

### Checks

- `npm test` runs the light tier. Each test that alone takes 2 s or more, uses 1 GiB or more, or reads a fetched sample moves to the heavy tier, `npm run test:heavy`. The release workflow runs the heavy tier with the corpus on Node.js 22 and 24, and a pull request no longer fetches the samples.
- `test/manifest.json` gives each test file its categories and maps each tracked file to categories. `npm run test:changed` runs the light tests that the changed files select and prints the reason for each. `node scripts/ci-smoke.mjs --only <category>` runs only the matching steps of the browser smoke. `test/manifest.test.ts` fails when the manifest no longer matches the code. [CONTRIBUTING.md](CONTRIBUTING.md#run-the-tests) describes the tiers and the selection.
- Tests compare the `--vex` warnings with the statements over 400 random documents. Other tests compare the count of changed numbers with a reviver that sees every number, also over 400 random documents.

## 0.10.0 - 2026-12-15

A large document opens sooner in a much smaller page, and the page copies and pastes cells, elements, and parts of the graph.

### Breaking changes

- Every page stores its documents compressed with gzip, and the page decompresses them when it opens. A page needs a browser with `DecompressionStream`: Chrome or Edge 80, Firefox 113, or Safari 16.4 or later. An older browser shows a message in place of the document. The page of the AGL image SBOM, 107,566 elements, is 10.9 MiB instead of 93.8 MiB. **Save HTML** and **Save as** write compressed pages too. A script that reads `#spdx-data` from a page gets gzip in base64 now, not JSON, and has to decode it.

### Added

- The table shows before validation ends. Until it ends, the validation panel says **Validating** with moving dots, and it lists no issue and no count. The dots stand still when the system asks for reduced motion. A save before the end writes the document and says that the result was not known.
- The first opening of the graph says that the graph is being prepared.
- The details panel has a copy button on each property and one for the whole element. The whole element is copied as SPDX 3 JSON-LD. When the browser refuses the clipboard, the page selects the text for the system copy.
- The menu of a cell has **Copy cell** and, in edit mode, **Paste into cell**. A long press on a cell opens the menu on a touch screen. The menu of a column heading still has no touch gesture. A paste goes through the same checks as an edit of the cell and is one step of undo.
- The graph copies the selected elements and the relationships between them, and pastes them into another document. A paste gives each element a new identifier in the namespace of the target document and the CreationInfo of the target. It drops each reference to an element that the target does not have and says how many it dropped. An element that loses a required reference that way is left out, and so are the elements of the Security profile and the SpdxDocument. A paste is one step of undo.

### Fixed

- An element created in edit mode gets an identifier in the namespace of the document, like the other elements. Before, it got `urn:spdx:spdx3tohtml:<uuid>`, which is still used when the document has no namespace.
- On iOS, a tap on a field of the details panel zoomed the page, and the panel moved away from the finger. Fields are 16 px on a touch screen now, so the focus does not zoom.
- The graph of a document with many separate parts took a long time to open, because the depth of each node was computed again for each part. The AGL image SBOM opens its graph after 1.8 seconds instead of 8.0.
- A commit into a cell at the edge of the table scrolled the table back to its start. The table keeps its scroll now.
- Closing the chooser of a relationship type left the focus nowhere. The focus goes back to the graph.

### Changed

- The Packages table of the AGL image SBOM is usable after 4.2 seconds instead of 6.4, because the browser parses a smaller page and validation runs after the table. Validation ends after 6.8 seconds. 0.9.0 finished it before it showed the rows at 6.3 seconds. The command takes the same 2.3 seconds, because compression costs about what the smaller write saves.
- On a touch screen, the text of a table row cannot be selected, so that a long press opens the menu of the cell.
- The unpacked package is 22 kB larger than 0.9.0.

### Checks

- Tests of the edit screen cover the JSON of the details panel with undo and redo, a page saved and opened again, the long press, and the drop from the palette. The browser smoke checks where the focus goes after each dialog, a long press and paste on a phone, and the scroll after a commit into a cell.
- [docs/exploration-0100.md](docs/project/exploration-0100.md) records the measurements of the AGL image SBOM, the comparison of gzip, zstd, and brotli, the sorts before compression, and a prototype in WebAssembly.

## 0.9.0 - 2026-12-15

A page can show what changed since an older document, names the text of each listed license, and has time limits for large documents.

### Added

- `--diff <older document>` writes a page that marks what changed since the older document. A **Change** column marks each row as `Added`, `Removed`, `Changed`, or `Same`, and names the first change and the rule that matched the element. The buttons **Added**, **Removed**, and **Changed** filter the rows. A removed element is a struck-through row at the end of its table. The page is for reading only. [docs/cli.md](docs/command/cli.md#compare-with-an-older-document) gives the rules that match two elements and the changes that count.
- When a document names a license of the SPDX License List and holds no text for it, the details panel shows the text of the list, version 3.29.0, and names that source. **Save JSON-LD** does not write the text. `--license-texts off` leaves the texts out of the page. The command does not use the network for them.
- The Vulnerabilities cell of a package starts with the total and the number of vulnerabilities without a status.
- The [live demo](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/) has a page written with `--diff`, in English and in Japanese.

### Changed

- The default Packages table has no VEX column, because the Vulnerabilities column names each status. To show the VEX column again, add `vex: {}` to the columns of a column configuration.
- The unpacked package is 414 kB larger than 0.8.0. The texts of the SPDX License List take 387 kB of it.

### Checks

- CI measures a document of 10,000 elements, plain and as a diff page. It fails when the median time to write the page, or the median time until the Packages table is usable, passes its limit. Each limit is twice the time measured on the CI runner. [docs/measurements.tsv](docs/project/measurements.tsv) records the measurements, with the machine and the versions.
- Tests compare each sample with a copy that has new identifiers and another order, and the diff of a document with itself is empty.

## 0.8.0 - 2026-12-14

A package names its vulnerabilities, a validation issue leads to its element, and every task of the page works with the keyboard.

### Added

- The Packages table has a **Vulnerabilities** column. It names the vulnerabilities of each package with their statuses, the most severe first. Click one to go to its row in the **Vulnerabilities** tab. A column configuration can place it as `vulnerabilities`.
- A badge of the VEX column is a link. It shows the vulnerabilities of that package.
- A click on an entry of a validation list goes to the element, in the table and in the graph. If the entry names a property that the details panel shows, the focus goes to that property.
- The Document tab lists the properties of the JSON-LD root, such as `@context`.
- A `software_downloadLocation` that is an `http` or `https` URL is a link, which opens in a new tab.
- The arrow keys move between the tabs, the headings, and the cells. F2 edits a cell, and Shift+F10 opens the menu of a heading or of a row. On the Graph page, Enter in the search field goes from node to node. The [README](README.md#the-page) lists the keys.

### Changed

- In Edit, a click on the link of a download location selects the cell. Hold Ctrl, or Command on a Mac, to follow the link.
- The Tab key stops once at the headings, once at the cells, and once at the selected row. Before, it stopped at each row and each funnel button.
- A click in the **Vulnerabilities** tab marks one row. Before, it marked every row of the same vulnerability.

### Fixed

- The focus goes back to the control that opened a popup, a menu, or a dialog, and a change in the details panel no longer loses it.
- The fields of the details panel have names that a screen reader can read.

### Checks

- CI does the tasks of the header, the menu, the tables, the details panel, the dialogs, and the validation lists without a pointer. It fails on a serious or critical violation that axe-core finds.

## 0.7.0 - 2026-12-14

The page shows which vulnerabilities affect each package, from the SBOM itself and from OpenVEX files.

### Breaking changes

- A configuration file that sets `publishedTime`, `modifiedTime`, or `withdrawnTime` under `tables.other.columns` stops the command with exit code 2. Vulnerabilities have a table of their own. Write the property under `tables.vulnerabilities.columns`. The error message names the place.
- The page shows the elements of the Security profile, and you can no longer create, edit, or delete one. If you delete a package, the page still takes it out of the assessments that name it, and it removes an assessment that names no other product.

### Added

- `--vex <file>` reads OpenVEX 0.2.x statements and matches them to the packages of the document by package URL. Repeat the option to read several files. [docs/cli.md](docs/command/cli.md#add-openvex-statements) has the rules.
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
