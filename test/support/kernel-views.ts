import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { offersValues, propertyColumnId, TAB_CELL_KINDS, tabProperties, type ColumnFilters, type ColumnId } from '../../src/model/tables.ts';
import { graphOf, parseDocument, withGraph, type SpdxDocument } from '../../src/model/document.ts';
import { readFindings } from '../../src/kernel/index.ts';
import { openText, runThrough } from '../../src/kernel/node.ts';
import { indented } from '../fixture.ts';
import { canonical } from '../normalized.ts';
import { GRID_TABS } from '../../src/model/tabs.ts';
import type { Answers, Extra, TableAsk } from './expected.ts';
import { answersOf as answersOfKernel } from './kernel-answers.ts';
import { compareWith } from './kernel-older.ts';
import { compareDetails } from './kernel-details.ts';
import { NEEDLES } from './kernel-documents.ts';
import { answersOf, statementsOf } from './today.ts';
import { tableIndexOf } from '../today/table-index.ts';
import { cpuTime } from './cpu-time.ts';

const MOST_MS = 1000;

// The message has only the first difference, because a whole diff of a large answer takes minutes.
export function same(what: string, today: unknown, kernel: unknown): void {
  if (isDeepStrictEqual(kernel, today)) return;
  const [a, b] = [canonical(today), canonical(kernel)];
  let from = 0;
  while (from < a.length && a[from] === b[from]) from += 1;
  const near = (text: string): string => text.slice(Math.max(0, from - 100), from + 200);
  assert.fail(`${what}\n   today  ${near(a)}\n   kernel ${near(b)}`);
}

// The code of today fills the memory of the same process, and a pause to free it can fall into one call, but not into three.
function timed<T>(what: string, ask: () => T, tries = 3): T {
  const start = cpuTime(), answer = ask(), took = cpuTime() - start;
  if (took > MOST_MS && tries > 1) return timed(what, ask, tries - 1);
  assert.ok(took <= MOST_MS, `${what} takes ${took.toFixed(0)} ms, over ${MOST_MS}`);
  return answer;
}

