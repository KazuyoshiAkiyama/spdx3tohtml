// The questions of the page to the view of the kernel, and their rows.
import type { PagedRows } from '../../src/app/table-pager.ts';
import type { Row } from '../../src/model/tables.ts';
import type { GridTab } from '../../src/model/tabs.ts';
import type { Kernel, ViewAsk } from '../kernel.ts';
import { rowsOf, type Given } from '../rows.ts';

const VERSIONS_DRAWN = 10;

export type Question = Required<ViewAsk> & { tab: GridTab };

export function kernelRows(side: Kernel, given: () => Given): (question: Question) => PagedRows {
  // The last question to what the kernel made of each of the last VERSIONS_DRAWN versions, and its rows, which stay the same object until the question changes. Undo comes back to them.
  const answers = new Map<number, { question: Question; rows: PagedRows }>();
  return (question) => {
    const { made } = side.facts(), known = answers.get(made);
    if (known && (Object.keys(question) as (keyof Question)[]).every((part) => question[part] === known.question[part])) return known.rows;
    const { shown } = side.view(question);
    let page: { start: number; rows: readonly Row[] } | null = null;
    const rows: PagedRows = {
      length: shown,
      slice(start, end) {
        if (page?.start !== start) {
          const count = Math.min(end, shown) - start;
          page = { start, rows: rowsOf(side, question.tab, start, count, given()) };
        }
        return page.rows;
      },
    };
    answers.set(made, { question, rows });
    if (answers.size > VERSIONS_DRAWN) answers.delete(answers.keys().next().value!);
    return rows;
  };
}
