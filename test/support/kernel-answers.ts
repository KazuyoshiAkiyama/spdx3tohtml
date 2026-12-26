import { askView, exportPieces, facetsOf, NONE, readFindings, Refused, rowsOf, shownNodes, type Given, type Kernel } from '../../src/kernel/index.ts';
import { openText, runThrough } from '../../src/kernel/node.ts';
import type { GridTab } from '../../src/model/tabs.ts';
import type { Answers, Open, TableAsk } from './expected.ts';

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
  const ask = (tab: GridTab, { query = '', within = '', sort = null, filters = {}, type = '', scope, keys = [] }: Omit<TableAsk, 'sort'> & { sort?: TableAsk['sort'] | null }): number => {
    if (side.columnsOf(tab).length === 0 || type !== '' || (scope ?? null) !== null || keys.length > 0) notYet();
    return askView(side, { tab, query, within, sort, filters });
  };
  const shown = (): string[] => Array.from(shownNodes(side), (node) => String(placeOf(node)));
  const placed = <T>(cells: T): T => JSON.parse(JSON.stringify(cells), (key, value) => (key === 'index' && typeof value === 'number' && value !== NONE ? placeOf(value) : value));
  return {
    size: notYet,
    offersScope: notYet,
    counts: (scope) => (scope === null ? side.facts().counts : notYet()),
    rows(tab, scope = null, keys = []) {
      const count = ask(tab, { ...(scope !== null && { scope }), keys });
      return rowsOf(side, tab, 0, count, given).map((row) => {
        const index = placeOf(row.index!);
        return { ...row, key: String(index), index, cells: () => placed(row.cells()) };
      });
    },
    view(tab, { filters, ...asked }) {
      ask(tab, asked);
      const searched = shown();
      if (!filters) return { searched, shown: searched };
      ask(tab, { ...asked, filters });
      return { searched, shown: shown() };
    },
    facets(tab, asked, column) {
      ask(tab, asked);
      return facetsOf(side, tab, column);
    },
    documentTab: notYet,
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