export function compareViews(name: string, document: SpdxDocument, kernel: Answers, needles: readonly string[] = NEEDLES.filter((_, i) => i % 6 === 1), extra: Extra = {}): void {
  // src/model/ keeps what it made for a document and its elements, and that of all tabs of a large document does not fit in the memory, so each tab gets new ones.
  const openToday = (): Answers => answersOf(withGraph(document, graphOf(document).map((element) => ({ ...element }))), extra);
  let today = openToday();
  // A large document gets fewer needles, filters and columns of properties.
  const isSmall = needles.length === NEEDLES.length;
  const inScope = (['packages', 'files', 'licenses'] as const).flatMap((tab) => { const found = today.rows(tab).flatMap(({ index }) => (index !== null && today.offersScope(index) ? [index] : [])); return [...found.slice(0, 2), ...found.slice(-1)]; });
  const scopes = [...new Set(inScope)];
  for (const scope of scopes) same(`${name}: counts in the scope ${scope}`, today.counts(scope), kernel.counts(scope));
  same(`${name}: Document tab`, canonical(today.documentTab()), canonical(kernel.documentTab()));
  for (const tab of GRID_TABS) {
    today = openToday();
    const old = today.rows(tab), rows = kernel.rows(tab);
    same(`${name}: rows of ${tab}`, old.map(({ key, change }) => [key, change]), rows.map(({ key, change }) => [key, change]));
    // Row by row, and each is dropped after it.
    const compareCells = (keys: readonly string[]): void => {
      const old = [...today.rows(tab, null, keys)].reverse(), rows = [...kernel.rows(tab, null, keys)].reverse();
      let last: number | null = null;
      for (let row = rows.pop(), i = 0; row; row = rows.pop(), i++) {
        const before = old.pop()!;
        // src/model/ keeps each cell that it made, and those of a large document do not fit in the memory.
        if (!isSmall && i % 5 > 0) continue;
        // The rows of a relationship share its properties, which can name as many elements as it has rows.
        if (keys.length > 0 && i > 0 && row.index === last) continue;
        last = row.index;
        same(`${name}: ${tab}, cells of row ${i} with ${keys.length} properties`, canonical(before.cells()), canonical(row.cells()));
      }
    };
    compareCells([]);

    const compare = (ask: TableAsk): void => {
      const label = `${name}: ${tab}, ${JSON.stringify(ask).slice(0, 200)}`;
      same(label, today.view(tab, ask), timed(label, () => kernel.view(tab, ask)));
    };
    const facets = (ask: TableAsk, column: ColumnId): string[] => {
      const label = `${name}: ${tab}, values of ${column}, ${JSON.stringify(ask).slice(0, 200)}`, values = today.facets(tab, ask, column);
      same(label, values, timed(label, () => kernel.facets(tab, ask, column)));
      return values.map(({ value }) => value);
    };
    const texts = (ask: TableAsk, column: ColumnId): void => same(`${name}: ${tab}, copy of ${column}, ${JSON.stringify(ask)}`, today.texts(tab, ask, column), kernel.texts(tab, ask, column));
    const kinds = Object.entries({ ...TAB_CELL_KINDS[tab], ...(extra.before !== undefined && { change: 'change' as const }) }).map(([id, kind]) => ({ id: id as ColumnId, kind }));
    for (const { id: column } of kinds) for (const direction of ['asc', 'desc'] as const) compare({ sort: { column, direction } });
    for (const { id } of kinds) texts({}, id);
    for (const type of ['software_Package', 'software_File', 'Relationship', 'alpha', 'no such type']) compare({ type });
    const keys = [...tabProperties(tab).keys()].filter((_, i) => i % (isSmall ? 5 : 25) === 0), last = keys.at(-1);
    compareCells(keys);
    // src/model/ makes a text for each row, which in a large document do not fit in the memory.
    if (last !== undefined && isSmall) {
      for (const key of keys) texts({ keys }, propertyColumnId(key));
      compare({ keys, query: 'a', sort: { column: propertyColumnId(last), direction: 'desc' } });
      facets({ keys }, propertyColumnId(last));
    }
    for (const scope of scopes) {
      const marks = (answers: Answers): unknown => answers.rows(tab, scope).map(({ key, marked }) => [key, marked]);
      same(`${name}: ${tab} in the scope ${scope}`, marks(today), marks(kernel));
      compare({ scope, query: 'e', sort: { column: 'id', direction: 'desc' } });
    }
    for (const needle of needles) {
      compare({ query: needle });
      compare({ within: needle, sort: { column: 'comment', direction: 'desc' } });
    }
    for (const column of kinds) {
      const { id } = column, values = offersValues(column) ? facets({}, id) : [];
      const tried = [{ contains: 'a', values: null }, { contains: ' 1 ', values: null }, ...(values.length === 0 ? [] : [
        { contains: '', values: values.slice(0, 1) }, { contains: '', values: values.slice(-1) }, { contains: 'e', values: values.filter((_, i) => i % 2 === 0) }, { contains: '', values: [] }, { contains: '', values: [''] },
      ])];
      for (const filter of tried.filter((_, i) => isSmall || i % 3 === 1)) {
        const filters: ColumnFilters = { [id]: filter }, both: TableAsk = { filters: { ...filters, comment: { contains: 'b', values: null } }, query: 'e', sort: { column: 'id', direction: 'desc' } };
        compare({ filters });
        compare(both);
        if (values.length > 0) facets(both, id);
        facets(both, tab === 'files' ? 'kind' : 'id');
      }
    }
  }
}

// Half of a character of two in UTF-16. By decision the kernel reads U+FFFD and counts them, and today's code keeps them, so it gets U+FFFD here.
// Behind an escaped backslash it is no half.
const HALF = /(?<=(?<!\\)(?:\\\\)*)(?:\\ud[89ab]..(?!\\ud[c-f])|(?<!\\ud[89ab]..)\\ud[c-f]..)/gi;

// Compares what the kernel has of a document with today's code: the warnings, the views, the counts and the export.
export function compareDocument(name: string, text: string, extra: Extra = {}): void {
  let inexactNumbers = 0;
  const document = parseDocument(text.replace(HALF, '\ufffd'), { onInexactNumber: () => inexactNumbers++ }), side = openText(text), { given } = runThrough(readFindings(side, statementsOf(extra)));
  const kernel = answersOfKernel(side, { given, ...(extra.before !== undefined && { givenOlder: compareWith(side, extra.before, statementsOf(extra)) }) });
  same(`${name}: warnings`, { replaced: false, halves: text.match(HALF)?.length ?? 0, inexactNumbers }, side.report);
  compareViews(name, document, kernel, graphOf(document).length > 20_000 ? undefined : NEEDLES, extra);
  compareDetails(name, document, side, graphOf(document).map((_, at) => at));
  same(`${name}: counts`, answersOf(document, extra).counts(null), kernel.counts(null));
  same(`${name}: document`, tableIndexOf(document).document, side.facts().document);
  same(`${name}: export`, indented(document), kernel.exported());
}
