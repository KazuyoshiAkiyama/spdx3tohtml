import type { Lang } from '../html/page.ts';
import type { Row } from '../model/tables.ts';
import { button, el } from './dom.ts';
import { text } from './i18n.ts';

export const PAGE_ROWS = 1000;

export type NotReadYet = null;

// An array of rows, or rows that a document past the heap guard reads: slice gives NotReadYet until they are read, then the list calls its change callback.
export interface RowList {
  readonly length: number;
  slice(start: number, end: number): readonly Row[] | NotReadYet;
  findIndex(test: (row: Row) => boolean): number;
}

export interface TablePager {
  readonly element: HTMLElement;
  rows(list: RowList): readonly Row[] | NotReadYet;
  turnToRow(list: RowList, test: (row: Row) => boolean): Row | undefined;
  turnBy(list: RowList, step: 1 | -1): boolean;
  reset(): void;
  draw(lang: Lang, list: RowList): void;
}

export const pageCount = (list: RowList): number => Math.max(1, Math.ceil(list.length / PAGE_ROWS));

export function tablePager(owner: Document, turned: () => void): TablePager {
  let page = 0;
  let read: { list: RowList; page: number; rows: readonly Row[] } | null = null;
  const shownPage = (list: RowList): number => Math.min(page, pageCount(list) - 1);
  let current: RowList = [];
  const element = el(owner, 'span', { className: 'table-pager' });
  element.dataset['role'] = 'table-pager';
  element.setAttribute('role', 'group');
  const previous = button(owner, '‹', 'action');
  previous.dataset['role'] = 'page-previous';
  const field = el(owner, 'input', { className: 'page-number' });
  field.dataset['role'] = 'page-number';
  field.type = 'number';
  field.min = '1';
  const of = el(owner, 'span', { className: 'page-count' });
  const next = button(owner, '›', 'action');
  next.dataset['role'] = 'page-next';
  element.append(previous, field, of, next);

  function turnTo(list: RowList, wanted: number): void {
    page = Math.max(0, Math.min(wanted, pageCount(list) - 1));
    turned();
  }
  previous.addEventListener('click', () => turnTo(current, shownPage(current) - 1));
  next.addEventListener('click', () => turnTo(current, shownPage(current) + 1));
  field.addEventListener('change', () => {
    if (/^\d+$/.test(field.value)) turnTo(current, Number(field.value) - 1);
    else field.value = String(shownPage(current) + 1);
  });

  function rows(list: RowList): readonly Row[] | NotReadYet {
    const at = shownPage(list);
    if (read?.list === list && read.page === at) return read.rows;
    const shown = list.slice(at * PAGE_ROWS, (at + 1) * PAGE_ROWS);
    // A list past the heap guard keeps the page it holds, so only an array, whose slice is new each time, is kept here.
    if (shown !== null && Array.isArray(list)) read = { list, page: at, rows: shown };
    return shown;
  }

  return {
    element,
    rows,
    turnToRow(list, test) {
      const at = list.findIndex(test);
      if (at < 0) return undefined;
      if (Math.floor(at / PAGE_ROWS) !== shownPage(list)) turnTo(list, Math.floor(at / PAGE_ROWS));
      return rows(list)?.[at % PAGE_ROWS];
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
