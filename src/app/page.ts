// The page on the kernel, in the shell of src/app/mount.ts.
import { createApp } from 'vue';
import App from './App.vue';
import { buildClipStatus, copyCommands, type ClipboardApi } from './clipboard.ts';
import { el } from './dom.ts';
import { download } from './download.ts';
import { fileStem } from './export-as.ts';
import { focusIsLost, rememberFocusTarget, restoreFocus } from './focus.ts';
import { text } from './i18n.ts';
import { buildLicenseDialog } from './license-dialog.ts';
import { decodeNav, navHostOf, navSync, type Nav, type NavHost } from './nav-history.ts';
import { pageState } from './page-state.ts';
import { nextScreen, startScreen, type InteractionMode, type ScreenEvent } from './screen.ts';
import { searchField } from './search-field.ts';
import type { ShellCommands, ShellHandle } from './shell.ts';
import { columnCheck } from './table-page.ts';
import { tablePart } from './table-part.ts';
import type { GridMount } from './table.ts';
import { DEFAULT_LAYOUT } from '../config/columns.ts';
import type { Lang } from '../html/page.ts';
import { layoutPropertyKeys, type TableLayout } from '../model/tables.ts';
import type { TabId } from '../model/tabs.ts';
import type { Notices } from '../notice/notices.ts';
import { classesOf, countIn, editing, exportPieces, firstNodeOfId, NONE, prepareUsers, showProperties, type Findings, type Kernel } from '../kernel/index.ts';
import { turn } from './open-kernel.ts';

const SEARCH_DELAY = 200;
const NOT_HERE: Record<Lang, string> = { en: 'Not part of this page yet', ja: 'このページにはまだ含まれていません' };
const REFUSED: Record<Lang, string> = { en: 'The change was refused', ja: '変更できませんでした' };

export interface PageOptions {
  root: HTMLElement;
  side: Kernel;
  findings: Findings;
  title: string;
  notices: Notices;
  lang: Lang;
  mode?: InteractionMode | 'viewOnly';
  grid: GridMount;
  clipboard: () => ClipboardApi | undefined;
  layout?: TableLayout;
  nav?: NavHost | null;
  searchDelay?: number;
  // Runs work that nothing waits for. A page that draws no frames need not run it.
  afterPaint?: (work: () => void) => void;
}

