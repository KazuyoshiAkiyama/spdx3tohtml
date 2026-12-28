import { isJsonObjectDeep } from '../model/json.ts';
import { activeColumns, type ColumnFilter, type ColumnFilters, type ColumnId } from '../model/tables.ts';
import { GRID_TABS, TAB_IDS, type GridTab, type TabId } from '../model/tabs.ts';
import { VIEW_NAMES, type ViewName } from './screen.ts';

export interface Nav {
  readonly page: ViewName;
  readonly tab: TabId;
  readonly element: string | null;
  readonly row: string | null;
  readonly scope: string | null;
  readonly breadcrumb: readonly string[];
  readonly type: string;
  readonly filters: Readonly<Partial<Record<TabId, ColumnFilters>>>;
  readonly graphReturnsToTable: boolean;
}

export const START_NAV: Nav = { page: 'table', tab: 'packages', element: null, row: null, scope: null, breadcrumb: [], type: '', filters: {}, graphReturnsToTable: false };

export interface NavHost {
  hash(): string;
  position(): number | null;
  push(hash: string, position: number): void;
  replace(hash: string, position: number): void;
  go?(delta: number): void;
  // onRestore: the back-forward cache brought the page back, after a link to another document cut the entries after the one shown.
  listen(onChange: (hash: string) => void, onRestore: () => void): () => void;
}

type IsColumn = (tab: GridTab, id: string) => id is ColumnId;

function sortedFilters(filters: ColumnFilters): ColumnFilters {
  return Object.fromEntries(activeColumns(filters).sort().map((column) => [column, filters[column]]));
}

// 80,000 values take 100 ms, and most steps keep the filters.
const filterTexts = new WeakMap<Nav['filters'], string>();

function filterText(filters: Nav['filters']): string {
  let made = filterTexts.get(filters);
  if (made === undefined) {
    const held = TAB_IDS.flatMap((tab) => {
      const columns = filters[tab];
      return columns !== undefined && activeColumns(columns).length > 0 ? [[tab, sortedFilters(columns)] as const] : [];
    });
    made = held.length > 0 ? new URLSearchParams({ f: JSON.stringify(Object.fromEntries(held)) }).toString() : '';
    filterTexts.set(filters, made);
  }
  return made;
}

export function encodeNav(nav: Nav): string {
  const params = new URLSearchParams();
  if (nav.page !== START_NAV.page) params.set('page', nav.page);
  if (nav.tab !== START_NAV.tab) params.set('tab', nav.tab);
  if (nav.element !== null) params.set('el', nav.element);
  if (nav.row !== null) params.set('row', nav.row);
  if (nav.scope !== null) params.set('scope', nav.scope);
  for (const id of nav.breadcrumb) params.append('trail', id);
  if (nav.type !== '') params.set('type', nav.type);
  const text = [params.toString(), filterText(nav.filters), nav.graphReturnsToTable ? 'from=table' : ''].filter((part) => part !== '').join('&');
  return text === '' ? '' : `#${text}`;
}

function isFilter(value: unknown): value is ColumnFilter {
  return isJsonObjectDeep(value) && typeof value['contains'] === 'string'
    && (value['values'] === null || (Array.isArray(value['values']) && value['values'].every((item) => typeof item === 'string')));
}

function decodedFilters(raw: string | null, isColumn: IsColumn): Nav['filters'] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw ?? 'null');
  } catch {
    return {};
  }
  if (!isJsonObjectDeep(parsed)) return {};
  const result: Partial<Record<TabId, ColumnFilters>> = {};
  for (const tab of GRID_TABS) {
    const byColumn = parsed[tab];
    if (!isJsonObjectDeep(byColumn)) continue;
    const columns: Partial<Record<ColumnId, ColumnFilter>> = {};
    for (const [column, filter] of Object.entries(byColumn)) {
      if (isColumn(tab, column) && isFilter(filter)) columns[column] = { contains: filter.contains, values: filter.values === null ? null : [...filter.values] };
    }
    if (Object.keys(columns).length > 0) result[tab] = columns;
  }
  return result;
}

export function decodeNav(hash: string, isColumn: IsColumn): Nav {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const page = params.get('page'), tab = params.get('tab');
  return {
    page: VIEW_NAMES.find((name) => name === page) ?? START_NAV.page,
    tab: TAB_IDS.find((id) => id === tab) ?? START_NAV.tab,
    element: params.get('el') || null,
    row: params.get('row') || null,
    scope: params.get('scope') || null,
    breadcrumb: params.getAll('trail').filter((id) => id !== ''),
    type: params.get('type') ?? '',
    filters: decodedFilters(params.get('f'), isColumn),
    graphReturnsToTable: params.get('from') === 'table',
  };
}

interface EntryState {
  readonly nav: number;
  // The whole address, while the entry has a short one.
  readonly hash?: string;
}

