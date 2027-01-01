# Package tree: cards, details, and search

The package tree shows the packages that one maker, a recipe or a build, produced as one card, with the cards that it depends on below it. A user opens cards, reads the members of a card, and goes from a member to its row in the table. The tree itself edits nothing. In Edit mode, the details panel edits the element of the chosen card.

## Sub-features

- `tree-cards` draws the root cards, and 100 cards at a time below an open card. A row that says how many remain gives the next 100. The only root is open at the start. A root that generates another package is no card of its own: it is a member of the card of that package, and its contents and dependencies are below that card. Packages with a `hasVariant` relationship are members of one card. The `from` of the relationship stands for the card. A card shows its name, its version, its purpose, and the number of members of each section.
- `tree-shared` draws a card below each card that depends on it. A card below itself has the mark `↻`, says to which card it goes back, and does not open. A dependency that only one split package causes says `through <package>`.
- `tree-build` shows a dependency that only recipes or Builds have, with the note `only for the build`, after the other cards. Relationships with the scope `build`, `development`, `test` or `design` have a note for that scope, but links and `generates` have none. A needed recipe or Build without a package has a card of its own. A Build that only its name joins to a recipe has a dashed border.
- `tree-outside` lists the cards that no root leads to under **Packages not in the tree**, with the package that contains each one. A line below the tree counts the recipes and the sources that are on no card, and leads to the Packages tab.
- `tree-search` searches the cards with the search field of the header, by their names and by the names of the elements in them. It gives a flat list. Choosing a card, and **Show in package tree**, empty the search and open the shortest way to the card.
- `tree-facts` shows, under the name of the chosen card, a line for each fact that the document has about its package: summary, description, supplier, originator, licenses, home page, download location, package URL, CPE, hashes, copyright, release time, and build time. It leaves out `NOASSERTION`, except as a license, and a summary with which the description starts. A text of more than 200 characters ends with **Show the whole text**, and so does a list of more than 3 package URLs or CPEs, which have a line each. A click on a license, a supplier, or an originator goes to its row.
- `tree-ties` lists the cards under **Depends on** and **Needed by**, each with the types and the scopes of the relationships between the packages. What only one split package causes says `through <package>` and comes after the rest. Each list starts with 5 cards. **Go to card** is one step of the browser, ends a search, and gives the card the focus. A relationship between files counts for the packages that generate them, or else for those that contain them, and `generates` is listed if one of its ends is a file. A dependency between two recipes or two Builds counts for the cards that have them as members. What is only for the build comes last, with the scope if the relationship has one. `contains` is not in these lists.
- `tree-vulnerabilities` lists the vulnerabilities of all members of the card, each with its VEX status and the name of the member that has it. The section follows a member that is not installed, as in `· Build` after a recipe. A member of several cards gives its vulnerabilities to each of them. The most severe one comes first, in the order of the colors, and the list starts with 5. The justification stands under the name. **Show range** chooses the vulnerability, and another press ends that. **Go to row** leads to the row in the tab **Vulnerabilities**, also for the statements of `--vex`.
- `tree-impacts` colors each card by the most severe of its vulnerabilities, with the same in words, and how many vulnerabilities of the card have this impact. The order is affected, under investigation, not assessed, fixed, and not affected. Not affected has four colors: without a known justification, mitigated (`inlineMitigationsAlreadyExist`), not exploitable (`vulnerableCodeNotInExecutePath`, `vulnerableCodeCannotBeControlledByAdversary`), and not present (`componentNotPresent`, `vulnerableCodeNotPresent`). The names of OpenVEX count too. A legend above the tree shows the colors that the document has.
- `tree-range` shows how far one vulnerability reaches. The field **Vulnerabilities** above the tree chooses it. Then only its own cards have their colors, and each card that needs or contains one of them, at any depth, has a red border and says `in the range` and from which card, the nearest one, and how many others. Through files, the range goes only to the packages whose files need the affected package, so it can be smaller than what the tree shows above it. The range starts at the cards where it is affected, under investigation, or not assessed. The first 5 of its cards are opened, those first, and the first one is scrolled into view, but not after a choice during a search. A vulnerability that is only fixed or not affected has no range.
- `tree-reaching` shows on a card what can reach it from the cards below it, also without a choice: `from dependencies`, the most severe impact, the number of the vulnerabilities with this impact, and the nearest card that has one of them, with the number of the other cards that have one. The card has no color for this. Its details list each of these vulnerabilities under **Vulnerabilities from dependencies**, with the shortest way to the nearest card where it is most severe, as in `appA → libB`. **Go to card** leads there. The list has the chosen vulnerability first, and leaves out those by which the card itself is affected, under investigation, or not assessed. A card that is fixed or not affected itself still has them. What only a dependency outside the product leads to, one with a note such as `only for the build`, has a line of its own, `from the build or tests`, without the vulnerabilities that are as severe in the product. In a range such a card is `in the range of the build or tests`, with a dashed border.
- `tree-details` lists the members of the chosen card as installed, build, sources in three lists, and distribution. A package that generates another one is under Build, or in the first list of sources if its purpose is `source`. It leaves out empty sections, and shows 100 members at a time. Under the name, a Build has its type, times, and number of parameters, and a source its download location. **Go to row** is one step of the browser, and Back returns to the card.
- `tree-files` opens the files of a package below it, with the number of its files as the button.
- `tree-guess` draws a dashed border around a member that only its name and version or its package URL join to the card, and around its card.
- `tree-address` stores the view as `page=packages` and the card as `el`. An `el` that is another element of a card opens that card. Each time the view is shown, it opens the cards above the chosen one.
- `tree-keys` makes the tree one stop of the Tab key. The arrow keys, Home, and End move, Right and Left open and close, and Enter chooses.