export function mount({ root, side, findings, title, notices, lang, mode = 'view', grid, clipboard, layout = DEFAULT_LAYOUT, nav: navHost, searchDelay = SEARCH_DELAY, afterPaint }: PageOptions): { unmount: () => void } {
  showProperties(side, layoutPropertyKeys(layout));
  const edits = editing(side, findings), state = pageState(side, (reason) => clip.notify(`${REFUSED[lang]}: ${reason}`));
  let screen = startScreen(mode, 'table', 'table');
  let shell: ShellHandle | null = null;
  let tables: ReturnType<typeof tablePart> | null = null;
  let isExporting = false;
  let drawnQuery = '', preparedFor = -1;
  let afterDrawing: (() => void) | null = null;
  const closed = new AbortController();
  const field = searchField(searchDelay);
  const types = el(document, 'select', { dataRole: 'type-filter' });
  const clip = buildClipStatus(document);
  const copies = copyCommands(document, clip, clipboard, () => lang);
  const licenses = buildLicenseDialog(document, () => lang, notices);
  const notHere = (): void => clip.notify(NOT_HERE[lang]);

  const flush = (): void => {
    field.flush();
    tables?.flush();
  };
  const isColumn = columnCheck(layout);
  const nav = navSync(navHostOf(navHost, window), currentNav, (hash) => {
    const want = decodeNav(hash, isColumn);
    flush();
    if (document.activeElement instanceof HTMLElement && root.contains(document.activeElement)) document.activeElement.blur();
    if (licenses.dialog.open) licenses.dialog.close();
    send({ type: 'tab', tab: want.tab });
    // Going back in the browser is no step of undo.
    state.show({ type: want.type, scope: want.scope });
    tables?.open(want.filters, want.row, firstNodeOfId(side, want.element));
    render();
  });
  const drawing = <A extends unknown[]>(action: (...args: A) => void) => (...args: A): void => {
    action(...args);
    render();
  };
  // A step of the user, which the browser can go back over.
  const user = <A extends unknown[]>(action: (...args: A) => void) => (...args: A): void => nav.navigate(() => {
    flush();
    drawing(action)(...args);
  });

  const send = (event: ScreenEvent): void => {
    screen = nextScreen(screen, event);
    shell?.show(screen);
  };
  const step = (isForward: boolean) => (): void => {
    flush();
    state.step(isForward);
    render();
  };
  const search = (query: string): void => {
    if (query === state.view().query) return;
    state.change({ query });
    render();
  };

  function currentNav(): Nav {
    const { selected, selectedRow, scope, type } = state.view(), { tab } = screen;
    return { page: 'table', tab, element: state.idOf(selected), row: selectedRow?.tab === tab ? selectedRow.key : null, scope, breadcrumb: [], type, filters: tables?.filters() ?? {}, graphReturnsToTable: false };
  }

  let typeOptions: { version: number; types: string[] } | null = null;
  function fillTypeFilter(): void {
    const { version } = side.facts();
    if (typeOptions?.version !== version) {
      const { classes, listed } = classesOf(side);
      typeOptions = { version, types: [...new Set([...classes, ...listed])].filter((type) => type !== '').sort((a, b) => a.localeCompare(b)) };
    }
    if (!typeOptions.types.includes(state.view().type)) state.show({ type: '' });
    types.replaceChildren(...['', ...typeOptions.types].map((type) => {
      const option = el(document, 'option', { text: type === '' ? text(lang, 'allTypes') : type });
      option.value = type;
      option.selected = type === state.view().type;
      return option;
    }));
  }

  function render(): void {
    if (!shell || !tables) return;
    const active = document.activeElement;
    const find = active instanceof HTMLElement && active !== document.body ? rememberFocusTarget(active) : null;
    fillTypeFilter();
    const scope = state.scope(), { query } = state.view();
    if (scope === null) state.show({ scope: null });
    if (query !== drawnQuery) root.querySelector<HTMLInputElement>('input[data-role="search"]')!.value = drawnQuery = query;
    tables.draw(scope);
    shell.detailsPanel.textContent = `${text(lang, 'details')}: ${NOT_HERE[lang]}`;
    shell.validation.textContent = `${text(lang, 'validation')}: ${NOT_HERE[lang]}`;
    shell.update({
      counts: '', backHidden: true, detailsLabel: text(lang, 'details'), undoDisabled: !state.canStep(false), redoDisabled: !state.canStep(true), bulkStatus: '', boxSelect: false, bulkDisabled: true,
      graphStyle: 'simplified', notExported: false, exportNotice: { text: '', unconfirmed: false }, layout: 'dagre',
    });
    nav.drawn();
    if (find && focusIsLost(document)) restoreFocus(find() ?? root.querySelector<HTMLElement>('[data-role="tab"][aria-selected="true"]'));
    const work = afterDrawing;
    afterDrawing = null;
    work?.();
    const { made } = side.facts();
    if (made === preparedFor) return;
    preparedFor = made;
    afterPaint?.(prepare);
  }

  // Makes what the first use of the tables of licenses and relationships would wait for, in tasks that end soon.
  async function prepare(): Promise<void> {
    while (prepareUsers(side)) await turn();
    countIn(side, 'relationships', NONE);
  }

  function applyLabels(): void {
    types.setAttribute('aria-label', text(lang, 'typeFilter'));
    licenses.apply();
  }

  const commands: ShellCommands = {
    search: (value) => field.type(value, search),
    searchNext: (value) => field.now(value, search),
    lang(next) {
      lang = next;
      document.documentElement.lang = next;
      shell?.setLang(next);
      applyLabels();
      render();
    },
    tab: user((tab: TabId) => send({ type: 'tab', tab })),
    collapse(collapsed) {
      send({ type: 'panelCollapsed', collapsed });
      tables?.redraw();
    },
    collapseHeader(collapsed) {
      send({ type: 'headerCollapsed', collapsed });
      tables?.redraw();
    },
    mode(mode) {
      send({ type: 'mode', mode });
      render();
    },
    undo: step(false),
    redo: step(true),
    menu: (open) => send({ type: 'menu', open }),
    licenses: licenses.open,
    async exportJson() {
      if (isExporting) return;
      isExporting = true;
      try {
        // Each piece goes to the browser as a blob, which can lie on the disk, and a turn lets the page answer.
        const pieces: Blob[] = [];
        for (const piece of exportPieces(side)) {
          pieces.push(new Blob([piece]));
          await turn();
        }
        download(document, `${fileStem(title)}.json`, new Blob(pieces, { type: 'application/ld+json' }));
      } finally {
        isExporting = false;
      }
    },
    validation: () => shell?.validation.scrollIntoView({ block: 'start' }),
    layout: notHere, boxSelect: notHere, graphStyle: notHere, page: notHere, exportHtml: notHere, exportAs: notHere, openElement: notHere, openRelationship: notHere,
    bulk: notHere, copy: notHere, paste: notHere, back: notHere, zoom: notHere, palette: notHere, show: notHere, detailsPanel: notHere,
    closeEditNotice: notHere, dismissExportNotice: notHere, exportReceived: notHere,
  };

  function wire(api: ShellHandle): void {
    shell = api;
    api.typeHost.append(types);
    // The value is read here: a typed search that user() applies first redraws the options.
    types.addEventListener('change', () => user((type: string) => state.change({ type }))(types.value));
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-role="export-as"], [data-role="export-html"], [data-role="menu-export-html"]')) {
      button.disabled = true;
      button.style.opacity = '0.4';
    }
    tables = tablePart(api.table!.tableHost, grid, {
      side, edits, state, layout, searchDelay, copies, send, render, drawing, user, notHere, lang: () => lang, screen: () => screen, notify: clip.notify,
      afterDrawing: (work) => { afterDrawing = work; },
    });
    api.dialogHost.append(clip.element, licenses.dialog);
    document.addEventListener('keydown', ({ key }) => { if (key === 'Escape' && !licenses.dialog.open) tables?.dismiss(); }, { signal: closed.signal });
    applyLabels();
    if (!nav.start()) render();
  }

  root.replaceChildren();
  const app = createApp(App, {
    initialLang: lang, initialScreen: screen, title, icon: document.querySelector('link[rel="icon"]')?.getAttribute('href') ?? '', exportable: true, commands, onReady: wire,
  });
  app.mount(root);
  return {
    unmount() {
      closed.abort();
      nav.stop();
      field.stop();
      tables?.stop();
      app.unmount();
    },
  };
}
