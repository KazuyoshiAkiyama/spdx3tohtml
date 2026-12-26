import { askView, classesOf, countIn, documentTab, elementAt, exportPieces, facetsOf, nodeOfId, NONE, readFindings, Refused, rowsOf, showProperties, shownKeys, shownNodes, type Given, type Kernel } from '../../src/kernel/index.ts';
import { openText, runThrough } from '../../src/kernel/node.ts';
import { elementId } from '../../src/model/document.ts';
import type { PropertyKeys } from '../../src/model/tables.ts';
import type { GridTab } from '../../src/model/tabs.ts';
import type { Answers, Open, TableAsk } from './expected.ts';

const NO_KEYS: PropertyKeys = { packages: [], vulnerabilities: [], files: [], licenses: [], relationships: [], other: [] };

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
  const viewOf = (tab: GridTab, { keys: _, sort = null, ...asked }: Omit<TableAsk, 'sort'> & { sort?: TableAsk['sort'] | null }): number => askView(side, { tab, sort, ...asked, ...(asked.scope !== undefined && { scope: nodeAt(asked.scope) }) });
  const ask = (tab: GridTab, asked: Parameters<typeof viewOf>[1]): number => {
    showProperties(side, { ...NO_KEYS, [tab]: asked.keys ?? [] });
    return viewOf(tab, asked);
  };
  const shown = (tab: GridTab): string[] => shownKeys(side, tab, placeOf);
  const placed = <T>(cells: T): T => JSON.parse(JSON.stringify(cells), (key, value) => ((key === 'index' || key === 'target') && typeof value === 'number' && value !== NONE ? placeOf(value) : value));
  return {
    size: () => classesOf(side).counts.reduce((sum, count) => sum + count, 0),
    offersScope: (place) => (['packages', 'files', 'licenses'] as const).some((tab) => { const at = nodeAt(place); ask(tab, {}); return shownNodes(side).includes(at) && nodeOfId(side, elementId(elementAt(side, at)) ?? null) === at; }),
    counts(scope) {
      const { counts } = side.facts();
      return scope === null ? counts : { ...counts, ...Object.fromEntries((['vulnerabilities', 'files', 'relationships'] as const).map((tab) => [tab, countIn(side, tab, nodeAt(scope))])) };
    },
    rows(tab, scope = null, keys = []) {
      const asked = { ...(scope !== null && { scope }), keys }, count = ask(tab, asked), names = shown(tab);
      return rowsOf(side, tab, 0, count, given, scope === null ? null : nodeAt(scope), () => viewOf(tab, asked)).map((row, at) => ({ ...row, key: names[at]!, index: row.index === null ? null : placeOf(row.index), cells: () => placed(row.cells()) }));
    },
    view(tab, { filters, ...asked }) {
      ask(tab, asked);
      const searched = shown(tab);
      if (!filters) return { searched, shown: searched };
      ask(tab, { ...asked, filters });
      return { searched, shown: shown(tab) };
    },
    facets(tab, asked, column) {
      ask(tab, asked);
      return facetsOf(side, tab, column);
    },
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
