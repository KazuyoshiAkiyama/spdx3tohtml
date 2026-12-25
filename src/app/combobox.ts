import type { Lang } from '../html/page.ts';
import { filterCandidates, type Candidate } from '../model/suggest.ts';
import { isRestoringFocus } from './focus.ts';
import { text } from './i18n.ts';

interface ComboboxOptions {
  lang: Lang;
  // Asked for once, when the list first opens.
  candidates: () => readonly Candidate[];
  multiline?: boolean;
  // The list is positioned on the viewport, so the host must not clip or
  // move its fixed children.
  listHost?: HTMLElement;
}

interface ComboboxHandlers {
  enter(): void;
  cancel(): void;
}

export interface Combobox {
  close(): void;
}

const LIST_HEIGHT = 280;
const LIST_MARGIN = 8;
let lists = 0;

export function attachCombobox(input: HTMLInputElement | HTMLTextAreaElement, options: ComboboxOptions, handlers: ComboboxHandlers): Combobox {
  const owner = input.ownerDocument;
  const list = owner.createElement('ul');
  list.className = 'combobox-list';
  list.dataset['role'] = 'combobox-list';
  list.id = `combobox-list-${(lists += 1)}`;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', text(options.lang, 'candidates'));
  list.hidden = true;
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('autocomplete', 'off');

  const multiline = options.multiline === true;
  let values: readonly string[] | undefined;
  const counts = new Map<string, number>();
  let typed = false;
  let shown: readonly string[] = [];
  let items: HTMLElement[] = [];
  let active = -1;

  const isOpen = (): boolean => !list.hidden;

  function highlight(next: number): void {
    active = next;
    items.forEach((item, at) => item.setAttribute('aria-selected', at === active ? 'true' : 'false'));
    const item = items[active];
    if (!item) {
      input.removeAttribute('aria-activedescendant');
      return;
    }
    input.setAttribute('aria-activedescendant', item.id);
    item.scrollIntoView({ block: 'nearest' });
  }

  function place(): void {
    const box = input.getBoundingClientRect();
    const height = owner.defaultView?.innerHeight ?? 0;
    const below = height - box.bottom - LIST_MARGIN;
    const above = box.top - LIST_MARGIN;
    const up = height > 0 && below < Math.min(LIST_HEIGHT, 160) && above > below;
    list.style.left = `${box.left}px`;
    list.style.minWidth = `${box.width}px`;
    list.style.top = up ? '' : `${box.bottom + 2}px`;
    list.style.bottom = up ? `${height - box.top + 2}px` : '';
    list.style.maxHeight = `${Math.max(96, Math.min(LIST_HEIGHT, up ? above : height > 0 ? below : LIST_HEIGHT))}px`;
  }

  function hide(): void {
    if (!isOpen()) return;
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    owner.removeEventListener('scroll', onScroll, true);
    owner.defaultView?.removeEventListener('resize', place);
    highlight(-1);
  }

  function onScroll(event: Event): void {
    if (event.target instanceof Node && list.contains(event.target)) return;
    place();
  }

  function choose(value: string): void {
    input.value = value;
    hide();
    handlers.enter();
  }

  function show(): void {
    if (input.hasAttribute('readonly') || (multiline && input.value.includes('\n'))) {
      hide();
      return;
    }
    if (!values) {
      const candidates = options.candidates();
      values = candidates.map((candidate) => candidate.value);
      for (const candidate of candidates) counts.set(candidate.value, candidate.count);
    }
    const found = filterCandidates(values, typed ? input.value : '');
    shown = found.shown;
    items = shown.map((value, at) => {
      const item = owner.createElement('li');
      item.id = `${list.id}-${at}`;
      item.dataset['role'] = 'combobox-option';
      item.dataset['value'] = value;
      item.setAttribute('role', 'option');
      item.textContent = value;
      const count = counts.get(value) ?? 0;
      if (count > 0) item.dataset['count'] = String(count);
      if (value === input.value) item.classList.add('combobox-current');
      // A press on a candidate must not take the focus from the input.
      item.addEventListener('mousedown', (event) => event.preventDefault());
      item.addEventListener('click', (event) => {
        event.stopPropagation();
        choose(value);
      });
      return item;
    });
    list.replaceChildren(...items);
    if (found.more > 0) {
      const more = owner.createElement('li');
      more.className = 'combobox-more';
      more.dataset['role'] = 'combobox-more';
      more.setAttribute('role', 'presentation');
      more.textContent = text(options.lang, 'candidatesMore', { count: found.more });
      more.addEventListener('mousedown', (event) => event.preventDefault());
      list.append(more);
    }
    highlight(-1);
    if (items.length === 0) {
      hide();
      return;
    }
    if (!list.isConnected) (options.listHost ?? input.parentElement)?.append(list);
    place();
    if (isOpen()) return;
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    owner.addEventListener('scroll', onScroll, true);
    owner.defaultView?.addEventListener('resize', place);
  }

  input.addEventListener('focus', () => {
    typed = false;
    if (!isRestoringFocus()) show();
  });
  input.addEventListener('input', () => {
    typed = true;
    show();
  });
  input.addEventListener('blur', hide);
  (input as HTMLElement).addEventListener('keydown', (event) => {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        if (input.hasAttribute('readonly') || (multiline && !isOpen())) return;
        event.preventDefault();
        if (!isOpen()) {
          show();
          return;
        }
        const step = event.key === 'ArrowDown' ? 1 : -1;
        const from = active < 0 && step < 0 ? 0 : active;
        highlight((from + step + items.length) % items.length);
        return;
      }
      case 'Enter': {
        const chosen = isOpen() ? shown[active] : undefined;
        if (multiline && chosen === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        if (chosen !== undefined) input.value = chosen;
        hide();
        handlers.enter();
        return;
      }
      case 'Escape':
        if (multiline && !isOpen()) return;
        event.preventDefault();
        event.stopPropagation();
        if (isOpen()) hide();
        else handlers.cancel();
        return;
      default:
    }
  });

  return {
    close() {
      hide();
      list.remove();
    },
  };
}
