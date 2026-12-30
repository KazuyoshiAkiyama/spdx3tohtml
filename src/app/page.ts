import type { ValidateFunction } from 'ajv';
import { createApp } from 'vue';
import App from './App.vue';
import { buildClipStatus, copyCommands, type ClipboardApi } from './clipboard.ts';
import { detailsPart } from './details-part.ts';
import { el } from './dom.ts';
import { editsPart, type EditsPart } from './edits-part.ts';
import { browserHost, exportCommands, type ExportHost } from './export-as.ts';
import { commitField, focusIsLost, isTextTarget, rememberFocusTarget, restoreFocus } from './focus.ts';
import { text } from './i18n.ts';
import type { Adapter } from './adapter.ts';
import type { GraphAttach } from './graph-binding.ts';
import { fillTypeFilter } from './graph-chrome.ts';
import { graphPart } from './graph-part.ts';
import { jsonBlob, pageBlob, type PackedKernel } from './exported-files.ts';
import { buildLicenseDialog } from './license-dialog.ts';
import { decodeNav, navHostOf, navSync, type Nav, type NavHost } from './nav-history.ts';
import { NO_NODE_ACTIONS } from './node-actions.ts';
import type { OlderDocument, PageContext } from './page-context.ts';
import { packagesPart } from './packages-part.ts';
import { pageState } from './page-state.ts';
import { questions } from './questions.ts';
import { reportText, type Report } from './report.ts';
import { editNoticeShown, nextScreen, popupOpen, popupRequested, startScreen, type InteractionMode, type PopupContent, type ScreenEvent, type ViewName } from './screen.ts';
import { searchField } from './search-field.ts';
import type { ShellCommands, ShellHandle } from './shell.ts';
import { columnCheck } from './table-page.ts';
import { tablePart } from './table-part.ts';
import type { GridMount } from './table.ts';
import { validationPanel, type IssuePlace, type Schedule } from './validation-view.ts';
import { DEFAULT_LAYOUT } from '../config/columns.ts';
import type { Lang, PageInput } from '../html/page.ts';
import type { LicenseTexts } from '../model/license-texts.ts';
import { isRelationship } from '../model/document.ts';
import { withChangeColumn } from '../model/diff-rows.ts';
import { layoutPropertyKeys, type TableLayout } from '../model/tables.ts';
import { gridTabFor, type TabId } from '../model/tabs.ts';
import type { ValidationSource } from '../model/validate.ts';
import { parseNotices } from '../notice/notices.ts';
import { cardFacts, classesOf, countIn, editing, elementAt, exportPieces, firstNodeOfId, graphNodes, newCreationInfo, NONE, perVersion, prepareReferences, prepareUsers, showProperties, validationSource, type Findings, type Report as ReadReport, type Kernel } from '../kernel/index.ts';

const SEARCH_DELAY = 200;
// What takes the focus in each view when nothing else does.
const FOCUS_OF: Record<ViewName, string> = { table: '[data-role="tab"][aria-selected="true"]', graph: '#graph', packages: '#packages-view [role="treeitem"][tabindex="0"]' };
const REFUSED: Record<Lang, string> = { en: 'The change was refused', ja: '変更できませんでした' };
const HALVES_REPLACED: Record<Lang, string> = { en: 'Halves of characters (lone surrogates) replaced with U+FFFD', ja: 'U+FFFD に置き換えた片方だけのサロゲートの数' };

function changedInReading({ halves, inexactNumbers }: ReadReport, lang: Lang): string {
  return [
    ...(halves > 0 ? [text(lang, 'readHalves', { count: halves })] : []),
    ...(inexactNumbers > 0 ? [text(lang, 'readInexact', { count: inexactNumbers })] : []),
  ].join(' ');
}

