import { ancestorsIn, askGraph, askView, exportPieces, facetsOf, neighborsOf, NONE, readFindings, Refused, rowsOf, shownNodes, type Given, type Kernel } from '../../src/kernel/index.ts';
import { openText, runThrough } from '../../src/kernel/node.ts';
import type { GraphElements } from '../../src/model/presentation.ts';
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

// An id of a node or an edge with places instead of nodes.
export const placedId = (id: string, placeOf: (node: number) => number): string => id.replace(/(^|-)([ni]?)(\d+)(?=-|$)|^e(\d+)/g, (_, before: string | undefined, kind: string | undefined, node: string | undefined, relationship: string | undefined) => (relationship === undefined ? `${before}${kind}${placeOf(Number(node))}` : `e${placeOf(Number(relationship))}`));

// The key of an element without an id is its number. An id can look like one, so a caller that knows the document gives `hasId`.
export function placedGraph({ nodes, edges }: GraphElements, placeOf: (node: number) => number, hasId: (place: number) => boolean = () => false): GraphElements {
  const id = (of: string): string => (/^(x|more)/.test(of) ? of : placedId(of, placeOf));
  return {
    nodes: nodes.map(({ data }) => ({ data: { ...data, id: id(data.id), ...(data.index < 0 ? {} : { index: placeOf(data.index), order: data.order === 0 ? 0 : placeOf(data.order - 1) + 1, key: data.key === data.id && !hasId(placeOf(data.index)) ? id(data.key) : data.key }) } })),
    edges: edges.map(({ data }) => ({ data: { ...data, id: id(data.id), source: id(data.source), target: id(data.target), ...(data.index !== undefined && { index: placeOf(data.index) }) } })),
  };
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
    // The full graph has a node for each element.
    size: () => [...runThrough(askGraph(side, { style: 'full' })).types.values()].reduce((sum, count) => sum + count, 0),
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
    graph: ({ center, expanded = {}, pinned = [], ...asked }) => placedGraph((center !== undefined ? neighborsOf(side, center) : runThrough(askGraph(side, { ...asked, expansion: { counts: new Map(Object.entries(expanded).map(([node, count]) => [`n${node}`, count])), pinned: new Set(pinned.map((node) => `n${node}`)) } }))).elements, placeOf),
    ancestors: (node, scope) => runThrough(ancestorsIn(side, scope, node)).map((id) => placedId(id, placeOf)),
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
