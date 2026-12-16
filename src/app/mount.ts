import { createApp } from 'vue';
import { assignRelationships, changesShownOnly, createElement, createRelationship, deleteImpact, deleteReferrers, EditError, removeElementCascade, removeProperty, setProperty, type AssignmentResult, type DeleteImpact } from '../model/edit.ts';
import { elementId, graphOf, isRelatable, isRelationship, refIds, serializeDocument, type SpdxDocument } from '../model/document.ts';
import { ancestorsOf, depthOf, expandMore, EXPANSION_CAP, limitDepth, NO_EXPANSION, sameDepthScene, snapDepth, startLimit, stepLimit, wholeIfNear, withDepth, withoutGhosts, type CollapsedLink, type DepthInfo, type Expansion, type ExpansionLink } from '../model/depth.ts';
import { isKindOf, isShownOnly, isShownOnlyClass } from '../model/classify.ts';
import { documentIndex } from '../model/index.ts';
import { cellEditor } from '../model/cell-edit.ts';
import { propertyCandidates, propertyVocabulary, type Candidate } from '../model/suggest.ts';
import { parseJsonValue, type Json, type JsonObject } from '../model/json.ts';
import { legalRelationshipClasses, legalRelationshipTypes, type RelationshipClassChoice } from '../model/relationship-rules.ts';
import { detailElements, edgeColor, graphElements, individualLabel, legendEntries, nodeLabel, nodeShape, popupCard, primaryType, shortenId, typeFamily, typeLegend, type CanvasKind, type GraphElements, type NodeShape, type PopupLine } from '../model/presentation.ts';
import { objectMatches } from '../model/query.ts';
import { htmlStem, locationFileName, saveStem } from '../model/save-name.ts';
import { scopeElements } from '../model/scope.ts';
import { sameDocument, stampEdited, TOOL_NAME, type Stamp } from '../model/stamp.ts';
import { spdx2Field } from '../model/spdx2-fields.ts';
import { listedText, type LicenseTexts, type ListedText } from '../model/license-texts.ts';
import { NO_VEX, type VexStatement } from '../model/vex.ts';
import { changeCounts, diffCounts, diffRows, elementChange, withChangeColumn, type DiffBase } from '../model/diff-rows.ts';
import type { PatchLine } from '../model/diff.ts';
import type { Clip } from '../model/tsv.ts';
import { activeColumns, ADD_ROW, columnFacets, displayName, documentPanel, layoutPropertyKeys, licenseNotes, isPackageScope, filterRows, offersRows, scopeIndex, searchRows, shownRows, tabCounts, tableFacts, tabRows, withFilter, type ColumnFilter, type ColumnFilters, type LicenseNote, type CellSource, type ColumnId, type GridTab, type PanelSection, type Row, type RowTab, type TabId, type TableLayout, type TableSort } from '../model/tables.ts';
import { DEFAULT_LAYOUT } from '../config/columns.ts';
import { checking, relationshipTypeValues, type Findings, type ValidationIssue } from '../model/validate.ts';
import type { ModelIssue } from '../model/conformance.ts';
import { renderPage, type Lang } from '../html/page.ts';
import { packText, type Packed } from '../html/packed.ts';
import { familyColor, nodeColor } from './theme.ts';
import { isCopyKey, shortcutsText, text, type CopyKey } from './i18n.ts';
import { attachCombobox } from './combobox.ts';
import { createDepthControl, type DepthControl } from './depth-control.ts';
import { icon, type IconName } from './icons.ts';
import { layoutEngine } from './layout.ts';
import type { ConnectHooks, GraphAttach, GraphBinding, GraphSelectOrigin, GraphView } from './graph-binding.ts';
import App from './App.vue';
import { emptyValue, PALETTE_CLASSES, profileFields, type ClassField } from '../model/catalog.ts';
import { SHAPE_OUTLINE } from './shapes.ts';
import { cardOpen, cardWanted, nextScreen, offerShown, startScreen, type Card, type Screen, type ScreenEvent } from './screen.ts';
import type { GraphHosts, InteractionMode, PageName, ShellBus, ShellHandle } from './shell.ts';
import { buildLicenseDialog, type LicenseDialog } from './license-dialog.ts';
import { parseNotices } from '../notice/notices.ts';
import { buildCascadeDialog, buildRootDialog, type CascadeDialog, type RootCandidate, type RootDialog } from './delete-dialog.ts';
import { browserHost, buildSavedDialog, type SavedDialog, type SaveHost } from './save-as.ts';
import { canMountTabulator } from './table.ts';
import { TOOL_VERSION } from './version.ts';
import { patchLine, webLink } from './cells.ts';
import { focusIsLost, giveBack, stopsOf, trackStop } from './focus.ts';
import { webAddress } from '../model/web-address.ts';
import { copyFragment, pasteFragment, type Copied } from '../model/fragment.ts';
import { buildClipStatus, buildPasteDialog, copyClip, copyText, type ClipboardApi, type PasteDialog } from './clipboard.ts';
import { decodeNav, navHostOf, navSync, type Nav, type NavHost } from './nav-history.ts';
import { columnCheck, createTablePage, scopeChip, type ScopeName, type TablePage, type TablePageModel } from './table-page.ts';
import type { SelectHow } from './table.ts';

const PROTECTED = new Set(['type', 'spdxId', '@id']);
const DEFAULT_RELATIONSHIP_TYPE = 'dependsOn';
const SEARCH_DELAY = 200;
const DEPTH_SETTLE_DELAY = 200;
const REVOKE_DELAY = 1000;
const HISTORY_LIMIT = 100;
const TEXT_COLUMNS = 16;
const TEXT_ROWS_LIMIT = 8;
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
  externalId: string | null;
  report: Report | null;
  stamped: { id: string; verified: boolean } | null;
  unsaved: boolean;
  savedUnvalidated: boolean;
  graphFailed: boolean;
}

type Validation =
  | { kind: 'pending'; root: SpdxDocument['root'] }
  | ({ kind: 'done'; root: SpdxDocument['root'] } & Findings)
  | { kind: 'failed'; root: SpdxDocument['root'] };

const VALIDATION_CHUNK = 64;
const VALIDATION_SLICE_MS = 12;

export interface Schedule {
  soon(task: () => void): void;
  afterPaint(task: () => void): void;
}

type GraphShown = Pick<PageState, 'scope' | 'depthLimit' | 'depthAuto' | 'expansion' | 'trail' | 'savedSelection' | 'selected' | 'picked' | 'externalId'>;

// The way back to the table from the graph that a jump of the table opened, with the scope `to` of the jump.
type JumpReturn = { to: string | null; tab: TabId; root: SpdxDocument['root']; view: GraphView | null; backView: GraphView | null; shown: GraphShown };

function freshShown(scope: string | null, selected: number | null): GraphShown {
  return { scope, depthLimit: null, depthAuto: true, expansion: NO_EXPANSION, trail: [], savedSelection: null, selected, picked: selected === null ? [] : [selected], externalId: null };
}

type Snapshot = Pick<PageState, 'doc' | 'query' | 'type' | 'scope' | 'layout' | 'canvas' | 'depthLimit' | 'depthAuto' | 'expansion' | 'trail' | 'savedSelection' | 'selected' | 'entry' | 'picked' | 'externalId'> & { card: Card };

export interface PageParts {
  title: string;
  css: string;
  js: string;
  notices: string;
  icon?: string;
  edit?: boolean;
  view?: 'table' | 'graph';
  columns?: string;
  vex?: string;
  licenseTexts?: string;
}

