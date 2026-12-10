import type { TabId } from '../model/tables.ts';
import type { InteractionMode, PageName } from './shell.ts';

export interface Screen {
  readonly mode: { readonly kind: 'view'; readonly offer: boolean } | { readonly kind: 'edit' };
  readonly page: { readonly kind: 'table' } | { readonly kind: 'graph'; readonly card: Card };
  readonly tab: TabId;
  readonly panel: {
    readonly pinned: boolean;
    readonly folded: boolean;
  };
  readonly header: 'open' | 'folded';
  readonly menu: 'open' | 'closed';
}

export type Card = 'open' | 'closed' | 'waiting';

export type ScreenEvent =
  | { readonly type: 'mode'; readonly mode: InteractionMode }
  | { readonly type: 'editAttempted' }
  | { readonly type: 'offerClosed' }
  | { readonly type: 'page'; readonly page: 'table' }
  | { readonly type: 'page'; readonly page: 'graph'; readonly selection: boolean }
  | { readonly type: 'tab'; readonly tab: TabId }
  | { readonly type: 'card'; readonly open: boolean }
  | { readonly type: 'panelPinned'; readonly pinned: boolean }
  | { readonly type: 'panelFolded'; readonly folded: boolean }
  | { readonly type: 'panelRequested' }
  | { readonly type: 'headerFolded'; readonly folded: boolean }
  | { readonly type: 'menu'; readonly open: boolean };

export function startScreen(mode: InteractionMode, page: PageName): Screen {
  return {
    mode: mode === 'edit' ? { kind: 'edit' } : { kind: 'view', offer: false },
    page: page === 'graph' ? { kind: 'graph', card: 'closed' } : { kind: 'table' },
    tab: 'packages',
    panel: { pinned: false, folded: false },
    header: 'open',
    menu: 'closed',
  };
}

export function panelShown(screen: Screen): boolean {
  return screen.panel.pinned || screen.mode.kind === 'edit' || screen.page.kind === 'table';
}

export function cardOpen(screen: Screen): boolean {
  return screen.page.kind === 'graph' && screen.page.card === 'open';
}

export function offerShown(screen: Screen): boolean {
  return screen.mode.kind === 'view' && screen.mode.offer;
}

export function nextScreen(screen: Screen, event: ScreenEvent): Screen {
  if (event.type === 'editAttempted') {
    return screen.mode.kind === 'view' && !screen.mode.offer ? { ...screen, mode: { kind: 'view', offer: true } } : screen;
  }
  const settled: Screen = offerShown(screen) ? { ...screen, mode: { kind: 'view', offer: false } } : screen;
  const next = applied(settled, event);
  return next.page.kind === 'graph' && next.page.card === 'waiting' && !panelCoversGraph(next) ? { ...next, page: { kind: 'graph', card: 'open' } } : next;
}

function applied(settled: Screen, event: Exclude<ScreenEvent, { type: 'editAttempted' }>): Screen {
  switch (event.type) {
    case 'offerClosed':
      return settled;
    case 'mode':
      if (settled.mode.kind === event.mode) return settled;
      return { ...settled, mode: event.mode === 'edit' ? { kind: 'edit' } : { kind: 'view', offer: false } };
    case 'page':
      if (settled.page.kind === event.page) return settled;
      if (event.page === 'table') return { ...settled, page: { kind: 'table' } };
      return { ...settled, page: { kind: 'graph', card: event.selection ? 'waiting' : 'closed' } };
    case 'tab':
      return settled.tab === event.tab ? settled : { ...settled, tab: event.tab };
    case 'card':
      if (settled.page.kind !== 'graph' || settled.page.card === (event.open ? 'open' : 'closed')) return settled;
      return { ...settled, page: { kind: 'graph', card: event.open ? 'open' : 'closed' } };
    case 'panelPinned':
      return withPanel(settled, event.pinned, event.pinned ? false : settled.panel.folded);
    case 'panelFolded':
      return withPanel(settled, settled.panel.pinned, event.folded);
    case 'panelRequested':
      return withPanel(settled, true, false);
    case 'headerFolded':
      if ((settled.header === 'folded') === event.folded) return settled;
      return event.folded ? { ...settled, header: 'folded', menu: 'closed' } : { ...settled, header: 'open' };
    case 'menu':
      return (settled.menu === 'open') === event.open ? settled : { ...settled, menu: event.open ? 'open' : 'closed' };
    default: {
      const exhaustive: never = event;
      return exhaustive;
    }
  }
}

function withPanel(screen: Screen, pinned: boolean, folded: boolean): Screen {
  return screen.panel.pinned === pinned && screen.panel.folded === folded ? screen : { ...screen, panel: { pinned, folded } };
}

function panelCoversGraph(screen: Screen): boolean {
  return (screen.panel.pinned || screen.mode.kind === 'edit') && !screen.panel.folded;
}