// About 1,000 values of a filter.
const LONG_HASH = 30_000;
// A quick reload can lose the state, so the short address keeps the rest of the screen.
const withoutFilters = (hash: string): string => hash.replace(/(?<=[#&])f=[^&]*&?/, '');

// `later` runs work after the drawing. The browser takes long to write a long address, so until then the state of the entry holds it.
export function browserNavHost(view: Window, later?: (work: () => void) => void): NavHost {
  const entry = (): EntryState | null => {
    const state: unknown = view.history.state;
    return isJsonObjectDeep(state) && typeof state['nav'] === 'number' ? state as unknown as EntryState : null;
  };
  const write = (hash: string, replace: boolean, nav: number, isNow = later === undefined): void => {
    const isShown = hash === view.location.hash;
    const isLong = !isNow && !isShown && hash.length > LONG_HASH;
    const state: EntryState = isLong ? { nav, hash } : { nav };
    const url = isShown ? undefined : isLong ? withoutFilters(hash) : hash || '#';
    try {
      if (replace) view.history.replaceState(state, '', url);
      else view.history.pushState(state, '', url);
      if (isLong) writeWhole();
      return;
    } catch {
      // pushState or replaceState may throw a SecurityError, or be missing. The hash of the location then contains the screen.
    }
    if (isShown) return;
    if (replace) view.location.replace(hash || '#');
    else view.location.hash = hash;
  };
  // The user can go to another entry before the drawing ends. So this writes the entry that is shown then, and a later visit writes the other.
  const writeWhole = (): void => later?.(() => {
    const state = entry();
    if (state?.hash !== undefined) write(state.hash, true, state.nav, true);
  });
  const shownHash = (): string => entry()?.hash ?? view.location.hash;
  return {
    hash: shownHash,
    position: () => entry()?.nav ?? null,
    push: (hash, position) => write(hash, false, position),
    replace: (hash, position) => write(hash, true, position),
    go: (delta) => view.history.go(delta),
    listen(onChange, onRestore) {
      const changed = (): void => {
        onChange(shownHash());
        writeWhole();
      };
      const shown = (event: PageTransitionEvent): void => {
        if (event.persisted) onRestore();
      };
      view.addEventListener('popstate', changed);
      view.addEventListener('hashchange', changed);
      view.addEventListener('pageshow', shown);
      writeWhole();
      return () => {
        view.removeEventListener('popstate', changed);
        view.removeEventListener('hashchange', changed);
        view.removeEventListener('pageshow', shown);
      };
    },
  };
}

export function navHostOf(nav: NavHost | null | undefined, view: Window | null, later?: (work: () => void) => void): NavHost | null {
  if (nav !== undefined) return nav;
  return view?.history ? browserNavHost(view, later) : null;
}

interface NavSync {
  start(): boolean;
  stop(): void;
  navigate(action: () => void): void;
  drawn(): void;
}

export function stepOver(from: number, to: number, lastPageIndex: number): -1 | 0 | 1 {
  if (to < from && to > 0) return -1;
  if (to > from && to < lastPageIndex) return 1;
  return 0;
}

export function navSync(host: NavHost | null, current: () => Nav, apply: (hash: string) => void): NavSync {
  let last = '';
  let depth = 0;
  let shownIndex = 0;
  let lastPageIndex = 0;
  let unlisten: (() => void) | null = null;
  const write = (how: 'push' | 'replace'): void => {
    const hash = encodeNav(current());
    if (host === null || hash === last) return;
    last = hash;
    // A push cuts the entries after the one shown.
    if (how === 'push') shownIndex = lastPageIndex = shownIndex + 1;
    host[how](hash, shownIndex);
  };
  const within = (action: () => void): void => {
    depth += 1;
    try {
      action();
    } finally {
      depth -= 1;
    }
  };
  const restore = (hash: string): void => {
    last = hash;
    within(() => apply(hash));
    write('replace');
  };
  return {
    start() {
      if (host === null) return false;
      const replaceEntry = (hash: string, position: number): void => {
        shownIndex = lastPageIndex = position;
        host.replace(hash, position);
      };
      last = host.hash();
      const position = host.position();
      if (position === null) replaceEntry(last, 0);
      else shownIndex = lastPageIndex = position;
      unlisten = host.listen((hash) => {
        const from = shownIndex;
        const shown = last;
        const to = host.position();
        if (to === null) replaceEntry(hash, from + 1);
        else {
          shownIndex = to;
          lastPageIndex = Math.max(lastPageIndex, to);
        }
        if (hash !== last) restore(hash);
        if (last === shown) {
          const step = stepOver(from, shownIndex, lastPageIndex);
          if (step !== 0) host.go?.(step);
        }
      }, () => {
        lastPageIndex = shownIndex;
      });
      if (last === '') return false;
      restore(last);
      return true;
    },
    stop() {
      unlisten?.();
      unlisten = null;
    },
    navigate(action) {
      within(action);
      if (depth === 0) write('push');
    },
    drawn() {
      if (depth === 0) write('replace');
    },
  };
}
