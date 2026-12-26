import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { offersValues, propertyColumnId, TAB_CELL_KINDS, tabProperties, type ColumnFilters, type ColumnId } from '../../src/model/tables.ts';
import { graphOf, parseDocument } from '../../src/model/document.ts';
import { tableIndexOf } from '../../src/model/table-index.ts';
import { openText } from '../../src/kernel/node.ts';
import { indented } from '../fixture.ts';
import { canonical } from '../normalized.ts';
import { GRID_TABS } from '../../src/model/tabs.ts';
import type { Answers, TableAsk } from './expected.ts';
import { answersOf as answersOfKernel } from './kernel-answers.ts';
import { NEEDLES } from './kernel-documents.ts';
import { answersOf } from './today.ts';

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

function timed<T>(what: string, ask: () => T): T {
  const start = performance.now(), answer = ask(), took = performance.now() - start;
  assert.ok(took <= MOST_MS, `${what} takes ${took.toFixed(0)} ms, over ${MOST_MS}`);
  return answer;
}

// Compares cells, order, search, filters and their values of each tab.
export function compareViews(name: string, today: Answers, kernel: Answers, needles: readonly string[] = NEEDLES.filter((_, i) => i % 6 === 1)): void {
  const inScope = (['packages', 'files', 'licenses'] as const).flatMap((tab) => { const found = today.rows(tab).flatMap(({ index }) => (index !== null && today.offersScope(index) ? [index] : [])); return [...found.slice(0, 2), ...found.slice(-1)]; });
  const scopes = [...new Set(inScope)];
  for (const scope of scopes) same(`${name}: counts in the scope ${scope}`, today.counts(scope), kernel.counts(scope));
  same(`${name}: Document tab`, canonical(today.documentTab()), canonical(kernel.documentTab()));
  for (const tab of GRID_TABS) {
    const old = today.rows(tab), rows = kernel.rows(tab);
    same(`${name}: rows of ${tab}`, old.map(({ key }) => key), rows.map(({ key }) => key));
    rows.forEach((row, i) => same(`${name}: ${tab}, cells of row ${i}`, canonical(old[i]!.cells()), canonical(row.cells())));

    const compare = (ask: TableAsk): void => {
      const label = `${name}: ${tab}, ${JSON.stringify(ask).slice(0, 200)}`;
      same(label, today.view(tab, ask), timed(label, () => kernel.view(tab, ask)));
    };
    const facets = (ask: TableAsk, column: ColumnId): string[] => {
      const label = `${name}: ${tab}, values of ${column}, ${JSON.stringify(ask).slice(0, 200)}`, values = today.facets(tab, ask, column);
      same(label, values, timed(label, () => kernel.facets(tab, ask, column)));
      return values.map(({ value }) => value);
    };
    const kinds = Object.entries(TAB_CELL_KINDS[tab]).map(([id, kind]) => ({ id: id as ColumnId, kind }));
    for (const { id: column } of kinds) for (const direction of ['asc', 'desc'] as const) compare({ sort: { column, direction } });
    for (const type of ['software_Package', 'software_File', 'Relationship', 'alpha', 'no such type']) compare({ type });
    const keys = [...tabProperties(tab).keys()].filter((_, i) => i % 5 === 0), last = keys.at(-1);
    same(`${name}: ${tab}, properties`, canonical(today.rows(tab, null, keys).map((row) => row.cells())), canonical(kernel.rows(tab, null, keys).map((row) => row.cells())));
    if (last !== undefined) {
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
      for (const filter of tried) {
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
export function compareDocument(name: string, text: string): void {
  let inexactNumbers = 0;
  const document = parseDocument(text.replace(HALF, '\ufffd'), { onInexactNumber: () => inexactNumbers++ }), side = openText(text), kernel = answersOfKernel(side);
  same(`${name}: warnings`, { replaced: false, halves: text.match(HALF)?.length ?? 0, inexactNumbers }, side.report);
  compareViews(name, answersOf(document), kernel, graphOf(document).length > 20_000 ? undefined : NEEDLES);
  same(`${name}: counts`, answersOf(document).counts(null), kernel.counts(null));
  same(`${name}: document`, tableIndexOf(document).document, side.facts().document);
  same(`${name}: export`, indented(document), kernel.exported());
}