export interface MountOptions {
  root: HTMLElement;
  document: SpdxDocument;
  parts: PageParts;
  lang?: Lang;
  mode?: InteractionMode;
  page?: PageName;
  layout?: TableLayout;
  vex?: readonly VexStatement[];
  licenseTexts?: LicenseTexts;
  diff?: DiffBase;
  confirm?: (message: string) => boolean;
  clipboard?: ClipboardApi | null;
  host?: Partial<SaveHost>;
  now?: () => Date;
  searchDelay?: number;
  schedule?: Schedule;
  nav?: NavHost | null | undefined;
  attachGraph: GraphAttach;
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
    externalId: null,
    report: null,
    stamped: null,
    unsaved: false,
    savedUnvalidated: false,
    graphFailed: false,
  };
  let screen = startScreen(options.parts.edit === false || base ? 'viewOnly' : (options.mode ?? 'view'), options.page ?? 'table', options.parts.view);
  let savedDocument = state.doc;
  let shell: ShellHandle | null = null;
  let graph: GraphBinding | null = null;
  let savedView: GraphView | null = null;
  let depthControl: DepthControl | null = null;
  let undoStack: Snapshot[] = [];
  let redoStack: Snapshot[] = [];
  let depthDrag: 'idle' | 'pending' | 'recorded' = 'idle';
  // Back and Forward move the screen, and they are no step of the undo.
  let restoring = false;
  let depthValue: number | null = null;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  let chooserOpen = false;
  let depthCache: { root: SpdxDocument['root']; scope: number | null; info: DepthInfo } | null = null;
  let wholeCache: { root: SpdxDocument['root']; scope: number | null; canvas: CanvasKind; elements: GraphElements } | null = null;
  let pendingView: GraphView | null = null;
  let jumpReturn: JumpReturn | null = null;
  let tablePage: TablePage | null = null;
  let shownCache: { base: readonly Row[]; query: string; type: string; sort: TableSort | null; filters: ColumnFilters; within: string; searched: readonly Row[]; rows: readonly Row[] } | null = null;
  let panelCache: { root: SpdxDocument['root']; panel: readonly PanelSection[] } | null = null;
  let countsText = '';
  let typeFilter: HTMLSelectElement | null = null;
  let leaving: (() => HTMLElement | null) | null = null;
  let noticeFrom: (() => HTMLElement | null) | null = null;
  let elementDialog: ReturnType<typeof buildElementDialog> | null = null;
  let relationshipDialog: ReturnType<typeof buildRelationshipDialog> | null = null;
  let bulkDialog: ReturnType<typeof buildBulkDialog> | null = null;
  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  let inspectorKey: PaneKey | null = null;
  let popupKey: PaneKey | null = null;
  let validationKey: PaneKey | null = null;
  let validation: Validation | null = null;
  let validationShown: Validation | null = null;
  let graphLoad: 'idle' | 'preparing' | 'prepared' = 'idle';
  let graphReady: (() => void)[] = [];
  const schedule = options.schedule ?? null;
  const host: SaveHost = { ...browserHost(window), ...options.host };
  let savedDialog: SavedDialog | null = null;
  let licenseDialog: LicenseDialog | null = null;
  let cascadeDialog: CascadeDialog | null = null;
  let rootDialog: RootDialog | null = null;
  let pasteDialog: PasteDialog | null = null;
  const ask = options.confirm ?? ((message: string) => window.confirm(message));
  const doc = options.root.ownerDocument;
  const isColumn = columnCheck(tableLayout);
  const nav = navSync(navHostOf(options.nav, doc.defaultView), currentNav, applyNav);
  const attach = options.attachGraph;
  const lang = (): Lang => state.lang;
  const clip = buildClipStatus(doc);
  const board = (): ClipboardApi | undefined => (options.clipboard === undefined ? doc.defaultView?.navigator.clipboard : options.clipboard ?? undefined);
  const liveTable = canMountTabulator(doc.defaultView);
  doc.documentElement.lang = state.lang;

  function send(event: ScreenEvent): void {
    const next = nextScreen(screen, event);
    if (next === screen) return;
    if (offerShown(next) && !offerShown(screen)) noticeFrom = heldStop();
    screen = next;
    shell?.show(screen);
  }

  function user<A extends unknown[]>(action: (...args: A) => void): (...args: A) => void {
    return (...args) => nav.navigate(() => action(...args));
  }

  function currentNav(): Nav {
    return {
      page: screen.views === 'both' ? screen.page.kind : 'table',
      tab: screen.tab,
      element: idAt(state.selected),
      row: shownEntry(),
      scope: state.scope,
      trail: state.trail.flatMap((index) => idAt(index) ?? []),
      type: state.type,
      filters: state.filters,
      graphReturnsToTable: jumpReturn !== null,
    };
  }

  // The hash is the whole screen. The document, the undo stacks, the unsaved mark and the search text stay as they are.
  function applyNav(hash: string): void {
    const want = decodeNav(hash, isColumn);
    const find = (id: string | null): number => (id === null ? -1 : graphOf(state.doc).findIndex((obj) => elementId(obj) === id));
    leaveInput();
    restoring = true;
    try {
      send({ type: 'offerClosed' });
      send({ type: 'tab', tab: want.tab });
      state.type = want.type;
      state.filters = want.filters;
      const scope = find(want.scope);
      setScope(scope < 0 ? null : scope);
      jumpReturn = want.page === 'graph' && want.graphReturnsToTable ? jumpReturn ?? restoredJump(scopeAt(), want.tab) : null;
      const trail = want.trail.map((id) => find(id)).filter((index) => index >= 0);
      if (trail.join() !== state.trail.join()) {
        dropTrail();
        for (const index of trail) drillInto(index);
      }
      const index = find(want.element);
      const row = want.row === null || want.tab === 'document' ? undefined : rowsOf(want.tab, scopeAt()).find((held) => held.key === want.row);
      if (row) selectEntry(row);
      else select(index < 0 ? null : index);
      if (screen.views === 'both' && screen.page.kind !== want.page) goPage(want.page);
      if (screen.page.kind === 'table') {
        if (row) tablePage?.revealEntry(row.key);
        else if (index >= 0) tablePage?.reveal(index);
      }
    } finally {
      restoring = false;
    }
  }

  // A field that is being typed in commits on blur, and a browser leaves the focus where it is when it goes back.
  function leaveInput(): void {
    const active = doc.activeElement;
    if (active instanceof HTMLElement && options.root.contains(active)) active.blur();
    for (const dialog of openDialogs()) dialog.close();
  }

  function openDialogs(): HTMLDialogElement[] {
    return [elementDialog, relationshipDialog, bulkDialog, savedDialog, licenseDialog, cascadeDialog, rootDialog, pasteDialog].flatMap((built) => (built?.dialog.open === true ? [built.dialog] : []));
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
    return screen.mode.kind === 'edit';
  }

  function snapshot(): Snapshot {
    const { doc, query, type, scope, layout, canvas, depthLimit, depthAuto, expansion, trail, savedSelection, selected, entry, picked, externalId } = state;
    return { doc, query, type, scope, layout, canvas, depthLimit, depthAuto, expansion, trail, savedSelection, selected, entry, picked, externalId, card: cardWanted(screen) };
  }

  function record(): void {
    if (restoring) return;
    undoStack.push(snapshot());
    if (undoStack.length > HISTORY_LIMIT) undoStack = undoStack.slice(-HISTORY_LIMIT);
    redoStack = [];
  }

  function restore(saved: Snapshot): void {
    const { card, ...rest } = saved;
    Object.assign(state, rest);
    setCard(card);
    depthValue = null;
    state.report = null;
    savedView = null;
    pendingView = null;
    const search = options.root.querySelector('input[data-role="search"]');
    if (search instanceof HTMLInputElement) search.value = state.query;
    noteDirty();
    render();
  }

  function undo(): void {
    const saved = undoStack.pop();
    if (!saved) return;
    redoStack.push(snapshot());
    restore(saved);
  }

  function redo(): void {
    const saved = redoStack.pop();
    if (!saved) return;
    undoStack.push(snapshot());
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

  function inScope(elements: GraphElements): GraphElements {
    const scope = scopeAt();
    return scope === null ? elements : scopeElements(state.doc, elements, scope);
  }

  function depthInfo(): DepthInfo {
    const scope = scopeAt();
    if (depthCache?.root === state.doc.root && depthCache.scope === scope) return depthCache.info;
    const info = depthOf(wholeElements('human'));
    depthCache = { root: state.doc.root, scope, info };
    return info;
  }

  function wholeElements(canvas: CanvasKind): GraphElements {
    const scope = scopeAt();
    if (wholeCache?.root === state.doc.root && wholeCache.scope === scope && wholeCache.canvas === canvas) return wholeCache.elements;
    const elements = inScope(graphElements(state.doc, { query: '', type: '' }, { canvas }));
    wholeCache = { root: state.doc.root, scope, canvas, elements };
    return elements;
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
    jumpReturn = null;
    state.scope = idAt(index);
    dropTrail();
    depthValue = null;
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
    if (next === 'graph') onGraph(() => graph?.resize?.());
    else tablePage?.redraw();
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

  function validate(): void {
    const held = state.doc;
    const run = checking(held, VALIDATION_CHUNK);
    const pending: Validation = { kind: 'pending', root: held.root };
    validation = pending;
    const superseded = (): boolean => validation !== pending;
    const advance = (first: boolean): void => {
      if (superseded()) return;
      const until = performance.now() + VALIDATION_SLICE_MS;
      try {
        for (;;) {
          const step = run.next();
          if (step.done) {
            validation = { kind: 'done', root: held.root, ...step.value };
            break;
          }
          if (schedule && performance.now() >= until) {
            schedule.soon(() => advance(false));
            return;
          }
        }
      } catch {
        validation = { kind: 'failed', root: held.root };
      }
      if (!first) showValidation();
    };
    advance(true);
  }

  function showValidation(): void {
    if (!shell || !validation) return;
    const held = shell.validation.contains(doc.activeElement);
    renderValidation(shell.validation, validation, state.lang, user(jumpTo));
    validationShown = validation;
    if (held && !shell.validation.contains(doc.activeElement)) shell.validation.querySelector('h2')?.focus({ preventScroll: true });
    paint();
  }

  function openPackageGraph(index: number): void {
    const { scope, depthLimit, depthAuto, expansion, trail, savedSelection, selected, picked, externalId } = state;
    const shown: GraphShown = { scope, depthLimit, depthAuto, expansion, trail, savedSelection, selected, picked, externalId };
    const view = pendingView ?? graph?.view?.() ?? null;
    pendingView = null;
    const backView = savedView;
    startScope(index);
    jumpReturn = { to: state.scope, tab: screen.tab, root: state.doc.root, view, backView, shown };
    state.report = null;
    state.externalId = null;
    state.selected = index;
    state.picked = [index];
    goPage('graph', 'none');
  }

  function endJump(keepSelection: boolean): boolean {
    const saved = jumpReturn;
    jumpReturn = null;
    if (!saved || saved.to !== state.scope) return false;
    const { selected, picked, externalId } = state;
    record();
    if (saved.root === state.doc.root) {
      Object.assign(state, saved.shown);
      savedView = saved.backView;
    } else {
      dropTrail();
      Object.assign(state, freshShown(saved.shown.scope, null));
    }
    if (keepSelection) Object.assign(state, { selected, picked, externalId });
    depthValue = null;
    state.report = null;
    pendingView = saved.view;
    return true;
  }

  // The hash keeps the jump, not the screen before it: the table of the return has no scope, and its row is the scope of the jump.
  function restoredJump(scope: number | null, tab: TabId): JumpReturn | null {
    return scope === null || screen.views !== 'both' ? null : { to: state.scope, tab, root: state.doc.root, view: null, backView: null, shown: freshShown(null, scope) };
  }

  function returnFromJump(): void {
    const tab = jumpReturn?.tab;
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
    return state.entry?.tab === screen.tab && state.entry.selected === state.selected ? state.entry.key : null;
  }

  function selectEntry(row: Row): void {
    select(row.index);
    state.entry = { tab: screen.tab, key: row.key, selected: state.selected };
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
    tablePage?.revealEntry(key);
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
    if (selected !== null) tablePage?.reveal(selected);
  }

  function showInGraph(): void {
    const selected = state.selected;
    if (selected !== null && scopeAt() !== null && !draws(wholeElements(state.canvas), selected)) setScope(null);
    goPage('graph');
  }

  function drawnWithoutScope(canvas: CanvasKind, index: number): boolean {
    return draws(graphElements(state.doc, { query: '', type: '' }, { canvas }), index);
  }

  function centerInGraph(index: number): void {
    const obj = graphOf(state.doc)[index];
    if (!obj) return;
    if (!draws(wholeElements(state.canvas), index) && !drawnWithoutScope(state.canvas, index)) {
      const other = state.canvas === 'human' ? 'graph' : 'human';
      state.report = { kind: 'notDrawn', type: primaryType(obj), here: state.canvas, other: drawnWithoutScope(other, index) ? other : null };
      paint();
      return;
    }
    if (!draws(wholeElements(state.canvas), index)) setScope(null);
    const center = detailOf();
    if (center !== null && !draws(detailElements(state.doc, center), index)) {
      record();
      dropTrail();
    }
    depthValue = null;
    reveal(index);
    if (!draws(currentElements(), index)) clearFilter();
    else render();
    onGraph(() => graph?.center?.(index));
  }

  function showMatch(step: 1 | -1): void {
    const filter = { query: state.query, type: state.type };
    const objects = graphOf(state.doc);
    const elements = detailOf() === null ? wholeElements(state.canvas) : currentElements();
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
    onGraph(() => graph?.center?.(index));
    state.report = { kind: 'found', at: place + 1, count: found.length, name: sideLabel() };
    paint();
  }

  function jumpTo({ graphIndex, field }: IssuePlace): void {
    if (graphIndex === null && screen.views !== 'graph') {
      send({ type: 'tab', tab: 'document' });
      goPage('table');
      if (field !== null) tablePage?.focusRoot(field);
      return;
    }
    const index = graphIndex ?? tableFacts(state.doc).document;
    if (index === null) {
      state.report = { kind: 'rootNotDrawn' };
      paint();
      return;
    }
    select(index);
    if (screen.page.kind === 'table') showInTable();
    else centerInGraph(index);
    if (graphIndex !== null && field !== null) focusField(field);
  }

  function depthActive(): boolean {
    return detailOf() === null && state.canvas === 'human' && state.query.trim() === '' && state.type === '';
  }

  function setDepth(limit: number | null): void {
    const max = depthInfo().max;
    const next = limit !== null && limit >= max ? null : limit;
    const moving = depthValue !== null;
    depthValue = null;
    if (!depthActive()) return;
    if (next === state.depthLimit) {
      if (moving) render();
      return;
    }
    if (depthDrag !== 'recorded') record();
    if (depthDrag === 'pending') depthDrag = 'recorded';
    state.depthLimit = next;
    state.expansion = NO_EXPANSION;
    keepDrawnSelection();
    render();
  }

  function depthAt(): number | null {
    return depthValue ?? state.depthLimit;
  }

  function fadeNow(): number | null {
    return depthActive() ? depthAt() : null;
  }

  function updateDepthControl(): void {
    depthControl?.update({ max: depthInfo().max, limit: state.depthLimit, value: depthValue, disabled: !depthActive() }, state.lang);
  }

  function slideDepth(value: number): void {
    if (!depthActive()) return;
    const before = fadeNow();
    depthValue = Math.max(1, Math.min(depthInfo().max, wholeIfNear(value)));
    const after = fadeNow();
    if (before !== null && sameDepthScene(before, after)) {
      graph?.setDepthFade?.(after);
      updateDepthControl();
      return;
    }
    render();
  }

  function settleDepth(): void {
    if (settleTimer !== null) clearTimeout(settleTimer);
    settleTimer = null;
    if (depthValue === null) return;
    setDepth(snapDepth(depthValue, depthInfo().max));
  }

  function nudgeDepth(delta: number): void {
    if (!depthActive()) return;
    slideDepth((depthAt() ?? depthInfo().max) + delta);
    if (settleTimer !== null) clearTimeout(settleTimer);
    settleTimer = setTimeout(settleDepth, DEPTH_SETTLE_DELAY);
  }

  function stepDepth(delta: number): void {
    setDepth(stepLimit(state.depthLimit, delta, depthInfo().max));
  }

  function reveal(index: number): void {
    const limit = state.depthLimit;
    if (limit === null) return;
    const info = depthInfo();
    const pinned = new Set(state.expansion.pinned);
    const shown = (id: string): boolean => pinned.has(id) || (info.depth.get(id) ?? 0) <= limit;
    const links = info.depth.has(`n${index}`) ? [] : wholeElements('human').edges.filter((edge) => edge.data.index === index).map((edge) => [edge.data.source, edge.data.target]);
    const ends = links.some((pair) => pair.every(shown)) ? [] : links[0] ?? [`n${index}`];
    const missing = ends.flatMap((id) => [id, ...ancestorsOf(info, id)]).filter((id) => !shown(id));
    if (missing.length === 0) return;
    for (const id of missing) pinned.add(id);
    state.expansion = { counts: state.expansion.counts, pinned };
  }

  function noteDirty(): void {
    state.unsaved = state.doc !== savedDocument;
  }

  function rememberSave(saved: SpdxDocument = state.doc): void {
    savedDocument = saved;
    noteDirty();
  }

  function written(): { json: string; stamp: Stamp | null } {
    const stamp = stampEdited(options.document, state.doc, { now: (options.now ?? (() => new Date()))(), version: TOOL_VERSION });
    return { json: serializeDocument(stamp?.document ?? state.doc), stamp };
  }

  function pageHtml(packedDocument: Packed): string {
    return renderPage({
      title: options.parts.title,
      css: options.parts.css,
      js: options.parts.js,
      packedDocument,
      notices: options.parts.notices,
      lang: state.lang,
      ...(options.parts.icon ? { icon: options.parts.icon } : {}),
      ...(options.parts.edit === false ? { edit: false } : {}),
      ...(options.parts.view ? { view: options.parts.view } : {}),
      ...(options.parts.columns === undefined ? {} : { columns: options.parts.columns }),
      ...(options.parts.vex === undefined ? {} : { vex: options.parts.vex }),
      ...(options.parts.licenseTexts === undefined ? {} : { licenseTexts: options.parts.licenseTexts }),
    });
  }

  function noteSaved(saved: SpdxDocument, stamp: Stamp | null): void {
    rememberSave(saved);
    state.savedUnvalidated = validation?.kind !== 'done';
    state.stamped = stamp ? { id: stamp.documentId, verified: stamp.verified } : null;
    render();
  }

  async function saveAs(): Promise<void> {
    const owner = options.root.ownerDocument;
    const held = state.doc;
    const { json, stamp } = written();
    // The picker opens before the compression ends, while the click still counts as a user activation.
    const page = packText(json).then(pageHtml);
    const current = locationFileName(host.location.pathname);
    const name = `${saveStem(htmlStem(current) ?? fileStem(options.parts.title), !sameDocument(options.document, held))}.html`;
    let saved = name;
    let picked = false;
    if (host.pick) {
      try {
        const target = await host.pick(name);
        if (!target) return;
        await target.write(await page);
        saved = target.name;
        picked = true;
      } catch {
        download(owner, name, await page, 'text/html');
      }
    } else download(owner, name, await page, 'text/html');
    const html = await page;
    noteSaved(held, stamp);
    const same = picked && saved === current;
    savedDialog?.ask(same ? 'same' : 'other', saved, () => {
      if (same && host.location.protocol === 'file:') host.location.reload();
      else host.open(URL.createObjectURL(new Blob([html], { type: 'text/html' })));
    });
  }

  function toggleSort(column: ColumnId): void {
    const current = state.sorts[screen.tab];
    const direction = current?.column === column && current.direction === 'asc' ? 'desc' : 'asc';
    state.sorts = { ...state.sorts, [screen.tab]: { column, direction } };
    render();
  }

  function tableModel(): TablePageModel {
    const scope = scopeAt();
    const held = state.doc;
    const shared = {
      lang: state.lang,
      tab: screen.tab,
      editor: (source: CellSource) => cellEditor(held, source),
      counts: base ? diffCounts(base, state.doc, scope, propertyKeysOf, vex) : tabCounts(state.doc, scope, propertyKeysOf, vex),
      selected: state.selected,
      entry: shownEntry(),
      scope: scopeName(state.doc, scope),
      document: tableFacts(state.doc).document,
      diff: null,
    };
    if (screen.tab === 'document') {
      if (panelCache?.root !== state.doc.root) panelCache = { root: state.doc.root, panel: documentPanel(state.doc) };
      return { ...shared, rows: [], total: 0, sort: null, filters: NO_FILTERS, search: '', facets: () => [], panel: panelCache.panel };
    }
    const all = rowsOf(screen.tab, scope);
    const sort = state.sorts[screen.tab] ?? null;
    const filters = state.filters[screen.tab] ?? NO_FILTERS;
    const within = state.tableSearch[screen.tab] ?? '';
    if (shownCache?.base !== all || shownCache.query !== state.query || shownCache.type !== state.type || shownCache.sort !== sort || shownCache.filters !== filters || shownCache.within !== within) {
      const searched = searchRows(shownRows(state.doc, all, { query: state.query, type: state.type }, sort), within);
      shownCache = { base: all, query: state.query, type: state.type, sort, filters, within, searched, rows: filterRows(searched, filters) };
    }
    const searched = shownCache.searched;
    return {
      ...shared,
      rows: shownCache.rows,
      total: all.length,
      diff: base ? { oldName: base.name, counts: changeCounts(all) } : null,
      sort,
      filters,
      search: within,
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
    const center = detailOf();
    if (center !== null) return detailElements(state.doc, center);
    const filtered = state.query.trim() !== '' || state.type !== '';
    const drawn = filtered ? inScope(graphElements(state.doc, { query: state.query, type: state.type }, { canvas: state.canvas })) : wholeElements(state.canvas);
    if (state.canvas !== 'human') return drawn;
    const info = depthInfo();
    const sized = withDepth(drawn, info);
    if (!depthActive()) return sized;
    return limitDepth(sized, info, depthAt(), state.expansion).elements;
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
      state.selected = null;
      state.picked = [];
      setCard('none');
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
    else {
      const obj = graphOf(state.doc)[index];
      setCard(obj !== undefined && !isRelationship(obj) ? 'element' : 'none');
    }
    render();
  }

  // A pick of the box select adds to the held set, so it is no new screen. Every other click on the graph is, a click on the canvas that clears the selection too.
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
      savedView = graph?.view?.() ?? null;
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
    const obj = saved !== null ? graphOf(state.doc)[saved] : undefined;
    if (saved !== null && obj !== undefined) {
      state.selected = saved;
      state.picked = [saved];
      setCard(isRelationship(obj) ? 'none' : 'element');
    } else {
      state.selected = null;
      state.picked = [];
      setCard('none');
    }
    pendingView = savedView;
    savedView = null;
    render();
  }

  function dropTrail(): void {
    state.trail = [];
    state.savedSelection = null;
    savedView = null;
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

  function writeText(selector: string, value: string): void {
    const found = options.root.querySelector(selector);
    if (found) found.textContent = value;
  }

  function nameTool(role: string, name: string, shown = name, hint = name): void {
    const found = options.root.querySelector(`button[data-role="${role}"]`);
    if (!found) return;
    const label = found.querySelector('[data-label]');
    if (label) label.textContent = shown;
    else found.textContent = shown;
    found.setAttribute('title', hint);
    found.setAttribute('aria-label', name);
  }

  function press(selector: string, on: boolean): void {
    options.root.querySelector(selector)?.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  function applyLabels(): void {
    const current = state.lang;
    const viewOnly = screen.mode.kind === 'viewOnly';
    nameTool('menu', text(current, 'menu'));
    nameTool('page-graph', text(current, 'pageGraph'));
    nameTool('page-table', text(current, 'pageTable'));
    nameTool('save-as', text(current, viewOnly ? 'saveAsHintViewOnly' : 'saveAsHint'), text(current, 'saveAs'));
    nameTool('save-json', text(current, 'saveJson'), text(current, 'saveJsonShort'));
    nameTool('save-html', text(current, 'saveHtml'), text(current, 'saveHtmlShort'));
    writeText('[data-role="unsaved"]', text(current, 'unsaved'));
    nameTool('mode-view', text(current, 'modeView'));
    nameTool('mode-edit', text(current, 'modeEdit'));
    writeText('button[data-role="open-element"]', text(current, 'otherType'));
    writeText('button[data-role="open-relationship"]', text(current, 'openRelationship'));
    writeText('[data-role="box-select-label"]', text(current, 'boxSelect'));
    writeText('button[data-role="bulk"]', text(current, 'bulkRelationship'));
    nameTool('graph-copy', text(current, 'graphCopy'), text(current, 'graphCopy'), text(current, 'graphCopyHint'));
    nameTool('graph-paste', text(current, 'graphPaste'), text(current, 'graphPaste'), text(current, 'graphPasteHint'));
    nameTool('view-human', text(current, 'viewHuman'));
    nameTool('view-graph', text(current, 'viewGraph'));
    nameTool('zoom-in', text(current, 'zoomIn'));
    nameTool('zoom-out', text(current, 'zoomOut'));
    nameTool('zoom-fit', text(current, 'zoomFit'));
    writeText('[data-role="palette-label"]', text(current, 'palette'));
    writeText('[data-role="view-notice-text"]', text(current, 'viewNotice'));
    writeText('button[data-role="notice-edit"]', text(current, 'switchToEdit'));
    writeText('button[data-role="show-table"]', text(current, 'showInTable'));
    writeText('button[data-role="show-graph"]', text(current, 'showInGraph'));
    writeText('[data-role="about"]', `${text(current, 'about')} ${text(current, 'aboutBody')}`);
    writeText('[data-role="side-toggle-label"]', text(current, 'sidePanel'));
    writeText('button[data-role="graph-back"]', text(current, 'back'));
    nameTool('undo', text(current, 'undo'));
    nameTool('redo', text(current, 'redo'));
    writeText('[data-role="shortcuts"]', `${text(current, 'shortcuts')} ${shortcutsText(current, screen.views, viewOnly)}`);
    const search = options.root.querySelector('input[data-role="search"]');
    if (search instanceof HTMLInputElement) {
      search.placeholder = text(current, 'searchDocument');
      search.setAttribute('aria-label', text(current, 'searchDocument'));
      search.title = text(current, 'searchDocument');
    }
    typeFilter?.setAttribute('aria-label', text(current, 'typeFilter'));
    const layoutSelect = options.root.querySelector('select[data-role="layout"]');
    if (layoutSelect instanceof HTMLSelectElement) {
      layoutSelect.setAttribute('aria-label', text(current, 'layout'));
      for (const option of layoutSelect.options) {
        const key = option.dataset['label'];
        if (key === 'layoutHierarchy' || key === 'layoutRadial') option.textContent = text(current, key);
      }
    }
    const langGroup = options.root.querySelector('[data-role="lang"]');
    langGroup?.setAttribute('aria-label', text(current, 'language'));
    writeText('button[data-lang="en"]', text(current, 'english'));
    writeText('button[data-lang="ja"]', text(current, 'japanese'));
    press('button[data-lang="en"]', current === 'en');
    press('button[data-lang="ja"]', current === 'ja');
    for (const labelled of options.root.querySelectorAll('[data-copy]')) {
      const key = labelled.getAttribute('data-copy') ?? '';
      if (isCopyKey(key)) labelled.textContent = text(current, key);
    }
    elementDialog?.apply();
    relationshipDialog?.apply();
    savedDialog?.apply();
    licenseDialog?.apply();
    bulkDialog?.apply();
    cascadeDialog?.apply();
    rootDialog?.apply();
    pasteDialog?.apply();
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
      counts: countsText,
      backHidden: state.trail.length === 0,
      sideLabel: sideLabel(),
      undoDisabled: undoStack.length === 0,
      redoDisabled: redoStack.length === 0,
      bulkStatus: bulkText,
      boxSelect: state.boxSelect,
      bulkDisabled: state.picked.length === 0,
      canvas: state.canvas,
      unsaved: state.unsaved,
      saveNotice: stampedText(),
      layout: state.layout,
    });
  }

  function depthText(current: Lang, elements: GraphElements): string {
    if (!depthActive() || state.depthLimit === null) return '';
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
      if (!graph) graph = attach(host, elements, layoutName, pickInGraph, applyBox, stepDepth, connectHooks);
      else graph.update(elements, layoutName);
      graph.show(state.picked);
      graph.setBoxSelect(state.boxSelect);
      graph.setNodeDrag?.(screen.mode.kind === 'edit');
      graph.setConnect?.(connectSource());
      if (pendingView) graph.setView?.(pendingView);
      pendingView = null;
      state.graphFailed = false;
    } catch {
      state.graphFailed = true;
      try {
        graph?.destroy();
      } catch {
        state.graphFailed = true;
      }
      graph = null;
    }
  }

  function stampedText(): string {
    const stamped = state.stamped;
    const parts: string[] = [];
    if (stamped) parts.push(`${text(state.lang, 'savedStamped', { tool: TOOL_NAME, id: stamped.id })}${stamped.verified ? ` ${text(state.lang, 'savedVerification')}` : ''}`);
    if (state.savedUnvalidated && validation?.kind !== 'done') parts.push(text(state.lang, 'savedUnvalidated'));
    return parts.join(' ');
  }

  function relatableId(index: number): string | undefined {
    const obj = graphOf(state.doc)[index];
    return obj && isRelatable(obj) ? elementId(obj) : undefined;
  }

  function connectSource(): number | null {
    if (screen.mode.kind !== 'edit' || state.selected === null) return null;
    return relatableId(state.selected) === undefined ? null : state.selected;
  }

  function closeChooser(): void {
    if (!chooserOpen || !shell?.graph) return;
    chooserOpen = false;
    const held = shell.graph.chooserHost.contains(doc.activeElement);
    clear(shell.graph.chooserHost);
    if (held) giveBack(options.root.querySelector<HTMLElement>('#graph'));
  }

  function connect(source: number, target: number, relationshipType: string, type = 'Relationship'): void {
    const from = relatableId(source);
    const to = relatableId(target);
    const objects = graphOf(state.doc);
    const fromObj = objects[source];
    const toObj = objects[target];
    if (from === undefined || to === undefined || !fromObj || !toObj) return;
    edited(createRelationship(state.doc, { from, to: [to], relationshipType, type }));
    state.report = { kind: 'connected', type: relationshipType, from: nodeLabel(fromObj), to: nodeLabel(toObj) };
    render();
  }

  const connectHooks: ConnectHooks = {
    probe: (source, target) => legalRelationshipTypes(state.doc, source, target).length > 0,
    complete(source, target, at) {
      if (!allowEdit() || !shell?.graph) return;
      const classes = legalRelationshipClasses(state.doc, source, target);
      const types = classes.find((choice) => choice.cls === 'Relationship')?.types ?? [];
      const only = types[0];
      if (classes.length === 0) return;
      if (types.length === 1 && only !== undefined) {
        connect(source, target, only);
        return;
      }
      const objects = graphOf(state.doc);
      const fromObj = objects[source];
      const toObj = objects[target];
      closeChooser();
      chooserOpen = true;
      renderChooser(shell.graph.chooserHost, {
        title: `${fromObj ? nodeLabel(fromObj) : ''} → ${toObj ? nodeLabel(toObj) : ''}`,
        classes,
        at,
        lang: state.lang,
        choose: (type, cls) => connect(source, target, type, cls),
        cancel: closeChooser,
      });
    },
    label: (key) => text(state.lang, key),
  };

  function createTyped(type: string, name: string | undefined): void {
    if (isShownOnlyClass(type.trim())) throw new EditError('shown-only');
    const next = createElement(state.doc, { type, name });
    edited(next);
    dropTrail();
    state.externalId = null;
    state.selected = graphOf(next).length - 1;
    state.picked = [state.selected];
    setCard('element');
    render();
    showNewRow();
  }

  function showNewRow(): void {
    if (screen.page.kind !== 'table') return;
    showInTable();
    const made = state.selected;
    const key = made === null || screen.tab === 'document' ? undefined : rowsOf(screen.tab, scopeAt()).find((row) => row.index === made)?.key;
    if (key !== undefined) tablePage?.revealEntry(key);
  }

  function openElementDialog(type?: string): void {
    if (!allowEdit()) return;
    elementDialog?.open(type);
  }

  function openRelationshipDialog(): void {
    if (!allowEdit()) return;
    relationshipDialog?.refresh();
    relationshipDialog?.dialog.showModal();
  }

  function addForTab(tab: RowTab): void {
    const add = ADD_ROW[tab];
    switch (add.kind) {
      case 'create':
        if (!allowEdit()) return;
        createTyped(add.type, text(state.lang, 'newElementName', { type: add.type }));
        return;
      case 'element':
        openElementDialog(add.type ?? '');
        return;
      case 'relationship':
        openRelationshipDialog();
    }
  }

  function rowsBehind(index: number): number {
    return screen.tab === 'document' ? 0 : rowsOf(screen.tab, scopeAt()).filter((row) => row.index === index).length;
  }

  const removeSelected = (): void => removeAt(state.selected);

  function removeAt(index: number | null): void {
    if (index === null) return;
    const asked = state.doc;
    if (shownOnlyAt(asked, index)) {
      refuseShownOnly();
      return;
    }
    if (!allowEdit()) return;
    const graph = graphOf(asked);
    const target = graph[index];
    if (!target) return;
    const name = nodeLabel(target);
    const impact = deleteImpact(asked, index);
    const referrers = deleteReferrers(asked, index);
    if (referrers.length === 0) {
      if (impact.removed + impact.changed > 0 && !ask(confirmText(name, impact, state.lang))) return;
      removeNow(index, name, false);
      return;
    }
    cascadeDialog?.ask({
      name,
      referrers: referrers.flatMap((referrer) => {
        const obj = graph[referrer.index];
        return obj ? [{ type: primaryType(obj), name: nodeLabel(obj), keys: referrer.keys }] : [];
      }),
      consequence: (current) => consequenceText(impact, current),
      total: graph.length - graphOf(removeElementCascade(asked, index, true).document).length,
      answer(withReferrers) {
        if (state.doc !== asked || state.selected !== index) return;
        removeNow(index, name, withReferrers);
      },
    });
  }

  function removeNow(index: number, name: string, withReferrers: boolean): void {
    const result = removeElementCascade(state.doc, index, withReferrers);
    edited(result.document);
    state.report = { kind: 'deleted', name, impact: result.impact, referrers: result.referrers, rootless: result.rootless.length };
    state.selected = null;
    state.picked = [];
    state.externalId = null;
    setCard('none');
    dropTrail();
    render();
    askRoots(result.rootless);
  }

  function askRoots(rootless: readonly number[]): void {
    const [index, ...rest] = rootless;
    if (index === undefined) return;
    const asked = state.doc;
    const collection = graphOf(asked)[index];
    const candidates = collection ? rootCandidates(asked, collection) : [];
    if (!collection || candidates.length === 0 || !rootDialog) {
      askRoots(rest);
      return;
    }
    const name = nodeLabel(collection);
    let current = asked;
    rootDialog.ask({
      name,
      candidates,
      answer(ids) {
        if (state.doc !== asked) return;
        edited(setProperty(asked, index, 'rootElement', [...ids]));
        state.report = { kind: 'rooted', name, count: ids.length };
        current = state.doc;
        render();
      },
      done() {
        if (state.doc === current) askRoots(rest);
      },
    });
  }

  function emptyReason(elements: GraphElements): EmptyReason | null {
    if (graphOf(state.doc).length === 0) return { kind: 'document' };
    if (elements.nodes.length > 0 || detailOf() !== null) return null;
    const filter = [state.query.trim(), state.type].filter((part) => part !== '').join(' · ');
    return filter === '' ? null : { kind: 'filter', filter };
  }

  function edited(next: SpdxDocument): void {
    if (next !== state.doc) record();
    state.doc = next;
    state.entry = null;
    state.report = null;
    state.stamped = null;
    state.savedUnvalidated = false;
    noteDirty();
  }

  function setValue(index: number, key: string, value: Json): void {
    if (!allowEdit()) {
      inspectorKey = null;
      render();
      return;
    }
    applyProperty(index, setProperty(state.doc, index, key, value));
  }

  function applyProperty(index: number, next: SpdxDocument): void {
    if (changesShownOnly(state.doc, next, index)) {
      refuseShownOnly();
      return;
    }
    edited(next);
    render();
  }

  function refuseShownOnly(): void {
    inspectorKey = null;
    state.report = { kind: 'shownOnly' };
    render();
  }

  function copiedSelection(): Copied {
    return copyFragment(state.doc, state.picked.length > 0 ? state.picked : state.selected === null ? [] : [state.selected]);
  }

  function copiedText(copied: Copied): string {
    return text(state.lang, 'clipCopied', { elements: copied.elements, relationships: copied.relationships })
      + (copied.skipped > 0 ? text(state.lang, 'clipLeftOut', { count: copied.skipped }) : '');
  }

  function reportCopy(ok: boolean, done: string): boolean {
    clip.notify(ok ? done : text(state.lang, 'copyFailed'));
    return ok;
  }

  function copy(value: string, done: string): Promise<boolean> {
    return copyText(doc, value, board()).then((ok) => reportCopy(ok, done));
  }

  async function copySelection(): Promise<void> {
    const copied = copiedSelection();
    if (copied.text === '') clip.notify(text(state.lang, 'clipNothing'));
    else await copy(copied.text, copiedText(copied));
  }

  async function pasteSelection(): Promise<void> {
    if (!allowEdit()) {
      render();
      return;
    }
    const pasted = await pasteDialog?.read();
    if (pasted) applyPaste(pasted);
  }

  function applyPaste(pasted: string): void {
    if (!allowEdit()) {
      render();
      return;
    }
    const result = pasteFragment(state.doc, pasted);
    if ('refused' in result) {
      clip.notify(text(state.lang, result.refused === 'format' ? 'clipRefusedFormat' : result.refused === 'empty' ? 'clipRefusedEmpty' : 'clipRefusedReadonly'));
      return;
    }
    edited(result.document);
    dropTrail();
    state.externalId = null;
    state.picked = result.added;
    state.selected = result.added[0] ?? null;
    setCard(state.selected === null ? 'none' : 'element');
    state.report = null;
    render();
    clip.notify(text(state.lang, 'clipPasted', { elements: result.elements, relationships: result.relationships })
      + (result.dropped > 0 ? text(state.lang, 'clipDropped', { count: result.dropped }) : '')
      + (result.skipped > 0 ? text(state.lang, 'clipSkipped', { count: result.skipped }) : ''));
  }

  function identifierTaken(index: number, id: string): boolean {
    return (documentIndex(state.doc).byId.get(id) ?? []).some((position) => position !== index);
  }

  function focusField(key: string): void {
    const fields = shell?.inspector.querySelectorAll<HTMLElement>('textarea[data-key], input[data-key], a[data-key], [data-role="class-field"]') ?? [];
    const field = [...fields].find((entry) => entry.dataset['key'] === key);
    if (!field) return;
    field.focus();
    if (typeof field.scrollIntoView === 'function') field.scrollIntoView({ block: 'nearest' });
  }

  function renderGraph(api: GraphHosts, center: number | null): Collapsed {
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
    updateDepthControl();
    const layoutName = center === null ? state.layout : 'detail';
    renderLegend(api.legendHost, elements, center === null ? wholeElements(state.canvas) : null, current, center === null ? state.type : null, user(chooseType));
    renderTrail(api.trailHost, state.doc, state.trail, current, leaveTo);
    renderEmpty(api.emptyHost, emptyReason(elements), current, user(clearFilter));
    drawGraph(api.graphHost, scene, layoutName);
    graph?.setDepthFade?.(center === null ? fadeNow() : null);
    const chosen = state.selected === null ? undefined : elements.nodes.find((node) => node.data.index === state.selected)?.data;
    const collapsed: Collapsed = { count: chosen?.collapsed ?? 0, links: chosen?.collapsedBy ?? [] };
    const paneKey: PaneKey = { root: state.doc.root, selected: state.selected, lang: current, popup: cardOpen(screen), externalId: state.externalId, ...collapsedKey(collapsed), mode: screen.mode.kind };
    if (!samePane(popupKey, paneKey)) renderPopup(api.popupHost, state.doc, state.selected, cardOpen(screen), state.externalId, collapsed, current, {
      close() {
        setCard('none');
        state.externalId = null;
        render();
      },
      drill(index) {
        drillInto(index);
      },
      ...(shell?.table ? {
        table: user(showInTable),
      } : {}),
      expand,
      ...(screen.mode.kind === 'viewOnly' || (state.selected !== null && shownOnlyAt(state.doc, state.selected)) ? {} : {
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
    popupKey = paneKey;
    countsText = countsLine(elements, layoutEngine(layoutName, scene) === 'columns');
    return collapsed;
  }

  function expand(index: number, link: ExpansionLink | null): void {
    record();
    state.expansion = expandMore(state.expansion, `n${index}`, link ?? undefined);
    render();
  }

  function render(): void {
    const find = heldStop();
    draw();
    nav.drawn();
    if (!focusIsLost(doc)) return;
    const next = leaving?.() ?? null;
    if (next) next.focus();
    else if (find) giveBack(find() ?? noticeFrom?.() ?? options.root.querySelector<HTMLElement>(screen.page.kind === 'graph' ? '#graph' : '[data-role="tab"][aria-selected="true"]'));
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
    closeChooser();
    if (state.trail.some((index) => graphOf(state.doc)[index] === undefined)) dropTrail();
    const center = detailOf();
    state.type = fillTypeFilter(typeFilter, state.doc, state.type, current);
    if (state.scope !== null && scopeAt() === null) state.scope = null;
    if (tablePage && (!liveTable || screen.page.kind === 'table')) tablePage.update(tableModel());
    if (jumpReturn && jumpReturn.to !== state.scope) jumpReturn = null;
    if (shell.graph) renderScope(shell.graph.scopeHost, state.doc, scopeAt(), current, clearScope, jumpReturn ? user(returnFromJump) : null);
    const drawn = screen.page.kind === 'graph' ? shell.graph : null;
    if (drawn && schedule && !graph && graphLoad === 'idle' && !state.graphFailed) prepareGraph(drawn, schedule);
    const collapsed = drawn && graphLoad !== 'preparing' ? renderGraph(drawn, center) : NOTHING_COLLAPSED;
    const inspectorPane: PaneKey = { root: state.doc.root, selected: state.selected, lang: current, popup: false, externalId: null, ...collapsedKey(collapsed), mode: screen.mode.kind };
    const changes = base && state.selected !== null ? elementChange(base, state.doc, vex, state.selected) : [];
    const inspected = state.selected;
    if (!samePane(inspectorKey, inspectorPane)) renderInspector(shell.inspector, state.doc, state.selected, collapsed, changes, licenseTexts, current, screen.mode.kind, {
      set(key, value) {
        if (inspected !== null) setValue(inspected, key, value);
      },
      removeKey(key) {
        if (inspected === null) return;
        if (!allowEdit()) return;
        applyProperty(inspected, removeProperty(state.doc, inspected, key));
      },
      removeObject() {
        removeSelected();
      },
      attempt() {
        allowEdit();
      },
      copy,
      ...(shell.graph ? {
        graph: {
          drill: user(() => {
            if (state.selected === null) return;
            drillInto(state.selected);
            if (screen.page.kind !== 'graph') goPage('graph');
          }),
          expand,
        },
      } : {}),
      select: user((index: number) => select(index)),
    });
    inspectorKey = inspectorPane;
    const validationPane: PaneKey = { root: state.doc.root, selected: null, lang: current, popup: false, externalId: null, badge: 0, links: '', mode: 'view' };
    if (validation?.root !== state.doc.root) validate();
    if (validation && (!samePane(validationKey, validationPane) || validationShown !== validation)) {
      renderValidation(shell.validation, validation, current, user(jumpTo));
      validationShown = validation;
    }
    validationKey = validationPane;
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
    if (api.graph) depthControl = createDepthControl(api.graph.depthHost, {
      set: setDepth,
      step: stepDepth,
      slide: slideDepth,
      nudge: nudgeDepth,
      settle: settleDepth,
      begin() {
        depthDrag = 'pending';
      },
      end() {
        depthDrag = 'idle';
      },
    });
    if (api.table) tablePage = createTablePage(api.table.tableHost, liveTable, tableLayout, {
      tab: user((id: TabId) => {
        send({ type: 'tab', tab: id });
        render();
      }),
      select: (index: number, how?: SelectHow) => (how === 'walk' ? select : user(select))(index),
      entry: (row: Row, how?: SelectHow) => (how === 'walk' ? selectEntry : user(selectEntry))(row),
      finding: user(openFinding),
      editing: () => screen.mode.kind === 'edit',
      sort: toggleSort,
      filter: user((column: ColumnId, filter: ColumnFilter | null) => {
        const next = withFilter(state.filters[screen.tab] ?? NO_FILTERS, column, filter);
        state.filters = { ...state.filters, [screen.tab]: activeColumns(next).length > 0 ? next : NO_FILTERS };
        render();
      }),
      clearFilters: user(() => {
        state.filters = { ...state.filters, [screen.tab]: NO_FILTERS };
        render();
      }),
      search(query) {
        if ((state.tableSearch[screen.tab] ?? '') === query) return;
        state.tableSearch = { ...state.tableSearch, [screen.tab]: query };
        render();
      },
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
        if (!allowed && offerShown(screen)) options.root.querySelector<HTMLElement>('[data-role="notice-edit"]')?.focus();
        return allowed;
      },
      edit(source, value) {
        if (PROTECTED.has(source.key) && (typeof value !== 'string' || value.trim() === '' || identifierTaken(source.index, value))) return false;
        const before = state.doc;
        setValue(source.index, source.key, value);
        return state.doc !== before;
      },
      copy,
      copyClip: (block: Clip, done: string) => copyClip(doc, block, board()).then((ok) => reportCopy(ok, done)),
      notify: clip.notify,
      paste: async () => (await pasteDialog?.read()) ?? null,
      inspect: user((source: CellSource) => {
        send({ type: 'panelFolded', folded: false });
        select(source.index);
        focusField(source.key);
      }),
      add: user(addForTab),
      rowsBehind,
      remove: user((index: number) => {
        const rows = rowsBehind(index);
        if (rows > 1 && !ask(text(state.lang, 'deleteRowsAsk', { count: rows }))) return;
        select(index);
        removeAt(index);
      }),
    });
    const viewOnly = screen.mode.kind === 'viewOnly';
    if (!viewOnly) elementDialog = buildElementDialog(doc, () => state.doc, lang, allowEdit, createTyped);
    if (!viewOnly) relationshipDialog = buildRelationshipDialog(doc, () => state.doc, lang, allowEdit, (from, to, relationshipType) => {
      const next = createRelationship(state.doc, { from, to, relationshipType });
      edited(next);
      dropTrail();
      state.externalId = null;
      state.selected = graphOf(next).length - 1;
      state.picked = [state.selected];
      setCard('none');
      render();
      showNewRow();
    });
    if (!viewOnly) bulkDialog = buildBulkDialog(doc, () => state.doc, () => state.picked, lang, allowEdit, (result) => {
      edited(result.document);
      state.report = { kind: 'bulk', created: result.created, skipped: result.skipped };
      render();
    });
    savedDialog = buildSavedDialog(doc, lang);
    licenseDialog = buildLicenseDialog(doc, lang, parseNotices(options.parts.notices));
    if (!viewOnly) {
      cascadeDialog = buildCascadeDialog(doc, lang);
      rootDialog = buildRootDialog(doc, lang);
      pasteDialog = buildPasteDialog(doc, lang, board);
    }
    api.dialogHost.append(clip.element, ...[elementDialog, relationshipDialog, bulkDialog, savedDialog, licenseDialog, cascadeDialog, rootDialog, pasteDialog].flatMap((built) => (built ? [built.dialog] : [])));
    const busy = (): boolean => openDialogs().length > 0;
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
        void saveAs();
        return;
      }
      if (held) return;
      const typing = isTextTarget(event.target);
      if (command && !typing && screen.mode.kind !== 'viewOnly' && (key === 'z' || key === 'y')) {
        event.preventDefault();
        if (key === 'y' || event.shiftKey) redo();
        else undo();
        return;
      }
      const reading = event.target instanceof Element && event.target.closest('[data-role="listed-text"]') !== null;
      if ((event.key === 'Delete' || event.key === 'Backspace') && !typing && !reading && screen.mode.kind !== 'viewOnly' && state.selected !== null) {
        event.preventDefault();
        removeSelected();
        return;
      }
      if (event.key !== 'Escape') return;
      if (tablePage?.dismiss() || !(cardOpen(screen) || offerShown(screen))) return;
      send({ type: 'offerClosed' });
      if (cardOpen(screen)) {
        setCard('none');
        state.externalId = null;
      }
      render();
    };
    const onBeforeUnload = (event: Event): void => {
      if (!state.unsaved) return;
      event.preventDefault();
      if ('returnValue' in event) event.returnValue = true;
    };
    const view = doc.defaultView;
    const onCopyEvent = (event: ClipboardEvent): void => {
      const selection = doc.getSelection();
      if (screen.page.kind !== 'graph' || busy() || isTextTarget(event.target) || !event.clipboardData || state.picked.length === 0) return;
      if (selection && !selection.isCollapsed) return;
      const copied = copiedSelection();
      if (copied.text === '') return;
      event.preventDefault();
      event.clipboardData.setData('text/plain', copied.text);
      clip.notify(copiedText(copied));
    };
    const onPasteEvent = (event: ClipboardEvent): void => {
      if (screen.page.kind !== 'graph' || screen.mode.kind === 'viewOnly' || busy() || isTextTarget(event.target)) return;
      const pasted = event.clipboardData?.getData('text/plain');
      if (!pasted) return;
      event.preventDefault();
      applyPaste(pasted);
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
      if (searchTimer !== null) clearTimeout(searchTimer);
    };
    applyLabels();
    if (!nav.start()) render();
  }

  const bus: ShellBus = {
    search(value) {
      send({ type: 'offerClosed' });
      const delay = options.searchDelay ?? SEARCH_DELAY;
      if (searchTimer !== null) clearTimeout(searchTimer);
      searchTimer = null;
      const apply = (): void => {
        searchTimer = null;
        if (value === state.query) return;
        record();
        state.query = value;
        render();
      };
      if (delay <= 0) apply();
      else searchTimer = setTimeout(apply, delay);
    },
    searchNext(value, step) {
      if (searchTimer !== null) clearTimeout(searchTimer);
      searchTimer = null;
      if (value !== state.query) {
        record();
        state.query = value;
      }
      render();
      if (screen.page.kind === 'graph') showMatch(step);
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
    canvas(value) {
      chooseCanvas(value);
    },
    lang(value) {
      chooseLang(value);
    },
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
      if (!liveTable || screen.page.kind === 'table') tablePage?.redraw();
    },
    foldHeader(value) {
      send({ type: 'headerFolded', folded: value });
      render();
      if (screen.page.kind === 'graph') graph?.resize?.();
      else if (!liveTable || screen.page.kind === 'table') tablePage?.redraw();
    },
    menu(open) {
      send({ type: 'menu', open });
    },
    licenses() {
      licenseDialog?.open();
    },
    validation() {
      send({ type: 'panelRequested' });
      render();
      const lists = shell?.validation;
      if (lists && typeof lists.scrollIntoView === 'function') lists.scrollIntoView({ block: 'start' });
      lists?.querySelector('h2')?.focus({ preventScroll: true });
    },
    saveJson() {
      const { json, stamp } = written();
      download(doc, `${fileStem(options.parts.title)}.json`, json, 'application/ld+json');
      noteSaved(state.doc, stamp);
    },
    saveHtml() {
      const held = state.doc;
      const { json, stamp } = written();
      const name = `${fileStem(options.parts.title)}.html`;
      void packText(json).then((data) => {
        download(doc, name, pageHtml(data), 'text/html');
        noteSaved(held, stamp);
      });
    },
    saveAs() {
      void saveAs();
    },
    openElement() {
      openElementDialog();
    },
    openRelationship() {
      openRelationshipDialog();
    },
    bulk() {
      if (!allowEdit()) return;
      bulkDialog?.refresh();
      bulkDialog?.dialog.showModal();
    },
    copy() {
      void copySelection();
    },
    paste() {
      void pasteSelection();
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
      graph?.zoom?.(kind);
    },
    palette(type) {
      if (!allowEdit()) return;
      const next = createElement(state.doc, {
        type,
        name: text(state.lang, 'newElementName', { type }),
        ...(state.selected === null ? {} : { about: state.selected }),
      });
      edited(next);
      dropTrail();
      state.externalId = null;
      state.selected = graphOf(next).length - 1;
      state.picked = [state.selected];
      setCard('none');
      render();
      const name = shell?.inspector.querySelector('textarea[data-key="name"]');
      if (name instanceof HTMLElement) {
        name.focus();
        if ('select' in name && typeof name.select === 'function') name.select();
      }
    },
    show: user((next: PageName) => {
      if (next === 'table') showInTable();
      else showInGraph();
    }),
    closeOffer() {
      send({ type: 'offerClosed' });
      render();
    },
    dismissSaveNotice() {
      state.stamped = null;
      state.savedUnvalidated = false;
      render();
    },
  };

  clear(options.root);
  const app = createApp(App, {
    initialLang: state.lang,
    initialScreen: screen,
    title: options.parts.title,
    icon: options.parts.icon ?? '',
    saves: base === null,
    bus,
    onReady: wire,
  });
  app.mount(options.root);
  activeApp = app;
  return { getDocument: () => state.doc };
}

interface InspectorHandlers {
  set(key: string, value: Json): void;
  removeKey(key: string): void;
  removeObject(): void;
  attempt(): void;
  copy(value: string, done: string): Promise<boolean>;
  graph?: {
    drill(): void;
    expand(index: number, link: ExpansionLink | null): void;
  };
  select(index: number): void;
}

interface ChooserModel {
  title: string;
  classes: readonly RelationshipClassChoice[];
  at: { x: number; y: number };
  lang: Lang;
  choose(type: string, cls: string): void;
  cancel(): void;
}

function renderChooser(host: HTMLElement, model: ChooserModel): void {
  clear(host);
  const owner = host.ownerDocument;
  const box = el(owner, 'div', { className: 'connect-chooser' });
  box.dataset['role'] = 'connect-chooser';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', text(model.lang, 'chooseType'));
  const width = host.clientWidth;
  const height = host.clientHeight;
  box.style.left = `${Math.max(8, Math.min(model.at.x, width > 0 ? width - 280 : model.at.x))}px`;
  box.style.top = `${Math.max(8, Math.min(model.at.y, height > 0 ? height - 328 : model.at.y))}px`;
  const filter = el(owner, 'input');
  filter.type = 'search';
  filter.dataset['role'] = 'connect-filter';
  filter.placeholder = text(model.lang, 'filterTypes');
  filter.setAttribute('aria-label', text(model.lang, 'filterTypes'));
  const kind = el(owner, 'select');
  kind.dataset['role'] = 'connect-class';
  kind.setAttribute('aria-label', text(model.lang, 'relationshipClass'));
  for (const choice of model.classes) {
    const option = el(owner, 'option', { text: choice.cls });
    option.value = choice.cls;
    kind.append(option);
  }
  kind.hidden = model.classes.length < 2;
  const list = el(owner, 'ul');
  const fill = (): void => {
    clear(list);
    const needle = filter.value.trim().toLowerCase();
    const chosen = model.classes.find((choice) => choice.cls === selectedOption(kind)?.value) ?? model.classes[0];
    if (!chosen) return;
    for (const type of chosen.types) {
      if (needle !== '' && !type.toLowerCase().includes(needle)) continue;
      const item = el(owner, 'li');
      const pick = button(owner, '');
      pick.dataset['role'] = 'connect-type';
      pick.dataset['type'] = type;
      const swatch = el(owner, 'span', { className: 'swatch' });
      swatch.style.backgroundColor = edgeColor(type);
      pick.append(swatch, el(owner, 'span', { text: type }));
      pick.addEventListener('click', () => model.choose(type, chosen.cls));
      item.append(pick);
      list.append(item);
    }
  };
  filter.addEventListener('input', fill);
  kind.addEventListener('change', fill);
  box.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    model.cancel();
  });
  const cancel = button(owner, text(model.lang, 'close'), 'action');
  cancel.dataset['role'] = 'connect-cancel';
  cancel.addEventListener('click', () => model.cancel());
  fill();
  box.append(el(owner, 'p', { text: model.title }), kind, filter, list, cancel);
  host.append(box);
  filter.focus();
}

