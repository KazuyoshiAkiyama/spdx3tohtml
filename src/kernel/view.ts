// The questions about the rows of a tab, which kernel/src/exports/view.rs answers.
import { PROFILE_TITLE } from '../model/catalog.ts';
import { propertyCell, type Cell } from '../model/cell.ts';
import { classAssignment } from '../model/classify.ts';
import type { DocumentSide } from '../model/diff-findings.ts';
import { changeCell, changeOf } from '../model/diff-rows.ts';
import type { Change, ChangeKind, MarkedChange } from '../model/diff.ts';
import type { Json, JsonObject } from '../model/json.ts';
import { otherOrder } from '../model/tab-rules.ts';
import { TAB_IDS, type GridTab, type TabId } from '../model/tabs.ts';
import { activeColumns, cellText, isPropertyColumn, propertyColumnId, tabProperties, wholeText, type ColumnFilters, type ColumnId, type Facet, type PropertyKeys, type TableSort } from '../model/tables.ts';
import { argument, NONE, word, wordsAsBytes, type Column, type Kernel, type Operation } from './kernel.ts';

export interface ViewAsk {
  tab: TabId;
  // The node of the scope, or null. Only a package limits the rows, and only of Vulnerabilities, Files and Relationships.
  scope?: number | null;
  type?: string;
  sort?: TableSort | null;
  query?: string;
  within?: string;
  filters?: ColumnFilters;
}

// The lists of `View::rows` in kernel/src/view.rs, and the texts of the parts.
export interface RowBatch {
  rows: ShownRows;
  ends: Uint32Array;
  firstEnds: Uint32Array;
  secondEnds: Uint32Array;
  numbers: Uint32Array;
  // 1 more than the code of the change of each row, or 0.
  changes: Uint32Array;
  bytes: Uint8Array;
}

// The node of each row, or NONE, and the two lists of `Row::at` in kernel/src/columns.rs.
type ShownRows = readonly [Uint32Array, Uint32Array, Uint32Array];

// What a text from JS is, as `TextKind` of kernel/src/cells.rs. A number goes before the texts, by its value.
const TEXT = 0, NUMBER = 2;
export const IDENTIFIER = 1;

// Cells that only JS can compute, of an element or of a finding. An item has a value that begins the shown text.
export interface GivenCell {
  tab: TabId;
  column: string;
  element: number;
  items: readonly { shown: string; value: string; textKind?: number }[];
}

const ORDER = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
let known: Uint8Array | undefined;
// `Weights` of kernel/src/collate.rs. The place of an ASCII character in the order counts from 1.
export function weights(): Uint8Array {
  if (known) return known;
  const all = Array.from({ length: 384 }, (_, code) => String.fromCharCode(code)), ascii = all.slice(0, 128).filter((text) => ORDER.compare(text, '') !== 0).sort(ORDER.compare);
  const found = new Uint8Array(384);
  ascii.forEach((text, i) => { const before = ascii[i - 1]; found[text.charCodeAt(0)] = before !== undefined && ORDER.compare(before, text) === 0 ? word(found, before.charCodeAt(0)) : i + 1; });
  all.slice(128).forEach((text, i) => { found[128 + i] = ascii.find((other) => ORDER.compare(other, text) === 0)?.charCodeAt(0) ?? 0; });
  return (known = found);
}

interface Ranked { text: string; isNumber: boolean }
const compared = (a: Ranked, b: Ranked): number => Number(b.isNumber) - Number(a.isNumber) || (a.isNumber ? Number(a.text) - Number(b.text) : ORDER.compare(a.text, b.text));

// The place of each text in the order, numbers first. Texts that the collator holds equal share one.
export function ranksOf(texts: readonly string[], numbers?: Uint32Array): Uint32Array {
  const sorted = texts.map((text, at) => ({ text, at, isNumber: numbers?.[at] === 1 })).sort(compared), ranks = new Uint32Array(texts.length);
  sorted.forEach((item, i) => { const before = sorted[i - 1]; ranks[item.at] = before && compared(before, item) === 0 ? word(ranks, before.at) : i; });
  return ranks;
}

const place = (tab: TabId): number => TAB_IDS.indexOf(tab);

// An argument of the calls that are about one of two documents.
export const isOlder = (side: DocumentSide): number => Number(side === 'before');
const sidesOf = (kernel: Kernel): readonly DocumentSide[] => (kernel.changes() ? ['after', 'before'] : ['after']);

function columnAt(kernel: Kernel, tab: TabId, column: string): number {
  const at = kernel.columnsOf(tab).findIndex(({ name }) => name === column);
  if (at < 0) throw new Error(`The kernel has no column ${column} in ${tab}`);
  return at;
}

