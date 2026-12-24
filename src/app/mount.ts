import { createApp } from 'vue';
import { graphOf, relatableId, type SpdxDocument } from '../model/document.ts';
import { NO_EXPANSION, startLimit, withoutGhosts } from '../model/depth.ts';
import { shownOnlyAt } from '../model/classify.ts';
import { documentIndex } from '../model/index.ts';
import { cellEditor } from '../model/cell-edit.ts';
import type { GraphElements } from '../model/presentation.ts';
import { objectMatches } from '../model/query.ts';
import { letGoDocumentElements } from '../model/scene.ts';
import type { LicenseTexts } from '../model/license-texts.ts';
import { NO_VEX, type VexStatement } from '../model/vex.ts';
import { changeCounts, diffCounts, elementChange, withChangeColumn, type DiffBase } from '../model/diff-rows.ts';
import { activeColumns, documentPanel, layoutPropertyKeys, tabCounts, tableFacts, withFilter, type ColumnFilter, type ColumnId, type Row, type TableLayout } from '../model/tables.ts';
import { beforeCellsBuild } from '../model/table-cells.ts';
import { columnFacets, filterRows, viewRows } from '../model/table-view.ts';
import type { TabId } from '../model/tabs.ts';
import type { CellSource } from '../model/cell.ts';
import { DEFAULT_LAYOUT } from '../config/columns.ts';
import type { Lang, PageInput } from '../html/page.ts';
import { text } from './i18n.ts';
import { depthSlider } from './depth-control.ts';
import { el } from './dom.ts';
import { NO_NODE_ACTIONS, nodeActionsKey, relativesFor, samePane, type NodeActions, type PaneKey, type Relatives } from './node-actions.ts';
import { layoutEngine } from './layout.ts';
import type { GraphAttach, GraphSelectOrigin } from './graph-binding.ts';
import App from './App.vue';
import { cardOpen, nextScreen, offerShown, startScreen, type Card, type InteractionMode, type PageName, type ScreenEvent } from './screen.ts';
import type { GraphHosts, ShellBus, ShellHandle } from './shell.ts';
import { buildLicenseDialog } from './license-dialog.ts';
import { validationPanel } from './validation-view.ts';
import { fillTypeFilter, renderEmpty, renderLegend, renderPopup, renderPreparing, renderScope, renderTrail, scopeName, type EmptyReason } from './graph-chrome.ts';
import { reportText, type Report } from './report.ts';
import { renderInspector } from './inspector.ts';
import { editCommands } from './edit-commands.ts';
import { parseNotices } from '../notice/notices.ts';
import { browserHost, exportCommands, type ExportHost } from './export-as.ts';
import type { GridMount } from './table.ts';
import { focusIsLost, giveBack, stopsOf, trackStop } from './focus.ts';
import { buildClipStatus, clipCommands, type ClipboardApi } from './clipboard.ts';
import { decodeNav, navHostOf, navSync, type NavHost } from './nav-history.ts';
import { searchField } from './search-field.ts';
import { NO_FILTERS, pageCommands, type PageState, type Session, type UndoHistory } from './page-commands.ts';
import { columnCheck, createTablePage, type TablePageModel } from './table-page.ts';
import type { SelectHow } from './table.ts';

const SEARCH_DELAY = 200;
interface Schedule {
  soon(task: () => void): void;
  afterPaint(task: () => void): void;
}

export interface MountOptions {
  root: HTMLElement;
  document: SpdxDocument;
  parts: Omit<PageInput, 'lang'>;
  lang?: Lang;
  mode?: InteractionMode;
  page?: PageName;
  layout?: TableLayout;
  vex?: readonly VexStatement[];
  licenseTexts?: LicenseTexts;
  diff?: DiffBase;
  clipboard?: ClipboardApi | null;
  host?: Partial<ExportHost>;
  now?: () => Date;
  searchDelay?: number;
  schedule?: Schedule;
  nav?: NavHost | null | undefined;
  attachGraph: GraphAttach;
  grid: GridMount;
}