## How to get to it (user POV)

- Choose **Package tree** in the header or in Menu.
- Choose **Show in package tree** in the row menu of the Packages tab, in the details panel, or in the popup of a package in the graph.
- Open an address with `page=packages`.

A page of `--view table` or `--view graph` has none of these.

## Driving it with Playwright

These are the preconditions.

- `.claude/skills/verify/doctor.sh` exits 0.
- `VERIFY_DIR/sample.html` is freshly loaded in Chromium at 1280 by 800, and `[data-role="packages-view"]` was clicked.

Handles: `[data-role="card-tree"]`, `[data-role="card-files-toggle"]`, `[data-role="card-files-search"]`, `[data-role="card-file"]`, `[data-role="card-row"]` with `data-path`, `aria-level`, `aria-expanded`, and `aria-selected`, `[data-role="cards-unused"]`, `[data-role="cards-to-table"]`, `[data-role="cards-empty"]`, `[data-role="card-details"]`, `[data-role="card-facts"]` with `data-fact` on each line, `[data-role="card-fact-whole"]`, `[data-section="needs"]`, `[data-section="neededBy"]`, `[data-role="card-tie"]`, `[data-role="card-tie-card"]`, `[data-role="card-vulnerability"]`, `[data-role="card-vulnerability-row"]`, `[data-role="card-vulnerability-range"]`, `[data-role="card-reaching"]`, `[data-role="card-reaching-card"]`, `[data-role="impacts"]`, `[data-role="impact-choice"]`, `[data-role="impact-legend"]`, `[data-role="impacts-outside"]`, `[data-role="impacts-to-table"]`, `.card` with `data-impact`, `[data-role="card-member"]`, `[data-role="card-member-row"]`, `[data-role="card-members-more"]`, `[data-role="card-none"]`, `[data-role="menu-packages-view"]`, `[data-role="menu-show-packages"]`, `[data-role="show-packages"]`, `[data-role="popup-packages"]`.

- **All steps in one command.** Run `node scripts/browser-smoke.mjs "$VERIFY_DIR/sample.html" "$VERIFY_DIR/smoke"`. Its `packageTree` check works on both viewports. It moves with the keys, opens and closes a card, chooses one, goes to a row and back, and searches.
- **A shared card.** Open two cards that depend on the same card. It appears below each one with another `data-path`.
- **A guessed member.** Convert a document with a package and a recipe (`software_primaryPurpose` is `specification`) of the same name and version, and no relationship between them. The card and the recipe in its details have a dashed border.

`test/packages.test.ts` covers the view in Node, and `test/kernel-cards.test.ts` covers the rules that make the cards and the tree.

## Gotchas

- The chosen vulnerability is not in the address. An edit keeps it and opens its cards again. If the edit removes the vulnerability, Undo brings the choice back.
- The field is hidden if no card has a vulnerability. A line beside it counts the vulnerabilities that are on no card, and **Open the Vulnerabilities tab** leads to them. They are not in the field.
- The open and closed cards are not in the address. A reload opens only the way to the chosen card.
- An edit or Undo makes the cards anew, so the cards that were open close. The chosen card stays chosen, unless Undo or Redo selects the element that it brings back. The lists of its details stay open and scrolled, also after a way to another card and back.
- The facts are the cells of the row in the Packages tab, so an edit changes both. A DatasetPackage has its row in the tab **Other**, which has no column for its supplier, its licenses, or its package URL.
- The type filter and the scope do not change the package tree.
- On a screen narrower than 720 pixels the details lie below the tree.
