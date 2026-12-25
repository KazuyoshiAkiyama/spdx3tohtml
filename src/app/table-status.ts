import type { Lang } from '../html/page.ts';
import { MARKED_CHANGES, type MarkedChange } from '../model/diff.ts';
import { activeColumns, type ColumnId } from '../model/tables.ts';
import type { GridTab } from '../model/tabs.ts';
import { CHANGE_LABEL } from './cells.ts';
import { action, el } from './dom.ts';
import { text, type CopyKey } from './i18n.ts';
import { iconButton } from './icons.ts';
import { pageCount, type PageRows, type TablePager } from './table-pager.ts';
import type { ScopeName, TablePageHandlers, TablePageModel } from './table-page.ts';

const READ_NOTE = { reading: 'readingRows', failed: 'pageFailed' } as const satisfies Record<Extract<PageRows, string>, CopyKey>;

const CHANGE_ROLE = { added: 'show-added', removed: 'show-removed', changed: 'show-changed' } as const satisfies Record<MarkedChange, string>;

export function scopeChip(owner: Document, lang: Lang, scope: ScopeName, onClear: () => void): HTMLElement {
  const chip = el(owner, 'span', { className: 'scope-chip', dataRole: 'scope-chip' });
  const label = el(owner, 'span', { text: text(lang, scope.package ? 'scopeLabel' : 'scopeLabelElement', { name: scope.name }) });
  const clear = action(owner, 'scope-clear', '×', onClear, 'scope-clear');
  const hint = text(lang, scope.package ? 'clearScope' : 'clearScopeElement');
  clear.setAttribute('aria-label', hint);
  clear.title = hint;
  chip.append(label, clear);
  return chip;
}

interface ColumnControls {
  hiddenOf(tab: GridTab): ReadonlySet<ColumnId>;
  pick(tab: GridTab, anchor: HTMLElement): void;
}

interface TableStatus {
  readonly element: HTMLElement;
  draw(next: TablePageModel, read: PageRows): void;
}

export function tableStatus(owner: Document, pager: TablePager, handlers: Pick<TablePageHandlers, 'search' | 'searchNow' | 'clearScope' | 'clearFilters' | 'filter' | 'add' | 'editing'>, columns: ColumnControls): TableStatus {
  const status = el(owner, 'div', { className: 'table-status' });
  const statusLead = el(owner, 'span', { className: 'table-status-part' });
  const statusBreadcrumb = el(owner, 'span', { className: 'table-status-part' });
  const search = el(owner, 'input', { className: 'table-search', dataRole: 'table-search' });
  search.type = 'search';
  search.addEventListener('input', (event) => {
    if ('isComposing' in event && event.isComposing === true) return;
    handlers.search(search.value);
  });
  let composing = false;
  search.addEventListener('compositionstart', () => {
    composing = true;
  });
  search.addEventListener('compositionend', () => {
    composing = false;
    handlers.search(search.value);
  });
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) handlers.searchNow(search.value);
    if (event.key !== 'Escape' || search.value === '') return;
    event.stopPropagation();
    search.value = '';
    handlers.search('');
  });
  status.append(statusLead, search, statusBreadcrumb);

  function draw(next: TablePageModel, read: PageRows): void {
    statusLead.replaceChildren();
    statusBreadcrumb.replaceChildren();
    search.hidden = next.tab === 'document';
    search.placeholder = text(next.lang, 'tableSearch');
    search.setAttribute('aria-label', text(next.lang, 'tableSearch'));
    search.title = text(next.lang, 'tableSearchHint');
    if (!composing && search.value !== next.search) search.value = next.search;
    if (next.scope !== null) statusLead.append(scopeChip(owner, next.lang, next.scope, handlers.clearScope));
    const paged = next.tab !== 'document' && pageCount(next.rows) > 1;
    if (!paged) pager.element.remove();
    else if (pager.element.nextSibling !== statusBreadcrumb) statusBreadcrumb.before(pager.element);
    if (next.tab === 'document') return;
    pager.draw(next.lang, next.rows);
    const shown = el(owner, 'p', { dataRole: 'table-shown', text: text(next.lang, 'showing', { shown: next.rows.length, total: next.total }) });
    statusLead.append(shown);
    if (typeof read === 'string') {
      const note = el(owner, 'span', { dataRole: `table-${read}`, text: text(next.lang, READ_NOTE[read]) });
      statusLead.append(note);
    }
    if (next.diff !== null) statusLead.append(changeSwitch(next, next.diff));
    if (activeColumns(next.filters).length > 0) {
      statusLead.append(action(owner, 'filters-clear', text(next.lang, 'clearFilters'), handlers.clearFilters, 'action filters-clear'));
    }
    const tab = next.tab;
    const hint = text(next.lang, 'columnsPickHint');
    const open = iconButton(owner, 'columns', hint);
    open.classList.add('action', 'columns-open');
    open.dataset['role'] = 'columns-open';
    open.setAttribute('aria-haspopup', 'dialog');
    open.addEventListener('click', () => columns.pick(tab, open));
    statusLead.append(open);
    if (handlers.editing()) {
      const add = iconButton(owner, 'plus', text(next.lang, 'addRow'));
      add.classList.add('action');
      add.dataset['role'] = 'table-add';
      add.addEventListener('click', () => handlers.add(tab));
      statusLead.append(add);
    }
    const hidden = columns.hiddenOf(tab).size;
    if (hidden === 0) return;
    const count = el(owner, 'span', { className: 'columns-hidden', dataRole: 'columns-hidden', text: text(next.lang, 'columnsHidden', { count: hidden }) });
    statusBreadcrumb.append(count);
  }

  function changeSwitch(next: TablePageModel, diff: NonNullable<TablePageModel['diff']>): HTMLElement {
    const group = el(owner, 'span', { className: 'change-switch', dataRole: 'change-switch' });
    group.setAttribute('role', 'group');
    const base = el(owner, 'span', { className: 'diff-base', dataRole: 'diff-base', text: text(next.lang, 'comparedWith', { name: diff.oldName }) });
    base.title = base.textContent;
    group.setAttribute('aria-label', base.textContent);
    group.append(base);
    const chosen = next.filters.change?.values ?? [];
    const number = new Intl.NumberFormat(next.lang);
    for (const change of MARKED_CHANGES) {
      const on = chosen.includes(change);
      const label = `${text(next.lang, CHANGE_LABEL[change])} ${number.format(diff.counts[change])}`;
      const toggle = action(owner, CHANGE_ROLE[change], label, () => {
        const values = on ? chosen.filter((value) => value !== change) : [...chosen, change];
        handlers.filter('change', values.length === 0 ? null : { contains: next.filters.change?.contains ?? '', values });
      }, 'action change-mark');
      toggle.dataset['change'] = change;
      toggle.setAttribute('aria-pressed', on ? 'true' : 'false');
      toggle.title = text(next.lang, 'changeToggle');
      group.append(toggle);
    }
    return group;
  }

  return { element: status, draw };
}