function renderScope(host: HTMLElement, doc: SpdxDocument, scope: number | null, lang: Lang, onClear: () => void, onReturn: (() => void) | null): void {
  clear(host);
  const name = scopeName(doc, scope);
  host.hidden = name === null;
  if (!name) return;
  const owner = host.ownerDocument;
  if (onReturn) {
    const back = button(owner, '', 'primary tool graph-return');
    back.dataset['role'] = 'graph-return';
    back.title = text(lang, 'returnTableHint');
    back.append(icon(owner, 'undo'), el(owner, 'span', { text: text(lang, 'returnTable'), className: 'tool-label' }));
    back.addEventListener('click', onReturn);
    host.append(back);
  }
  host.append(scopeChip(owner, lang, name, onClear));
}

function scopeName(doc: SpdxDocument, scope: number | null): ScopeName | null {
  const obj = scope === null ? undefined : graphOf(doc)[scope];
  return obj ? { name: displayName(obj), package: isPackageScope(doc, scope) } : null;
}

type EmptyReason = { kind: 'document' } | { kind: 'filter'; filter: string };

function renderEmpty(host: HTMLElement, reason: EmptyReason | null, lang: Lang, onClear: () => void): void {
  clear(host);
  host.hidden = reason === null;
  if (reason === null) return;
  const owner = host.ownerDocument;
  const box = el(owner, 'div', { className: 'empty-state' });
  box.dataset['role'] = 'empty';
  box.dataset['kind'] = reason.kind;
  if (reason.kind === 'document') {
    box.append(el(owner, 'p', { text: text(lang, 'emptyDocument') }));
  } else {
    box.append(el(owner, 'p', { text: text(lang, 'emptyFilter', { filter: reason.filter }) }));
    const reset = button(owner, text(lang, 'clearFilter'), 'primary');
    reset.dataset['role'] = 'clear-filter';
    reset.addEventListener('click', () => onClear());
    box.append(reset);
  }
  host.append(box);
}

