// The rows that the table shows on the kernel.
import type { PagedRows } from './table-pager.ts';
import type { CellSource } from '../model/cell.ts';
import type { MarkedChange } from '../model/diff.ts';
import { cellSource, type ColumnId, type Facet, type Row } from '../model/tables.ts';
import type { GridTab } from '../model/tabs.ts';
import { needle, rowsOf, tableView, type Given, type Kernel, type ViewAsk } from '../kernel/index.ts';

const VERSIONS_DRAWN = 10;

export type Question = Required<ViewAsk> & { tab: GridTab };
interface Shown {
  question: Question;
  rows: PagedRows;
  facets(column: string): readonly Facet[];
  changeCounts(): Readonly<Record<MarkedChange, number>>;
}

const isSame = (a: Question, b: Question): boolean => (Object.keys(a) as (keyof Question)[]).every((part) => a[part] === b[part] || (part === 'query' || part === 'within') && needle(a[part]) === needle(b[part]));

// The grid draws again what is another object, so the rows stay the same one until the question changes. Undo comes back to those of the last VERSIONS_DRAWN versions.
export function kernelRows(side: Kernel, given: () => Given, givenOlder?: Given): (question: Question) => Shown {
  const kept = new Map<number, Shown>();
  // Of the last column that was copied. Not one for each version, because a column can have a text for each file.
  let copied: { rows: PagedRows; column: string; texts: string[] } | null = null;
  return (question) => {
    const { made } = side.facts(), known = kept.get(made);
    if (known && isSame(question, known.question)) return known;
    const view = tableView(side, question), length = view.count();
    let page: { start: number; rows: readonly Row[] } | null = null;
    const rows: PagedRows = {
      length,
      slice(start, end) {
        if (page?.start !== start) page = { start, rows: rowsOf(side, view, start, Math.min(end, length) - start, given(), question.scope, givenOlder) };
        return page.rows;
      },
      texts(column) {
        if (copied?.rows !== rows || copied.column !== column) copied = { rows, column, texts: view.texts(column) };
        return copied.texts;
      },
      sources(column) {
        const found = new Map<number, CellSource>(), STEP = 1000;
        for (let at = 0; at < length; at += STEP) {
          for (const row of rowsOf(side, view, at, Math.min(STEP, length - at), given(), question.scope)) {
            const source = cellSource(row.cells()[column as ColumnId]);
            if (source) found.set(source.index, source);
          }
        }
        return [...found.values()];
      },
    };
    const shown = { question, rows, facets: view.facets, changeCounts: view.changeCounts };
    kept.set(made, shown);
    if (kept.size > VERSIONS_DRAWN) kept.delete(kept.keys().next().value!);
    return shown;
  };
}
