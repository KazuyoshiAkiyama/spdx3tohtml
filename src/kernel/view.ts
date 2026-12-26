// The questions about the rows of a tab, which kernel/src/view.rs answers.
import { TAB_IDS, type TabId } from '../model/tabs.ts';
import { activeColumns, type ColumnFilters, type Facet, type TableSort } from '../model/tables.ts';
import { argument, NONE, utf8, word, wordsAsBytes, type Kernel } from './kernel.ts';

export interface ViewAsk {
  tab: TabId;
  sort?: TableSort | null;
  query?: string;
  within?: string;
  filters?: ColumnFilters;
}

// The lists of `View::rows` in kernel/src/view.rs, and the texts of the parts.
interface RowBatch {
  rows: Uint32Array;
  ends: Uint32Array;
  firstEnds: Uint32Array;
  secondEnds: Uint32Array;
  numbers: Uint32Array;
  bytes: Uint8Array;
}

// Cells that only JS can compute. An item has a value that begins the shown text.
export interface GivenCell {
  tab: TabId;
  column: string;
  element: number;
  items: readonly { shown: string; value: string }[];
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

// The place of each text in the order. Texts that the collator holds equal share one.
function ranksOf(texts: readonly string[]): Uint32Array {
  const sorted = texts.map((text, at) => ({ text, at })).sort((a, b) => ORDER.compare(a.text, b.text)), ranks = new Uint32Array(texts.length);
  sorted.forEach(({ text, at }, i) => { const before = sorted[i - 1]; ranks[at] = before && ORDER.compare(before.text, text) === 0 ? word(ranks, before.at) : i; });
  return ranks;
}

const place = (tab: TabId): number => TAB_IDS.indexOf(tab);

function columnAt(kernel: Kernel, tab: TabId, column: string): number {
  const at = kernel.columnsOf(tab).findIndex(({ name }) => name === column);
  if (at < 0) throw new Error(`The kernel has no column ${column} in ${tab}`);
  return at;
}

// The texts of an answer by their ends.
function textsAt({ calls }: Kernel, ends: Uint32Array): string[] {
  const from = calls.bytes();
  return Array.from(ends, (end, i) => utf8.decode(from.subarray(i === 0 ? 0 : ends[i - 1], end)));
}

function makeRanks(kernel: Kernel, tab: number, column: number): void {
  const { call, put, words } = kernel.calls;
  put(weights());
  call('rank', tab, column);
  const ends = words();
  if (ends.length === 0) return;
  put(wordsAsBytes(ranksOf(textsAt(kernel, ends))));
  call('set_ranks', tab, column);
}

// Gives the number of rows. The functions below are about the rows of the last question.
export function askView(kernel: Kernel, { tab, sort = null, query = '', within = '', filters = {} }: ViewAsk): number {
  const needle = (text: string): string => text.trim().toLowerCase(), order = sort ? columnAt(kernel, tab, sort.column) : NONE;
  if (sort) makeRanks(kernel, place(tab), order);
  kernel.calls.put(argument([place(tab), order, sort?.direction === 'desc' ? 1 : 0, needle(query), needle(within),
    ...activeColumns(filters).flatMap((column) => { const { contains, values } = filters[column]!; return [columnAt(kernel, tab, column), needle(contains), values?.length ?? NONE, ...values ?? []]; })]));
  return kernel.calls.call('view');
}

export function shownNodes({ calls }: Kernel): Uint32Array {
  calls.call('shown');
  return calls.words();
}

export function rowBatch({ calls: { call, list, bytes } }: Kernel, from: number, count: number): RowBatch {
  call('rows', from, count);
  return { rows: list(0), ends: list(1), firstEnds: list(2), secondEnds: list(3), numbers: list(4), bytes: bytes().slice() };
}

// `tab` is that of the last question.
export function facetsOf(kernel: Kernel, tab: TabId, column: string): Facet[] {
  const { call, put, list } = kernel.calls;
  put(weights());
  call('facets', columnAt(kernel, tab, column));
  const values = textsAt(kernel, list(0)), counts = list(1), identifiers = list(2), ranked = list(3), ranks = ranked.length > 0 ? ranked : ranksOf(values);
  const rankOf = (i: number): number => (values[i] === '' ? NONE : word(ranks, i));
  // Values that the collator holds equal keep the order of the kernel, which is that of the rows.
  return Array.from(values.keys()).sort((a, b) => rankOf(a) - rankOf(b)).map((i) => ({ value: values[i]!, count: word(counts, i), ...(identifiers[i] === 1 && { identifier: true }) }));
}

// The cells take the place of the ones before, in the state that is shown.
export function giveCells(kernel: Kernel, cells: readonly GivenCell[]): void {
  const places = cells.map((cell) => ({ ...cell, tab: place(cell.tab), column: columnAt(kernel, cell.tab, cell.column) }));
  places.sort((a, b) => a.tab - b.tab || a.column - b.column || a.element - b.element);
  kernel.calls.put(argument(places.flatMap(({ tab, column, element, items }) => items.flatMap(({ shown, value }) => [tab, column, element, shown, value]))));
  kernel.calls.call('give');
}