// The texts of an answer by their ends. One long text is decoded sooner than many short ones.
export function textsAt({ calls }: Kernel, ends: Uint32Array): string[] {
  const all = calls.text();
  return Array.from(ends, (end, i) => all.slice(i === 0 ? 0 : word(ends, i - 1), end));
}

function makeRanks(kernel: Kernel, tab: number, column: number): void {
  const { call, put, list } = kernel.calls;
  put(weights());
  call('rank', tab, column);
  const ends = list(0), numbers = list(1);
  if (ends.length === 0) return;
  put(wordsAsBytes(ranksOf(textsAt(kernel, ends), numbers)));
  call('set_ranks', tab, column);
}

// The classes of the nodes, where one comes twice if some of its nodes are relationships, how many nodes each entry has, and the types that lists of types name.
export function classesOf(kernel: Kernel, side: DocumentSide = 'after'): { classes: string[]; counts: Uint32Array; listed: string[] } {
  const { call, list } = kernel.calls;
  call('classes', isOlder(side));
  const counts = list(1), names = textsAt(kernel, list(0));
  return { classes: names.slice(0, counts.length), counts, listed: names.slice(counts.length) };
}

function profileTitle(type: string): string {
  const profile = classAssignment(type)?.profile;
  return profile === undefined ? '' : (PROFILE_TITLE as Partial<Record<string, string>>)[profile] ?? 'Extension';
}

const arranged = new WeakMap<Kernel, number>();
// The order of the tab Other, and the titles of its column profile. Both depend only on the class.
function arrangeClasses(kernel: Kernel): void {
  const { made } = kernel.facts();
  if (arranged.get(kernel) === made) return;
  for (const side of sidesOf(kernel)) {
    const { classes } = classesOf(kernel, side), order = otherOrder(Uint32Array.from(classes.keys()), (at) => classes[at]!);
    kernel.calls.put(argument(classes.flatMap((name, at) => [order.indexOf(at), profileTitle(name)])));
    kernel.calls.call('set_classes', isOlder(side));
  }
  arranged.set(kernel, made);
}

const inWords = ({ property, fact }: Column, value: Json): Cell => propertyCell({ [property]: value }, 0, property, fact, () => ({ kind: 'chips', chips: [], withoutPackage: false }));

// Makes the column of a property. The kernel knows the texts and the references, and the other values get the text of their cell here.
function makeProperty(kernel: Kernel, tab: TabId, at: number): void {
  const column = kernel.columnsOf(tab)[at]!, { call, put, words, text } = kernel.calls;
  for (const side of sidesOf(kernel)) {
    call('read_property', place(tab), at, isOlder(side));
    const rows = words();
    if (rows.length === 0) continue;
    const values = JSON.parse(text()) as Json[];
    put(argument(values.flatMap((value, i) => {
      const cell = inWords(column, value), shown = cellText(cell);
      return shown === '' ? [] : [word(rows, i), cell.kind === 'number' ? NUMBER : TEXT, shown];
    })));
    call('set_property', place(tab), at, isOlder(side));
  }
}

// The names have the order of `Kind` in kernel/src/difference.rs and of `Basis` in matching.rs.
const KINDS = ['added', 'removed', 'changed', 'same'] as const;
const BASES = [null, 'spdxId', 'packageUrl', 'name', 'content', 'root'] as const;
export const changeOfCode = (code: number) => ({ kind: KINDS[code % 4]!, matchedBy: BASES[code >> 2]! });
// What a list of `RowBatch.changes` says of a row.
export function changeInRow(changes: Uint32Array, row: number): ChangeKind | undefined {
  const code = word(changes, row);
  return code === 0 ? undefined : changeOfCode(code - 1).kind;
}
export const codeOfChange = (change: Change): number => KINDS.indexOf(change.kind) + 4 * BASES.indexOf('matchedBy' in change ? change.matchedBy : null);

// Makes the column of the changes, whose texts have the details.
function makeChanges(kernel: Kernel, tab: GridTab): void {
  const { call, put, list } = kernel.calls, changes = kernel.changes()!;
  if (call('read_changes', place(tab)) === 0) return;
  const [nodes, firsts, seconds] = [0, 1, 2].map(list) as [Uint32Array, Uint32Array, Uint32Array];
  const texts = (change: Change): string[] => [cellText(changeCell(change)), change.kind];
  const ofCodes = Array.from({ length: KINDS.length * BASES.length }, (_, code) => texts({ ...changeOfCode(code), details: [] }));
  const ofRows = Array.from(nodes, (node, at) => texts(changeOf(changes, tab, { index: node, key: keyOf(tab, node, word(firsts, at), word(seconds, at)) })!));
  put(argument([...ofCodes, ['', ''], ...ofRows].flat()));
  call('set_changes', place(tab));
}

