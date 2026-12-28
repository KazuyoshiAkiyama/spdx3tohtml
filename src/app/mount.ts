import type { ValidateFunction } from 'ajv';
import { createApp } from 'vue';
import { graphOf, indentedPieces, relatableId, type SpdxDocument } from '../model/document.ts';
import { withNewCreationInfo } from '../model/edited-export.ts';
import { NO_EXPANSION, startLimit, withoutFadingNodes } from '../model/depth.ts';
import { documentIndex } from '../model/index.ts';
import { copyFragment, pasteFragment } from '../model/fragment.ts';
import { inspect } from '../model/inspect.ts';
import { cellEditor } from '../model/cell-edit.ts';
import { typeTotals, type GraphElements } from '../model/presentation.ts';
import { readOnlyAt } from '../model/classify.ts';
import { objectMatches } from '../model/query.ts';
import { popupModel } from '../model/popup.ts';
import { clearDocumentElements } from '../model/drawn-graph.ts';
import type { LicenseTexts } from '../model/license-texts.ts';
import { NO_VEX, type VexStatement } from '../model/vex.ts';
import { changeCounts, diffCounts, elementChange, withChangeColumn, type DiffBase } from '../model/diff-rows.ts';
import { tableIndexOf } from '../model/table-index.ts';
import { documentTabSections, layoutPropertyKeys, NO_FILTERS, tabCounts, type Row, type TableLayout } from '../model/tables.ts';
import { beforeCellsBuild } from '../model/table-cells.ts';
import { columnFacets, filterRows, viewRows } from '../model/table-view.ts';
import { displayName, nodeLabel, type TabId } from '../model/tabs.ts';
import type { CellSource } from '../model/cell.ts';
import { DEFAULT_LAYOUT } from '../config/columns.ts';
import { exportedPage, type Lang, type PageInput } from '../html/page.ts';
import { text } from './i18n.ts';
import { blobInBatches } from './download.ts';
import { depthSlider } from './depth-control.ts';
import { el } from './dom.ts';
import { NO_NODE_ACTIONS, nodeActionsKey, relatedFor, sameRedrawKey, type NodeActions, type RedrawKey, type RelatedElements } from './node-actions.ts';
import { layoutEngine } from './layout.ts';
import type { GraphAttach, GraphSelectOrigin } from './graph-binding.ts';
import App from './App.vue';
import { popupOpen, nextScreen, editNoticeShown, startScreen, type InteractionMode, type ViewName, type ScreenEvent } from './screen.ts';
import type { GraphHosts, ShellCommands, ShellHandle } from './shell.ts';
import { buildLicenseDialog } from './license-dialog.ts';
import { validationPanel, type Schedule } from './validation-view.ts';
import { sourceOf } from '../model/validate.ts';
import { fillTypeFilter, renderEmpty, renderLegend, renderPopup, renderPreparing, renderScope, renderBreadcrumb, type EmptyReason } from './graph-chrome.ts';
import { reportText, type Report } from './report.ts';
import { documentExtras, focusField, renderDetails } from './details-panel.ts';
import { editCommands } from './edit-commands.ts';
import { parseNotices } from '../notice/notices.ts';
import { browserHost, exportCommands, type ExportHost } from './export-as.ts';
import type { GridMount, SelectHow } from './table.ts';
import { commitField, focusIsLost, isTextTarget, restoreFocus, tabStopsOf, rememberFocusTarget } from './focus.ts';
import { buildClipStatus, clipCommands, nodesToCopy, type ClipboardApi } from './clipboard.ts';
import { decodeNav, navHostOf, navSync, type NavHost } from './nav-history.ts';
import { searchField } from './search-field.ts';
import { pageCommands, type PageState, type Session, type UndoHistory } from './page-commands.ts';
import { columnCheck, createTablePage, type TablePageModel } from './table-page.ts';

const SEARCH_DELAY = 200;

