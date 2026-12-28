import type { Lang } from '../html/page.ts';
import type { CellSource } from '../model/cell.ts';
import type { Row } from '../model/tables.ts';
import { action, el } from './dom.ts';
import { text } from './i18n.ts';

const PAGE_ROWS = 1000;

export const NO_ROWS: PagedRows = { length: 0, slice: () => [], texts: () => [], sources: () => [] };

export interface PagedRows {
  readonly length: number;
  slice(start: number, end: number): readonly Row[];
  // The texts of a column in all rows.
  texts(column: string): readonly string[];
  // The properties that a column shows in all rows, each once.
  sources(column: string): readonly CellSource[];
}

export interface TablePager {
  readonly element: HTMLElement;
  rows(list: PagedRows): readonly Row[];
  turnToRow(list: PagedRows, at: number): void;
  turnBy(list: PagedRows, step: 1 | -1): boolean;
  reset(): void;
  draw(lang: Lang, list: PagedRows): void;
}

export const pageCount = (list: PagedRows): number => Math.max(1, Math.ceil(list.length / PAGE_ROWS));

export function tablePager(owner: Document, turned: () => void): TablePager {
  let page = 0;
  const shownPage = (list: PagedRows): number => Math.min(page, pageCount(list) - 1);
  let current = NO_ROWS;
  const element = el(owner, 'span', { className: 'table-pager', dataRole: 'table-pager' });
  element.setAttribute('role', 'group');
  const previous = action(owner, 'page-previous', '‹', () => turnTo(current, shownPage(current) - 1));
  const field = el(owner, 'input', { className: 'page-number', dataRole: 'page-number' });
  field.type = 'number';
  field.min = '1';
  const of = el(owner, 'span', { className: 'page-count' });
  const next = action(owner, 'page-next', '›', () => turnTo(current, shownPage(current) + 1));
  element.append(previous, field, of, next);

  function turnTo(list: PagedRows, wanted: number): void {
    page = Math.max(0, Math.min(wanted, pageCount(list) - 1));
    turned();
  }
  field.addEventListener('change', () => {
    if (/^\d+$/.test(field.value)) turnTo(current, Number(field.value) - 1);
    else field.value = String(shownPage(current) + 1);
  });

  return {
    element,
    rows(list) {
      const at = shownPage(list);
      return list.slice(at * PAGE_ROWS, (at + 1) * PAGE_ROWS);
    },
    turnToRow(list, at) {
      const wanted = Math.floor(at / PAGE_ROWS);
      if (wanted !== shownPage(list)) turnTo(list, wanted);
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