function renderPreparing(host: HTMLElement, lang: Lang): void {
  clear(host);
  host.hidden = false;
  const box = el(host.ownerDocument, 'div', { className: 'empty-state' });
  box.dataset['role'] = 'graph-preparing';
  box.setAttribute('role', 'status');
  box.append(el(host.ownerDocument, 'p', { text: text(lang, 'graphPreparing') }));
  host.append(box);
}

function renderTrail(host: HTMLElement, doc: SpdxDocument, trail: readonly number[], lang: Lang, onLevel: (level: number) => void): void {
  clear(host);
  host.hidden = trail.length === 0;
  if (trail.length === 0) return;
  const owner = host.ownerDocument;
  const nav = el(owner, 'nav', { className: 'trail' });
  nav.dataset['role'] = 'trail';
  nav.setAttribute('aria-label', text(lang, 'trail'));
  const root = button(owner, text(lang, 'trailRoot'));
  root.dataset['role'] = 'trail-root';
  root.addEventListener('click', () => onLevel(0));
  nav.append(root);
  trail.forEach((index, place) => {
    const obj = graphOf(doc)[index];
    nav.append(el(owner, 'span', { text: '›', className: 'trail-gap' }));
    const step = button(owner, obj ? nodeLabel(obj) : '');
    step.dataset['role'] = 'trail-step';
    if (place === trail.length - 1) step.setAttribute('aria-current', 'location');
    step.addEventListener('click', () => onLevel(place + 1));
    nav.append(step);
  });
  host.append(nav);
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function shapeIcon(owner: Document, shape: NodeShape, color: string): Element {
  const svg = owner.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('class', 'shape-icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = owner.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', SHAPE_OUTLINE[shape]);
  path.setAttribute('fill', color);
  svg.append(path);
  return svg;
}

function renderLegend(
  host: HTMLElement,
  elements: GraphElements,
  whole: GraphElements | null,
  lang: Lang,
  activeType: string | null,
  onType: (type: string) => void,
): void {
  const wasOpen = new Map<string, boolean>();
  for (const part of host.querySelectorAll('details')) wasOpen.set(part.dataset['part'] ?? '', part.open);
  clear(host);
  const owner = host.ownerDocument;
  const section = (part: string, summaryRole: string, label: string): { details: HTMLDetailsElement; list: HTMLUListElement } => {
    const details = el(owner, 'details');
    details.dataset['part'] = part;
    details.open = wasOpen.get(part) ?? true;
    const summary = el(owner, 'summary', { text: label });
    summary.dataset['role'] = summaryRole;
    const list = el(owner, 'ul');
    details.append(summary, list);
    return { details, list };
  };
  const types = typeLegend(elements, whole ?? undefined);
  const number = new Intl.NumberFormat(lang);
  if (types.length > 0) {
    const part = section('types', 'legend-types-summary', text(lang, 'legendTypes'));
    for (const entry of types) {
      const item = el(owner, 'li');
      const row = button(owner, '', 'legend-type');
      row.dataset['role'] = 'legend-type';
      row.dataset['nodeType'] = entry.type;
      row.dataset['shape'] = entry.shape;
      row.disabled = activeType === null;
      row.setAttribute('aria-pressed', activeType === entry.type ? 'true' : 'false');
      const partial = entry.total !== undefined && entry.total > entry.count;
      const count = el(owner, 'span', { text: partial ? `${number.format(entry.count)} / ${number.format(entry.total ?? 0)}` : number.format(entry.count), className: 'legend-count' });
      if (partial) count.title = text(lang, 'legendShown', { shown: number.format(entry.count), total: number.format(entry.total ?? 0) });
      row.append(shapeIcon(owner, entry.shape, nodeColor(owner, entry.color)), el(owner, 'span', { text: entry.type }), count);
      row.addEventListener('click', () => onType(entry.type));
      item.append(row);
      part.list.append(item);
    }
    host.append(part.details);
  }
  const entries = legendEntries(elements.edges.map((edge) => edge.data.label));
  if (entries.length === 0) return;
  const part = section('relationships', 'legend-summary', text(lang, 'legend'));
  for (const entry of entries) {
    const item = el(owner, 'li');
    item.dataset['type'] = entry.type;
    item.dataset['color'] = entry.color;
    const swatch = el(owner, 'span', { className: 'swatch' });
    swatch.style.backgroundColor = entry.color;
    item.append(swatch, el(owner, 'span', { text: entry.type }));
    part.list.append(item);
  }
  host.append(part.details);
}

function shownOnlyAt(doc: SpdxDocument, index: number): boolean {
  const obj = graphOf(doc)[index];
  return obj !== undefined && isShownOnly(obj);
}

type Report =
  | { kind: 'shownOnly' }
  | { kind: 'notDrawn'; type: string; here: CanvasKind; other: CanvasKind | null }
  | { kind: 'rootNotDrawn' }
  | { kind: 'noMatch' }
  | { kind: 'found'; at: number; count: number; name: string }
  | { kind: 'bulk'; created: number; skipped: number }
  | { kind: 'deleted'; name: string; impact: DeleteImpact; referrers: number; rootless: number }
  | { kind: 'rooted'; name: string; count: number }
  | { kind: 'connected'; type: string; from: string; to: string };

const CANVAS_LABEL = { human: 'viewHuman', graph: 'viewGraph' } as const satisfies Record<CanvasKind, CopyKey>;

function draws(elements: GraphElements, index: number): boolean {
  return elements.nodes.some((node) => node.data.index === index) || elements.edges.some((edge) => edge.data.index === index);
}

function reportText(report: Report | null, lang: Lang): string {
  if (report === null) return '';
  if (report.kind === 'shownOnly') return text(lang, 'shown-only');
  if (report.kind === 'noMatch') return text(lang, 'noMatch');
  if (report.kind === 'found') return text(lang, 'found', { at: report.at, count: report.count, name: report.name });
  if (report.kind === 'rootNotDrawn') return text(lang, 'rootNotDrawn');
  if (report.kind === 'notDrawn') {
    if (report.other === null) return text(lang, 'notDrawn', { type: report.type });
    return text(lang, 'notDrawnHere', { type: report.type, here: text(lang, CANVAS_LABEL[report.here]), other: text(lang, CANVAS_LABEL[report.other]) });
  }
  if (report.kind === 'bulk') return text(lang, 'bulkResult', { created: report.created, skipped: report.skipped });
  if (report.kind === 'connected') return text(lang, 'connected', { type: report.type, from: report.from, to: report.to });
  if (report.kind === 'rooted') return text(lang, 'rooted', { name: report.name, count: report.count });
  const parts = [text(lang, 'deleted', { name: report.name })];
  const { removed, changed, properties, listed } = report.impact;
  if (report.referrers > 0) parts.push(text(lang, 'deletedReferrers', { referrers: report.referrers }));
  if (removed + changed > 0) parts.push(text(lang, 'deletedCascade', { removed, changed }));
  if (listed > 0) parts.push(text(lang, 'listsTrimmed', { listed }));
  if (properties > 0) parts.push(text(lang, 'propertiesRemain', { properties }));
  if (report.rootless > 0) parts.push(text(lang, 'deletedRootless', { rootless: report.rootless }));
  return parts.join(' ');
}

// The model does not let an SpdxDocument be a root.
function rootCandidates(doc: SpdxDocument, collection: JsonObject): RootCandidate[] {
  const found = documentIndex(doc);
  const candidates: RootCandidate[] = [];
  for (const id of new Set(refIds(collection['element']))) {
    const place = found.byId.get(id)?.[0];
    const member = place === undefined ? undefined : found.graph[place];
    if (!member) {
      candidates.push({ id, type: '', name: id });
      continue;
    }
    const type = primaryType(member);
    if (!isKindOf(type, 'SpdxDocument')) candidates.push({ id, type, name: nodeLabel(member) });
  }
  return candidates;
}

function confirmText(name: string, impact: DeleteImpact, lang: Lang): string {
  const parts = [text(lang, 'deleteCascade', { name, removed: impact.removed, changed: impact.changed })];
  if (impact.listed > 0) parts.push(text(lang, 'listsTrim', { listed: impact.listed }));
  if (impact.properties > 0) parts.push(text(lang, 'propertiesRemain', { properties: impact.properties }));
  return parts.join(' ');
}

function consequenceText(impact: DeleteImpact, lang: Lang): string {
  const parts: string[] = [];
  if (impact.removed + impact.changed > 0) parts.push(text(lang, 'deleteConsequence', { removed: impact.removed, changed: impact.changed }));
  if (impact.listed > 0) parts.push(text(lang, 'listsTrim', { listed: impact.listed }));
  return parts.join(' ');
}

function referenceWarning(doc: SpdxDocument, index: number, lang: Lang): string {
  const impact = deleteImpact(doc, index);
  const parts = [consequenceText(impact, lang)];
  if (impact.properties > 0) parts.push(text(lang, 'propertiesAsk', { properties: impact.properties }));
  return parts.filter((part) => part !== '').join(' ');
}

interface PaneKey {
  root: SpdxDocument['root'];
  selected: number | null;
  lang: Lang;
  popup: boolean;
  externalId: string | null;
  badge: number;
  links: string;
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
    && left.mode === right.mode;
}

function fileStem(title: string): string {
  const cleaned = title.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80);
  return cleaned === '' ? 'spdx3tohtml' : cleaned;
}

