import type { Lang } from '../html/page.ts';
import { wholeText, type ColumnId, type Row } from '../model/tables.ts';
import { action, el } from './dom.ts';
import { text } from './i18n.ts';

export const PAGE_ROWS = 1000;

export type PageRows = readonly Row[] | 'reading' | 'failed';

export interface PagedRows {
  readonly length: number;
  slice(start: number, end: number, changed: () => void): PageRows;
  // The texts of a column in all rows, where every row can be read at once.
  texts?(column: string): readonly string[];
}

export type RowList = readonly Row[] | PagedRows;

export const wholeRows = (list: RowList): readonly Row[] | null => (Array.isArray(list) ? list : null);
export function columnTexts(list: RowList): ((column: string) => readonly string[]) | null {
  const all = wholeRows(list);
  return all ? (column) => all.map((row) => wholeText(row.cells()[column as ColumnId])) : (list as PagedRows).texts ?? null;
}

export interface TablePager {
  readonly element: HTMLElement;
  rows(list: RowList): PageRows;
  turnToRow(list: RowList, test: (row: Row) => boolean): Row | undefined;
  turnBy(list: RowList, step: 1 | -1): boolean;
  reset(): void;
  draw(lang: Lang, list: RowList): void;
}

export const pageCount = (list: RowList): number => Math.max(1, Math.ceil(list.length / PAGE_ROWS));

export function tablePager(owner: Document, changed: (why: 'turn' | 'read') => void): TablePager {
  let page = 0;
  let cached: { list: readonly Row[]; page: number; rows: readonly Row[] } | null = null;
  const shownPage = (list: RowList): number => Math.min(page, pageCount(list) - 1);
  let current: RowList = [];
  const element = el(owner, 'span', { className: 'table-pager', dataRole: 'table-pager' });
  element.setAttribute('role', 'group');
  const previous = action(owner, 'page-previous', '‹', () => turnTo(current, shownPage(current) - 1));
  const field = el(owner, 'input', { className: 'page-number', dataRole: 'page-number' });
  field.type = 'number';
  field.min = '1';
  const of = el(owner, 'span', { className: 'page-count' });
  const next = action(owner, 'page-next', '›', () => turnTo(current, shownPage(current) + 1));
  element.append(previous, field, of, next);

  function turnTo(list: RowList, wanted: number): void {
    page = Math.max(0, Math.min(wanted, pageCount(list) - 1));
    changed('turn');
  }
  field.addEventListener('change', () => {
    if (/^\d+$/.test(field.value)) turnTo(current, Number(field.value) - 1);
    else field.value = String(shownPage(current) + 1);
  });

  function rows(list: RowList): PageRows {
    const at = shownPage(list);
    const all = wholeRows(list);
    if (!all) return list.slice(at * PAGE_ROWS, (at + 1) * PAGE_ROWS, () => changed('read'));
    if (cached?.list !== all || cached.page !== at) cached = { list: all, page: at, rows: all.slice(at * PAGE_ROWS, (at + 1) * PAGE_ROWS) };
    return cached.rows;
  }

  return {
    element,
    rows,
    // shortcut: turnToRow finds no row in PagedRows, whose rows are known only once their page is read. Upgrade when a selection has to turn the table of a large document.
    turnToRow(list, test) {
      const all = wholeRows(list);
      const at = all?.findIndex(test) ?? -1;
      if (!all || at < 0) return undefined;
      if (Math.floor(at / PAGE_ROWS) !== shownPage(list)) turnTo(list, Math.floor(at / PAGE_ROWS));
      return all[at];
    },
    turnBy(list, step) {
      const at = shownPage(list) + step;
      if (at < 0 || at >= pageCount(list)) return false;
      turnTo(list, at);
      return true;
    },
    reset() {
      page = 0;
    },
    draw(lang, list) {
      current = list;
      const pages = pageCount(list);
      const at = shownPage(list);
      element.setAttribute('aria-label', text(lang, 'pageLabel'));
      previous.setAttribute('aria-label', text(lang, 'pagePrevious'));
      previous.title = text(lang, 'pagePrevious');
      next.setAttribute('aria-label', text(lang, 'pageNext'));
      next.title = text(lang, 'pageNext');
      field.setAttribute('aria-label', text(lang, 'pageLabel'));
      field.max = String(pages);
      field.value = String(at + 1);
      of.textContent = text(lang, 'pageOf', { pages: new Intl.NumberFormat(lang).format(pages) });
      const lost = [previous, next].find((control) => control === owner.activeElement);
      previous.disabled = at === 0;
      next.disabled = at === pages - 1;
      if (lost?.disabled) field.focus();
    },
  };
}