export interface MountOptions {
  root: HTMLElement;
  document: SpdxDocument;
  parts: Omit<PageInput, 'lang'>;
  lang?: Lang;
  mode?: InteractionMode;
  page?: ViewName;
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
  loadValidator: () => ValidateFunction;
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
  beforeCellsBuild(clearDocumentElements);
  const base = options.diff ?? null;
  const tableLayout = base ? withChangeColumn(options.layout ?? DEFAULT_LAYOUT) : options.layout ?? DEFAULT_LAYOUT;
  const propertyKeysOf = layoutPropertyKeys(tableLayout);
  const vex = options.vex ?? NO_VEX;
  const licenseTexts = options.licenseTexts ?? null;
  const state: PageState = {
    doc: options.document,
    selected: null,
    selectedRow: null,
    query: '',
    type: '',
    sorts: {},
    filters: {},
    tableSearch: {},
    scope: null,
    layout: 'dagre',
    lang: options.lang ?? 'en',
    breadcrumb: [],
    savedSelection: null,
    depthLimit: null,
    depthAuto: true,
    expansion: NO_EXPANSION,
    boxSelect: false,
    graphStyle: 'simplified',
    picked: [],
    renames: new Map(),
    externalId: null,
    report: null,
    graphFailed: false,
    screen: startScreen(options.parts.edit === false || base ? 'viewOnly' : (options.mode ?? 'view'), options.page ?? 'table', options.parts.view),
  };
  let shell: ShellHandle | null = null;
  const session: Session = { graph: null, savedView: null, pendingView: null, tableReturn: null, tablePage: null };
  let countsText = '';
  let popupKey: RedrawKey | null = null;
  let graphLoad: 'idle' | 'preparing' | 'prepared' = 'idle';
  let graphReady: (() => void)[] = [];
  const history: UndoHistory = { undoStack: [], redoStack: [], restoring: false, undoStep: null };
  let leaving: (() => HTMLElement | null) | null = null;
  let noticeFrom: (() => HTMLElement | null) | null = null;
  const headerField = searchField(options.searchDelay ?? SEARCH_DELAY);
  const tableField = searchField(options.searchDelay ?? SEARCH_DELAY);
  const {
    record, undo, redo, neighborGraphCenter, detailsLabel, scopeAt, depthInfo, elementsOfScope, rowsOf, selectedRowKey, currentElements,
    currentNav, applyNav, goToView, openPackageGraph, returnToTable, selectRow, openFinding, showInTable, showInGraph, goToIssue, pinElement,
    tableSearch, toggleSort, chooseGraphStyle, keepDrawnSelection, select, applyBox, openNeighbors, leaveTo, clearBreadcrumb, adopt, clearFilter,
    setQuery, findNext, chooseLayout, setType, filterColumn, clearColumnFilters, chooseScope, clearScope, chooseType,
    showNewElement, expand, goToRelated, collapse,
  } = pageCommands({
    state,
    session,
    history,
    base,
    propertyKeysOf,
    vex,
    depth: { fade: () => depth.fade(), forget: () => depth.forget() },
    send,
    render,
    paint,
    onGraph,
    focusField: (key) => shell && focusField(shell.detailsPanel, key),
    showQuery,
    applyTyped,
  });
  const depth = depthSlider({
    state: () => state,
    lang: () => state.lang,
    max: () => depthInfo().max,
    centerOf: neighborGraphCenter,
    choose(limit, isStep) {
      if (isStep) record();
      state.depthLimit = limit;
      state.expansion = NO_EXPANSION;
      keepDrawnSelection();
      render();
    },
    render,
    setFade: (at) => session.graph?.setDepthFade(at),
  });
  let detailsKey: RedrawKey | null = null;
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
  const edits = editCommands({ root: options.root, state, shellOf: () => shell, select, allowEdit, edited, adopt, showNewElement, redrawDetails, render });
  const checks = validationPanel({ owner: doc, lang, schedule, loadValidator: options.loadValidator, onIssue: user(goToIssue), paint });
  const exporting = exportCommands({
    owner: doc,
    title: options.parts.title,
    source: {
      version: () => state.doc,
      write(clock) {
        const edited = withNewCreationInfo(options.document, state.doc, { ...clock, renames: state.renames }), exported = edited?.document ?? state.doc;
        return {
          edits: edited?.edits ?? null,
          json: (done) => done(blobInBatches(indentedPieces(exported), 'application/ld+json')),
          page: () => exportedPage({ ...options.parts, lang: state.lang }, exported).then((parts) => blobInBatches(parts, 'text/html')),
        };
      },
    },
    now: options.now ?? (() => new Date()),
    host: { ...browserHost(window), ...options.host },
    lang,
    validated: () => checks.done(),
    render,
  });
  const licenseDialog = buildLicenseDialog(doc, lang, parseNotices(options.parts.notices));
  const clips = clipCommands({
    owner: doc, lang, clip, board, allowEdit, render,
    copied: () => copyFragment(state.doc, nodesToCopy(state)),
    paste(source) {
      const result = pasteFragment(state.doc, source);
      if ('refused' in result) return result;
      edited(result.document);
      adopt(result.added, result.added.length === 0 ? 'none' : 'element');
      return result;
    },
  });
  const dialogs = state.screen.mode.kind === 'viewOnly' ? [exporting.dialog, licenseDialog] : [...edits.dialogs, exporting.dialog, licenseDialog, clips.dialog];