export interface PageOptions {
  root: HTMLElement;
  side: Kernel;
  findings: Findings;
  older?: OlderDocument | undefined;
  kernel: PackedKernel;
  adapter?: Adapter;
  readReport?: ReadReport | undefined;
  parts: Omit<PageInput, 'lang'>;
  lang: Lang;
  mode?: InteractionMode;
  grid: GridMount;
  attachGraph: GraphAttach;
  loadValidator: () => ValidateFunction;
  start?: ViewName;
  clipboard: () => ClipboardApi | undefined;
  layout?: TableLayout;
  licenseTexts?: LicenseTexts;
  host?: Partial<ExportHost>;
  now?: () => Date;
  nav?: NavHost | null;
  searchDelay?: number;
  // Runs work after the drawing, also in a page that draws no frames, and in another task. Without it, the validation runs through in the drawing.
  schedule?: Schedule;
  // Ends the task in a long question. Without it, each question runs through.
  turn?: () => Promise<void>;
}

export function mount({ root, side, findings, older, kernel, adapter, readReport, parts, lang, mode = 'view', grid, clipboard, layout: ownLayout = DEFAULT_LAYOUT, licenseTexts, host, now = () => new Date(), nav: navHost, searchDelay = SEARCH_DELAY, schedule, turn, attachGraph, loadValidator, start = 'table' }: PageOptions): { unmount: () => void } {
  const layout = older ? withChangeColumn(ownLayout) : ownLayout;
  showProperties(side, layoutPropertyKeys(layout));
  const edits = editing(side, findings, (count) => {
    const say = (): void => clip.notify(`${HALVES_REPLACED[lang]}: ${count}`);
    say();
    // Again after what a paste says of itself.
    queueMicrotask(say);
  });
  const state = pageState(side, {
    refused: (reason) => clip.notify(`${REFUSED[lang]}: ${reason}`),
    edited: () => exporting.forget(),
    selectionChanges: () => send({ type: 'editNoticeClosed' }),
    selected: () => {
      report = null;
      send({ type: 'popup', popup: popupOfSelection() });
    },
    popup: () => popupRequested(screen),
    showPopup: (popup) => send({ type: 'popup', popup }),
  });
  let screen = startScreen(parts.edit === false || older ? 'viewOnly' : mode, start, parts.view);
  let shell: ShellHandle | null = null;
  let tables: ReturnType<typeof tablePart> | null = null;
  let graph: ReturnType<typeof graphPart> | null = null;
  let packages: ReturnType<typeof packagesPart> | null = null;
  let details: ReturnType<typeof detailsPart> | null = null;
  let editor: EditsPart | null = null;
  let report: Report | null = null;
  // The size of a table that was hidden is known after it is shown.
  let isTableNew = false;
  // What had the focus before the notice about the View mode.
  let noticeFrom: (() => HTMLElement | null) | null = null;
  let drawnQuery = '', preparedFor = -1;
  let afterDrawing: (() => void)[] = [];
  let unlisten = (): void => {};
  const field = searchField(searchDelay);
  const types = el(document, 'select', { dataRole: 'type-filter' });
  const clip = buildClipStatus(document);
  const copies = copyCommands(document, clip, clipboard, () => lang);
  const licenses = buildLicenseDialog(document, () => lang, parseNotices(parts.notices));
  const exporting = exportCommands({
    owner: document,
    title: parts.title,
    source: {
      version: () => side.facts().version,
      write(clock) {
        const edited = newCreationInfo(side, clock, edits.judgedIds()), json = () => exportPieces(side, edited?.operations);
        return {
          edits: edited?.edits ?? null,
          json: (done, failed) => questions(turn).ask(jsonBlob(json()), done, failed),
          page: () => pageBlob({ ...parts, lang }, json(), kernel, turn, adapter && licenseTexts ? licenseTexts : null),
        };
      },
    },
    now,
    host: { ...browserHost(window), ...host },
    lang: () => lang,
    validated: () => checks.done(),
    render,
    // A page that cannot edit has nothing to save.
    adapter: adapter && (screen.mode.kind === 'viewOnly' ? { ...adapter, save: undefined } : adapter),
    openingNotice: (language) => readReport ? changedInReading(readReport, language) : '',
  });
  let dialogs: readonly { dialog: HTMLDialogElement; apply(): void }[] = [exporting.dialog, licenses];

  const flush = (): void => {
    field.flush();
    tables?.flush();
  };
  const isColumn = columnCheck(layout);
  const nav = navSync(navHostOf(navHost, window, schedule?.afterPaint), currentNav, (hash) => {
    const want = decodeNav(hash, isColumn);
    flush();
    if (document.activeElement instanceof HTMLElement && root.contains(document.activeElement)) document.activeElement.blur();
    for (const { dialog } of dialogs) if (dialog.open) dialog.close();
    send({ type: 'tab', tab: want.tab });
    const node = firstNodeOfId(side, want.element);
    state.quietly(() => {
      state.show({ type: want.type });
      state.setScope(firstNodeOfId(side, want.scope));
      graph?.open(want.breadcrumb.flatMap((id) => firstNodeOfId(side, id) ?? []), want.page === 'graph' && want.graphReturnsToTable, want.tab);
      if (tables) tables.open(want.filters, want.row, node);
      else state.select(node);
      if (screen.page.kind !== want.page && screen.views === 'both') showView(want.page);
      if (screen.page.kind !== 'table') {
        afterDrawing = [];
        // The table behind the other view shows the tab of the address.
        tables?.draw(state.scope());
      }
    });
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

  const sources = perVersion<ValidationSource>(side);
  // One source for each version, so that undo and redo find the findings of a version again.
  function source(): ValidationSource {
    let made = sources.get();
    if (!made) sources.set(made = validationSource(side));
    return made;
  }
  const checks = validationPanel({ owner: document, lang: () => lang, schedule: schedule ?? null, loadValidator, onIssue: goToIssue, paint: drawAround });

  const rememberFocused = (): (() => HTMLElement | null) | null => {
    const active = document.activeElement;
    return active instanceof HTMLElement && active !== document.body ? rememberFocusTarget(active) : null;
  };
  const send = (event: ScreenEvent): void => {
    const next = nextScreen(screen, event);
    if (editNoticeShown(next) && !editNoticeShown(screen)) noticeFrom = rememberFocused();
    screen = next;
    shell?.show(screen);
  };
  const allowEdit = (): boolean => {
    send({ type: 'editAttempted' });
    return screen.mode.kind === 'edit';
  };
  const isPackage = (node: number | null): boolean => node !== null && gridTabFor(elementAt(side, node)) === 'packages';
  function popupOfSelection(): PopupContent {
    const { externalId, selected } = state.view();
    if (externalId !== null) return 'external';
    return selected !== null && !isRelationship(elementAt(side, selected)) ? 'element' : 'none';
  }

  function showView(view: ViewName, popup = popupOfSelection()): void {
    if (view === 'graph') {
      send({ type: 'page', page: 'graph', popup });
      return graph?.resize();
    }
    graph?.leavePackageGraph(true);
    isTableNew ||= screen.page.kind !== 'table';
    send({ type: 'page', page: view });
  }

  function showInPackages(node: number | null): void {
    // A search shows no tree.
    if (state.view().query !== '') state.change({ query: '' });
    if (node !== state.view().selected) state.select(node);
    showView('packages');
  }

  function goTo(node: number, field: string | null = null): void {
    const focus = (): void => { if (field !== null) afterDrawing.push(() => details?.focusField(field)); };
    flush();
    if (graph) return graph.goTo(node, focus);
    user(() => {
      state.asOneStep(() => {
        state.select(node);
        tables?.reveal(node);
      });
      focus();
    })();
  }

  function goToIssue({ graphIndex, field }: IssuePlace): void {
    if (graphIndex === null && screen.views !== 'graph') {
      return user(() => {
        send({ type: 'tab', tab: 'document' });
        showView('table');
        if (field !== null) afterDrawing.push(() => tables?.focusRoot(field));
      })();
    }
    const node = graphIndex === null ? side.facts().document : graphNodes(side)[graphIndex]!;
    if (node === null) user(() => { report = { kind: 'rootNotDrawn' }; })();
    else goTo(node, graphIndex === null ? null : field);
  }

  function editSelected(): void {
    send({ type: 'panelRequested' });
    const isAllowed = allowEdit();
    render();
    if (isAllowed) shell?.detailsPanel.querySelector<HTMLElement>('input, textarea, select')?.focus();
  }

  const step = (isForward: boolean) => (): void => {
    flush();
    if (!state.canStep(isForward)) return;
    send({ type: 'editNoticeClosed' });
    state.step(isForward);
    graph?.forgetViews();
    report = null;
    render();
  };
  const search = (query: string): void => {
    if (query === state.view().query) return;
    state.change({ query });
    render();
  };
  const searchNext = (step: 1 | -1) => (query: string): void => {
    if (screen.page.kind !== 'graph') return search(query);
    if (query !== state.view().query) state.change({ query });
    graph?.showMatch(step);
  };

  function currentNav(): Nav {
    const { selected, selectedRow, scope, type, breadcrumb } = state.view(), { tab } = screen;
    return {
      page: screen.views === 'both' ? screen.page.kind : 'table', tab, element: state.idOf(selected), row: selectedRow?.tab === tab ? selectedRow.key : null, scope,
      breadcrumb: breadcrumb.flatMap((node) => state.idOf(node) ?? []), type, filters: tables?.filters() ?? {}, graphReturnsToTable: graph?.returnsToTable() ?? false,
    };
  }

  let known: { version: number; types: string[]; elementCount: number } | null = null;
  function classesNow() {
    const { version } = side.facts();
    if (known?.version !== version) {
      const { classes, counts, listed } = classesOf(side);
      known = { version, elementCount: counts.reduce((sum, count) => sum + count, 0), types: [...new Set([...classes, ...listed])].filter((type) => type !== '').sort((a, b) => a.localeCompare(b)) };
    }
    return known;
  }

  // Draws, and gives the focus back to what the drawing replaced.
  function redraw(place: () => void): void {
    const find = rememberFocused();
    place();
    drawAround();
    if (focusIsLost(document)) {
      const next = details?.leaving();
      if (next) next.focus();
      else if (find) restoreFocus(find() ?? noticeFrom?.() ?? root.querySelector<HTMLElement>(FOCUS_OF[screen.page.kind]));
    }
    if (isTableNew) tables?.redraw();
    isTableNew = false;
    for (const work of afterDrawing.splice(0)) work();
  }

  // Draws what depends on the table and on the graph.
  function drawAround(): void {
    if (!shell || !details) return;
    const { breadcrumb, picked, graphStyle, layout } = state.view();
    shell.update({
      counts: graph?.counts() ?? '', backHidden: breadcrumb.length === 0, detailsLabel: details.draw(graph?.actions() ?? NO_NODE_ACTIONS), undoDisabled: !state.canStep(false), redoDisabled: !state.canStep(true),
      bulkStatus: reportText(report, lang), boxSelect: graph?.boxSelect() ?? false, bulkDisabled: picked.length === 0, graphStyle, notExported: exporting.notExported(), saving: exporting.saving(), exportNotice: exporting.notice(), layout, isPackage: isPackage(state.view().selected), isDrawing: graph?.isDrawing() ?? false,
    });
    nav.drawn();
  }

  function drawParts(): void {
    if (!shell) return;
    editor?.settle();
    state.show({ type: fillTypeFilter(types, classesNow().types, state.view().type, lang) });
    const scope = state.scope(), { query } = state.view();
    if (scope === null) state.show({ scope: null });
    if (query !== drawnQuery) root.querySelector<HTMLInputElement>('input[data-role="search"]')!.value = drawnQuery = query;
    if (screen.page.kind === 'table') tables?.draw(scope);
    graph?.draw();
    packages?.draw();
    checks.draw(shell.validation, source());
  }

  function render(): void {
    if (!shell) return;
    redraw(drawParts);
    const { made } = side.facts();
    if (made === preparedFor) return;
    preparedFor = made;
    schedule?.afterPaint(prepare);
  }

  // Makes what the first use of the details panel, of the package tree, and of the tables of licenses and relationships would wait for, in short tasks.
  async function prepare(): Promise<void> {
    while (!prepareReferences(side)) await turn?.();
    if (packages) {
      await turn?.();
      cardFacts(side);
    }
    if (!tables) return;
    await turn?.();
    prepareUsers(side);
    await turn?.();
    countIn(side, 'relationships', NONE);
  }

  function applyLabels(): void {
    types.setAttribute('aria-label', text(lang, 'typeFilter'));
    for (const { apply } of dialogs) apply();
  }

  const commands: ShellCommands = {
    search(value) {
      send({ type: 'editNoticeClosed' });
      field.type(value, search);
    },
    searchNext: (value, step) => field.now(value, searchNext(step)),
    lang(next) {
      lang = next;
      document.documentElement.lang = next;
      shell?.setLang(next);
      applyLabels();
      render();
    },
    tab: user((tab: TabId) => {
      send({ type: 'tab', tab });
      showView('table');
    }),
    collapse(collapsed) {
      send({ type: 'panelCollapsed', collapsed });
      if (screen.page.kind === 'table') tables?.redraw();
      else render();
    },
    collapseHeader(collapsed) {
      send({ type: 'headerCollapsed', collapsed });
      if (screen.page.kind === 'table') return tables?.redraw();
      graph?.resize();
      render();
    },
    mode(mode) {
      send({ type: 'mode', mode });
      render();
    },
    undo: step(false),
    redo: step(true),
    menu: (open) => send({ type: 'menu', open }),
    licenses: licenses.open,
    exportJson: exporting.exportJson,
    validation() {
      send({ type: 'panelRequested' });
      render();
      shell?.validation.scrollIntoView({ block: 'start' });
      shell?.validation.querySelector('h2')?.focus({ preventScroll: true });
    },
    layout: drawing((layout) => { if (layout !== state.view().layout) state.change({ layout }); }),
    boxSelect: drawing((isOn: boolean) => graph?.setBoxSelect(isOn)),
    graphStyle: drawing((style) => graph?.chooseStyle(style)),
    page: user((view: ViewName) => showView(view)),
    show(view) {
      if (view === 'table') user(() => graph?.showInTable())();
      else if (view === 'graph') graph?.showInGraph(state.view().selected);
      else user(() => showInPackages(state.view().selected))();
    },
    back: drawing(() => graph?.back()),
    cancelGraph: drawing(() => {
      // A search that still waits is part of what is taken back.
      flush();
      graph?.cancel();
    }),
    zoom: (kind) => graph?.zoom(kind),
    exportHtml: exporting.exportHtml, exportAs: () => void exporting.exportAs(), save: () => exporting.save?.(),
    openElement: drawing(() => editor?.openElement()),
    openRelationship: drawing(() => editor?.openRelationship()),
    bulk: drawing(() => editor?.openBulk()),
    copy: () => void editor?.clips.copySelection(),
    paste: () => void editor?.clips.pasteSelection(),
    palette: drawing((type: string) => editor?.palette(type)),
    detailsPanel: drawing((pinned: boolean) => send({ type: 'panelPinned', pinned })),
    closeEditNotice: drawing(() => send({ type: 'editNoticeClosed' })),
    dismissExportNotice: exporting.dismiss, exportReceived: exporting.received,
  };

  function wire(api: ShellHandle): void {
    shell = api;
    api.typeHost.append(types);
    // The value is read here: a typed search that user() applies first redraws the options.
    types.addEventListener('change', () => user((type: string) => state.change({ type }))(types.value));
    const page: PageContext = {
      side, older, edits, state, layout, searchDelay, copies, send, render, drawing, user, allowEdit, showView, popupOfSelection, isPackage, showInPackages, editSelected, drawLater: redraw, lang: () => lang, screen: () => screen, notify: clip.notify,
      afterDrawing: (work) => { afterDrawing.push(work); },
      inspect({ index, key }) {
        send({ type: 'panelCollapsed', collapsed: false });
        state.select(index);
        afterDrawing.push(() => details?.focusField(key));
      },
      report: (next) => { report = next; },
      elementCount: () => classesNow().elementCount,
      reveal: (node, focus) => tables?.reveal(node, focus),
      showFinding: (key) => tables?.showFinding(key),
      goTo,
    };
    editor = editsPart({ root, chooserHost: api.graph?.chooserHost ?? null, clip, board: clipboard, turn }, page);
    if (screen.mode.kind !== 'viewOnly') dialogs = [...editor.dialogs, ...dialogs];
    if (api.graph) graph = graphPart(api.graph, attachGraph, page, editor, turn);
    if (api.table) tables = tablePart(api.table.tableHost, grid, page, editor, graph);
    if (api.packagesHost) packages = packagesPart(api.packagesHost, page, editor);
    details = detailsPart(api.detailsPanel, page, licenseTexts ?? null, editor, graph);
    api.dialogHost.append(clip.element, ...dialogs.map(({ dialog }) => dialog));
    listen(editor);
    applyLabels();
    if (!nav.start()) render();
  }

  // The keys, and the copy and paste events, that no field and no dialog takes.
  function listen({ clips, removeRows, removeSelected }: EditsPart): void {
    const isFree = ({ target }: Event): boolean => !dialogs.some(({ dialog }) => dialog.open) && !isTextTarget(target);
    const onKeyDown = (event: KeyboardEvent): void => {
      const key = event.key.toLowerCase(), isCommand = event.ctrlKey || event.metaKey, isBusy = dialogs.some(({ dialog }) => dialog.open);
      if (isCommand && key === 's') {
        if (older) return;
        event.preventDefault();
        if (isBusy) return;
        commitField(document);
        return exporting.save ? exporting.save() : void exporting.exportAs();
      }
      if (isBusy) return;
      const isEditable = isFree(event) && screen.mode.kind !== 'viewOnly', { selected } = state.view();
      if (isCommand && isEditable && (key === 'z' || key === 'y')) {
        event.preventDefault();
        return step(key === 'y' || event.shiftKey)();
      }
      const isReading = event.target instanceof Element && event.target.closest('[data-role="listed-text"]') !== null;
      if ((key === 'delete' || key === 'backspace') && isEditable && !isReading && selected !== null && screen.page.kind !== 'packages') {
        event.preventDefault();
        const rows = screen.page.kind === 'table' ? tables?.rowsOfElement(selected) ?? 0 : 0;
        return drawing(() => (rows > 1 ? removeRows(selected, rows) : removeSelected()))();
      }
      if (key !== 'escape' || tables?.dismiss() || !(popupOpen(screen) || editNoticeShown(screen))) return;
      send({ type: 'editNoticeClosed' });
      if (popupOpen(screen)) graph?.closePopup();
      render();
    };
    const onCopy = (event: ClipboardEvent): void => {
      const selection = document.getSelection();
      if (screen.page.kind !== 'graph' || !isFree(event) || !event.clipboardData || state.view().picked.length === 0 || (selection && !selection.isCollapsed)) return;
      if (clips.copyTo(event.clipboardData)) event.preventDefault();
    };
    const onPaste = (event: ClipboardEvent): void => {
      const pasted = event.clipboardData?.getData('text/plain');
      if (screen.page.kind !== 'graph' || screen.mode.kind === 'viewOnly' || !isFree(event) || !pasted) return;
      event.preventDefault();
      clips.applyPaste(pasted);
    };
    const onBeforeUnload = (event: BeforeUnloadEvent): void => {
      if (!exporting.notExported() && !exporting.saving()) return;
      event.preventDefault();
      event.returnValue = true;
    };
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('copy', onCopy);
    document.addEventListener('paste', onPaste);
    unlisten = () => {
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('paste', onPaste);
    };
  }

  root.replaceChildren();
  const app = createApp(App, {
    initialLang: lang, initialScreen: screen, title: parts.title, icon: parts.icon ?? '', exportable: !older, adapter: adapter?.name ?? null, saves: exporting.save !== undefined, commands, onReady: wire,
  });
  app.mount(root);
  return {
    unmount() {
      unlisten();
      nav.stop();
      graph?.stop();
      field.stop();
      tables?.stop();
      app.unmount();
    },
  };
}