interface PopupHandlers {
  close(): void;
  drill(index: number): void;
  table?(): void;
  expand(index: number, link: ExpansionLink | null): void;
  edit?(): void;
}

interface Collapsed {
  count: number;
  links: readonly CollapsedLink[];
}

const NOTHING_COLLAPSED: Collapsed = { count: 0, links: [] };

function collapsedKey(collapsed: Collapsed): Pick<PaneKey, 'badge' | 'links'> {
  return { badge: collapsed.count, links: collapsed.links.map((link) => `${link.direction} ${link.type} ${link.count}`).join('\n') };
}

function renderPopup(
  host: HTMLElement,
  doc: SpdxDocument,
  index: number | null,
  open: boolean,
  externalId: string | null,
  collapsed: Collapsed,
  lang: Lang,
  handlers: PopupHandlers,
): void {
  clear(host);
  if (!open) return;
  const owner = host.ownerDocument;
  if (externalId) {
    const card = popupShell(owner, individualLabel(externalId) ?? shortenId(externalId), text(lang, 'external'), familyColor(owner, 'other'));
    card.append(popupActions(owner, lang, handlers, null, NOTHING_COLLAPSED));
    host.append(card);
    return;
  }
  if (index === null) return;
  const cardModel = popupCard(doc, index);
  if (!cardModel) return;
  const card = popupShell(owner, cardModel.title, cardModel.type, familyColor(owner, cardModel.family));
  appendLines(card, cardModel.core, 'popup-core');
  appendLines(card, cardModel.creation, 'popup-creation');
  if (cardModel.relations.length > 0) {
    const list = el(owner, 'ul', { className: 'popup-relations' });
    list.dataset['role'] = 'popup-relations';
    for (const relation of cardModel.relations) {
      const item = el(owner, 'li', { text: relation.text });
      item.dataset['direction'] = relation.direction;
      item.dataset['type'] = relation.type;
      list.append(item);
    }
    card.append(list);
  }
  appendLines(card, cardModel.rest, 'popup-rest');
  card.append(popupActions(owner, lang, handlers, index, collapsed));
  host.append(card);
}

