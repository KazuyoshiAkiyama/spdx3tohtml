// The code of today behind the interface of the two sides that read an image.
import { graphOf, indentedPieces, elementId } from '../src/model/document.ts';
import { documentIndex } from '../src/model/index.ts';
import { neighborGraph } from '../src/model/neighbor-graph.ts';
import { objectMatches, needleOf } from '../src/model/query.ts';
import { scopeMembers } from '../src/model/scope.ts';
import { dependenciesOf, itemsOf, licenseUsers, positionsIn, tabAt, tableIndexOf } from '../src/model/table-index.ts';
import { shownRows } from '../src/model/table-view.ts';
import { tabRows } from '../src/model/tables.ts';
import { TAB_IDS } from '../src/model/tabs.ts';

export function open(document) {
  const index = documentIndex(document), links = index.links, table = tableIndexOf(document), graph = graphOf(document);
  return {
    n: graph.length, counts: TAB_IDS.map((tab) => table.counts[tab]), document: table.document,
    index: () => ({ ...links, contentStart: table.contents.start, contentItems: table.contents.items, ownerStart: table.owners.start, ownerItems: table.owners.items }),
    tabOf: (p) => TAB_IDS.indexOf(tabAt(table, p)),
    search(needle) {
      const query = { query: needleOf(needle), type: '' }, found = [];
      for (let p = 0; p < graph.length; p++) if (objectMatches(graph[p], query)) found.push(p);
      return Uint32Array.from(found);
    },
    searchFiles: (needle) => Uint32Array.from(shownRows(document, tabRows(document, 'files', null), { query: needle, type: '' }, null), (row) => row.index),
    packageCounts: () => Uint32Array.from(positionsIn(table, 'packages').flatMap((p) => [p, itemsOf(table.contents, p).filter((member) => tabAt(table, member) === 'files').length, dependenciesOf(table, p).length])),
    dependencies: (p) => Uint32Array.from(dependenciesOf(table, p)),
    scope: (p) => Uint32Array.from(scopeMembers(document, p)).sort(),
    neighbors: (p) => neighborGraph(document, p),
    licenseUsers: (p) => licenseUsers(index, table, p),
    exportPieces: () => indentedPieces(document),
    targetName: (t) => (t < graph.length ? t : links.unknown[t - graph.length]),
    ownIds: () => graph.map(elementId),
  };
}
