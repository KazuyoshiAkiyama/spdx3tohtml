const STOPS = 'a[href], button, input, select, textarea, [tabindex]';
const TEXT = 'textarea, input:not([type="checkbox"])';
const REGIONS = '#toolbar, #inspector, #validation, .table-status, .graph-toolbar, .popup-host, .legend-host, .empty-host, .view-notice';

let returning = false;

export function isReturning(): boolean {
  return returning;
}

function usable(node: HTMLElement): boolean {
  return node.isConnected && !node.matches(':disabled') && node.getClientRects().length > 0;
}

export function stopsOf(region: Element, selector = STOPS): HTMLElement[] {
  return [...region.querySelectorAll<HTMLElement>(selector)].filter(usable);
}

const signOf = (node: HTMLElement): string => `${node.tagName} ${JSON.stringify(node.dataset)}`;

// A redraw replaces the controls of a region. This finds the control again: by
// its data attributes, then by the property that it edits, then by its place.
// A place never gives a text field, which would open the keyboard of a phone.
export function trackStop(node: HTMLElement): () => HTMLElement | null {
  const region = node.closest(REGIONS);
  const sign = signOf(node);
  const key = node.dataset['key'];
  const at = region ? stopsOf(region).indexOf(node) : -1;
  return () => {
    if (usable(node)) return node;
    if (!region) return null;
    const stops = stopsOf(region);
    const same = stops.find((stop) => signOf(stop) === sign) ?? (key === undefined ? undefined : stops.find((stop) => stop.dataset['key'] === key));
    return same ?? stops.slice(0, at + 1).reverse().concat(stops.slice(at + 1)).find((stop) => !stop.matches(TEXT)) ?? null;
  };
}

export function giveBack(node: HTMLElement | null): void {
  returning = true;
  node?.focus();
  returning = false;
}

// A view that moves the focus later, when its rows land, may take it only from itself or from nowhere.
export function focusIsFree(view: Element): boolean {
  const active = view.ownerDocument.activeElement;
  return !active || active === view.ownerDocument.body || view.contains(active);
}

export function focusIsLost(owner: Document): boolean {
  const active = owner.activeElement;
  if (active === undefined) return false;
  return !(active instanceof HTMLElement) || active === owner.body || !usable(active);
}

const STEPS: Readonly<Record<'row' | 'column', Readonly<Record<string, 1 | -1>>>> = {
  row: { ArrowRight: 1, ArrowLeft: -1 },
  column: { ArrowDown: 1, ArrowUp: -1 },
};

// The box is one stop of the Tab key. The arrow keys, Home and End move inside it.
export function arrowStops(box: HTMLElement, selector: string, axis: 'row' | 'column'): void {
  const only = (chosen: Element | null | undefined): void => {
    for (const stop of box.querySelectorAll<HTMLElement>(selector)) stop.tabIndex = stop === chosen ? 0 : -1;
  };
  only(box.querySelector(`${selector.split(', ').map((part) => `${part}[aria-selected="true"]`).join(', ')}`) ?? box.querySelector(selector));
  box.addEventListener('focusin', (event) => {
    const stop = event.target instanceof Element ? event.target.closest(selector) : null;
    if (stop) only(stop);
  });
  box.addEventListener('keydown', (event) => {
    const stops = stopsOf(box, selector);
    const at = stops.findIndex((stop) => stop === event.target);
    const step = STEPS[axis][event.key];
    const next = event.key === 'Home' ? stops[0] : event.key === 'End' ? stops.at(-1) : step === undefined ? undefined : stops[(at + step + stops.length) % stops.length];
    if (at < 0 || !next) return;
    event.preventDefault();
    event.stopPropagation();
    next.focus();
  });
}