function popupShell(owner: Document, title: string, typeName: string, color: string): HTMLDivElement {
  const card = el(owner, 'div', { className: 'graph-popup' });
  card.dataset['role'] = 'graph-popup';
  const heading = el(owner, 'p', { className: 'popup-title', text: title });
  heading.dataset['role'] = 'popup-title';
  const badge = el(owner, 'p', { className: 'popup-type' });
  badge.dataset['role'] = 'popup-type';
  const swatch = el(owner, 'span', { className: 'swatch' });
  swatch.style.backgroundColor = color;
  badge.append(swatch, el(owner, 'span', { text: typeName }));
  card.append(heading, badge);
  return card;
}

function appendLines(card: HTMLElement, lines: PopupLine[], role: string): void {
  if (lines.length === 0) return;
  const list = el(card.ownerDocument, 'dl');
  list.dataset['role'] = role;
  for (const field of lines) {
    const row = el(card.ownerDocument, 'div');
    row.append(el(card.ownerDocument, 'dt', { text: field.key }));
    const value = el(card.ownerDocument, 'dd', { text: field.text });
    value.tabIndex = 0;
    value.title = field.title;
    row.append(value);
    list.append(row);
  }
  card.append(list);
}

function popupActions(
  owner: Document,
  lang: Lang,
  handlers: PopupHandlers,
  index: number | null,
  collapsed: Collapsed,
): HTMLDivElement {
  const actions = el(owner, 'div', { className: 'popup-actions' });
  if (index !== null) actions.append(...expandControls(owner, lang, 'popup-expand', collapsed, (link) => handlers.expand(index, link)));
  if (index !== null) {
    const drill = button(owner, text(lang, 'drillDown'), 'action');
    drill.dataset['role'] = 'drill-down';
    drill.addEventListener('click', () => handlers.drill(index));
    actions.append(drill);
    const onTable = handlers.table;
    if (onTable) {
      const table = button(owner, text(lang, 'showInTable'), 'action');
      table.dataset['role'] = 'popup-table';
      table.addEventListener('click', () => onTable());
      actions.append(table);
    }
    const onEdit = handlers.edit;
    if (onEdit) {
      const edit = button(owner, text(lang, 'popupEdit'), 'action');
      edit.dataset['role'] = 'popup-edit';
      edit.addEventListener('click', () => onEdit());
      actions.append(edit);
    }
  }
  const close = button(owner, text(lang, 'close'), 'action');
  close.dataset['role'] = 'popup-close';
  close.addEventListener('click', () => handlers.close());
  actions.append(close);
  return actions;
}

function expandControls(
  owner: Document,
  lang: Lang,
  role: 'popup-expand' | 'inspector-expand',
  collapsed: Collapsed,
  onExpand: (link: ExpansionLink | null) => void,
): HTMLElement[] {
  if (collapsed.count === 0) return [];
  const step = (count: number): string => text(lang, 'expandMore', { count: Math.min(EXPANSION_CAP, count) });
  const expand = button(owner, step(collapsed.count), 'primary');
  expand.dataset['role'] = role;
  let link: CollapsedLink | null = null;
  expand.addEventListener('click', () => onExpand(link === null ? null : { type: link.type, direction: link.direction }));
  if (collapsed.links.length <= 1) return [expand];
  const choice = el(owner, 'select', { className: 'popup-expand-type' });
  choice.dataset['role'] = `${role}-type`;
  choice.setAttribute('aria-label', text(lang, 'expandBy'));
  const any = el(owner, 'option', { text: text(lang, 'expandAny', { count: collapsed.count }) });
  any.value = '';
  choice.append(any);
  collapsed.links.forEach((entry, place) => {
    const option = el(owner, 'option', { text: text(lang, entry.direction === 'out' ? 'expandOut' : 'expandIn', { type: entry.type, count: entry.count }) });
    option.value = String(place);
    option.dataset['type'] = entry.type;
    option.dataset['direction'] = entry.direction;
    choice.append(option);
  });
  choice.addEventListener('change', () => {
    link = choice.value === '' ? null : collapsed.links[Number(choice.value)] ?? null;
    expand.textContent = step(link?.count ?? collapsed.count);
  });
  return [expand, choice];
}

function renderInspector(
  section: HTMLElement,
  doc: SpdxDocument,
  index: number | null,
  collapsed: Collapsed,
  changes: readonly PatchLine[],
  licenseTexts: LicenseTexts | null,
  lang: Lang,
  mode: Screen['mode']['kind'],
  handlers: InspectorHandlers,
): void {
  clear(section);
  const obj = index === null ? undefined : graphOf(doc)[index];
  const shownOnly = obj !== undefined && isShownOnly(obj);
  const editable = mode === 'edit' && !shownOnly;
  const offersEdit = mode !== 'viewOnly' && !shownOnly;
  section.dataset['editable'] = editable ? 'true' : 'false';
  const owner = section.ownerDocument;
  const heading = el(owner, 'h2', { text: text(lang, 'details') });
  section.append(heading);
  if (index === null || !obj) {
    section.append(el(owner, 'p', { text: text(lang, 'noneSelected') }));
    return;
  }
  const typeName = primaryType(obj);
  const badge = el(owner, 'p', { className: 'inspector-type' });
  badge.dataset['role'] = 'inspector-type';
  badge.append(shapeIcon(owner, nodeShape(typeName), familyColor(owner, typeFamily(typeName))), el(owner, 'span', { text: typeName }));
  section.append(badge);
  const bindCopy = (click: HTMLButtonElement, value: () => string, done: string): void => {
    click.addEventListener('click', () => void handlers.copy(value(), done));
  };
  const wholeCopy = iconButton(owner, 'copy', text(lang, 'copyElement'), text(lang, 'copyElementHint'));
  wholeCopy.dataset['role'] = 'copy-element';
  bindCopy(wholeCopy, () => copyFragment(doc, [index], false).text, text(lang, 'copiedElement', { name: nodeLabel(obj) }));
  const copyRow = el(owner, 'div', { className: 'inspector-actions' });
  copyRow.append(wholeCopy);
  section.append(copyRow);
  const relations = popupCard(doc, index)?.relations ?? [];
  if (relations.length > 0) {
    const list = el(owner, 'ul', { className: 'inspector-relations' });
    list.dataset['role'] = 'inspector-relations';
    for (const relation of relations) list.append(el(owner, 'li', { text: relation.text }));
    section.append(list);
  }
  if (changes.length > 0) {
    const list = el(owner, 'ul');
    for (const line of changes) list.append(patchLine(owner, line, 'li'));
    const part = el(owner, 'div', { className: 'inspector-changes' });
    part.dataset['role'] = 'inspector-changes';
    part.append(el(owner, 'h3', { text: text(lang, 'changeList') }), list);
    section.append(part);
  }
  const licenses = licenseNotes(doc, index);
  if (licenses.length > 0) section.append(licenseList(owner, licenses, lang, handlers.select));
  const onGraph = handlers.graph;
  if (onGraph) {
    const drill = button(owner, text(lang, 'drillDown'), 'action');
    drill.dataset['role'] = 'drill-down';
    drill.addEventListener('click', () => onGraph.drill());
    const actions = el(owner, 'div', { className: 'inspector-actions' });
    actions.append(...expandControls(owner, lang, 'inspector-expand', collapsed, (link) => onGraph.expand(index, link)), drill);
    section.append(actions);
  }
  if (shownOnly && mode === 'edit') {
    const note = el(owner, 'p', { text: text(lang, 'shown-only') });
    note.dataset['role'] = 'shown-only';
    section.append(note);
  }
  const warning = shownOnly ? '' : referenceWarning(doc, index, lang);
  if (warning !== '') {
    const note = el(owner, 'p', { text: warning, className: 'warn' });
    note.dataset['role'] = 'reference-warning';
    section.append(note);
  }
  for (const key of Object.keys(obj)) {
    const value = obj[key];
    if (value === undefined) continue;
    const row = el(owner, 'div', { className: 'property' });
    const label = el(owner, 'label', { text: key });
    const former = spdx2Field(typeName, key);
    if (former !== undefined) {
      const note = el(owner, 'small', { text: text(lang, 'spdx2Field', { field: former }), className: 'property-spdx2' });
      note.dataset['role'] = 'spdx2-field';
      note.title = text(lang, 'spdx2FieldHint', { field: former });
      label.append(note);
    }
    row.append(label);
    const href = key === 'software_downloadLocation' && typeof value === 'string' ? webAddress(value) : null;
    const taken = key === 'spdxId' || key === '@id'
      ? (id: string): boolean => (documentIndex(doc).byId.get(id) ?? []).some((position) => position !== index)
      : undefined;
    const fieldId = `field-${section.querySelectorAll('.property').length}`;
    const editor = editorFor(owner, key, value, lang, (next) => handlers.set(key, next), taken, propertyCandidates(doc, typeName, key), propertyVocabulary(typeName, key).length > 0);
    const field = editor.matches('input') ? editor : editor.querySelector('input, textarea');
    if (field) field.id = fieldId;
    label.setAttribute('for', fieldId);
    if (!editable) lockEditor(editor, offersEdit ? handlers.attempt : () => {});
    if (href !== null) {
      const link = webLink(owner, href, typeof value === 'string' ? value : href);
      link.dataset['key'] = key;
      if (editable) editor.append(link);
      row.append(editable ? editor : link);
    } else row.append(editor);
    const copy = iconButton(owner, 'copy', text(lang, 'copyProperty', { key }));
    copy.dataset['role'] = 'copy-property';
    copy.dataset['property'] = key;
    bindCopy(copy, () => (typeof value === 'string' ? value : JSON.stringify(value, null, 2)), text(lang, 'copiedProperty', { key }));
    row.append(copy);
    if (offersEdit && !PROTECTED.has(key)) {
      const remove = iconButton(owner, 'trash', `${text(lang, 'removeProperty')}: ${key}`);
      remove.dataset['key'] = key;
      remove.addEventListener('click', () => handlers.removeKey(key));
      row.append(remove);
    }
    section.append(row);
  }
  const listed = listedText(licenseTexts, obj);
  if (listed) section.append(listedTextPart(owner, listed, lang));
  const absent = profileFields(typeName).filter((field) => !Object.hasOwn(obj, field.key));
  if (editable && absent.length > 0) section.append(classFieldList(owner, lang, absent, (field) => handlers.set(field.key, emptyValue(field))));
  if (!offersEdit) return;
  section.append(addPropertyForm(owner, lang, (key) => Object.hasOwn(obj, key), (key, value) => handlers.set(key, value)));
  const removeObject = button(owner, text(lang, 'removeObject'), 'action');
  removeObject.dataset['role'] = 'delete-object';
  removeObject.addEventListener('click', () => handlers.removeObject());
  section.append(removeObject);
}

