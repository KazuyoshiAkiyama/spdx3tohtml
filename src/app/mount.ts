import { createApp } from 'vue';
import { elementId, graphOf, isRelationship, relatableId, type SpdxDocument } from '../model/document.ts';
import { ancestorsOf, collapseAt, drawnAt, expandMore, NO_EXPANSION, startLimit, withoutGhosts, type DepthInfo, type Expansion, type ExpansionLink } from '../model/depth.ts';
import { primaryType, shownOnlyAt } from '../model/classify.ts';
import { documentIndex } from '../model/index.ts';
import { cellEditor } from '../model/cell-edit.ts';
import { detailElements } from '../model/detail-graph.ts';
import { draws, graphElements, type CanvasKind, type GraphElements } from '../model/presentation.ts';
import { nodeLabel } from '../model/tabs.ts';
import { objectMatches } from '../model/query.ts';
import { depthElements, documentElements, letGoDocumentElements, sceneElements, scopeDepth, scopedElements } from '../model/scene.ts';
import type { Renames } from '../model/stamp.ts';
import type { LicenseTexts } from '../model/license-texts.ts';
import { NO_VEX, type VexStatement } from '../model/vex.ts';
import { changeCounts, diffCounts, diffRows, elementChange, withChangeColumn, type DiffBase } from '../model/diff-rows.ts';
import { activeColumns, documentPanel, layoutPropertyKeys, scopeIndex, tabCounts, tableFacts, tabRows, withFilter, type ColumnFilter, type ColumnFilters, type ColumnId, type PanelSection, type Row, type TableLayout, type TableSort } from '../model/tables.ts';
import { beforeCellsBuild } from '../model/table-cells.ts';
import { columnFacets, filterRows, searchRows, shownRows, viewRows } from '../model/table-view.ts';
import type { GridTab, TabId } from '../model/tabs.ts';
import type { CellSource } from '../model/cell.ts';
import { DEFAULT_LAYOUT } from '../config/columns.ts';
import type { Lang, PageInput } from '../html/page.ts';
import { text } from './i18n.ts';
import { depthSlider } from './depth-control.ts';
import { el } from './dom.ts';
import { NO_NODE_ACTIONS, nodeActionsKey, relativesFor, type NodeActions, type Relatives } from './node-actions.ts';
import { layoutEngine } from './layout.ts';
import type { GraphAttach, GraphBinding, GraphSelectOrigin, GraphView } from './graph-binding.ts';
import App from './App.vue';
import { cardOpen, cardWanted, nextScreen, offerShown, startScreen, type Card, type InteractionMode, type PageName, type Screen, type ScreenEvent } from './screen.ts';
import type { GraphHosts, ShellBus, ShellHandle } from './shell.ts';
import { buildLicenseDialog } from './license-dialog.ts';
import { validationPanel, type IssuePlace } from './validation-view.ts';
import { fillTypeFilter, renderEmpty, renderLegend, renderPopup, renderPreparing, renderScope, renderTrail, scopeName, type EmptyReason } from './graph-chrome.ts';
import { reportText, type Report } from './report.ts';
import { renderInspector } from './inspector.ts';
import { editCommands } from './edit-commands.ts';
import { parseNotices } from '../notice/notices.ts';
import { browserHost, exportCommands, type ExportHost } from './export-as.ts';
import type { GridMount } from './table.ts';
import { focusIsLost, giveBack, stopsOf, trackStop } from './focus.ts';
import { buildClipStatus, clipCommands, type ClipboardApi } from './clipboard.ts';
import { decodeNav, navHostOf, navSync, type Nav, type NavHost } from './nav-history.ts';
import { searchField } from './search-field.ts';
import { columnCheck, createTablePage, type TablePage, type TablePageModel } from './table-page.ts';
import type { SelectHow } from './table.ts';

const SEARCH_DELAY = 200;
const HISTORY_LIMIT = 100;
const LAYOUTS = [
  { value: 'dagre', key: 'layoutHierarchy' },
  { value: 'concentric', key: 'layoutRadial' },
] as const;

const NO_FILTERS: ColumnFilters = {};

type LayoutValue = (typeof LAYOUTS)[number]['value'];

