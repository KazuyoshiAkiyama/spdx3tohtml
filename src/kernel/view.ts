// The questions about the rows of a tab, which kernel/src/view.rs answers.
import { PROFILE_TITLE } from '../model/catalog.ts';
import { propertyCell } from '../model/cell.ts';
import { classAssignment } from '../model/classify.ts';
import type { Json, JsonObject } from '../model/json.ts';
import { otherOrder } from '../model/tab-rules.ts';
import { TAB_IDS, type TabId } from '../model/tabs.ts';
import { activeColumns, cellText, isPropertyColumn, propertyColumnId, tabProperties, type ColumnFilters, type ColumnId, type Facet, type PropertyKeys, type TableSort } from '../model/tables.ts';
import { argument, NONE, word, wordsAsBytes, type Kernel } from './kernel.ts';

export interface ViewAsk {
  tab: TabId;
  // The node that the tab is limited to, or null.
  scope?: number | null;
  type?: string;
  sort?: TableSort | null;
  query?: string;
  within?: string;
  filters?: ColumnFilters;
}

// The lists of `View::rows` in kernel/src/view.rs, and the texts of the parts.
interface RowBatch {
  rows: ShownRows;
  ends: Uint32Array;
  firstEnds: Uint32Array;
  secondEnds: Uint32Array;
  numbers: Uint32Array;
  bytes: Uint8Array;
}

// The node of each row, or NONE, and the two lists of `Row::at` in kernel/src/columns.rs.
type ShownRows = readonly [Uint32Array, Uint32Array, Uint32Array];

// What a text from JS is, as `Is` of kernel/src/cells.rs. A number goes before the texts, by its value.
const TEXT = 0, NUMBER = 2;
export const IDENTIFIER = 1;

// Cells that only JS can compute, of an element or of a finding. An item has a value that begins the shown text.
export interface GivenCell {
  tab: TabId;
  column: string;
  element: number;
  items: readonly { shown: string; value: string; is?: number }[];
}