// The tables have a column for each of the properties, after their others.
export function showProperties(kernel: Kernel, keys: PropertyKeys): void {
  kernel.addColumns(TAB_IDS.map((tab) => (tab === 'document' ? [] : [...new Set(keys[tab])].sort().map((key) => ({ name: propertyColumnId(key), property: key, fact: tabProperties(tab).get(key) })))));
}

// The rows whose texts cross together. Not all at once, because the memory of the kernel never gets smaller.
const TEXTS_AT_ONCE = 1 << 16;

// A question about the rows of a tab. It goes with each call about them, and the kernel keeps its answer to the last question about each version.
// What a search looks for.
export const needle = (text: string): string => text.trim().toLowerCase();

export function tableView<Tab extends TabId>(kernel: Kernel, { tab, scope = null, type = '', sort = null, query = '', within = '', filters = {} }: ViewAsk & { tab: Tab }) {
  const { call, put, list, bytes } = kernel.calls;
  const order = sort ? columnAt(kernel, tab, sort.column) : NONE, filtered = activeColumns(filters);
  const isSearched = needle(query) !== '' || needle(within) !== '';
  const made = kernel.columnsOf(tab).flatMap(({ name }, at) => (isSearched || at === order || filtered.includes(name as ColumnId) ? [at] : []));
  // The columns whose texts come from here.
  const make = (at: number): void => {
    const { name } = kernel.columnsOf(tab)[at]!;
    if (name === 'change') makeChanges(kernel, tab as GridTab);
    if (isPropertyColumn(name as ColumnId)) makeProperty(kernel, tab, at);
  };
  // concat, because a filter can have a value for each file.
  const start: (string | number)[] = [place(tab), scope ?? NONE, type, order, sort?.direction === 'desc' ? 1 : 0, needle(query), needle(within)];
  const question = argument(start.concat(...filtered.flatMap((column) => { const { contains, values } = filters[column]!; return [[columnAt(kernel, tab, column), needle(contains), values?.length ?? NONE], values ?? []]; })));

  // Gives the number of rows. What is there already is not made again.
  function count(): number {
    if (tab === 'other') arrangeClasses(kernel);
    made.forEach(make);
    if (sort) makeRanks(kernel, place(tab), order);
    put(question);
    return call('view');
  }
  return {
    tab,
    count,
    // The first row that shows the element, or has the key, and how many show it.
    find(wanted: { node: number } | { key: string }): { at: number; index: number | null; key: string; rowCount: number } | null {
      count();
      const isRemoved = 'key' in wanted && wanted.key.startsWith(REMOVED);
      const rowCount = call('find_row', ...('node' in wanted ? [wanted.node, NONE, NONE] : numbersOfKey(tab, isRemoved ? wanted.key.slice(REMOVED.length) : wanted.key)), Number(isRemoved));
      const found = [...list(0)] as [] | [at: number, node: number, first: number, second: number];
      if (found.length === 0) return null;
      const [at, node, first, second] = found, key = (isRemoved ? REMOVED : '') + keyOf(tab, node, first, second);
      return 'key' in wanted && key !== wanted.key ? null : { at, index: isRemoved || node === NONE ? null : node, key, rowCount };
    },
    // The rows of a page, and the parts of the cells of the first `drawn`.
    rows(from: number, length: number, drawn: number): RowBatch {
      count();
      call('rows', from, length, drawn);
      return { rows: [list(0), list(1), list(2)], ends: list(3), firstEnds: list(4), secondEnds: list(5), numbers: list(6), changes: list(7), bytes: bytes().slice() };
    },
    // How many rows were added, removed and changed, without the searches and the filters.
    changeCounts(): Record<MarkedChange, number> {
      count();
      call('change_counts', place(tab), scope ?? NONE);
      const [added = 0, removed = 0, changed = 0] = list(0);
      return { added, removed, changed };
    },
    // What a copy of the column has, in the order of the rows.
    texts(column: string): string[] {
      const at = columnAt(kernel, tab, column), property = kernel.columnsOf(tab)[at]!, length = count(), found: string[][] = [];
      make(at);
      for (let from = 0; from < length; from += TEXTS_AT_ONCE) {
        call('texts', at, from, TEXTS_AT_ONCE);
        const texts = textsAt(kernel, list(0));
        for (const row of list(1)) texts[row] = wholeText(inWords(property, JSON.parse(texts[row]!) as Json));
        found.push(texts);
      }
      return found.flat();
    },
    facets(column: string): Facet[] {
      const at = columnAt(kernel, tab, column);
      count();
      make(at);
      put(weights());
      const isSorted = call('facets', at) === 1;
      const values = textsAt(kernel, list(0)), counts = list(1), identifiers = list(2);
      const found = values.map((value, i) => ({ value, count: word(counts, i), ...((identifiers[i] === 1 || column === 'id') && { identifier: true as const }) }));
      if (isSorted) return found;
      const ranks = ranksOf(values), rankOf = (i: number): number => (values[i] === '' ? NONE : word(ranks, i));
      // Values that the collator holds equal keep the order of the kernel, which is that of the rows.
      return Array.from(found.keys()).sort((a, b) => rankOf(a) - rankOf(b)).map((i) => found[i]!);
    },
  };
}
export type TableView<Tab extends TabId = TabId> = ReturnType<typeof tableView<Tab>>;

