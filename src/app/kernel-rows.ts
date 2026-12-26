// The rows that the table shows on the kernel.
import { PAGE_ROWS, type PagedRows } from './table-pager.ts';
import type { Facet, Row } from '../model/tables.ts';
import type { GridTab } from '../model/tabs.ts';
import { rowsOf, tableView, type Given, type Kernel, type ViewAsk } from '../kernel/index.ts';

const VERSIONS_DRAWN = 10;

export type Question = Required<ViewAsk> & { tab: GridTab };
interface Shown {
  question: Question;
  rows: PagedRows;
  facets(column: string): readonly Facet[];
}

const isSame = (a: Question, b: Question): boolean => (Object.keys(a) as (keyof Question)[]).every((part) => a[part] === b[part]);

// The grid draws again what is another object, so the rows stay the same one until the question changes. Undo comes back to those of the last VERSIONS_DRAWN versions.
export function kernelRows(side: Kernel, given: () => Given): (question: Question) => Shown {
  const kept = new Map<number, Shown>();
  return (question) => {
    const { made } = side.facts(), known = kept.get(made);
    if (known && isSame(question, known.question)) return known;
    const view = tableView(side, question), length = view.count();
    const read = (start: number, end: number): readonly Row[] => rowsOf(side, view, start, Math.min(end, length) - start, given(), question.scope);
    let page: { start: number; rows: readonly Row[] } | null = null;
    const rows: PagedRows = {
      length,
      slice(start, end) {
        if (page?.start !== start) page = { start, rows: read(start, end) };
        return page.rows;
      },
      // A page at a time, because the cells of all rows of a large document do not fit in the memory.
      map(use) {
        const found: ReturnType<typeof use>[] = [];
        for (let start = 0; start < length; start += PAGE_ROWS) for (const row of read(start, start + PAGE_ROWS)) found.push(use(row));
        return found;
      },
    };
    const shown = { question, rows, facets: view.facets };
    kept.set(made, shown);
    if (kept.size > VERSIONS_DRAWN) kept.delete(kept.keys().next().value!);
    return shown;
  };
}