  function send(event: ScreenEvent): void {
    const next = nextScreen(state.screen, event);
    if (next === state.screen) return;
    if (editNoticeShown(next) && !editNoticeShown(state.screen)) noticeFrom = rememberFocused();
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

  function closePopup(): void {
    send({ type: 'popup', popup: 'none' });
    state.externalId = null;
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
    if (graphLoad === 'preparing') graphReady.push(task);
    else task();
  }

  function prepareGraph(api: GraphHosts, wait: Schedule): void {
    graphLoad = 'preparing';
    renderPreparing(api.emptyHost, state.lang);
    api.graphHost.setAttribute('aria-busy', 'true');
    wait.afterPaint(() => {
      graphLoad = 'prepared';
      api.graphHost.removeAttribute('aria-busy');
      render();
      graphLoad = 'idle';
      const tasks = graphReady;
      graphReady = [];
      for (const task of tasks) task();
    });
  }

  function scopeName(): string | null {
    const scope = scopeAt();
    const obj = scope === null ? undefined : graphOf(state.doc)[scope];
    return obj ? displayName(obj) : null;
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
      selectedRowKey: selectedRowKey(),
      scope: scopeName(),
      scopeAt: scopeAt(),
      graphFilter: { query: state.query, type: state.type },
      document: tableIndexOf(state.doc).document,
      diff: null,
    };
    if (state.screen.tab === 'document') return { ...shared, rows: [], total: 0, sort: null, filters: NO_FILTERS, search: '', facets: () => [], panel: documentTabSections(state.doc) };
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
    shell?.update({
      counts: countsText,
      backHidden: state.breadcrumb.length === 0,
      detailsLabel: detailsLabel(),
      undoDisabled: history.undoStack.length === 0,
      redoDisabled: history.redoStack.length === 0,
      bulkStatus: bulkText,
      boxSelect: state.boxSelect,
      bulkDisabled: state.picked.length === 0,
      graphStyle: state.graphStyle,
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

  function rowCountOfElement(index: number): number {
    return state.screen.tab === 'document' ? 0 : rowsOf(state.screen.tab, scopeAt()).filter((row) => row.index === index).length;
  }

  function removeSelected(): void {
    edits.removeAt(state.selected);
  }

  function emptyReason(elements: GraphElements): EmptyReason | null {
    if (graphOf(state.doc).length === 0) return { kind: 'document' };
    if (elements.nodes.length > 0 || neighborGraphCenter() !== null) return null;
    const filter = [state.query.trim(), state.type].filter((part) => part !== '').join(' · ');
    return filter === '' ? null : { kind: 'filter', filter };
  }

  function edited(next: SpdxDocument, report: Report | null = null, renames = state.renames): void {
    if (next !== state.doc) record();
    state.doc = next;
    state.renames = renames;
    state.selectedRow = null;
    state.report = report;
    exporting.forget();
  }

  function renderGraph(api: GraphHosts, center: number | null, related: RelatedElements): NodeActions {
    const current = state.lang;
    if (state.depthAuto) {
      state.depthAuto = false;
      state.depthLimit = startLimit(depthInfo());
      if (state.selected !== null) pinElement(state.selected);
    }
    const depthMax = depthInfo().max;
    if (state.depthLimit !== null && state.depthLimit >= depthMax) state.depthLimit = null;
    const drawn = currentElements();
    const elements = withoutFadingNodes(drawn);
    depth.update();
    const layoutName = center === null ? state.layout : 'neighbors';
    renderLegend(api.legendHost, elements, center === null ? typeTotals(elementsOfScope()) : null, current, center === null ? state.type : null, user(chooseType));
    renderBreadcrumb(api.breadcrumbHost, state.breadcrumb.map((index) => nodeLabel(graphOf(state.doc)[index] ?? {})), current, leaveTo);
    renderEmpty(api.emptyHost, emptyReason(elements), current, user(clearFilter));
    drawGraph(api.graphHost, drawn, layoutName);
    session.graph?.setDepthFade(center === null ? depth.fade() : null);
    const chosen = state.selected === null ? undefined : elements.nodes.find((node) => node.data.index === state.selected)?.data;
    const actions: NodeActions = { count: chosen?.collapsed ?? 0, links: chosen?.collapsedBy ?? [], expanded: chosen?.expanded === true };
    const redrawKey: RedrawKey = { root: state.doc.root, selected: state.selected, lang: current, popup: popupOpen(state.screen), externalId: state.externalId, ...nodeActionsKey(actions), mode: state.screen.mode.kind };
    if (!sameRedrawKey(popupKey, redrawKey)) renderPopup(api.popupHost, state.selected === null || !popupOpen(state.screen) ? null : popupModel(state.doc, state.selected) ?? null, state.selected, popupOpen(state.screen), state.externalId, actions, related, current, {
      close() {
        closePopup();
        render();
      },
      openNeighbors: openNeighbors,
      ...(shell?.table ? {
        table: user(showInTable),
      } : {}),
      expand,
      collapse,
      related: user(goToRelated),
      ...(state.screen.mode.kind === 'viewOnly' || (state.selected !== null && readOnlyAt(state.doc, state.selected)) ? {} : {
        edit() {
          send({ type: 'panelRequested' });
          if (!allowEdit()) {
            render();
            return;
          }
          render();
          const focus = shell?.detailsPanel.querySelector('input, textarea, select');
          if (focus instanceof HTMLElement) focus.focus();
        },
      }),
    });
    popupKey = redrawKey;
    countsText = countsLine(elements, layoutEngine(layoutName, drawn) === 'columns');
    return actions;
  }

  function render(): void {
    const find = rememberFocused();
    draw();
    nav.drawn();
    if (!focusIsLost(doc)) return;
    const next = leaving?.() ?? null;
    if (next) next.focus();
    else if (find) restoreFocus(find() ?? noticeFrom?.() ?? options.root.querySelector<HTMLElement>(state.screen.page.kind === 'graph' ? '#graph' : '[data-role="tab"][aria-selected="true"]'));
  }

  function redrawDetails(report: Report | null = state.report): void {
    state.report = report;
    detailsKey = null;
    render();
  }

  function rememberFocused(): (() => HTMLElement | null) | null {
    const active = doc.activeElement;
    return active instanceof HTMLElement && active !== doc.body ? rememberFocusTarget(active) : null;
  }

  // The Tab key commits a field, and the commit redraws the details panel before the focus arrives.
  function noteLeaving(section: HTMLElement): void {
    section.addEventListener('keydown', (event) => {
      leaving = null;
      if (event.key !== 'Tab') return;
      const stops = tabStopsOf(section).filter((stop) => stop.tabIndex >= 0);
      const at = stops.findIndex((stop) => stop === event.target);
      const next = at < 0 ? undefined : stops[at + (event.shiftKey ? -1 : 1)];
      if (next) leaving = rememberFocusTarget(next);
    }, true);
    section.addEventListener('focusin', () => {
      leaving = null;
    });
  }

  function draw(): void {
    const current = state.lang;
    if (!shell) return;
    edits.closeChooser();
    if (state.breadcrumb.some((index) => graphOf(state.doc)[index] === undefined)) clearBreadcrumb();
    const center = neighborGraphCenter();
    state.type = fillTypeFilter(typeFilter, typesOf(state.doc), state.type, current);
    if (state.scope !== null && scopeAt() === null) state.scope = null;
    if (session.tablePage && state.screen.page.kind === 'table') session.tablePage.update(tableModel());
    if (session.tableReturn && session.tableReturn.to !== state.scope) session.tableReturn = null;
    if (shell.graph) renderScope(shell.graph.scopeHost, scopeName(), current, clearScope, session.tableReturn ? user(returnToTable) : null);
    const drawn = state.screen.page.kind === 'graph' ? shell.graph : null;
    if (drawn && schedule && !session.graph && graphLoad === 'idle' && !state.graphFailed) prepareGraph(drawn, schedule);
    const related = relatedFor(state.doc, state.selected);
    const actions = drawn && graphLoad !== 'preparing' ? renderGraph(drawn, center, related) : NO_NODE_ACTIONS;
    const detailsNow: RedrawKey = { root: state.doc.root, selected: state.selected, lang: current, popup: false, externalId: null, ...nodeActionsKey(actions), mode: state.screen.mode.kind };
    const changes = base && state.selected !== null ? elementChange(base, state.doc, vex, state.selected) : [];
    const inspected = state.selected;
    if (!sameRedrawKey(detailsKey, detailsNow)) renderDetails(shell.detailsPanel, inspected === null ? null : inspect(documentIndex(state.doc), inspected, licenseTexts), actions, related, documentExtras(state.doc, changes, current), current, state.screen.mode.kind, {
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
          openNeighbors: user(() => {
            if (state.selected === null) return;
            openNeighbors(state.selected);
            if (state.screen.page.kind !== 'graph') goToView('graph');
          }),
          expand,
          collapse,
        },
        related: user(goToRelated),
      } : {}),
      select: user((index: number) => select(index)),
    });
    detailsKey = detailsNow;
    checks.draw(shell.validation, sourceOf(state.doc));
    paint();
  }