interface PageState {
  doc: SpdxDocument;
  selected: number | null;
  // The chosen row of the Vulnerabilities tab, or a removed row. It counts only while the selection stays.
  entry: { tab: TabId; key: string; selected: number | null } | null;
  query: string;
  type: string;
  sorts: Partial<Record<TabId, TableSort>>;
  filters: Partial<Record<TabId, ColumnFilters>>;
  tableSearch: Partial<Record<TabId, string>>;
  scope: string | null;
  layout: LayoutValue;
  lang: Lang;
  trail: number[];
  savedSelection: number | null;
  depthLimit: number | null;
  depthAuto: boolean;
  expansion: Expansion;
  boxSelect: boolean;
  canvas: CanvasKind;
  picked: number[];
  renames: Renames;
  externalId: string | null;
  report: Report | null;
  graphFailed: boolean;
  screen: Screen;
}

interface Schedule {
  soon(task: () => void): void;
  afterPaint(task: () => void): void;
}

type GraphShown = Pick<PageState, 'scope' | 'depthLimit' | 'depthAuto' | 'expansion' | 'trail' | 'savedSelection' | 'selected' | 'picked' | 'externalId'>;

type JumpReturn = { to: string | null; tab: TabId; root: SpdxDocument['root']; view: GraphView | null; backView: GraphView | null; shown: GraphShown };

function freshShown(scope: string | null, selected: number | null): GraphShown {
  return { scope, depthLimit: null, depthAuto: true, expansion: NO_EXPANSION, trail: [], savedSelection: null, selected, picked: selected === null ? [] : [selected], externalId: null };
}

type Snapshot = Pick<PageState, 'doc' | 'query' | 'type' | 'scope' | 'layout' | 'canvas' | 'depthLimit' | 'depthAuto' | 'expansion' | 'trail' | 'savedSelection' | 'selected' | 'entry' | 'picked' | 'externalId' | 'renames'> & { card: Card };

interface Session {
  graph: GraphBinding | null;
  savedView: GraphView | null;
  pendingView: GraphView | null;
  jumpReturn: JumpReturn | null;
  tablePage: TablePage | null;
  countsText: string;
  popupKey: PaneKey | null;
  graphLoad: 'idle' | 'preparing' | 'prepared';
  graphReady: (() => void)[];
}

interface UndoHistory {
  undoStack: Snapshot[];
  redoStack: Snapshot[];
  restoring: boolean;
  jump: { before: Snapshot; recorded: boolean } | null;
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
  let panelCache: { root: SpdxDocument['root']; panel: readonly PanelSection[] } | null = null;
  let typeFilter: HTMLSelectElement | null = null;
  let leaving: (() => HTMLElement | null) | null = null;
  let noticeFrom: (() => HTMLElement | null) | null = null;
  const headerField = searchField(options.searchDelay ?? SEARCH_DELAY);
  const tableField = searchField(options.searchDelay ?? SEARCH_DELAY);
  const depth = depthSlider({ state, info: depthInfo, detail: detailOf, record, keepDrawnSelection, render, setFade: (at) => session.graph?.setDepthFade(at) });
  let inspectorKey: PaneKey | null = null;
  const schedule = options.schedule ?? null;
  const doc = options.root.ownerDocument;
  const isColumn = columnCheck(tableLayout);
  const nav = navSync(navHostOf(options.nav, doc.defaultView), currentNav, applyNav);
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

  function currentNav(): Nav {
    return {
      page: state.screen.views === 'both' ? state.screen.page.kind : 'table',
      tab: state.screen.tab,
      element: idAt(state.selected),
      row: shownEntry(),
      scope: state.scope,
      trail: state.trail.flatMap((index) => idAt(index) ?? []),
      type: state.type,
      filters: state.filters,
      graphReturnsToTable: session.jumpReturn !== null,
    };
  }

