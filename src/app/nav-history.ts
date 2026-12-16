import { isJsonObject } from '../model/json.ts';
import { activeColumns, GRID_TABS, TAB_IDS, type ColumnFilter, type ColumnFilters, type ColumnId, type GridTab, type TabId } from '../model/tables.ts';
import type { PageName } from './shell.ts';

export interface Nav {
  readonly page: PageName;
  readonly tab: TabId;
  readonly element: string | null;
  readonly row: string | null;
  readonly scope: string | null;
  readonly trail: readonly string[];
  readonly type: string;
  readonly filters: Readonly<Partial<Record<TabId, ColumnFilters>>>;
  readonly graphReturnsToTable: boolean;
}

export const START_NAV: Nav = { page: 'table', tab: 'packages', element: null, row: null, scope: null, trail: [], type: '', filters: {}, graphReturnsToTable: false };

export interface NavHost {
  hash(): string;
  position(): number | null;
  push(hash: string, position: number): void;
  replace(hash: string, position: number): void;
  // Missing where the entries keep no state: there is no position to step by.
  go?(delta: number): void;
  // onRestore: the back-forward cache brought the page back, after a link to another document cut the entries after the one shown.
  listen(onChange: (hash: string) => void, onRestore: () => void): () => void;
}

export type IsColumn = (tab: GridTab, id: string) => id is ColumnId;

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
  for (const id of nav.trail) params.append('trail', id);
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
  return isJsonObject(value) && typeof value['contains'] === 'string'
    && (value['values'] === null || (Array.isArray(value['values']) && value['values'].every((item) => typeof item === 'string')));
}

function decodedFilters(raw: string | null, isColumn: IsColumn): Nav['filters'] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw ?? 'null');
  } catch {
    return {};
  }
  if (!isJsonObject(parsed)) return {};
  const result: Partial<Record<TabId, ColumnFilters>> = {};
  for (const tab of GRID_TABS) {
    const byColumn = parsed[tab];
    if (!isJsonObject(byColumn)) continue;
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
    trail: params.getAll('trail').filter((id) => id !== ''),
    type: params.get('type') ?? '',
    filters: decodedFilters(params.get('f'), isColumn),
    graphReturnsToTable: params.get('from') === 'table',
  };
}

export function browserNavHost(view: Window): NavHost {
  const write = (hash: string, replace: boolean, position: number): void => {
    // The position of an entry that the page did not write goes in with no change of the address.
    const url = hash === view.location.hash ? undefined : hash === '' ? '#' : hash;
    try {
      if (replace) view.history.replaceState({ nav: position }, '', url);
      else view.history.pushState({ nav: position }, '', url);
      return;
    } catch {
      // pushState or replaceState may throw a SecurityError, or be missing. The hash of the location then carries the screen.
    }
    if (url === undefined) return;
    if (replace) view.location.replace(url);
    else view.location.hash = hash;
  };
  return {
    hash: () => view.location.hash,
    position() {
      const state: unknown = view.history.state;
      const position = isJsonObject(state) ? state['nav'] : undefined;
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

export interface NavSync {
  start(): boolean;
  stop(): void;
  navigate(action: () => void): void;
  drawn(): void;
}

// The step that Back or Forward from the entry `from` to the entry `to` goes on with, when `to` shows the screen that `from` showed.
// It never steps back past the first entry of the page, or forward past the last entry known to be of the page.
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
      // An entry that the page did not write: the first one, a typed hash, or an in-page link, which the browser adds after the entry shown.
      const stamp = (hash: string, position: number): void => {
        shownIndex = lastPageIndex = position;
        host.replace(hash, position);
      };
      last = host.hash();
      const position = host.position();
      if (position === null) stamp(last, 0);
      else shownIndex = lastPageIndex = position;
      unlisten = host.listen((hash) => {
        const from = shownIndex;
        const shown = last;
        const to = host.position();
        if (to === null) stamp(hash, from + 1);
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
