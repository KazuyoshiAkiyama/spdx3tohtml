import { el } from './dom.ts';
import { arrowKeyStops, focusIsLost, tabStopsOf } from './focus.ts';
import type { GridPoint } from './table.ts';

export function inView(at: number, room: number, size: number): number {
  return Math.max(4, room > 0 ? Math.min(at, room - size) : at);
}

// The menus and the dialogs over the table, of which one at a time is open. `status` has the buttons that are drawn again while their box is open.
export function floatingBoxes(owner: Document, body: HTMLElement, status: HTMLElement) {
  const floating = el(owner, 'div', { className: 'table-floating' });
  let closeFloating: (() => void) | null = null;
  let opener: (() => HTMLElement | null) | null = null;

  function viewSize(): { width: number; height: number } {
    const view = owner.defaultView;
    return { width: view?.innerWidth ?? 0, height: view?.innerHeight ?? 0 };
  }

  function dismiss(): boolean {
    if (!closeFloating) return false;
    closeFloating();
    return true;
  }

  function close(): void {
    const back = opener;
    dismiss();
    back?.()?.focus({ preventScroll: true });
  }

  // A long press opens a menu and leaves the focus where it was, such as in the search field.
  function focusedInGrid(): Element | null {
    return body.contains(owner.activeElement) ? owner.activeElement : null;
  }

  function placeMenu(menu: HTMLElement, at: GridPoint): void {
    if (Number.isFinite(at.x) && Number.isFinite(at.y)) {
      const { width, height } = viewSize();
      menu.style.left = `${inView(at.x, width, 232)}px`;
      menu.style.top = `${inView(at.y, height, 24 + 38 * menu.children.length)}px`;
    }
    // The menu can be under the pointer, and a second right click would open the menu of the browser over it.
    menu.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  function float(box: HTMLElement, from: Element | null): void {
    dismiss();
    const role = from instanceof HTMLElement ? from.dataset['role'] : undefined;
    const find = (): HTMLElement | null => {
      if (from instanceof HTMLElement && from.isConnected) return from;
      return role === undefined ? null : status.querySelector<HTMLElement>(`[data-role="${role}"]`);
    };
    const outside = (event: Event): void => {
      if (event.target instanceof Node && box.contains(event.target)) return;
      dismiss();
      // The press moves the focus after this event, unless it hits nothing that takes the focus.
      const done = new AbortController();
      const { signal } = done;
      owner.addEventListener('pointerup', () => {
        done.abort();
        if (focusIsLost(owner)) find()?.focus({ preventScroll: true });
      }, { capture: true, signal });
      // A swipe ends so, and it opens or closes nothing else.
      owner.addEventListener('pointercancel', () => done.abort(), { capture: true, signal });
    };
    if (box.getAttribute('role') === 'menu') arrowKeyStops(box, '[role="menuitem"]', 'column');
    box.addEventListener('keydown', (event) => {
      if (event.key === 'Tab') {
        const stops = tabStopsOf(box).filter((stop) => stop.tabIndex === 0);
        const edge = event.shiftKey ? stops[0] : stops.at(-1);
        if (event.target !== edge) return;
        event.preventDefault();
        (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
        return;
      }
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close();
    });
    opener = find;
    floating.append(box);
    owner.addEventListener('pointerdown', outside, true);
    closeFloating = () => {
      closeFloating = null;
      opener = null;
      owner.removeEventListener('pointerdown', outside, true);
      box.remove();
    };
  }

  return { element: floating, viewSize, dismiss, close, focusedInGrid, placeMenu, float };
}