  function applyNav(hash: string): void {
    const want = decodeNav(hash, isColumn);
    const find = (id: string | null): number => (id === null ? -1 : graphOf(state.doc).findIndex((obj) => elementId(obj) === id));
    applyTyped();
    leaveInput();
    history.restoring = true;
    try {
      send({ type: 'offerClosed' });
      send({ type: 'tab', tab: want.tab });
      state.type = want.type;
      state.filters = want.filters;
      const scope = find(want.scope);
      setScope(scope < 0 ? null : scope);
      session.jumpReturn = want.page === 'graph' && want.graphReturnsToTable ? session.jumpReturn ?? restoredJump(scopeAt(), want.tab) : null;
      const trail = want.trail.map((id) => find(id)).filter((index) => index >= 0);
      if (trail.join() !== state.trail.join()) {
        dropTrail();
        for (const index of trail) drillInto(index);
      }
      const index = find(want.element);
      const row = want.row === null || want.tab === 'document' ? undefined : rowsOf(want.tab, scopeAt()).find((held) => held.key === want.row);
      if (row) selectEntry(row);
      else select(index < 0 ? null : index);
      if (state.screen.views === 'both' && state.screen.page.kind !== want.page) goPage(want.page);
      if (state.screen.page.kind === 'table') {
        if (row) session.tablePage?.revealEntry(row.key);
        else if (index >= 0) session.tablePage?.reveal(index);
      }
    } finally {
      history.restoring = false;
    }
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

  function cardOfSelection(): Card {
    if (state.externalId !== null) return 'outside';
    const obj = state.selected === null ? undefined : graphOf(state.doc)[state.selected];
    return obj !== undefined && !isRelationship(obj) ? 'element' : 'none';
  }

  function allowEdit(): boolean {
    send({ type: 'editAttempted' });
    return state.screen.mode.kind === 'edit';
  }

  function snapshot(): Snapshot {
    const { doc, query, type, scope, layout, canvas, depthLimit, depthAuto, expansion, trail, savedSelection, selected, entry, picked, externalId, renames } = state;
    return { doc, query, type, scope, layout, canvas, depthLimit, depthAuto, expansion, trail, savedSelection, selected, entry, picked, externalId, renames, card: cardWanted(state.screen) };
  }

  function record(): void {
    if (history.restoring || history.jump?.recorded) return;
    history.undoStack.push(history.jump?.before ?? snapshot());
    if (history.jump) history.jump.recorded = true;
    if (history.undoStack.length > HISTORY_LIMIT) history.undoStack = history.undoStack.slice(-HISTORY_LIMIT);
    history.redoStack = [];
  }

  function restore(saved: Snapshot): void {
    const { card, ...rest } = saved;
    Object.assign(state, rest);
    setCard(card);
    depth.forget();
    state.report = null;
    session.savedView = null;
    session.pendingView = null;
    const search = options.root.querySelector('input[data-role="search"]');
    if (search instanceof HTMLInputElement) search.value = state.query;
    render();
  }

  function undo(): void {
    applyTyped();
    const saved = history.undoStack.pop();
    if (!saved) return;
    history.redoStack.push(snapshot());
    restore(saved);
  }

  function redo(): void {
    applyTyped();
    const saved = history.redoStack.pop();
    if (!saved) return;
    history.undoStack.push(snapshot());
    restore(saved);
  }

  function detailOf(): number | null {
    return state.trail.at(-1) ?? null;
  }

  function sideLabel(): string {
    const obj = state.selected === null ? undefined : graphOf(state.doc)[state.selected];
    return obj ? `${nodeLabel(obj)} · ${primaryType(obj)}` : text(state.lang, 'noneSelected');
  }

  function scopeAt(): number | null {
    return scopeIndex(state.doc, state.scope);
  }

  function depthInfo(): DepthInfo {
    return scopeDepth(state.doc, scopeAt());
  }

  function elementsOfScope(): GraphElements {
    return scopedElements(state.doc, scopeAt(), state.canvas);
  }

  function setScope(index: number | null): void {
    if (scopeIndex(state.doc, idAt(index)) !== scopeAt()) startScope(index);
  }

  function idAt(index: number | null): string | null {
    const obj = index === null ? undefined : graphOf(state.doc)[index];
    return (obj ? elementId(obj) : undefined) ?? null;
  }

  function startScope(index: number | null): void {
    record();
    session.jumpReturn = null;
    state.scope = idAt(index);
    dropTrail();
    depth.forget();
    state.depthLimit = null;
    state.depthAuto = true;
    state.expansion = NO_EXPANSION;
  }

  function goPage(next: PageName, card = cardOfSelection()): void {
    if (next === 'table') {
      endJump(true);
      send({ type: 'page', page: 'table' });
    } else send({ type: 'page', page: 'graph', card });
    render();
    if (next === 'graph') onGraph(() => session.graph?.resize());
    else session.tablePage?.redraw();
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

  function openPackageGraph(index: number): void {
    const { scope, depthLimit, depthAuto, expansion, trail, savedSelection, selected, picked, externalId } = state;
    const shown: GraphShown = { scope, depthLimit, depthAuto, expansion, trail, savedSelection, selected, picked, externalId };
    const view = session.pendingView ?? session.graph?.view() ?? null;
    session.pendingView = null;
    const backView = session.savedView;
    startScope(index);
    session.jumpReturn = { to: state.scope, tab: state.screen.tab, root: state.doc.root, view, backView, shown };
    state.report = null;
    state.externalId = null;
    state.selected = index;
    state.picked = [index];
    goPage('graph', 'none');
  }

  function endJump(keepSelection: boolean): boolean {
    const saved = session.jumpReturn;
    session.jumpReturn = null;
    if (!saved || saved.to !== state.scope) return false;
    const { selected, picked, externalId } = state;
    record();
    if (saved.root === state.doc.root) {
      Object.assign(state, saved.shown);
      session.savedView = saved.backView;
    } else {
      dropTrail();
      Object.assign(state, freshShown(saved.shown.scope, null));
    }
    if (keepSelection) Object.assign(state, { selected, picked, externalId });
    depth.forget();
    state.report = null;
    session.pendingView = saved.view;
    return true;
  }

  function restoredJump(scope: number | null, tab: TabId): JumpReturn | null {
    return scope === null || state.screen.views !== 'both' ? null : { to: state.scope, tab, root: state.doc.root, view: null, backView: null, shown: freshShown(null, scope) };
  }

  function returnFromJump(): void {
    const tab = session.jumpReturn?.tab;
    if (tab === undefined || !endJump(false)) return;
    send({ type: 'tab', tab });
    goPage('table');
  }

  function rowsOf(tab: GridTab, scope: number | null): readonly Row[] {
    return base ? diffRows(base, state.doc, tab, scope, propertyKeysOf[tab], vex) : tabRows(state.doc, tab, scope, propertyKeysOf[tab], vex);
  }

  function uncover(tab: GridTab, asked: (row: Row) => boolean): void {
    if (scopeAt() !== null && !rowsOf(tab, scopeAt()).some(asked)) setScope(null);
    const rows = rowsOf(tab, scopeAt()).filter(asked);
    if (rows.length === 0) return;
    const hidden = (): boolean => shownRows(state.doc, filterRows(searchRows(rows, state.tableSearch[tab] ?? ''), state.filters[tab] ?? NO_FILTERS), { query: state.query, type: state.type }, null).length === 0;
    if (searchRows(rows, state.tableSearch[tab] ?? '').length === 0) state.tableSearch = { ...state.tableSearch, [tab]: '' };
    if (filterRows(rows, state.filters[tab] ?? NO_FILTERS).length === 0) state.filters = { ...state.filters, [tab]: NO_FILTERS };
    if (shownRows(state.doc, rows, { query: state.query, type: state.type }, null).length === 0) clearFilter();
    // Each of them alone can leave another row of the same relationship.
    if (hidden()) state.tableSearch = { ...state.tableSearch, [tab]: '' };
    if (hidden()) state.filters = { ...state.filters, [tab]: NO_FILTERS };
  }

  function shownEntry(): string | null {
    return state.entry?.tab === state.screen.tab && state.entry.selected === state.selected ? state.entry.key : null;
  }

  function selectEntry(row: Row): void {
    select(row.index);
    state.entry = { tab: state.screen.tab, key: row.key, selected: state.selected };
    render();
  }

  function openFinding(key: string, within: number | null): void {
    const row = rowsOf('vulnerabilities', null).find((held) => held.key === key);
    if (!row) return;
    if (within !== null) {
      setScope(within);
      state.tableSearch = { ...state.tableSearch, vulnerabilities: '' };
      state.filters = { ...state.filters, vulnerabilities: NO_FILTERS };
      if (state.query !== '' || state.type !== '') clearFilter();
    }
    send({ type: 'tab', tab: 'vulnerabilities' });
    uncover('vulnerabilities', (held) => held.key === key);
    selectEntry(row);
    session.tablePage?.revealEntry(key);
  }

  function showInTable(): void {
    endJump(true);
    const selected = state.selected;
    const tab = selected === null ? undefined : tableFacts(state.doc).tabOf[selected];
    if (selected !== null && tab !== undefined) {
      send({ type: 'tab', tab });
      if (tab !== 'document') uncover(tab, (row) => row.index === selected);
    }
    goPage('table');
    if (selected !== null) session.tablePage?.reveal(selected);
  }

  function showInGraph(): void {
    const selected = state.selected;
    if (selected !== null && scopeAt() !== null && !draws(elementsOfScope(), selected)) setScope(null);
    goPage('graph');
  }


  function centerInGraph(index: number): void {
    const obj = graphOf(state.doc)[index];
    if (!obj) return;
    if (!draws(elementsOfScope(), index) && !draws(documentElements(state.doc, state.canvas), index)) {
      const other = state.canvas === 'human' ? 'graph' : 'human';
      state.report = { kind: 'notDrawn', type: primaryType(obj), here: state.canvas, other: draws(graphElements(state.doc, { query: '', type: '' }, { canvas: other }), index) ? other : null };
      paint();
      return;
    }
    if (!draws(elementsOfScope(), index)) setScope(null);
    const center = detailOf();
    if (center !== null && !draws(detailElements(state.doc, center), index)) {
      record();
      dropTrail();
    }
    depth.forget();
    reveal(index);
    if (!draws(currentElements(), index)) clearFilter();
    else render();
    onGraph(() => session.graph?.center(index));
  }

  function showMatch(step: 1 | -1): void {
    const filter = { query: state.query, type: state.type };
    const objects = graphOf(state.doc);
    const elements = detailOf() === null ? elementsOfScope() : currentElements();
    const found = elements.nodes.flatMap(({ data }) => {
      const obj = data.index === undefined ? undefined : objects[data.index];
      return obj && data.index !== undefined && objectMatches(obj, filter) ? [data.index] : [];
    });
    const at = state.selected === null ? -1 : found.indexOf(state.selected);
    const place = at < 0 ? (step === 1 ? 0 : found.length - 1) : (at + step + found.length) % found.length;
    const index = found[place];
    if (index === undefined) {
      state.report = { kind: 'noMatch' };
      paint();
      return;
    }
    select(index);
    onGraph(() => session.graph?.center(index));
    state.report = { kind: 'found', at: place + 1, count: found.length, name: sideLabel() };
    paint();
  }

  function jumpTo({ graphIndex, field }: IssuePlace): void {
    if (graphIndex === null && state.screen.views !== 'graph') {
      send({ type: 'tab', tab: 'document' });
      goPage('table');
      if (field !== null) session.tablePage?.focusRoot(field);
      return;
    }
    const index = graphIndex ?? tableFacts(state.doc).document;
    if (index === null) {
      state.report = { kind: 'rootNotDrawn' };
      paint();
      return;
    }
    const before = snapshot();
    history.jump = { before, recorded: false };
    try {
      select(index);
      if (state.screen.page.kind === 'table') showInTable();
      else centerInGraph(index);
      if (state.expansion !== before.expansion) record();
    } finally {
      history.jump = null;
    }
    if (graphIndex !== null && field !== null) focusField(field);
  }

  function reveal(index: number): void {
    const limit = state.depthLimit;
    if (limit === null) return;
    const info = depthInfo();
    const whole = depthElements(state.doc, scopeAt());
    const links = info.depth.has(`n${index}`) ? [] : whole.edges.filter((edge) => edge.data.index === index).map((edge) => [edge.data.source, edge.data.target]);
    const shown = drawnAt(whole, info, limit, state.expansion);
    const ends = links.some((pair) => pair.every(shown)) ? [] : links[0] ?? [`n${index}`];
    const missing = ends.flatMap((id) => [id, ...ancestorsOf(info, id)]).filter((id) => info.depth.has(id) && !shown(id));
    if (missing.length > 0) state.expansion = { counts: state.expansion.counts, pinned: new Set([...state.expansion.pinned, ...missing]) };
  }

  const tableSearch = (tab: TabId) => (query: string): void => {
    if ((state.tableSearch[tab] ?? '') === query) return;
    state.tableSearch = { ...state.tableSearch, [tab]: query };
    render();
  };

  function toggleSort(column: ColumnId): void {
    const current = state.sorts[state.screen.tab];
    const direction = current?.column === column && current.direction === 'asc' ? 'desc' : 'asc';
    state.sorts = { ...state.sorts, [state.screen.tab]: { column, direction } };
    render();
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
    if (state.screen.tab === 'document') {
      if (panelCache?.root !== state.doc.root) panelCache = { root: state.doc.root, panel: documentPanel(state.doc) };
      return { ...shared, rows: [], total: 0, sort: null, filters: NO_FILTERS, search: '', facets: () => [], panel: panelCache.panel };
    }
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

  function chooseCanvas(next: CanvasKind): void {
    if (state.canvas === next) return;
    record();
    state.canvas = next;
    if (detailOf() === null) keepDrawnSelection();
    render();
  }

  function keepDrawnSelection(): void {
    if (state.externalId !== null) {
      const id = state.externalId;
      if (clearElements().nodes.some((node) => node.data.external === id)) return;
      clearSelection();
      return;
    }
    const selected = state.selected;
    if (selected === null) return;
    const elements = clearElements();
    if (elements.nodes.some((node) => node.data.index === selected)) return;
    if (elements.edges.some((edge) => edge.data.index === selected)) {
      setCard('none');
      return;
    }
    clearSelection();
  }

  function clearSelection(): void {
    state.externalId = null;
    state.selected = null;
    state.picked = [];
    setCard('none');
  }

  function currentElements(): GraphElements {
    const filter = { query: state.query, type: state.type };
    return sceneElements({ doc: state.doc, scope: scopeAt(), canvas: state.canvas, filter, center: detailOf(), depth: depth.fade(), expansion: state.expansion });
  }

  function clearElements(): GraphElements {
    return withoutGhosts(currentElements());
  }

  function select(index: number | null, origin: GraphSelectOrigin | 'table' = 'table', externalId?: string): void {
    state.report = null;
    state.entry = null;
    if (index !== state.selected) send({ type: 'offerClosed' });
    if (externalId) {
      state.externalId = externalId;
      state.selected = null;
      state.picked = [];
      setCard('outside');
      render();
      return;
    }
    state.externalId = null;
    if (origin === 'canvas' || index === null) {
      clearSelection();
      render();
      return;
    }
    if (origin === 'node' && state.boxSelect) {
      const next = new Set(state.picked);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      state.picked = [...next].sort((left, right) => left - right);
      state.selected = state.picked.includes(index) ? index : (state.picked[0] ?? null);
      setCard(state.selected !== null && graphOf(state.doc)[state.selected] !== undefined ? 'element' : 'none');
      render();
      return;
    }
    state.picked = [index];
    state.selected = index;
    if (origin === 'table') reveal(index);
    if (origin === 'edge') setCard('none');
    else if (origin === 'node') setCard('element');
    else setCard(cardOfSelection());
    render();
  }

  function pickInGraph(index: number | null, origin: GraphSelectOrigin, externalId?: string): void {
    if (origin === 'node' && state.boxSelect) select(index, origin, externalId);
    else user(select)(index, origin, externalId);
  }

  function applyBox(indexes: number[]): void {
    state.externalId = null;
    state.report = null;
    const unique = [...new Set(indexes)].filter((item) => item >= 0).sort((left, right) => left - right);
    state.picked = unique;
    if (state.selected === null || !unique.includes(state.selected)) {
      state.selected = unique[0] ?? null;
      setCard('none');
    }
    render();
  }

  function drillInto(index: number): void {
    if (graphOf(state.doc)[index] === undefined) return;
    if (detailOf() !== index) record();
    if (state.trail.length === 0) {
      state.savedSelection = state.selected;
      session.savedView = session.graph?.view() ?? null;
    }
    const known = state.trail.indexOf(index);
    if (known >= 0) state.trail = state.trail.slice(0, known + 1);
    else state.trail = [...state.trail, index];
    state.externalId = null;
    state.selected = index;
    state.picked = [index];
    setCard('element');
    render();
  }

  function leaveTo(level: number): void {
    if (level >= state.trail.length) return;
    record();
    state.trail = state.trail.slice(0, Math.max(0, level));
    state.externalId = null;
    const center = detailOf();
    if (center !== null) {
      state.selected = center;
      state.picked = [center];
      setCard('element');
      render();
      return;
    }
    const saved = state.savedSelection;
    state.savedSelection = null;
    if (saved !== null && graphOf(state.doc)[saved] !== undefined) {
      state.selected = saved;
      state.picked = [saved];
      setCard(cardOfSelection());
    } else clearSelection();
    session.pendingView = session.savedView;
    session.savedView = null;
    render();
  }

  function dropTrail(): void {
    state.trail = [];
    state.savedSelection = null;
    session.savedView = null;
  }

  function adopt(picked: number[], card: Card): void {
    dropTrail();
    state.externalId = null;
    state.picked = picked;
    state.selected = picked[0] ?? null;
    setCard(card);
  }

  function clearFilter(): void {
    record();
    state.query = '';
    state.type = '';
    const search = options.root.querySelector('input[data-role="search"]');
    if (search instanceof HTMLInputElement) search.value = '';
    render();
  }

  function clearScope(): void {
    setScope(null);
    render();
  }

  function chooseType(type: string): void {
    record();
    state.type = state.type === type ? '' : type;
    render();
  }

  function applyLabels(): void {
    typeFilter?.setAttribute('aria-label', text(state.lang, 'typeFilter'));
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

  function revealNew(): void {
    if (state.screen.page.kind !== 'table') return;
    showInTable();
    const made = state.selected;
    const key = made === null || state.screen.tab === 'document' ? undefined : rowsOf(state.screen.tab, scopeAt()).find((row) => row.index === made)?.key;
    if (key !== undefined) session.tablePage?.revealEntry(key);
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

  function expand(index: number, link: ExpansionLink | null): void {
    record();
    state.expansion = expandMore(state.expansion, `n${index}`, link ?? undefined);
    render();
  }

  function goToRelative(index: number): void {
    jumpTo({ graphIndex: index, field: null });
  }

  function collapse(index: number): void {
    record();
    state.expansion = collapseAt(state.expansion, `n${index}`);
    const drawn = new Set(clearElements().nodes.map((node) => node.data.index));
    state.picked = state.picked.filter((picked) => drawn.has(picked));
    render();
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
    if (!typeFilter || !shell) return;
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
    typeFilter = el(doc, 'select');
    typeFilter.dataset['role'] = 'type-filter';
    api.typeHost.append(typeFilter);
    noteLeaving(api.inspector);
    typeFilter.addEventListener('change', user(() => {
      if (!typeFilter) return;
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

interface PaneKey {
  root: SpdxDocument['root'];
  selected: number | null;
  lang: Lang;
  popup: boolean;
  externalId: string | null;
  badge: number;
  links: string;
  expanded: boolean;
  mode: Screen['mode']['kind'];
}

function samePane(left: PaneKey | null, right: PaneKey): boolean {
  return left !== null
    && left.root === right.root
    && left.selected === right.selected
    && left.lang === right.lang
    && left.popup === right.popup
    && left.externalId === right.externalId
    && left.links === right.links
    && left.badge === right.badge
    && left.expanded === right.expanded
    && left.mode === right.mode;
}

function isTextTarget(target: EventTarget | null): boolean {
  if (!target || !('tagName' in target) || typeof target.tagName !== 'string') return false;
  if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
  return 'isContentEditable' in target && target.isContentEditable === true;
}