function listedTextPart(owner: Document, { license, version, text: content }: ListedText, lang: Lang): HTMLElement {
  const title = text(lang, 'listedText', { license });
  const part = el(owner, 'div', { className: 'listed-text' });
  part.dataset['role'] = 'listed-text';
  const source = el(owner, 'p', { text: text(lang, 'listedTextSource', { version }) });
  source.dataset['role'] = 'listed-text-source';
  const body = el(owner, 'pre', { text: content });
  body.tabIndex = 0;
  body.setAttribute('role', 'region');
  body.setAttribute('aria-label', title);
  part.append(el(owner, 'h3', { text: title }), source, body);
  return part;
}

function licenseList(owner: Document, notes: readonly LicenseNote[], lang: Lang, onSelect: (index: number) => void): HTMLElement {
  const list = el(owner, 'ul', { className: 'inspector-licenses' });
  list.dataset['role'] = 'inspector-licenses';
  for (const note of notes) {
    const item = el(owner, 'li');
    item.dataset['type'] = note.type;
    const open = button(owner, `${note.type}: ${note.licenses.map((chip) => chip.label).join(', ')}`, 'chip');
    open.dataset['role'] = 'license-relationship';
    open.dataset['index'] = String(note.relationship);
    open.title = text(lang, 'openLicenseRelationship');
    open.addEventListener('click', () => onSelect(note.relationship));
    item.append(open);
    if (note.comment !== '') {
      const comment = el(owner, 'p', { text: note.comment, className: 'inspector-license-comment' });
      comment.dataset['role'] = 'license-comment';
      item.append(comment);
    }
    list.append(item);
  }
  return list;
}

function lockEditor(editor: HTMLElement, onAttempt: () => void): void {
  const fields = editor.matches('input, textarea') ? [editor] : [...editor.querySelectorAll<HTMLElement>('input, textarea')];
  for (const field of fields) {
    field.setAttribute('readonly', '');
    field.setAttribute('aria-readonly', 'true');
    field.addEventListener('beforeinput', (event) => {
      event.preventDefault();
      onAttempt();
    });
    field.addEventListener('keydown', (event: Event) => {
      if (!('key' in event) || typeof event.key !== 'string') return;
      const command = ('ctrlKey' in event && event.ctrlKey === true) || ('metaKey' in event && event.metaKey === true);
      if ((event.key.length === 1 && !command) || event.key === 'Backspace' || event.key === 'Delete') onAttempt();
    });
    if (field.getAttribute('type') === 'checkbox') {
      field.addEventListener('click', (event) => {
        event.preventDefault();
        onAttempt();
      });
    }
  }
}

function isTextTarget(target: EventTarget | null): boolean {
  if (!target || !('tagName' in target) || typeof target.tagName !== 'string') return false;
  if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
  return 'isContentEditable' in target && target.isContentEditable === true;
}

function editorFor(
  owner: Document,
  key: string,
  value: Json,
  lang: Lang,
  onChange: (value: Json) => void,
  taken?: (id: string) => boolean,
  candidates: readonly Candidate[] = [],
  vocabulary = false,
): HTMLElement {
  if (typeof value === 'string' && vocabulary && candidates.length > 0 && !value.includes('\n')) {
    const wrap = el(owner, 'div', { className: 'combobox' });
    const input = el(owner, 'input');
    input.type = 'text';
    input.value = value;
    input.dataset['key'] = key;
    let stored = value;
    const commit = (): void => {
      if (input.hasAttribute('readonly') || input.value === stored) return;
      stored = input.value;
      onChange(stored);
    };
    wrap.append(input);
    attachCombobox(input, { lang, candidates }, {
      enter: commit,
      cancel() {
        input.value = stored;
      },
    });
    input.addEventListener('blur', commit);
    return wrap;
  }
  if (typeof value === 'string') {
    const wrap = el(owner, 'div');
    const area = el(owner, 'textarea', { className: 'text-value' });
    area.rows = textRows(value);
    area.value = value;
    area.dataset['key'] = key;
    const error = el(owner, 'p', { className: 'warn' });
    let stored = value;
    const commit = (): void => {
      if (area.value === stored) return;
      if (PROTECTED.has(key) && area.value.trim() === '') {
        error.textContent = text(lang, 'identifierEmpty');
        area.value = value;
        return;
      }
      if (taken?.(area.value)) {
        error.textContent = text(lang, 'identifierTaken');
        area.value = value;
        return;
      }
      error.textContent = '';
      stored = area.value;
      onChange(stored);
    };
    area.addEventListener('change', commit);
    wrap.append(area, error);
    if (candidates.length > 0) attachCombobox(area, { lang, candidates, multiline: true }, { enter: commit, cancel() {} });
    return wrap;
  }
  if (typeof value === 'number') {
    const input = el(owner, 'input');
    input.type = 'number';
    input.step = 'any';
    input.value = String(value);
    input.dataset['key'] = key;
    input.addEventListener('change', () => {
      if (input.value.trim() === '') return;
      const next = Number(input.value);
      if (Number.isFinite(next)) onChange(next);
    });
    return input;
  }
  if (typeof value === 'boolean') {
    const input = el(owner, 'input');
    input.type = 'checkbox';
    input.checked = value;
    input.dataset['key'] = key;
    input.addEventListener('change', () => onChange(input.checked));
    return input;
  }
  const wrap = el(owner, 'div');
  const area = el(owner, 'textarea');
  area.value = JSON.stringify(value, null, 2);
  area.dataset['key'] = key;
  const error = el(owner, 'p', { className: 'warn' });
  area.addEventListener('change', () => {
    try {
      onChange(parseJsonValue(area.value));
      error.textContent = '';
    } catch {
      error.textContent = text(lang, 'jsonNotUpdated');
    }
  });
  wrap.append(area, error);
  return wrap;
}

function textRows(value: string): number {
  let rows = 0;
  for (const part of value.split('\n')) rows += Math.max(1, Math.ceil(part.length / TEXT_COLUMNS));
  return Math.min(TEXT_ROWS_LIMIT, rows);
}

function classFieldList(
  owner: Document,
  lang: Lang,
  fields: readonly ClassField[],
  onAdd: (field: ClassField) => void,
): HTMLElement {
  const box = el(owner, 'div', { className: 'class-fields' });
  box.dataset['role'] = 'class-fields';
  box.append(el(owner, 'p', { text: text(lang, 'classFields') }));
  for (const field of fields) {
    const add = button(owner, `+ ${field.key}`);
    add.dataset['role'] = 'class-field';
    add.dataset['key'] = field.key;
    add.title = fieldHint(field);
    add.addEventListener('click', () => onAdd(field));
    box.append(add);
  }
  return box;
}

function fieldHint(field: ClassField): string {
  const kind = field.of ?? (field.values ? field.values.join(' | ') : field.kind);
  return `${field.owner}: ${kind}${field.many ? '[]' : ''}${field.required ? ' *' : ''}`;
}

function addPropertyForm(
  owner: Document,
  lang: Lang,
  exists: (key: string) => boolean,
  onAdd: (key: string, value: Json) => void,
): HTMLElement {
  const form = el(owner, 'form', { className: 'add-property' });
  const name = el(owner, 'input');
  name.placeholder = text(lang, 'propertyName');
  name.setAttribute('aria-label', text(lang, 'propertyName'));
  const value = el(owner, 'textarea', { className: 'text-value' });
  value.rows = 1;
  value.placeholder = text(lang, 'propertyValue');
  value.setAttribute('aria-label', text(lang, 'propertyValue'));
  const jsonLabel = el(owner, 'label');
  const asJson = el(owner, 'input');
  asJson.type = 'checkbox';
  jsonLabel.append(asJson, owner.createTextNode(` ${text(lang, 'saveAsJson')}`));
  const add = el(owner, 'button', { text: text(lang, 'addProperty'), className: 'action' });
  add.type = 'submit';
  const error = el(owner, 'p', { className: 'warn' });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const key = name.value.trim();
    if (key === '') return;
    if (exists(key)) {
      error.textContent = text(lang, 'propertyExists');
      return;
    }
    if (asJson.checked) {
      try {
        onAdd(key, parseJsonValue(value.value));
      } catch {
        error.textContent = text(lang, 'jsonNotAdded');
      }
      return;
    }
    onAdd(key, value.value);
  });
  form.append(name, value, jsonLabel, add, error);
  return form;
}

type IssuePlace = Pick<ValidationIssue, 'graphIndex' | 'field'>;

function renderValidation(
  section: HTMLElement,
  validation: Validation,
  lang: Lang,
  onJump: (place: IssuePlace) => void,
): void {
  const owner = section.ownerDocument;
  // The status line stays in the page from state to state, so that a screen reader announces each change of it.
  const status = section.querySelector<HTMLElement>('[data-role="validation-status"]') ?? el(owner, 'p');
  status.dataset['role'] = 'validation-status';
  status.setAttribute('role', 'status');
  for (const child of [...section.children]) if (child !== status) child.remove();
  if (!status.isConnected) section.append(status);
  const heading = el(owner, 'h2', { text: text(lang, 'validation') });
  heading.tabIndex = -1;
  status.before(heading);
  section.dataset['state'] = validation.kind;
  section.setAttribute('aria-busy', String(validation.kind === 'pending'));
  status.className = validation.kind === 'done' ? 'sr-only' : '';
  const said = validation.kind === 'done'
    ? text(lang, 'validationDone', { schema: validation.issues.length, model: validation.modelIssues.length })
    : text(lang, validation.kind === 'pending' ? 'validating' : 'validationFailed');
  if (status.textContent !== said) status.textContent = said;
  if (validation.kind !== 'done') return;
  const issueList = (role: string, title: string, ok: string, items: readonly { label: string; role: string; place: IssuePlace }[]): void => {
    const box = el(owner, 'div');
    box.dataset['role'] = role;
    box.append(el(owner, 'h3', { text: title }));
    if (items.length === 0) {
      box.append(el(owner, 'p', { text: ok }));
    } else {
      const list = el(owner, 'ul');
      for (const entry of items) {
        const item = el(owner, 'li');
        const control = button(owner, entry.label);
        control.dataset['role'] = entry.role;
        control.addEventListener('click', () => onJump(entry.place));
        item.append(control);
        list.append(item);
      }
      box.append(list);
    }
    section.append(box);
  };
  issueList('schema-issues', text(lang, 'schemaIssues'), text(lang, 'schemaOk'), validation.issues.map((issue) => ({
    label: `${issue.instancePath} ${issue.message}`,
    role: 'issue',
    place: issue,
  })));
  issueList('model-issues', text(lang, 'modelIssues'), text(lang, 'modelOk'), validation.modelIssues.map((issue) => ({
    label: modelIssueText(lang, issue),
    role: 'model-issue',
    place: issue,
  })));
}

function modelIssueText(lang: Lang, issue: ModelIssue): string {
  const vars = { cls: issue.cls, id: issue.id ?? `@graph/${issue.graphIndex}`, key: issue.key, count: issue.count, min: issue.minCount, max: issue.maxCount ?? '' };
  if (issue.count === 0) return text(lang, 'modelMissing', vars);
  return text(lang, issue.count < issue.minCount ? 'modelTooFew' : 'modelTooMany', vars);
}

function fillTypeFilter(select: HTMLSelectElement, doc: SpdxDocument, current: string, lang: Lang): string {
  const types = new Set<string>();
  for (const obj of graphOf(doc)) {
    const type = obj['type'];
    if (typeof type === 'string') types.add(type);
    if (Array.isArray(type)) {
      for (const item of type) {
        if (typeof item === 'string') types.add(item);
      }
    }
  }
  clear(select);
  const owner = select.ownerDocument;
  const all = el(owner, 'option', { text: text(lang, 'allTypes') });
  all.value = '';
  select.append(all);
  const chosen = types.has(current) || current === '' ? current : '';
  for (const type of [...types].sort((a, b) => a.localeCompare(b))) {
    const option = el(owner, 'option', { text: type });
    option.value = type;
    option.selected = type === chosen;
    select.append(option);
  }
  all.selected = chosen === '';
  return chosen;
}