export interface Mounted {
  getDocument(): SpdxDocument;
}

let activeApp: { unmount(): void } | null = null;
let releasePage: (() => void) | null = null;

export function mount(options: MountOptions): Mounted {
  releasePage?.();
  releasePage = null;
  activeApp?.unmount();
  activeApp = null;
  beforeCellsBuild(letGoDocumentElements);
  const base = options.diff ?? null;
  const tableLayout = base ? withChangeColumn(options.layout ?? DEFAULT_LAYOUT) : options.layout ?? DEFAULT_LAYOUT;
  const propertyKeysOf = layoutPropertyKeys(tableLayout);
  const vex = options.vex ?? NO_VEX;
  const licenseTexts = options.licenseTexts ?? null;
  const state: PageState = {
    doc: options.document,
    selected: null,
    entry: null,
    query: '',
    type: '',
    sorts: {},
    filters: {},
    tableSearch: {},
    scope: null,
    layout: 'dagre',
    lang: options.lang ?? 'en',
    trail: [],
    savedSelection: null,
    depthLimit: null,
    depthAuto: true,
    expansion: NO_EXPANSION,
    boxSelect: false,
    canvas: 'human',
    picked: [],
    renames: new Map(),
    externalId: null,
    report: null,
    graphFailed: false,
    screen: startScreen(options.parts.edit === false || base ? 'viewOnly' : (options.mode ?? 'view'), options.page ?? 'table', options.parts.view),
  };
  let shell: ShellHandle | null = null;
  const session: Session = { graph: null, savedView: null, pendingView: null, jumpReturn: null, tablePage: null, countsText: '', popupKey: null, graphLoad: 'idle', graphReady: [] };
  const history: UndoHistory = { undoStack: [], redoStack: [], restoring: false, jump: null };
  let leaving: (() => HTMLElement | null) | null = null;
  let noticeFrom: (() => HTMLElement | null) | null = null;
  const headerField = searchField(options.searchDelay ?? SEARCH_DELAY);
  const tableField = searchField(options.searchDelay ?? SEARCH_DELAY);
  const {
    record, undo, redo, detailOf, sideLabel, scopeAt, depthInfo, elementsOfScope, rowsOf, shownEntry, currentElements,
    currentNav, applyNav, setScope, goPage, openPackageGraph, returnFromJump, selectEntry, openFinding, showInTable, showInGraph, showMatch, jumpTo, reveal,
    tableSearch, toggleSort, chooseCanvas, keepDrawnSelection, select, applyBox, drillInto, leaveTo, dropTrail, adopt, clearFilter, clearScope, chooseType,
    revealNew, expand, goToRelative, collapse,
  } = pageCommands({
    state,
    session,
    history,
    base,
    propertyKeysOf,
    vex,
    depth: { fade: () => depth.fade(), forget: () => depth.forget() },
    send,
    setCard,
    render,
    paint,
    onGraph,
    focusField,
    showQuery,
    applyTyped,
  });
  const depth = depthSlider({ state, info: depthInfo, detail: detailOf, record, keepDrawnSelection, render, setFade: (at) => session.graph?.setDepthFade(at) });
  let inspectorKey: PaneKey | null = null;
  const schedule = options.schedule ?? null;
  const doc = options.root.ownerDocument;
  const typeFilter = el(doc, 'select');
  typeFilter.dataset['role'] = 'type-filter';
  const isColumn = columnCheck(tableLayout);
  const nav = navSync(navHostOf(options.nav, doc.defaultView), currentNav, (hash) => {
    const want = decodeNav(hash, isColumn);
    applyTyped();
    leaveInput();
    applyNav(want);
  });
  const lang = (): Lang => state.lang;
  const clip = buildClipStatus(doc);
  const board = (): ClipboardApi | undefined => (options.clipboard === undefined ? doc.defaultView?.navigator.clipboard : options.clipboard ?? undefined);
  doc.documentElement.lang = state.lang;
  const edits = editCommands({ root: options.root, state, shellOf: () => shell, select, allowEdit, edited, adopt, revealNew, redrawInspector, render });
  const checks = validationPanel({ owner: doc, lang, schedule, jump: user(jumpTo), paint });
  const exporting = exportCommands({
    owner: doc,
    original: options.document,
    pageParts: options.parts,
    now: options.now ?? (() => new Date()),
    host: { ...browserHost(window), ...options.host },
    state,
    validated: () => checks.done(),
    render,
  });
  const licenseDialog = buildLicenseDialog(doc, lang, parseNotices(options.parts.notices));
  const clips = clipCommands({ owner: doc, state, clip, board, allowEdit, edited, adopt, render });
  const dialogs = state.screen.mode.kind === 'viewOnly' ? [exporting.dialog, licenseDialog] : [...edits.dialogs, exporting.dialog, licenseDialog, clips.dialog];

  function send(event: ScreenEvent): void {
    const next = nextScreen(state.screen, event);
    if (next === state.screen) return;
    if (offerShown(next) && !offerShown(state.screen)) noticeFrom = heldStop();
    state.screen = next;
    shell?.show(state.screen);
  }

  function applyTyped(): void {
    headerField.flush();
    tableField.flush();
  }

  function user<A extends unknown[]>(action: (...args: A) => void): (...args: A) => void {
    return (...args) => nav.navigate(() => {
      applyTyped();
      action(...args);
    });
  }

  function pickInGraph(index: number | null, origin: GraphSelectOrigin, externalId?: string): void {
    if (origin === 'node' && state.boxSelect) select(index, origin, externalId);
    else user(select)(index, origin, externalId);
  }

  // A field that is being typed in commits on blur, and a browser leaves the focus where it is when it goes back.
  function leaveInput(): void {
    const active = doc.activeElement;
    if (active instanceof HTMLElement && options.root.contains(active)) active.blur();
    for (const { dialog } of dialogs.filter((built) => built.dialog.open)) dialog.close();
  }

  function setCard(card: Card): void {
    send({ type: 'card', card });
  }

  function allowEdit(): boolean {
    send({ type: 'editAttempted' });
    return state.screen.mode.kind === 'edit';
  }

  function showQuery(): void {
    const search = options.root.querySelector('input[data-role="search"]');
    if (search instanceof HTMLInputElement) search.value = state.query;
  }

  function onGraph(task: () => void): void {
    if (session.graphLoad === 'preparing') session.graphReady.push(task);
    else task();
  }

  function prepareGraph(api: GraphHosts, wait: Schedule): void {
    session.graphLoad = 'preparing';
    renderPreparing(api.emptyHost, state.lang);
    api.graphHost.setAttribute('aria-busy', 'true');
    wait.afterPaint(() => {
      session.graphLoad = 'prepared';
      api.graphHost.removeAttribute('aria-busy');
      render();
      session.graphLoad = 'idle';
      const tasks = session.graphReady;
      session.graphReady = [];
      for (const task of tasks) task();
    });
  }

  function tableModel(): TablePageModel {
    const scope = scopeAt();
    const held = state.doc;
    const shared = {
      lang: state.lang,
      tab: state.screen.tab,
      editor: (source: CellSource) => cellEditor(held, source),
      counts: base ? diffCounts(base, state.doc, scope, propertyKeysOf, vex) : tabCounts(state.doc, scope, propertyKeysOf, vex),
      selected: state.selected,
      entry: shownEntry(),
      scope: scopeName(state.doc, scope),
      graphFilter: { query: state.query, type: state.type },
      document: tableFacts(state.doc).document,
      diff: null,
    };
    if (state.screen.tab === 'document') return { ...shared, rows: [], total: 0, sort: null, filters: NO_FILTERS, search: '', facets: () => [], panel: documentPanel(state.doc) };
    const all = rowsOf(state.screen.tab, scope);
    const sort = state.sorts[state.screen.tab] ?? null;
    const filters = state.filters[state.screen.tab] ?? NO_FILTERS;
    const within = state.tableSearch[state.screen.tab] ?? '';
    const { searched, rows } = viewRows(state.doc, all, { query: state.query, type: state.type, sort, within, filters });
    return {
      ...shared,
      rows,
      total: all.length,
      diff: base ? { oldName: base.name, counts: changeCounts(all) } : null,
      sort,
      filters,
      search: tableField.pending() ?? within,
      facets: (column) => columnFacets(filterRows(searched, filters, column), column),
      panel: [],
    };
  }

  function chooseLang(next: Lang): void {
    if (state.lang === next) return;
    state.lang = next;
    doc.documentElement.lang = next;
    shell?.setLang(next);
    applyLabels();
    render();
  }

  function applyLabels(): void {
    typeFilter.setAttribute('aria-label', text(state.lang, 'typeFilter'));
    for (const built of dialogs) built.apply();
  }

  function countsLine(elements: GraphElements, replaced: boolean): string {
    const current = state.lang;
    const filter = { query: state.query, type: state.type };
    const objects = graphOf(state.doc);
    const shown = objects.reduce((sum, obj) => (objectMatches(obj, filter) ? sum + 1 : sum), 0);
    return `${text(current, 'counts', {
      nodes: elements.nodes.length,
      edges: elements.edges.length,
    })} · ${text(current, 'showing', { shown, total: objects.length })}${depthText(current, elements)}${replaced ? ` · ${text(current, 'layoutReplaced')}` : ''}${noticeText(current)}`;
  }

  function paint(): void {
    const current = state.lang;
    const bulkText = reportText(state.report, current);
    shell?.patch({
      counts: session.countsText,
      backHidden: state.trail.length === 0,
      sideLabel: sideLabel(),
      undoDisabled: history.undoStack.length === 0,
      redoDisabled: history.redoStack.length === 0,
      bulkStatus: bulkText,
      boxSelect: state.boxSelect,
      bulkDisabled: state.picked.length === 0,
      canvas: state.canvas,
      notExported: exporting.notExported(),
      exportNotice: exporting.notice(),
      layout: state.layout,
    });
  }

  function depthText(current: Lang, elements: GraphElements): string {
    if (!depth.active() || state.depthLimit === null) return '';
    const total = depthInfo().depth.size;
    if (elements.nodes.length >= total) return '';
    return ` · ${text(current, 'depthCount', { shown: elements.nodes.length, total, depth: state.depthLimit })}`;
  }

  function noticeText(current: Lang): string {
    const parts: string[] = [];
    const inline = documentIndex(state.doc).inlineObjects;
    if (inline > 0) parts.push(text(current, 'inlineNotice', { count: inline }));
    if (state.graphFailed) parts.push(text(current, 'graphFailed'));
    return parts.map((part) => ` · ${part}`).join('');
  }

  function drawGraph(host: HTMLElement, elements: GraphElements, layoutName: string): void {
    try {
      if (!session.graph) session.graph = options.attachGraph(host, elements, layoutName, pickInGraph, applyBox, depth.step, edits.connectHooks);
      else session.graph.update(elements, layoutName);
      session.graph.show(state.picked);
      session.graph.setBoxSelect(state.boxSelect);
      session.graph.setNodeDrag(state.screen.mode.kind === 'edit');
      session.graph.setConnect(connectSource());
      if (session.pendingView) session.graph.setView(session.pendingView);
      session.pendingView = null;
      state.graphFailed = false;
    } catch {
      state.graphFailed = true;
      try {
        session.graph?.destroy();
      } catch {
        state.graphFailed = true;
      }
      session.graph = null;
    }
  }

  function connectSource(): number | null {
    if (state.screen.mode.kind !== 'edit' || state.selected === null) return null;
    return relatableId(state.doc, state.selected) === undefined ? null : state.selected;
  }

  function rowsBehind(index: number): number {
    return state.screen.tab === 'document' ? 0 : rowsOf(state.screen.tab, scopeAt()).filter((row) => row.index === index).length;
  }

  function removeSelected(): void {
    edits.removeAt(state.selected);
  }

  function emptyReason(elements: GraphElements): EmptyReason | null {
    if (graphOf(state.doc).length === 0) return { kind: 'document' };
    if (elements.nodes.length > 0 || detailOf() !== null) return null;
    const filter = [state.query.trim(), state.type].filter((part) => part !== '').join(' · ');
    return filter === '' ? null : { kind: 'filter', filter };
  }

  function edited(next: SpdxDocument, report: Report | null = null, renames = state.renames): void {
    if (next !== state.doc) record();
    state.doc = next;
    state.renames = renames;
    state.entry = null;
    state.report = report;
    exporting.forget();
  }

  function focusField(key: string): void {
    const fields = shell?.inspector.querySelectorAll<HTMLElement>('textarea[data-key], input[data-key], a[data-key], [data-role="class-field"]') ?? [];
    const field = [...fields].find((entry) => entry.dataset['key'] === key);
    if (!field) return;
    field.focus();
    if (typeof field.scrollIntoView === 'function') field.scrollIntoView({ block: 'nearest' });
  }

  function renderGraph(api: GraphHosts, center: number | null, relatives: Relatives): NodeActions {
    const current = state.lang;
    if (state.depthAuto) {
      state.depthAuto = false;
      state.depthLimit = startLimit(depthInfo());
      if (state.selected !== null) reveal(state.selected);
    }
    const depthMax = depthInfo().max;
    if (state.depthLimit !== null && state.depthLimit >= depthMax) state.depthLimit = null;
    const scene = currentElements();
    const elements = withoutGhosts(scene);
    depth.update();
    const layoutName = center === null ? state.layout : 'detail';
    renderLegend(api.legendHost, elements, center === null ? elementsOfScope() : null, current, center === null ? state.type : null, user(chooseType));
    renderTrail(api.trailHost, state.doc, state.trail, current, leaveTo);
    renderEmpty(api.emptyHost, emptyReason(elements), current, user(clearFilter));
    drawGraph(api.graphHost, scene, layoutName);
    session.graph?.setDepthFade(center === null ? depth.fade() : null);
    const chosen = state.selected === null ? undefined : elements.nodes.find((node) => node.data.index === state.selected)?.data;
    const actions: NodeActions = { count: chosen?.collapsed ?? 0, links: chosen?.collapsedBy ?? [], expanded: chosen?.expanded === true };
    const paneKey: PaneKey = { root: state.doc.root, selected: state.selected, lang: current, popup: cardOpen(state.screen), externalId: state.externalId, ...nodeActionsKey(actions), mode: state.screen.mode.kind };
    if (!samePane(session.popupKey, paneKey)) renderPopup(api.popupHost, state.doc, state.selected, cardOpen(state.screen), state.externalId, actions, relatives, current, {
      close() {
        setCard('none');
        state.externalId = null;
        render();
      },
      drill: drillInto,
      ...(shell?.table ? {
        table: user(showInTable),
      } : {}),
      expand,
      collapse,
      relative: user(goToRelative),
      ...(state.screen.mode.kind === 'viewOnly' || (state.selected !== null && shownOnlyAt(state.doc, state.selected)) ? {} : {
        edit() {
          send({ type: 'panelRequested' });
          if (!allowEdit()) {
            render();
            return;
          }
          render();
          const focus = shell?.inspector.querySelector('input, textarea, select');
          if (focus instanceof HTMLElement) focus.focus();
        },
      }),
    });
    session.popupKey = paneKey;
    session.countsText = countsLine(elements, layoutEngine(layoutName, scene) === 'columns');
    return actions;
  }

  function render(): void {
    const find = heldStop();
    draw();
    nav.drawn();
    if (!focusIsLost(doc)) return;
    const next = leaving?.() ?? null;
    if (next) next.focus();
    else if (find) giveBack(find() ?? noticeFrom?.() ?? options.root.querySelector<HTMLElement>(state.screen.page.kind === 'graph' ? '#graph' : '[data-role="tab"][aria-selected="true"]'));
  }

  function redrawInspector(report: Report | null = state.report): void {
    state.report = report;
    inspectorKey = null;
    render();
  }

  function heldStop(): (() => HTMLElement | null) | null {
    const active = doc.activeElement;
    return active instanceof HTMLElement && active !== doc.body ? trackStop(active) : null;
  }

  // The Tab key commits a field, and the commit redraws the inspector before the focus arrives.
  function noteLeaving(section: HTMLElement): void {
    section.addEventListener('keydown', (event) => {
      leaving = null;
      if (event.key !== 'Tab') return;
      const stops = stopsOf(section).filter((stop) => stop.tabIndex >= 0);
      const at = stops.findIndex((stop) => stop === event.target);
      const next = at < 0 ? undefined : stops[at + (event.shiftKey ? -1 : 1)];
      if (next) leaving = trackStop(next);
    }, true);
    section.addEventListener('focusin', () => {
      leaving = null;
    });
  }

  function draw(): void {
    const current = state.lang;
    if (!shell) return;
    edits.closeChooser();
    if (state.trail.some((index) => graphOf(state.doc)[index] === undefined)) dropTrail();
    const center = detailOf();
    state.type = fillTypeFilter(typeFilter, state.doc, state.type, current);
    if (state.scope !== null && scopeAt() === null) state.scope = null;
    if (session.tablePage && state.screen.page.kind === 'table') session.tablePage.update(tableModel());
    if (session.jumpReturn && session.jumpReturn.to !== state.scope) session.jumpReturn = null;
    if (shell.graph) renderScope(shell.graph.scopeHost, state.doc, scopeAt(), current, clearScope, session.jumpReturn ? user(returnFromJump) : null);
    const drawn = state.screen.page.kind === 'graph' ? shell.graph : null;
    if (drawn && schedule && !session.graph && session.graphLoad === 'idle' && !state.graphFailed) prepareGraph(drawn, schedule);
    const relatives = relativesFor(state.doc, state.selected);
    const actions = drawn && session.graphLoad !== 'preparing' ? renderGraph(drawn, center, relatives) : NO_NODE_ACTIONS;
    const inspectorPane: PaneKey = { root: state.doc.root, selected: state.selected, lang: current, popup: false, externalId: null, ...nodeActionsKey(actions), mode: state.screen.mode.kind };
    const changes = base && state.selected !== null ? elementChange(base, state.doc, vex, state.selected) : [];
    const inspected = state.selected;
    if (!samePane(inspectorKey, inspectorPane)) renderInspector(shell.inspector, state.doc, state.selected, actions, relatives, changes, licenseTexts, current, state.screen.mode.kind, {
      set(key, value) {
        if (inspected !== null) edits.setValue(inspected, key, value);
      },
      removeKey(key) {
        if (inspected === null) return;
        edits.removeKey(inspected, key);
      },
      removeObject: removeSelected,
      attempt: allowEdit,
      copy: clips.copy,
      ...(shell.graph ? {
        graph: {
          drill: user(() => {
            if (state.selected === null) return;
            drillInto(state.selected);
            if (state.screen.page.kind !== 'graph') goPage('graph');
          }),
          expand,
          collapse,
          relative: user(goToRelative),
        },
      } : {}),
      select: user((index: number) => select(index)),
    });
    inspectorKey = inspectorPane;
    checks.draw(shell.validation, state.doc);
    paint();
  }

  function wire(api: ShellHandle): void {
    shell = api;
    api.typeHost.append(typeFilter);
    noteLeaving(api.inspector);
    typeFilter.addEventListener('change', user(() => {
      record();
      state.type = typeFilter.value;
      render();
    }));
    if (api.graph) depth.place(api.graph.depthHost);
    if (api.table) session.tablePage = createTablePage(api.table.tableHost, options.grid, tableLayout, {
      tab: user((id: TabId) => {
        send({ type: 'tab', tab: id });
        render();
      }),
      select: (index: number, how?: SelectHow) => (how === 'walk' ? select : user(select))(index),
      entry: (row: Row, how?: SelectHow) => (how === 'walk' ? selectEntry : user(selectEntry))(row),
      finding: user(openFinding),
      editing: () => state.screen.mode.kind === 'edit',
      sort: toggleSort,
      filter: user((column: ColumnId, filter: ColumnFilter | null) => {
        const next = withFilter(state.filters[state.screen.tab] ?? NO_FILTERS, column, filter);
        state.filters = { ...state.filters, [state.screen.tab]: activeColumns(next).length > 0 ? next : NO_FILTERS };
        render();
      }),
      clearFilters: user(() => {
        state.filters = { ...state.filters, [state.screen.tab]: NO_FILTERS };
        render();
      }),
      search: (query) => tableField.type(query, tableSearch(state.screen.tab)),
      searchNow: (query) => tableField.now(query, tableSearch(state.screen.tab)),
      ...(api.graph ? { packageGraph: user(openPackageGraph) } : {}),
      scope(index) {
        setScope(index);
        render();
      },
      clearScope,
      ...(api.graph ? {
        showInGraph: user((index: number) => {
          select(index);
          showInGraph();
        }),
      } : {}),
      canEdit() {
        const allowed = allowEdit();
        if (!allowed && offerShown(state.screen)) options.root.querySelector<HTMLElement>('[data-role="notice-edit"]')?.focus();
        return allowed;
      },
      edit: edits.editCell,
      copy: clips.copy,
      copyClip: clips.copyClip,
      notify: clip.notify,
      paste: clips.read,
      inspect: user((source: CellSource) => {
        send({ type: 'panelFolded', folded: false });
        select(source.index);
        focusField(source.key);
      }),
      add: user(edits.addForTab),
      rowsBehind,
      remove: user((index: number) => edits.removeRows(index, rowsBehind(index))),
    });
    api.dialogHost.append(clip.element, ...dialogs.map((built) => built.dialog));
    const busy = (): boolean => dialogs.some((built) => built.dialog.open);
    const onKeyDown = (event: KeyboardEvent): void => {
      const command = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      const held = busy();
      if (command && key === 's') {
        if (base) return;
        event.preventDefault();
        if (held) return;
        const active = doc.activeElement;
        if (active instanceof HTMLElement && isTextTarget(active)) {
          const find = trackStop(active);
          active.blur();
          giveBack(find());
        }
        void exporting.exportAs();
        return;
      }
      if (held) return;
      const typing = isTextTarget(event.target);
      if (command && !typing && state.screen.mode.kind !== 'viewOnly' && (key === 'z' || key === 'y')) {
        event.preventDefault();
        if (key === 'y' || event.shiftKey) redo();
        else undo();
        return;
      }
      const reading = event.target instanceof Element && event.target.closest('[data-role="listed-text"]') !== null;
      if ((event.key === 'Delete' || event.key === 'Backspace') && !typing && !reading && state.screen.mode.kind !== 'viewOnly' && state.selected !== null) {
        event.preventDefault();
        const rows = state.screen.page.kind === 'table' ? rowsBehind(state.selected) : 0;
        if (rows > 1) edits.removeRows(state.selected, rows);
        else removeSelected();
        return;
      }
      if (event.key !== 'Escape') return;
      if (session.tablePage?.dismiss() || !(cardOpen(state.screen) || offerShown(state.screen))) return;
      send({ type: 'offerClosed' });
      if (cardOpen(state.screen)) {
        setCard('none');
        state.externalId = null;
      }
      render();
    };
    const onBeforeUnload = (event: Event): void => {
      if (!exporting.notExported()) return;
      event.preventDefault();
      if ('returnValue' in event) event.returnValue = true;
    };
    const view = doc.defaultView;
    const onCopyEvent = (event: ClipboardEvent): void => {
      const selection = doc.getSelection();
      if (state.screen.page.kind !== 'graph' || busy() || isTextTarget(event.target) || !event.clipboardData || state.picked.length === 0) return;
      if (selection && !selection.isCollapsed) return;
      if (clips.copyTo(event.clipboardData)) event.preventDefault();
    };
    const onPasteEvent = (event: ClipboardEvent): void => {
      if (state.screen.page.kind !== 'graph' || state.screen.mode.kind === 'viewOnly' || busy() || isTextTarget(event.target)) return;
      const pasted = event.clipboardData?.getData('text/plain');
      if (!pasted) return;
      event.preventDefault();
      clips.applyPaste(pasted);
    };
    doc.addEventListener('keydown', onKeyDown);
    doc.addEventListener('copy', onCopyEvent);
    doc.addEventListener('paste', onPasteEvent);
    view?.addEventListener('beforeunload', onBeforeUnload);
    releasePage = () => {
      nav.stop();
      doc.removeEventListener('keydown', onKeyDown);
      doc.removeEventListener('copy', onCopyEvent);
      doc.removeEventListener('paste', onPasteEvent);
      view?.removeEventListener('beforeunload', onBeforeUnload);
      headerField.stop();
      tableField.stop();
    };
    applyLabels();
    if (!nav.start()) render();
  }

  const bus: ShellBus = {
    search(value) {
      send({ type: 'offerClosed' });
      headerField.type(value, (query) => {
        if (query === state.query) return;
        record();
        state.query = query;
        render();
      });
    },
    searchNext(value, step) {
      headerField.now(value, (query) => {
        if (query !== state.query) record();
        state.query = query;
        render();
        if (state.screen.page.kind === 'graph') showMatch(step);
      });
    },
    layout(value) {
      if (value !== state.layout) record();
      state.layout = value;
      render();
    },
    boxSelect(value) {
      state.boxSelect = value;
      render();
    },
    canvas: chooseCanvas,
    lang: chooseLang,
    mode(next) {
      send({ type: 'mode', mode: next });
      render();
    },
    page: user((next: PageName) => goPage(next)),
    tab: user((id: TabId) => {
      send({ type: 'tab', tab: id });
      goPage('table');
    }),
    collapse(value) {
      send({ type: 'panelFolded', folded: value });
      render();
      if (state.screen.page.kind === 'table') session.tablePage?.redraw();
    },
    foldHeader(value) {
      send({ type: 'headerFolded', folded: value });
      render();
      if (state.screen.page.kind === 'graph') session.graph?.resize();
      else if (state.screen.page.kind === 'table') session.tablePage?.redraw();
    },
    menu(open) {
      send({ type: 'menu', open });
    },
    licenses: licenseDialog.open,
    validation() {
      send({ type: 'panelRequested' });
      render();
      const lists = shell?.validation;
      if (lists && typeof lists.scrollIntoView === 'function') lists.scrollIntoView({ block: 'start' });
      lists?.querySelector('h2')?.focus({ preventScroll: true });
    },
    exportJson: exporting.exportJson,
    exportHtml: exporting.exportHtml,
    exportAs() {
      void exporting.exportAs();
    },
    openElement: edits.openElement,
    openRelationship: edits.openRelationship,
    bulk: edits.openBulk,
    copy() {
      void clips.copySelection();
    },
    paste() {
      void clips.pasteSelection();
    },
    back() {
      leaveTo(state.trail.length - 1);
    },
    side(value) {
      send({ type: 'panelPinned', pinned: value });
      render();
    },
    undo,
    redo,
    zoom(kind) {
      session.graph?.zoom(kind);
    },
    palette: edits.palette,
    show: user((next: PageName) => {
      if (next === 'table') showInTable();
      else showInGraph();
    }),
    closeOffer() {
      send({ type: 'offerClosed' });
      render();
    },
    dismissExportNotice: exporting.dismiss,
    exportReceived: exporting.received,
  };

  options.root.replaceChildren();
  const app = createApp(App, {
    initialLang: state.lang,
    initialScreen: state.screen,
    title: options.parts.title,
    icon: options.parts.icon ?? '',
    exportable: base === null,
    bus,
    onReady: wire,
  });
  app.mount(options.root);
  activeApp = app;
  return { getDocument: () => state.doc };
}

function isTextTarget(target: EventTarget | null): boolean {
  if (!target || !('tagName' in target) || typeof target.tagName !== 'string') return false;
  if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
  return 'isContentEditable' in target && target.isContentEditable === true;
}