// Begins the key of a row that only the older document has.
export const REMOVED = 'old:';

// The key that tabRows of src/model/tables.ts gives a row.
export function keyOf(tab: TabId, node: number, first: number, second: number): string {
  if (tab === 'vulnerabilities') return String(first);
  return tab === 'relationships' ? `${node}:${first}:${second}` : String(node);
}

// The numbers of `Row` in kernel/src/columns.rs, where NONE fits all. Only the key of a row that has them tells whether the text was a key.
function numbersOfKey(tab: TabId, key: string): [number, number, number] {
  const [node = NONE, first = NONE, second = NONE] = key.split(':').map(Number);
  return tab === 'vulnerabilities' ? [NONE, node, NONE] : [node, first, second];
}

// With `isShort` an SpdxDocument comes without the items of its `element`.
export function elementsJson({ calls }: Kernel, nodes: Iterable<number>, isShort = false): string {
  calls.put(wordsAsBytes(nodes));
  calls.call('elements', Number(isShort));
  return calls.text();
}

export const elementAt = (kernel: Kernel, node: number): JsonObject => (JSON.parse(elementsJson(kernel, [node])) as JsonObject[])[0]!;

export const idOfNode = ({ calls: { call, text } }: Kernel, node: number): string | null => (call('id_of_node', node) === 1 ? text() : null);

function nodesBy({ calls }: Kernel, name: 'nodes_of_id' | 'nodes_beside_id', id: string): Uint32Array {
  calls.put(new TextEncoder().encode(id));
  calls.call(name);
  return calls.words();
}
export const nodesOfId = (kernel: Kernel, id: string): Uint32Array => nodesBy(kernel, 'nodes_of_id', id);

// The library also renames each `@id` beside an `spdxId` that is the same as the former id, so these get it back.
export const renameOperations = (kernel: Kernel, node: number, former: string, text: string): Operation[] => [
  { do: 'rename', node, text },
  ...Array.from(nodesBy(kernel, 'nodes_beside_id', former), (node): Operation => ({ do: 'set', node, key: '@id', text: JSON.stringify(former) })),
];

// Whether a node or an object inside a node has the id. For an id that no node has, it looks at all strings of the document.
export function isDefined({ calls }: Kernel, id: string): boolean {
  calls.put(new TextEncoder().encode(id));
  return calls.call('defined') === 1;
}

export const firstNodeOfId = (kernel: Kernel, id: string | null): number | null => (id === null ? null : nodesOfId(kernel, id)[0] ?? null);

// The number of rows of a tab in a scope, as `View::in_scope` of kernel/src/view.rs.
export const countIn = ({ calls }: Kernel, tab: TabId, scope: number): number => calls.call('count', place(tab), scope);

// Makes what the column usedBy needs, once for a version.
export const prepareUsers = (kernel: Kernel): void => { for (const side of sidesOf(kernel)) kernel.calls.call('prepare_users', isOlder(side)); };

// The findings, as the nodes of their vulnerability and product or NONE, and the cells take the place of the ones before, in the state that is shown.
export function giveCells(kernel: Kernel, findings: readonly (readonly [number, number])[], cells: readonly GivenCell[], side: DocumentSide = 'after'): void {
  const places = cells.map((cell) => ({ ...cell, tab: place(cell.tab), column: columnAt(kernel, cell.tab, cell.column) }));
  places.sort((a, b) => a.tab - b.tab || a.column - b.column || a.element - b.element);
  kernel.calls.put(argument([findings.length, ...findings.flat(), ...places.flatMap(({ tab, column, element, items }) => items.flatMap(({ shown, value, textKind = TEXT }) => [tab, column, element, shown, value, textKind]))]));
  kernel.calls.call('give', isOlder(side));
}