type DialogFailure = EditError['failure'] | 'cannot-create' | 'cannot-add';

function buildElementDialog(
  owner: Document,
  current: () => SpdxDocument,
  lang: () => Lang,
  allow: () => boolean,
  onCreate: (type: string, name: string | undefined) => void,
): { dialog: HTMLDialogElement; apply(): void; open(typeName?: string): void } {
  const dialog = el(owner, 'dialog');
  const heading = el(owner, 'h2');
  const type = el(owner, 'input');
  type.setAttribute('list', 'element-types');
  const list = el(owner, 'datalist');
  list.id = 'element-types';
  const name = el(owner, 'input');
  const error = el(owner, 'p', { className: 'warn' });
  const menu = el(owner, 'menu');
  const cancel = button(owner, '', 'action');
  const create = button(owner, '', 'primary');
  create.dataset['role'] = 'create-element';
  let failure: DialogFailure | null = null;
  const showError = (next: DialogFailure | null): void => {
    failure = next;
    error.textContent = next === null ? '' : failureText(lang(), next);
  };
  cancel.addEventListener('click', () => dialog.close());
  create.addEventListener('click', () => {
    if (!allow()) return;
    try {
      onCreate(type.value, name.value);
      showError(null);
      type.value = '';
      name.value = '';
      dialog.close();
    } catch (caught) {
      showError(caught instanceof EditError ? caught.failure : 'cannot-create');
    }
  });
  dialog.addEventListener('close', () => {
    showError(null);
  });
  menu.append(cancel, create);
  dialog.append(heading, type, name, list, error, menu);
  return {
    dialog,
    open(typeName?: string) {
      if (typeName !== undefined) type.value = typeName;
      showError(null);
      fillSuggestions(list, current());
      dialog.showModal();
    },
    apply() {
      heading.textContent = text(lang(), 'elementDialog');
      type.placeholder = text(lang(), 'columnType');
      type.setAttribute('aria-label', text(lang(), 'columnType'));
      name.placeholder = text(lang(), 'columnName');
      name.setAttribute('aria-label', text(lang(), 'columnName'));
      cancel.textContent = text(lang(), 'close');
      create.textContent = text(lang(), 'create');
      if (failure) error.textContent = failureText(lang(), failure);
    },
  };
}

function buildBulkDialog(
  owner: Document,
  current: () => SpdxDocument,
  picked: () => readonly number[],
  lang: () => Lang,
  allow: () => boolean,
  onApply: (result: AssignmentResult) => void,
): { dialog: HTMLDialogElement; refresh(): void; apply(): void } {
  const dialog = el(owner, 'dialog');
  dialog.dataset['role'] = 'bulk-dialog';
  const heading = el(owner, 'h2');
  const typeLabel = el(owner, 'label');
  const relationshipType = el(owner, 'select');
  relationshipType.dataset['role'] = 'bulk-type';
  for (const value of relationshipTypeValues()) {
    const option = el(owner, 'option', { text: value });
    option.value = value;
    option.selected = value === DEFAULT_RELATIONSHIP_TYPE;
    relationshipType.append(option);
  }
  const targetLabel = el(owner, 'label');
  const search = el(owner, 'input');
  search.type = 'search';
  search.dataset['role'] = 'bulk-target-search';
  const target = el(owner, 'select');
  target.size = 6;
  target.dataset['role'] = 'bulk-target';
  const directionLabel = el(owner, 'label');
  const direction = el(owner, 'select');
  direction.dataset['role'] = 'bulk-direction';
  const outward = el(owner, 'option');
  outward.value = 'out';
  outward.dataset['label'] = 'bulkDirectionOut';
  const inward = el(owner, 'option');
  inward.value = 'in';
  inward.dataset['label'] = 'bulkDirectionIn';
  direction.append(outward, inward);
  const error = el(owner, 'p', { className: 'warn' });
  error.dataset['role'] = 'bulk-error';
  let failed = false;
  const showError = (next: boolean): void => {
    failed = next;
    error.textContent = next ? text(lang(), 'cannotAdd') : '';
  };
  const menu = el(owner, 'menu');
  const cancel = button(owner, '', 'action');
  const applyButton = button(owner, '', 'primary');
  applyButton.dataset['role'] = 'bulk-apply';
  let candidates: { index: number; id: string; label: string; type: string }[] = [];

  const fillTargets = (): void => {
    const previous = target.value;
    const needle = search.value.trim().toLowerCase();
    clear(target);
    const matches = candidates.filter((item) => {
      if (needle === '') return true;
      const haystack = `${item.label}\n${item.id}\n${item.type}`.toLowerCase();
      return haystack.includes(needle);
    });
    for (const item of matches) {
      const option = el(owner, 'option', { text: item.label });
      option.value = String(item.index);
      option.title = item.id;
      if (option.value === previous) option.selected = true;
      target.append(option);
    }
    if (!selectedOption(target)) {
      const first = target.options[0];
      if (first) first.selected = true;
    }
  };

  search.addEventListener('input', () => fillTargets());
  cancel.addEventListener('click', () => dialog.close());
  applyButton.addEventListener('click', () => {
    if (!allow()) return;
    const chosen = selectedOption(target);
    if (!chosen) return;
    const targetIndex = Number(chosen.value);
    if (!Number.isInteger(targetIndex)) return;
    const way = direction.value === 'in' ? 'in' : 'out';
    let result: AssignmentResult;
    try {
      result = assignRelationships(current(), {
        selected: picked(),
        target: targetIndex,
        relationshipType: relationshipType.value,
        direction: way,
      });
    } catch {
      showError(true);
      return;
    }
    showError(false);
    dialog.close();
    onApply(result);
  });
  dialog.addEventListener('close', () => showError(false));
  menu.append(cancel, applyButton);
  dialog.append(heading, typeLabel, relationshipType, targetLabel, search, target, directionLabel, direction, error, menu);

  return {
    dialog,
    refresh() {
      const excluded = new Set(picked());
      candidates = [];
      graphOf(current()).forEach((obj, index) => {
        if (excluded.has(index) || !isRelatable(obj)) return;
        const id = obj['spdxId'];
        if (typeof id !== 'string') return;
        candidates.push({ index, id, label: candidateLabel(obj, id), type: primaryType(obj) });
      });
      fillTargets();
    },
    apply() {
      heading.textContent = text(lang(), 'bulkDialog');
      typeLabel.textContent = text(lang(), 'bulkType');
      targetLabel.textContent = text(lang(), 'bulkTarget');
      search.placeholder = text(lang(), 'bulkTargetSearch');
      search.setAttribute('aria-label', text(lang(), 'bulkTargetSearch'));
      directionLabel.textContent = text(lang(), 'bulkDirection');
      outward.textContent = text(lang(), 'bulkDirectionOut');
      inward.textContent = text(lang(), 'bulkDirectionIn');
      cancel.textContent = text(lang(), 'close');
      applyButton.textContent = text(lang(), 'bulkApply');
      if (failed) error.textContent = text(lang(), 'cannotAdd');
    },
  };
}

function buildRelationshipDialog(
  owner: Document,
  current: () => SpdxDocument,
  lang: () => Lang,
  allow: () => boolean,
  onCreate: (from: string, to: string[], relationshipType: string) => void,
): { dialog: HTMLDialogElement; refresh(): void; apply(): void } {
  const dialog = el(owner, 'dialog');
  dialog.dataset['role'] = 'relationship-dialog';
  const heading = el(owner, 'h2');
  const search = el(owner, 'input');
  search.type = 'search';
  search.dataset['role'] = 'relationship-search';
  const fromLabel = el(owner, 'label');
  const from = el(owner, 'select');
  from.size = 6;
  from.dataset['role'] = 'relationship-from';
  const toLabel = el(owner, 'label');
  const to = el(owner, 'select');
  to.multiple = true;
  to.size = 6;
  to.dataset['role'] = 'relationship-to';
  const relationshipLabel = el(owner, 'label');
  const relationshipType = el(owner, 'select');
  relationshipType.dataset['role'] = 'relationship-type';
  for (const value of relationshipTypeValues()) {
    const option = el(owner, 'option', { text: value });
    option.value = value;
    option.selected = value === DEFAULT_RELATIONSHIP_TYPE;
    relationshipType.append(option);
  }
  const error = el(owner, 'p', { className: 'warn' });
  const menu = el(owner, 'menu');
  const cancel = button(owner, '', 'action');
  const create = button(owner, '', 'primary');
  create.dataset['role'] = 'create-relationship';
  let failure: DialogFailure | null = null;
  let candidates: IdCandidate[] = [];
  const showError = (next: DialogFailure | null): void => {
    failure = next;
    error.textContent = next === null ? '' : failureText(lang(), next);
  };
  const fill = (): void => {
    fillIdSelect(from, candidates, search.value, lang());
    fillIdSelect(to, candidates, search.value, lang());
  };
  search.addEventListener('input', () => fill());
  cancel.addEventListener('click', () => dialog.close());
  create.addEventListener('click', () => {
    if (!allow()) return;
    const targets = selectedValues(to);
    try {
      onCreate(selectedValues(from)[0] ?? '', targets, relationshipType.value);
      showError(null);
      dialog.close();
    } catch (caught) {
      showError(caught instanceof EditError ? caught.failure : 'cannot-add');
    }
  });
  dialog.addEventListener('close', () => showError(null));
  menu.append(cancel, create);
  dialog.append(heading, search, fromLabel, from, toLabel, to, relationshipLabel, relationshipType, error, menu);

  return {
    dialog,
    refresh() {
      candidates = idCandidates(current());
      fill();
    },
    apply() {
      heading.textContent = text(lang(), 'relationshipDialog');
      search.placeholder = text(lang(), 'bulkTargetSearch');
      search.setAttribute('aria-label', text(lang(), 'bulkTargetSearch'));
      fromLabel.textContent = text(lang(), 'relationshipFrom');
      from.setAttribute('aria-label', text(lang(), 'relationshipFrom'));
      toLabel.textContent = text(lang(), 'relationshipTo');
      to.setAttribute('aria-label', text(lang(), 'relationshipTo'));
      relationshipLabel.textContent = text(lang(), 'bulkType');
      relationshipType.setAttribute('aria-label', text(lang(), 'bulkType'));
      cancel.textContent = text(lang(), 'close');
      create.textContent = text(lang(), 'add');
      if (failure) error.textContent = failureText(lang(), failure);
    },
  };
}

function failureText(lang: Lang, failure: DialogFailure): string {
  if (failure === 'cannot-create') return text(lang, 'cannotCreate');
  if (failure === 'cannot-add') return text(lang, 'cannotAdd');
  return text(lang, failure);
}

interface IdCandidate {
  id: string;
  label: string;
  haystack: string;
}

function candidateLabel(obj: JsonObject, id: string): string {
  const name = nodeLabel(obj);
  return name === id ? id : `${name} (${id})`;
}

function idCandidates(doc: SpdxDocument): IdCandidate[] {
  const seen = new Set<string>();
  const found: IdCandidate[] = [];
  for (const obj of graphOf(doc)) {
    if (!isRelatable(obj)) continue;
    const id = obj['spdxId'];
    if (typeof id !== 'string' || seen.has(id)) continue;
    seen.add(id);
    const label = candidateLabel(obj, id);
    found.push({ id, label, haystack: `${label}\n${primaryType(obj)}`.toLowerCase() });
  }
  return found;
}

function selectedValues(select: HTMLSelectElement): string[] {
  return [...select.options].filter((option) => option.selected).map((option) => option.value);
}

const ID_OPTION_LIMIT = 300;

function fillIdSelect(select: HTMLSelectElement, candidates: readonly IdCandidate[], query: string, lang: Lang): void {
  const previous = new Set(selectedValues(select));
  const needle = query.trim().toLowerCase();
  clear(select);
  const owner = select.ownerDocument;
  let listed = 0;
  let hidden = 0;
  for (const item of candidates) {
    const chosen = previous.has(item.id);
    if (!chosen) {
      if (needle !== '' && !item.haystack.includes(needle)) continue;
      if (listed >= ID_OPTION_LIMIT) {
        hidden += 1;
        continue;
      }
      listed += 1;
    }
    const option = el(owner, 'option', { text: item.label });
    option.value = item.id;
    option.title = item.id;
    select.append(option);
    if (chosen) option.selected = true;
  }
  if (hidden === 0) return;
  const more = el(owner, 'option', { text: text(lang, 'idMore', { count: hidden }) });
  more.value = '';
  more.disabled = true;
  more.dataset['role'] = 'id-more';
  select.append(more);
}

function fillSuggestions(list: HTMLDataListElement, doc: SpdxDocument): void {
  clear(list);
  const types = new Set<string>(PALETTE_CLASSES);
  for (const obj of graphOf(doc)) {
    const type = obj['type'];
    if (typeof type === 'string' && !isShownOnlyClass(type)) types.add(type);
  }
  for (const type of [...types].sort((a, b) => a.localeCompare(b))) {
    const option = el(list.ownerDocument, 'option');
    option.value = type;
    list.append(option);
  }
}

function download(owner: Document, filename: string, content: string, type: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = el(owner, 'a');
  anchor.href = url;
  anchor.download = filename;
  owner.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY);
}

function selectedOption(select: HTMLSelectElement): HTMLOptionElement | undefined {
  return [...select.options].find((option) => option.selected);
}

function button(owner: Document, label: string, className = ''): HTMLButtonElement {
  const node = el(owner, 'button', { text: label, className });
  node.type = 'button';
  return node;
}

function iconButton(owner: Document, name: IconName, label: string, hint = label): HTMLButtonElement {
  const node = button(owner, '', 'tool');
  node.append(icon(owner, name));
  node.setAttribute('aria-label', label);
  node.title = hint;
  return node;
}

function clear(node: Node): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function el<K extends keyof HTMLElementTagNameMap>(
  owner: Document,
  tag: K,
  props?: { text?: string; className?: string },
): HTMLElementTagNameMap[K] {
  const node = owner.createElement(tag);
  if (props?.className) node.className = props.className;
  if (props?.text !== undefined) node.textContent = props.text;
  return node;
}
