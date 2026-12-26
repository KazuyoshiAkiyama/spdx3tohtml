// The questions of the page to the view of the kernel, and their rows.
import { PAGE_ROWS, type PagedRows } from './table-pager.ts';
import type { Row } from '../model/tables.ts';
import type { GridTab } from '../model/tabs.ts';
import { askView, rowsOf, type Given, type Kernel, type ViewAsk } from '../kernel/index.ts';

const VERSIONS_DRAWN = 10;

export type Question = Required<ViewAsk> & { tab: GridTab };

const isSame = (a: Question, b: Question): boolean => (Object.keys(a) as (keyof Question)[]).every((part) => a[part] === b[part]);

// What was kept last for each of the last VERSIONS_DRAWN versions, by what the kernel made of them. Undo comes back to them.
function lastOfEach<T extends { question: Question }>(side: Kernel, make: (question: Question) => T): (question: Question) => T {
  const kept = new Map<number, T>();
  return (question) => {
    const { made } = side.facts(), known = kept.get(made);
    if (known && isSame(question, known.question)) return known;
    const found = make(question);
    kept.set(made, found);
    if (kept.size > VERSIONS_DRAWN) kept.delete(kept.keys().next().value!);
    return found;
  };
}

export function kernelRows(side: Kernel, given: () => Given) {
  // Each answer of the kernel is about its last question, so whoever reads one asks first.
  const asked = lastOfEach(side, (question) => ({ question, count: askView(side, question) }));
  const ask = (question: Question): number => asked(question).count;
  // The rows stay the same object until the question of the table changes, also when others were asked between.
  const drawn = lastOfEach(side, (question) => {
    const length = ask(question), { made } = side.facts();
    const again = (): void => {
      if (side.facts().made !== made) throw new Error('The cells of these rows were not read before the document changed');
      ask(question);
    };
    const read = (start: number, end: number): readonly Row[] => {
      ask(question);
      return rowsOf(side, question.tab, start, Math.min(end, length) - start, given(), question.scope, again);
    };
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
    return { question, rows };
  });
  return { ask, rowsFor: (question: Question): PagedRows => drawn(question).rows };
}
