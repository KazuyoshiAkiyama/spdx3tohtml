import type { Views } from '../html/page.ts';
import type { TabId } from '../model/tabs.ts';

export type InteractionMode = 'view' | 'edit';
export const VIEW_NAMES = ['table', 'graph', 'packages'] as const;
export type ViewName = typeof VIEW_NAMES[number];

type TablePage = { readonly kind: 'table' };
type PackagesPage = { readonly kind: 'packages' };
type GraphPage = { readonly kind: 'graph'; readonly popup: PopupContent };

interface ScreenBase {
  readonly mode: { readonly kind: 'view'; readonly editNotice: boolean } | { readonly kind: 'edit' } | { readonly kind: 'viewOnly' };
  readonly tab: TabId;
  readonly panel: {
    readonly pinned: boolean;
    readonly collapsed: boolean;
  };
  readonly header: 'open' | 'collapsed';
  readonly menu: 'open' | 'closed';
}

export type Screen = ScreenBase & (
  | { readonly views: 'both'; readonly page: TablePage | GraphPage | PackagesPage }
  | { readonly views: 'table'; readonly page: TablePage }
  | { readonly views: 'graph'; readonly page: GraphPage });

export type PopupContent = 'none' | 'element' | 'external';

export type ScreenEvent =
  | { readonly type: 'mode'; readonly mode: InteractionMode }
  | { readonly type: 'editAttempted' }
  | { readonly type: 'editNoticeClosed' }
  | { readonly type: 'page'; readonly page: 'table' | 'packages' }
  | { readonly type: 'page'; readonly page: 'graph'; readonly popup: PopupContent }
  | { readonly type: 'tab'; readonly tab: TabId }
  | { readonly type: 'popup'; readonly popup: PopupContent }
  | { readonly type: 'panelPinned'; readonly pinned: boolean }
  | { readonly type: 'panelCollapsed'; readonly collapsed: boolean }
  | { readonly type: 'panelRequested' }
  | { readonly type: 'headerCollapsed'; readonly collapsed: boolean }
  | { readonly type: 'menu'; readonly open: boolean };

export function startScreen(mode: InteractionMode | 'viewOnly', page: ViewName, views: Views = 'both'): Screen {
  const base: ScreenBase = {
    mode: mode === 'viewOnly' ? { kind: 'viewOnly' } : mode === 'edit' ? { kind: 'edit' } : { kind: 'view', editNotice: false },
    tab: 'packages',
    panel: { pinned: false, collapsed: false },
    header: 'open',
    menu: 'closed',
  };
  if (views === 'table') return { ...base, views, page: { kind: 'table' } };
  if (views === 'graph') return { ...base, views, page: { kind: 'graph', popup: 'none' } };
  return { ...base, views, page: page === 'graph' ? { kind: page, popup: 'none' } : { kind: page } };
}

export function panelShown(screen: Screen): boolean {
  return screen.panel.pinned || screen.mode.kind === 'edit' || screen.page.kind === 'table';
}

export function popupRequested(screen: Screen): PopupContent {
  return screen.page.kind === 'graph' ? screen.page.popup : 'none';
}

export function popupOpen(screen: Screen): boolean {
  const popup = popupRequested(screen);
  return popup === 'external' || (popup === 'element' && !panelCoversGraph(screen));
}

export function editNoticeShown(screen: Screen): boolean {
  return screen.mode.kind === 'view' && screen.mode.editNotice;
}

export function nextScreen(screen: Screen, event: ScreenEvent): Screen {
  if (screen.mode.kind === 'viewOnly' && (event.type === 'editAttempted' || event.type === 'mode')) return screen;
  if (event.type === 'editAttempted') {
    return screen.mode.kind === 'view' && !screen.mode.editNotice ? { ...screen, mode: { kind: 'view', editNotice: true } } : screen;
  }
  const settled: Screen = editNoticeShown(screen) ? { ...screen, mode: { kind: 'view', editNotice: false } } : screen;
  return applied(settled, event);
}

function applied(settled: Screen, event: Exclude<ScreenEvent, { type: 'editAttempted' }>): Screen {
  switch (event.type) {
    case 'editNoticeClosed':
      return settled;
    case 'mode':
      if (settled.mode.kind === event.mode) return settled;
      return { ...settled, mode: event.mode === 'edit' ? { kind: 'edit' } : { kind: 'view', editNotice: false } };
    case 'page':
      if (settled.views !== 'both' || settled.page.kind === event.page) return settled;
      return { ...settled, page: event.page === 'graph' ? { kind: event.page, popup: event.popup } : { kind: event.page } };
    case 'tab':
      if (settled.views === 'graph') return settled;
      return settled.tab === event.tab ? settled : { ...settled, tab: event.tab };
    case 'popup':
      return withPopup(settled, event.popup);
    case 'panelPinned':
      return withPanel(settled, event.pinned, event.pinned ? false : settled.panel.collapsed);
    case 'panelCollapsed':
      return withPanel(settled, settled.panel.pinned, event.collapsed);
    case 'panelRequested':
      return withPanel(settled, true, false);
    case 'headerCollapsed':
      if ((settled.header === 'collapsed') === event.collapsed) return settled;
      return event.collapsed ? { ...settled, header: 'collapsed', menu: 'closed' } : { ...settled, header: 'open' };
    case 'menu':
      return (settled.menu === 'open') === event.open ? settled : { ...settled, menu: event.open ? 'open' : 'closed' };
    default: {
      const exhaustive: never = event;
      return exhaustive;
    }
  }
}

function withPanel(screen: Screen, pinned: boolean, collapsed: boolean): Screen {
  return screen.panel.pinned === pinned && screen.panel.collapsed === collapsed ? screen : { ...screen, panel: { pinned, collapsed } };
}

function panelCoversGraph(screen: Screen): boolean {
  return (screen.panel.pinned || screen.mode.kind === 'edit') && !screen.panel.collapsed;
}

function withPopup(screen: Screen, popup: PopupContent): Screen {
  if (screen.page.kind !== 'graph' || screen.page.popup === popup) return screen;
  if (screen.views === 'graph') return { ...screen, page: { kind: 'graph', popup } };
  return { ...screen, views: 'both', page: { kind: 'graph', popup } };
}