const ORDER = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
let known: Uint8Array | undefined;
// `Weights` of kernel/src/collate.rs. The place of an ASCII character in the order counts from 1.
function weights(): Uint8Array {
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
function ranksOf(texts: readonly string[], numbers?: Uint32Array): Uint32Array {
  const sorted = texts.map((text, at) => ({ text, at, isNumber: numbers?.[at] === 1 })).sort(compared), ranks = new Uint32Array(texts.length);
  sorted.forEach((item, i) => { const before = sorted[i - 1]; ranks[item.at] = before && compared(before, item) === 0 ? word(ranks, before.at) : i; });
  return ranks;
}

const place = (tab: TabId): number => TAB_IDS.indexOf(tab);

function columnAt(kernel: Kernel, tab: TabId, column: string): number {
  const at = kernel.columnsOf(tab).findIndex(({ name }) => name === column);
  if (at < 0) throw new Error(`The kernel has no column ${column} in ${tab}`);
  return at;
}

// The texts of an answer by their ends. One long text is decoded sooner than many short ones.
function textsAt({ calls }: Kernel, ends: Uint32Array): string[] {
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

// The classes of the nodes, how many nodes have each, and the types that lists of types name.
export function classesOf(kernel: Kernel): { classes: string[]; counts: Uint32Array; listed: string[] } {
  const { call, list } = kernel.calls;
  call('classes');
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
  const { classes } = classesOf(kernel), order = otherOrder(Uint32Array.from(classes.keys()), (at) => classes[at]!);
  kernel.calls.put(argument(classes.flatMap((name, at) => [order.indexOf(at), profileTitle(name)])));
  kernel.calls.call('set_classes');
  arranged.set(kernel, made);
}

// Makes the column of a property. The kernel knows the texts and the references, and the other values get the text of their cell here.
function makeProperty(kernel: Kernel, tab: TabId, at: number): void {
  const { property: key, fact } = kernel.columnsOf(tab)[at]!, { call, put, words, text } = kernel.calls;
  call('read_property', place(tab), at);
  const rows = words();
  if (rows.length === 0) return;
  const values = JSON.parse(text()) as Json[];
  put(argument(values.flatMap((value, i) => {
    const cell = propertyCell({ [key]: value }, 0, key, fact, () => ({ kind: 'chips', chips: [], withoutPackage: false })), shown = cellText(cell);
    return shown === '' ? [] : [word(rows, i), cell.kind === 'number' ? NUMBER : TEXT, shown];
  })));
  call('set_property', place(tab), at);
}

// The tables have a column for each of the properties, after their others.
export function showProperties(kernel: Kernel, keys: PropertyKeys): void {
  kernel.addColumns(TAB_IDS.map((tab) => (tab === 'document' ? [] : [...new Set(keys[tab])].sort().map((key) => ({ name: propertyColumnId(key), property: key, fact: tabProperties(tab).get(key) })))));
}

// Gives the number of rows. The functions below are about the rows of the last question.
export function askView(kernel: Kernel, { tab, scope = null, type = '', sort = null, query = '', within = '', filters = {} }: ViewAsk): number {
  const needle = (text: string): string => text.trim().toLowerCase(), order = sort ? columnAt(kernel, tab, sort.column) : NONE, filtered = activeColumns(filters);
  if (tab === 'other') arrangeClasses(kernel);
  kernel.columnsOf(tab).forEach(({ name }, at) => {
    const column = name as ColumnId;
    if (isPropertyColumn(column) && (needle(query) !== '' || needle(within) !== '' || at === order || filtered.includes(column))) makeProperty(kernel, tab, at);
  });
  if (sort) makeRanks(kernel, place(tab), order);
  kernel.calls.put(argument([place(tab), scope ?? NONE, type, order, sort?.direction === 'desc' ? 1 : 0, needle(query), needle(within),
    ...filtered.flatMap((column) => { const { contains, values } = filters[column]!; return [columnAt(kernel, tab, column), needle(contains), values?.length ?? NONE, ...values ?? []]; })]));
  return kernel.calls.call('view');
}

export function shownNodes({ calls }: Kernel): Uint32Array {
  calls.call('shown');
  return calls.words();
}

const rowsIn = ({ calls: { list } }: Kernel): ShownRows => [list(0), list(1), list(2)];

// The key that tabRows of src/model/tables.ts gives a row.
export function keyOf(tab: TabId, [nodes, first, second]: ShownRows, at: number, nameOf: (node: number) => number = (node) => node): string {
  if (tab === 'vulnerabilities') return String(word(first, at));
  const name = nameOf(word(nodes, at));
  return tab === 'relationships' ? `${name}:${word(first, at)}:${word(second, at)}` : String(name);
}

export function shownKeys(kernel: Kernel, tab: TabId, nameOf?: (node: number) => number): string[] {
  kernel.calls.call('shown');
  const rows = rowsIn(kernel);
  return Array.from(rows[0], (_, at) => keyOf(tab, rows, at, nameOf));
}

export function elementAt({ calls }: Kernel, node: number): JsonObject {
  calls.put(wordsAsBytes([node]));
  calls.call('elements');
  return (JSON.parse(calls.text()) as JsonObject[])[0]!;
}

// The first node that has the id, or null.
export function nodeOfId({ calls }: Kernel, id: string | null): number | null {
  if (id === null) return null;
  calls.put(new TextEncoder().encode(id));
  calls.call('defined');
  return calls.words()[0] ?? null;
}

// The first row of the last question that shows the element, or has the key.
export function findRow(kernel: Kernel, tab: TabId, wanted: { node: number } | { key: string }): { at: number; index: number | null; key: string } | null {
  kernel.calls.call('shown');
  const rows = rowsIn(kernel), [nodes] = rows;
  const at = 'node' in wanted ? nodes.indexOf(wanted.node) : nodes.findIndex((_, at) => keyOf(tab, rows, at) === wanted.key);
  if (at < 0) return null;
  const node = word(nodes, at);
  return { at, index: node === NONE ? null : node, key: keyOf(tab, rows, at) };
}

// The number of rows of a tab in a scope.
export const countIn = ({ calls }: Kernel, tab: TabId, scope: number): number => calls.call('count', place(tab), scope);

// The rows of a page, and the parts of the cells of the first `drawn`.
export function rowBatch(kernel: Kernel, from: number, count: number, drawn: number): RowBatch {
  const { call, list, bytes } = kernel.calls;
  call('rows', from, count, drawn);
  return { rows: rowsIn(kernel), ends: list(3), firstEnds: list(4), secondEnds: list(5), numbers: list(6), bytes: bytes().slice() };
}

// `tab` is that of the last question.
export function facetsOf(kernel: Kernel, tab: TabId, column: string): Facet[] {
  const { call, put, list } = kernel.calls, at = columnAt(kernel, tab, column);
  if (isPropertyColumn(column as ColumnId)) makeProperty(kernel, tab, at);
  put(weights());
  call('facets', at);
  const values = textsAt(kernel, list(0)), counts = list(1), identifiers = list(2), ranked = list(3), ranks = ranked.length > 0 ? ranked : ranksOf(values);
  const rankOf = (i: number): number => (values[i] === '' ? NONE : word(ranks, i));
  // Values that the collator holds equal keep the order of the kernel, which is that of the rows.
  return Array.from(values.keys()).sort((a, b) => rankOf(a) - rankOf(b)).map((i) => ({ value: values[i]!, count: word(counts, i), ...((identifiers[i] === 1 || column === 'id') && { identifier: true }) }));
}

// The findings, as the nodes of their vulnerability and product or NONE, and the cells take the place of the ones before, in the state that is shown.
export function giveCells(kernel: Kernel, findings: readonly (readonly [number, number])[], cells: readonly GivenCell[]): void {
  const places = cells.map((cell) => ({ ...cell, tab: place(cell.tab), column: columnAt(kernel, cell.tab, cell.column) }));
  places.sort((a, b) => a.tab - b.tab || a.column - b.column || a.element - b.element);
  kernel.calls.put(argument([findings.length, ...findings.flat(), ...places.flatMap(({ tab, column, element, items }) => items.flatMap(({ shown, value, is = TEXT }) => [tab, column, element, shown, value, is]))]));
  kernel.calls.call('give');
}