  function wire(api: ShellHandle): void {
    shell = api;
    api.typeHost.append(typeFilter);
    noteLeaving(api.detailsPanel);
    // The value is read here: a typed search that user() applies first redraws the options.
    typeFilter.addEventListener('change', () => user(setType)(typeFilter.value));
    if (api.graph) depth.place(api.graph.depthHost);
    if (api.table) session.tablePage = createTablePage(api.table.tableHost, options.grid, tableLayout, {
      tab: user((id: TabId) => {
        send({ type: 'tab', tab: id });
        render();
      }),
      select: (index: number, how?: SelectHow) => (how === 'arrow-key' ? select : user(select))(index),
      selectRow: (row: Row, how?: SelectHow) => (how === 'arrow-key' ? selectRow : user(selectRow))(row),
      finding: user(openFinding),
      editing: () => state.screen.mode.kind === 'edit',
      sort: toggleSort,
      filter: user(filterColumn),
      clearFilters: user(clearColumnFilters),
      search: (query) => tableField.type(query, tableSearch(state.screen.tab)),
      searchNow: (query) => tableField.now(query, tableSearch(state.screen.tab)),
      ...(api.graph ? { packageGraph: user(openPackageGraph) } : {}),
      scope: chooseScope,
      clearScope,
      ...(api.graph ? {
        showInGraph: user((index: number) => {
          select(index);
          showInGraph();
        }),
      } : {}),
      canEdit() {
        const allowed = allowEdit();
        if (!allowed && editNoticeShown(state.screen)) options.root.querySelector<HTMLElement>('[data-role="notice-edit"]')?.focus();
        return allowed;
      },
      edit: edits.editCell,
      copy: clips.copy,
      copyClip: clips.copyClip,
      notify: clip.notify,
      paste: clips.read,
      inspect: user((source: CellSource) => {
        send({ type: 'panelCollapsed', collapsed: false });
        select(source.index);
        focusField(api.detailsPanel, source.key);
      }),
      add: user(edits.addForTab),
      rowCountOfElement,
      remove: user((index: number) => edits.removeRows(index, rowCountOfElement(index))),
    });
    api.dialogHost.append(clip.element, ...dialogs.map((built) => built.dialog));
    const busy = (): boolean => dialogs.some((built) => built.dialog.open);
    const onKeyDown = (event: KeyboardEvent): void => {
      const command = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      const dialogOpen = busy();
      if (command && key === 's') {
        if (base) return;
        event.preventDefault();
        if (dialogOpen) return;
        commitField(doc);
        void exporting.exportAs();
        return;
      }
      if (dialogOpen) return;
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
        const rows = state.screen.page.kind === 'table' ? rowCountOfElement(state.selected) : 0;
        if (rows > 1) edits.removeRows(state.selected, rows);
        else removeSelected();
        return;
      }
      if (event.key !== 'Escape') return;
      if (session.tablePage?.dismiss() || !(popupOpen(state.screen) || editNoticeShown(state.screen))) return;
      send({ type: 'editNoticeClosed' });
      if (popupOpen(state.screen)) closePopup();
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

  const commands: ShellCommands = {
    search(value) {
      send({ type: 'editNoticeClosed' });
      headerField.type(value, setQuery);
    },
    searchNext(value, step) {
      headerField.now(value, (query) => findNext(query, step));
    },
    layout: chooseLayout,
    boxSelect(value) {
      state.boxSelect = value;
      render();
    },
    graphStyle: chooseGraphStyle,
    lang: chooseLang,
    mode(next) {
      send({ type: 'mode', mode: next });
      render();
    },
    page: user((next: ViewName) => goToView(next)),
    tab: user((id: TabId) => {
      send({ type: 'tab', tab: id });
      goToView('table');
    }),
    collapse(value) {
      send({ type: 'panelCollapsed', collapsed: value });
      render();
      if (state.screen.page.kind === 'table') session.tablePage?.redraw();
    },
    collapseHeader(value) {
      send({ type: 'headerCollapsed', collapsed: value });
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
      lists?.scrollIntoView({ block: 'start' });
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
      leaveTo(state.breadcrumb.length - 1);
    },
    detailsPanel(value) {
      send({ type: 'panelPinned', pinned: value });
      render();
    },
    undo,
    redo,
    zoom(kind) {
      session.graph?.zoom(kind);
    },
    palette: edits.palette,
    show: user((next: ViewName) => {
      if (next === 'table') showInTable();
      else showInGraph();
    }),
    closeEditNotice() {
      send({ type: 'editNoticeClosed' });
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
    commands,
    onReady: wire,
  });
  app.mount(options.root);
  activeApp = app;
  return { getDocument: () => state.doc };
}

const typesByRoot = new WeakMap<SpdxDocument['root'], readonly string[]>();

function typesOf(doc: SpdxDocument): readonly string[] {
  const known = typesByRoot.get(doc.root);
  if (known) return known;
  const types = graphOf(doc).flatMap(({ type }) => (Array.isArray(type) ? type : [type])).filter((type) => typeof type === 'string');
  const sorted = [...new Set(types)].sort((a, b) => a.localeCompare(b));
  typesByRoot.set(doc.root, sorted);
  return sorted;
}
