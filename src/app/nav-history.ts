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
}

export const START_NAV: Nav = { page: 'table', tab: 'packages', element: null, row: null, scope: null, trail: [], type: '', filters: {} };

export interface NavHost {
  hash(): string;
  push(hash: string): void;
  replace(hash: string): void;
  listen(onChange: (hash: string) => void): () => void;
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
  };
}

export function browserNavHost(view: Window): NavHost {
  const write = (hash: string, replace: boolean): void => {
    const url = hash === '' ? '#' : hash;
    try {
      if (replace) view.history.replaceState(null, '', url);
      else view.history.pushState(null, '', url);
      return;
    } catch {
      // pushState or replaceState may throw a SecurityError, or be missing. The hash of the location then carries the screen.
    }
    if (replace) view.location.replace(url);
    else view.location.hash = hash;
  };
  return {
    hash: () => view.location.hash,
    push: (hash) => write(hash, false),
    replace: (hash) => write(hash, true),
    listen(onChange) {
      const changed = (): void => onChange(view.location.hash);
      view.addEventListener('popstate', changed);
      view.addEventListener('hashchange', changed);
      return () => {
        view.removeEventListener('popstate', changed);
        view.removeEventListener('hashchange', changed);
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

export function navSync(host: NavHost | null, current: () => Nav, apply: (hash: string) => void): NavSync {
  let last = '';
  let depth = 0;
  let unlisten: (() => void) | null = null;
  const write = (how: 'push' | 'replace'): void => {
    const hash = encodeNav(current());
    if (host === null || hash === last) return;
    last = hash;
    host[how](hash);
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
      last = host.hash();
      unlisten = host.listen((hash) => {
        if (hash !== last) restore(hash);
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
