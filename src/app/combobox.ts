import type { Lang } from '../html/page.ts';
import { filterCandidates, type Candidate } from '../model/suggest.ts';
import { text } from './i18n.ts';

export interface ComboboxOptions {
  lang: Lang;
  // The values to offer, in the order to list them. A candidate that the
  // document already stores shows how many times.
  candidates: readonly Candidate[];
  // The field is a text of several lines. Enter then belongs to the text
  // unless a candidate is highlighted, the arrow keys belong to it while the
  // list is closed, and so does Escape. The list stays closed while the text
  // has more than one line.
  multiline?: boolean;
  // Where the list is drawn. It is positioned on the viewport, so the host
  // must not clip or move its fixed children. Without one the list follows
  // the input in the page.
  listHost?: HTMLElement;
}

export interface ComboboxHandlers {
  // Enter, or a chosen candidate. The input holds the value.
  enter(): void;
  // Escape while the list is closed. A text of several lines does not hear it.
  cancel(): void;
}

export interface Combobox {
  // Removes the list. The input stays with its owner.
  close(): void;
}

const LIST_HEIGHT = 280;
const LIST_MARGIN = 8;
let lists = 0;

// Turns a text input into a combobox: the input, and a list of candidates
// that the typed text narrows. The list is an aid, so the input takes any
// text. Until the person types, the list shows every candidate, whatever the
// input holds. Up and Down move the highlight, Enter chooses the highlighted
// candidate, a click chooses one, and Escape closes the list. The owner hears
// Enter and Escape through the handlers, and it reads a lost focus itself.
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
  const values = options.candidates.map((candidate) => candidate.value);
  const counts = new Map(options.candidates.map((candidate) => [candidate.value, candidate.count]));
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
    if (typeof item.scrollIntoView === 'function') item.scrollIntoView({ block: 'nearest' });
  }

  // Puts the list under the input, or above it where the room below is short.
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

  // The list follows its input when a pane or the page scrolls.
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
    const found = filterCandidates(values, typed ? input.value : '');
    shown = found.shown;
    items = shown.map((value, at) => {
      const item = owner.createElement('li');
      item.id = `${list.id}-${at}`;
      item.dataset['role'] = 'combobox-option';
      item.dataset['value'] = value;
      item.setAttribute('role', 'option');
      item.textContent = value;
      // The count is drawn by the style sheet, so the text stays the value.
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
    show();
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
