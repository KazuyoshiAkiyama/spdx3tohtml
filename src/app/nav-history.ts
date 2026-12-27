import { isJsonObjectDeep } from '../model/json.ts';
import { activeColumns, type ColumnFilter, type ColumnFilters, type ColumnId } from '../model/tables.ts';
import { GRID_TABS, TAB_IDS, type GridTab, type TabId } from '../model/tabs.ts';
import type { ViewName } from './screen.ts';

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

export function encodeNav(nav: Nav): string {
  const params = new URLSearchParams();
  if (nav.page !== START_NAV.page) params.set('page', nav.page);
  if (nav.tab !== START_NAV.tab) params.set('tab', nav.tab);
  if (nav.element !== null) params.set('el', nav.element);
  if (nav.row !== null) params.set('row', nav.row);
  if (nav.scope !== null) params.set('scope', nav.scope);
  for (const id of nav.breadcrumb) params.append('trail', id);
  if (nav.type !== '') params.set('type', nav.type);
  const filters = TAB_IDS.flatMap((tab) => {
    const held = nav.filters[tab];
    return held !== undefined && activeColumns(held).length > 0 ? [[tab, sortedFilters(held)] as const] : [];
  });
  if (filters.length > 0) params.set('f', JSON.stringify(Object.fromEntries(filters)));
  if (nav.graphReturnsToTable) params.set('from', 'table');
  const text = params.toString();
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
  const tab = params.get('tab');
  return {
    page: params.get('page') === 'graph' ? 'graph' : 'table',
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

export function browserNavHost(view: Window): NavHost {
  const write = (hash: string, replace: boolean, position: number): void => {
    const url = hash === view.location.hash ? undefined : hash === '' ? '#' : hash;
    try {
      if (replace) view.history.replaceState({ nav: position }, '', url);
      else view.history.pushState({ nav: position }, '', url);
      return;
    } catch {
      // pushState or replaceState may throw a SecurityError, or be missing. The hash of the location then contains the screen.
    }
    if (url === undefined) return;
    if (replace) view.location.replace(url);
    else view.location.hash = hash;
  };
  return {
    hash: () => view.location.hash,
    position() {
      const state: unknown = view.history.state;
      const position = isJsonObjectDeep(state) ? state['nav'] : undefined;
      return typeof position === 'number' ? position : null;
    },
    push: (hash, position) => write(hash, false, position),
    replace: (hash, position) => write(hash, true, position),
    go: (delta) => view.history.go(delta),
    listen(onChange, onRestore) {
      const changed = (): void => onChange(view.location.hash);
      const shown = (event: PageTransitionEvent): void => {
        if (event.persisted) onRestore();
      };
      view.addEventListener('popstate', changed);
      view.addEventListener('hashchange', changed);
      view.addEventListener('pageshow', shown);
      return () => {
        view.removeEventListener('popstate', changed);
        view.removeEventListener('hashchange', changed);
        view.removeEventListener('pageshow', shown);
      };
    },
  };
}

export function navHostOf(nav: NavHost | null | undefined, view: Window | null): NavHost | null {
  if (nav !== undefined) return nav;
  return view?.history ? browserNavHost(view) : null;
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

// `later` runs a write after the drawing, because an address with many values of a filter takes long.
export function navSync(host: NavHost | null, current: () => Nav, apply: (hash: string) => void, later: (work: () => void) => void = (work) => work()): NavSync {
  let last = '';
  let depth = 0;
  let shownIndex = 0;
  let lastPageIndex = 0;
  let unlisten: (() => void) | null = null;
  let waiting: 'push' | 'replace' | null = null;
  const write = (how: 'push' | 'replace'): void => {
    const hash = encodeNav(current());
    if (host === null || hash === last) return;
    last = hash;
    // A push cuts the entries after the one shown.
    if (how === 'push') shownIndex = lastPageIndex = shownIndex + 1;
    host[how](hash, shownIndex);
  };
  const writeWaiting = (): void => {
    const how = waiting;
    waiting = null;
    if (how) write(how);
  };
  const writeLater = (how: 'push' | 'replace'): void => {
    const isPlanned = waiting !== null;
    if (waiting !== 'push') waiting = how;
    if (!isPlanned) later(writeWaiting);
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
    waiting = null;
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
      writeWaiting();
      unlisten?.();
      unlisten = null;
    },
    navigate(action) {
      writeWaiting();
      within(action);
      if (depth === 0) writeLater('push');
    },
    drawn() {
      if (depth === 0) writeLater('replace');
    },
  };
}
