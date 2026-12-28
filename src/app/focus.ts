const STOPS = 'a[href], button, input, select, textarea, [tabindex]';
const TEXT = 'textarea, input:not([type="checkbox"])';
const REGIONS = '#toolbar, #details-panel, #validation, .table-status, .graph-toolbar, .popup-host, .legend-host, .empty-host, #packages-view, .view-notice';

let restoringFocus = false;

export function isRestoringFocus(): boolean {
  return restoringFocus;
}

function usable(node: HTMLElement): boolean {
  return node.isConnected && !node.matches(':disabled') && node.getClientRects().length > 0;
}

export function tabStopsOf(region: Element, selector = STOPS): HTMLElement[] {
  return [...region.querySelectorAll<HTMLElement>(selector)].filter(usable);
}

const signOf = (node: HTMLElement): string => `${node.tagName} ${JSON.stringify(node.dataset)}`;

// A redraw replaces the controls of a region. This finds the control again: by
// its data attributes, then by the property that it edits, then by its place.
// A place never gives a text field, which would open the keyboard of a phone.
export function rememberFocusTarget(node: HTMLElement): () => HTMLElement | null {
  const region = node.closest(REGIONS);
  const sign = signOf(node);
  const key = node.dataset['key'];
  const at = region ? tabStopsOf(region).indexOf(node) : -1;
  return () => {
    if (usable(node)) return node;
    if (!region) return null;
    const stops = tabStopsOf(region);
    const same = stops.find((stop) => signOf(stop) === sign) ?? (key === undefined ? undefined : stops.find((stop) => stop.dataset['key'] === key));
    return same ?? stops.slice(0, at + 1).reverse().concat(stops.slice(at + 1)).find((stop) => !stop.matches(TEXT)) ?? null;
  };
}

export function restoreFocus(node: HTMLElement | null, options?: FocusOptions): void {
  restoringFocus = true;
  node?.focus(options);
  restoringFocus = false;
}

// Ends the typing in the field that has the focus, so that its value counts.
export function commitField(owner: Document): void {
  const active = owner.activeElement;
  if (!(active instanceof HTMLElement) || !isTextTarget(active)) return;
  const find = rememberFocusTarget(active);
  active.blur();
  restoreFocus(find());
}

export function focusIsFree(view: Element): boolean {
  const active = view.ownerDocument.activeElement;
  return !active || active === view.ownerDocument.body || view.contains(active);
}

export function focusIsLost(owner: Document): boolean {
  const active = owner.activeElement;
  if (active === undefined) return false;
  return !(active instanceof HTMLElement) || active === owner.body || !usable(active);
}

// Its keys are for the text, and not for the page.
export function isTextTarget(target: EventTarget | null): boolean {
  if (!target || !('tagName' in target) || typeof target.tagName !== 'string') return false;
  if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
  return 'isContentEditable' in target && target.isContentEditable === true;
}

const STEPS: Readonly<Record<'row' | 'column', Readonly<Record<string, 1 | -1>>>> = {
  row: { ArrowRight: 1, ArrowLeft: -1 },
  column: { ArrowDown: 1, ArrowUp: -1 },
};

// The box is one stop of the Tab key. The arrow keys, Home and End move inside it.
export function arrowKeyStops(box: HTMLElement, selector: string, axis: 'row' | 'column'): void {
  const only = (chosen: Element | null | undefined): void => {
    for (const stop of box.querySelectorAll<HTMLElement>(selector)) stop.tabIndex = stop === chosen ? 0 : -1;
  };
  only(box.querySelector(`${selector.split(', ').map((part) => `${part}[aria-selected="true"]`).join(', ')}`) ?? box.querySelector(selector));
  box.addEventListener('focusin', (event) => {
    const stop = event.target instanceof Element ? event.target.closest(selector) : null;
    if (stop) only(stop);
  });
  box.addEventListener('keydown', (event) => {
    const stops = tabStopsOf(box, selector);
    const at = stops.findIndex((stop) => stop === event.target);
    const step = STEPS[axis][event.key];
    const next = event.key === 'Home' ? stops[0] : event.key === 'End' ? stops.at(-1) : step === undefined ? undefined : stops[(at + step + stops.length) % stops.length];
    if (at < 0 || !next) return;
    event.preventDefault();
    event.stopPropagation();
    next.focus();
  });
}
