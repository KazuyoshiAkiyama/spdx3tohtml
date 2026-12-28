import { ancestorsIn, askGraph, changeInRow, classesOf, countIn, documentTab, elementAt, encoding, exportPieces, firstNodeOfId, keyOf, neighborsOf, newCreationInfo, NONE, readFindings, Refused, REMOVED, rowsOf, showProperties, tableView, validationSource, type Given, type Kernel, type TableView } from '../../src/kernel/index.ts';
import { newInstance, openText, runThrough } from '../../src/kernel/node.ts';
import { elementId } from '../../src/model/document.ts';
import type { GraphElements } from '../../src/model/presentation.ts';
import type { PropertyKeys } from '../../src/model/tables.ts';
import type { GridTab } from '../../src/model/tabs.ts';
import { findingsInChunks } from '../../src/model/validate.ts';
import { loadValidator } from './validation.ts';
import { PACKAGES_READ, unmatchedProducts } from '../../src/model/vex.ts';
import type { Answers, Extra, Open, TableAsk } from './expected.ts';
import { compareWith } from './kernel-older.ts';
import { statementsOf } from './today.ts';

const NO_KEYS: PropertyKeys = { packages: [], vulnerabilities: [], files: [], licenses: [], relationships: [], other: [] };

// The nodes of the shown document that a table shows, and the keys of its rows. The numbers of these nodes can go through a function first.
export function shownNodes(view: TableView): number[] {
  const { rows: [nodes], changes } = view.rows(0, view.count(), 0);
  return [...nodes].filter((_, at) => changeInRow(changes, at) !== 'removed');
}
export function shownKeys(view: TableView, nameOf = (node: number): number => node): string[] {
  const { rows: [nodes, first, second], changes } = view.rows(0, view.count(), 0);
  return Array.from(nodes, (node, at) => {
    const isRemoved = changeInRow(changes, at) === 'removed';
    return (isRemoved ? REMOVED : '') + keyOf(view.tab, isRemoved ? node : nameOf(node), first[at]!, second[at]!);
  });
}

function comparedElsewhere(): never {
  throw new Error('Another test compares this');
}

interface Places {
  // The place in the document of a node. Edits move it.
  placeOf?: (node: number) => number;
  given?: Given;
  givenOlder?: Given;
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
export function answersOf(side: Kernel, { placeOf = (node) => node, given = runThrough(readFindings(side)).given, givenOlder }: Places = {}): Answers {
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
      return rowsOf(side, view, 0, count, given, scope === null ? null : nodeAt(scope), givenOlder).map((row, at) => ({ ...row, key: names[at]!, index: row.index === null ? null : placeOf(row.index), cells: () => placed(row.cells()) }));
    },
    view(tab, { filters, ...asked }) {
      const searched = shownKeys(viewOf(tab, asked), placeOf);
      return { searched, shown: filters ? shownKeys(viewOf(tab, { ...asked, filters }), placeOf) : searched };
    },
    facets: (tab, asked, column) => viewOf(tab, asked).facets(column),
    texts: (tab, asked, column) => viewOf(tab, asked).texts(column),
    documentTab: () => placed(documentTab(side)),
    details: comparedElsewhere,
    suggestions: comparedElsewhere,
    graph: ({ center, expanded = {}, pinned = [], ...asked }) => placedGraph((center !== undefined ? neighborsOf(side, center) : runThrough(askGraph(side, { ...asked, expansion: { counts: new Map(Object.entries(expanded).map(([node, count]) => [`n${node}`, count])), pinned: new Set(pinned.map((node) => `n${node}`)) } }))).elements, placeOf),
    ancestors: (node, scope) => runThrough(ancestorsIn(side, scope, node)).map((id) => placedId(id, placeOf)),
    issues: () => runThrough(findingsInChunks(validationSource(side), 64, loadValidator)),
    unmatchedProducts: comparedElsewhere,
    exported: () => Buffer.concat([...exportPieces(side)]).toString(),
    editedExport(now, version) {
      const edited = newCreationInfo(side, { now, version });
      return edited && Buffer.concat([...exportPieces(side, edited.operations)]).toString();
    },
    copy: comparedElsewhere,
    edit: comparedElsewhere,
    undo: () => side.step(false),
    redo: () => side.step(true),
  };
}

function unmatchedIn(text: string, extra: Extra): ReturnType<Answers['unmatchedProducts']> {
  const reading = encoding(newInstance()), unmatched = unmatchedProducts(statementsOf(extra));
  reading.add(Buffer.from(text));
  [...reading.end()];
  for (const name of PACKAGES_READ.classes) for (const { elements } of reading.elements(name, PACKAGES_READ.properties)) elements.forEach(unmatched.add);
  return unmatched.products();
}

export const openKernel: Open = async (text, extra = {}) => {
  try {
    const side = openText(text), vex = statementsOf(extra), { given } = runThrough(readFindings(side, vex));
    return { ...answersOf(side, { given, ...(extra.before !== undefined && { givenOlder: compareWith(side, extra.before, vex) }) }), unmatchedProducts: () => unmatchedIn(text, extra) };
  } catch (error) {
    if (error instanceof Refused) return null;
    throw error;
  }
};
