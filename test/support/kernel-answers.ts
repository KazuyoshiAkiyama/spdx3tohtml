import { classesOf, countIn, documentTab, elementAt, exportPieces, firstNodeOfId, keyOf, NONE, readFindings, Refused, rowsOf, showProperties, tableView, type Given, type Kernel, type TableView } from '../../src/kernel/index.ts';
import { openText, runThrough } from '../../src/kernel/node.ts';
import { elementId } from '../../src/model/document.ts';
import type { PropertyKeys } from '../../src/model/tables.ts';
import type { GridTab } from '../../src/model/tabs.ts';
import type { Answers, Open, TableAsk } from './expected.ts';

const NO_KEYS: PropertyKeys = { packages: [], vulnerabilities: [], files: [], licenses: [], relationships: [], other: [] };

// The nodes that a table shows, and the keys of its rows. The numbers of nodes can go through a function first.
export function shownNodes(view: TableView): number[] {
  return [...view.rows(0, view.count(), 0).rows[0]];
}
export function shownKeys(view: TableView, nameOf = (node: number): number => node): string[] {
  const { rows: [nodes, first, second] } = view.rows(0, view.count(), 0);
  return Array.from(nodes, (node, at) => keyOf(view.tab, nameOf(node), first[at]!, second[at]!));
}

function notYet(): never {
  throw new Error('The kernel does not answer this yet');
}

interface Places {
  // The place in the document of a node. Edits move it.
  placeOf?: (node: number) => number;
  given?: Given;
}

// The answers of a kernel that is open. A step that brings an answer puts it here, and takes its questions out of not-yet.ts.
export function answersOf(side: Kernel, { placeOf = (node) => node, given = runThrough(readFindings(side)).given }: Places = {}): Answers {
  // A removal moves the places after it down, so the number of a node is its place or higher.
  const nodeAt = (place: number): number => { let node = place; while (placeOf(node) !== place) node += 1; return node; };
  let shownProperties = '';
  const viewOf = (tab: GridTab, { keys = [], scope, ...asked }: TableAsk): TableView<GridTab> => {
    // Each call of showProperties drops the cells that were made.
    if (shownProperties !== `${tab} ${keys.join()}`) showProperties(side, { ...NO_KEYS, [tab]: keys });
    shownProperties = `${tab} ${keys.join()}`;
    return tableView(side, { tab, ...asked, ...(scope !== undefined && { scope: nodeAt(scope) }) });
  };
  const placed = <T>(cells: T): T => JSON.parse(JSON.stringify(cells), (key, value) => ((key === 'index' || key === 'target') && typeof value === 'number' && value !== NONE ? placeOf(value) : value));
  return {
    size: () => classesOf(side).counts.reduce((sum, count) => sum + count, 0),
    offersScope: (place) => (['packages', 'files', 'licenses'] as const).some((tab) => { const at = nodeAt(place); return shownNodes(viewOf(tab, {})).includes(at) && firstNodeOfId(side, elementId(elementAt(side, at)) ?? null) === at; }),
    counts(scope) {
      const { counts } = side.facts();
      return scope === null ? counts : { ...counts, ...Object.fromEntries((['vulnerabilities', 'files', 'relationships'] as const).map((tab) => [tab, countIn(side, tab, nodeAt(scope))])) };
    },
    rows(tab, scope = null, keys = []) {
      const view = viewOf(tab, { ...(scope !== null && { scope }), keys }), count = view.count(), names = shownKeys(view, placeOf);
      return rowsOf(side, view, 0, count, given, scope === null ? null : nodeAt(scope)).map((row, at) => ({ ...row, key: names[at]!, index: row.index === null ? null : placeOf(row.index), cells: () => placed(row.cells()) }));
    },
    view(tab, { filters, ...asked }) {
      const searched = shownKeys(viewOf(tab, asked), placeOf);
      return { searched, shown: filters ? shownKeys(viewOf(tab, { ...asked, filters }), placeOf) : searched };
    },
    facets: (tab, asked, column) => viewOf(tab, asked).facets(column),
    documentTab: () => placed(documentTab(side)),
    details: notYet,
    suggestions: notYet,
    graph: notYet,
    ancestors: notYet,
    issues: notYet,
    unmatchedProducts: notYet,
    exported: () => Buffer.concat([...exportPieces(side)]).toString(),
    editedExport: notYet,
    copy: notYet,
    edit: notYet,
    undo: () => side.step(false),
    redo: () => side.step(true),
  };
}

export const openKernel: Open = async (text) => {
  try {
    return answersOf(openText(text));
  } catch (error) {
    if (error instanceof Refused) return null;
    throw error;
  }
};
