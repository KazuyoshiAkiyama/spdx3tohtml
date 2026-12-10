import type { TabId } from '../model/tables.ts';
import type { InteractionMode, PageName } from './shell.ts';

// The state of the screen: which mode, which page, and which of the parts
// that come and go are shown. A part that belongs to one mode or one page
// is a field of that variant only, so the other variants cannot hold it.
export interface Screen {
  // The offer is the bar that answers an edit attempted in View.
  readonly mode: { readonly kind: 'view'; readonly offer: boolean } | { readonly kind: 'edit' };
  // The card is the property card of the selection, which the graph draws.
  readonly page: { readonly kind: 'table' } | { readonly kind: 'graph'; readonly card: boolean };
  // The tab of the table page. The graph page keeps it for the way back.
  readonly tab: TabId;
  readonly panel: {
    // The person asked for the details panel beside the graph.
    readonly pinned: boolean;
    // The details panel is folded to its bar.
    readonly folded: boolean;
  };
  readonly header: 'open' | 'folded';
}

export type ScreenEvent =
  | { readonly type: 'mode'; readonly mode: InteractionMode }
  // An edit was attempted. View refuses it and offers Edit.
  | { readonly type: 'editAttempted' }
  | { readonly type: 'offerClosed' }
  // Opens a page. The graph opens the card when there is a selection that
  // has one and the details panel does not already show that selection.
  | { readonly type: 'page'; readonly page: 'table' }
  | { readonly type: 'page'; readonly page: 'graph'; readonly selection: boolean }
  | { readonly type: 'tab'; readonly tab: TabId }
  | { readonly type: 'card'; readonly open: boolean }
  | { readonly type: 'panelPinned'; readonly pinned: boolean }
  | { readonly type: 'panelFolded'; readonly folded: boolean }
  // Something names the details panel, so it is shown and unfolded.
  | { readonly type: 'panelRequested' }
  | { readonly type: 'headerFolded'; readonly folded: boolean };

export function startScreen(mode: InteractionMode, page: PageName): Screen {
  return {
    mode: mode === 'edit' ? { kind: 'edit' } : { kind: 'view', offer: false },
    page: page === 'graph' ? { kind: 'graph', card: false } : { kind: 'table' },
    tab: 'packages',
    panel: { pinned: false, folded: false },
    header: 'open',
  };
}

// The details panel is on the screen: always on the table page and in Edit,
// and beside the graph in View when the person asked for it.
export function panelShown(screen: Screen): boolean {
  return screen.panel.pinned || screen.mode.kind === 'edit' || screen.page.kind === 'table';
}

export function cardOpen(screen: Screen): boolean {
  return screen.page.kind === 'graph' && screen.page.card;
}

export function offerShown(screen: Screen): boolean {
  return screen.mode.kind === 'view' && screen.mode.offer;
}

// The one place where the screen changes. An event that means nothing in
// the current state returns the state it was given.
export function nextScreen(screen: Screen, event: ScreenEvent): Screen {
  if (event.type === 'editAttempted') {
    return screen.mode.kind === 'view' && !screen.mode.offer ? { ...screen, mode: { kind: 'view', offer: true } } : screen;
  }
  // The offer answers one attempt. Whatever the person does next closes it.
  const settled: Screen = offerShown(screen) ? { ...screen, mode: { kind: 'view', offer: false } } : screen;
  switch (event.type) {
    case 'offerClosed':
      return settled;
    case 'mode':
      if (settled.mode.kind === event.mode) return settled;
      return { ...settled, mode: event.mode === 'edit' ? { kind: 'edit' } : { kind: 'view', offer: false } };
    case 'page':
      if (settled.page.kind === event.page) return settled;
      if (event.page === 'table') return { ...settled, page: { kind: 'table' } };
      return { ...settled, page: { kind: 'graph', card: event.selection && !panelOpen({ ...settled, page: { kind: 'graph', card: false } }) } };
    case 'tab':
      return settled.tab === event.tab ? settled : { ...settled, tab: event.tab };
    case 'card':
      if (settled.page.kind !== 'graph' || settled.page.card === event.open) return settled;
      return { ...settled, page: { kind: 'graph', card: event.open } };
    case 'panelPinned':
      return { ...settled, panel: { pinned: event.pinned, folded: event.pinned ? false : settled.panel.folded } };
    case 'panelFolded':
      return settled.panel.folded === event.folded ? settled : { ...settled, panel: { ...settled.panel, folded: event.folded } };
    case 'panelRequested':
      return { ...settled, panel: { pinned: true, folded: false } };
    case 'headerFolded':
      return { ...settled, header: event.folded ? 'folded' : 'open' };
    default: {
      const exhaustive: never = event;
      return exhaustive;
    }
  }
}

function panelOpen(screen: Screen): boolean {
  return panelShown(screen) && !screen.panel.folded;
}
