import { createApp } from 'vue';
import { assignRelationships, createElement, createRelationship, deleteImpact, deleteReferrers, EditError, removeElementCascade, removeProperty, setProperty, type AssignmentResult, type DeleteImpact } from '../model/edit.ts';
import { elementId, graphOf, isRelatable, isRelationship, refIds, serializeDocument, type SpdxDocument } from '../model/document.ts';
import { ancestorsOf, depthOf, expandMore, EXPANSION_CAP, limitDepth, NO_EXPANSION, sameDepthScene, snapDepth, startLimit, stepLimit, wholeIfNear, withDepth, withoutGhosts, type CollapsedLink, type DepthInfo, type Expansion, type ExpansionLink } from '../model/depth.ts';
import { isKindOf } from '../model/classify.ts';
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
import { activeColumns, columnFacets, displayName, documentPanel, licenseNotes, isPackageScope, filterRows, scopeIndex, searchRows, shownRows, tabCounts, tableFacts, tabRows, withFilter, type ColumnFilters, type LicenseNote, type CellSource, type ColumnId, type PanelSection, type Row, type TabId, type TableSort } from '../model/tables.ts';
import { relationshipTypeValues, validateDocument, type ValidationIssue } from '../model/validate.ts';
import { checkModelConformance, type ModelIssue } from '../model/conformance.ts';
import { renderPage, type Lang } from '../html/page.ts';
import { familyColor, nodeColor } from './theme.ts';
import { isCopyKey, text, type CopyKey } from './i18n.ts';
import { attachCombobox } from './combobox.ts';
import { createDepthControl, type DepthControl } from './depth-control.ts';
import { icon } from './icons.ts';
import { layoutEngine } from './layout.ts';
import type { ConnectHooks, GraphAttach, GraphBinding, GraphSelectOrigin, GraphView } from './graph-binding.ts';
import App from './App.vue';
import { emptyValue, PALETTE_CLASSES, profileFields, type ClassField } from '../model/catalog.ts';
import { SHAPE_OUTLINE } from './shapes.ts';
import type { InteractionMode, PageName, ShellBus, ShellHandle } from './shell.ts';
import { buildCascadeDialog, buildRootDialog, type CascadeDialog, type RootCandidate, type RootDialog } from './delete-dialog.ts';
import { browserHost, buildSavedDialog, type SavedDialog, type SaveHost } from './save-as.ts';
import { canMountTabulator } from './table.ts';
import { TOOL_VERSION } from './version.ts';
import { createTablePage, scopeChip, type ScopeName, type TablePage, type TablePageModel } from './table-page.ts';

const PROTECTED = new Set(['type', 'spdxId', '@id']);
const DEFAULT_RELATIONSHIP_TYPE = 'dependsOn';
const SEARCH_DELAY = 200;
// A wheel on the depth control settles this long after its last notch.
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
  query: string;
  type: string;
  tab: TabId;
  sorts: Partial<Record<TabId, TableSort>>;
  // Each tab keeps its own column filters.
  filters: Partial<Record<TabId, ColumnFilters>>;
  // Each tab keeps the text of its own search inside the table.
  tableSearch: Partial<Record<TabId, string>>;
  // The identifier of the element that is the scope, or null. A package
  // narrows both pages, and a file or a license narrows the graph.
  scope: string | null;
  layout: LayoutValue;
  lang: Lang;
  popup: boolean;
  trail: number[];
  savedSelection: number | null;
  side: boolean;
  // The toolbar of the header is folded to its bar, so that the table or the
  // graph takes the screen. It stays folded until its control opens it.
  headerFolded: boolean;
  // The details panel is folded to its bar. A selection does not open it.
  collapsed: boolean;
  depthLimit: number | null;
  // The depth limit is still to be chosen for the document or the scope.
  // The graph page chooses it when it is next drawn, so that the table page
  // does not lay the graph out.
  depthAuto: boolean;
  expansion: Expansion;
  boxSelect: boolean;
  canvas: CanvasKind;
  picked: number[];
  externalId: string | null;
  report: Report | null;
  mode: InteractionMode;
  page: PageName;
  notice: boolean;
  // The last save wrote an edited document with a new identity. The notice
  // of it stays until it is closed or the document is edited again.
  stamped: { id: string; verified: boolean } | null;
  unsaved: boolean;
  graphFailed: boolean;
}

// What the graph page shows of the document, without the document itself.
type GraphShown = Pick<PageState, 'scope' | 'depthLimit' | 'depthAuto' | 'expansion' | 'trail' | 'savedSelection' | 'selected' | 'picked' | 'externalId' | 'popup'>;

type Snapshot = Pick<PageState, 'doc' | 'query' | 'type' | 'scope' | 'layout' | 'canvas' | 'depthLimit' | 'depthAuto' | 'expansion' | 'trail' | 'savedSelection' | 'selected' | 'picked' | 'externalId' | 'popup'>;

export interface PageParts {
  title: string;
  css: string;
  js: string;
  // The icon of the page as a data URI, where the page has one.
  icon?: string;
}

export interface MountOptions {
  root: HTMLElement;
  document: SpdxDocument;
  parts: PageParts;
  lang?: Lang;
  mode?: InteractionMode;
  // The page the document opens on. The table is the default.
  page?: PageName;
  confirm?: (message: string) => boolean;
  // What Save as needs of the browser: the save picker, the location of
  // the page, and a new tab. The window gives what is left out.
  host?: Partial<SaveHost>;
  // The time of a save, which an edited document records. A test fixes it.
  now?: () => Date;
  searchDelay?: number;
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
  const state: PageState = {
    doc: options.document,
    selected: null,
    query: '',
    type: '',
    tab: 'packages',
    sorts: {},
    filters: {},
    tableSearch: {},
    scope: null,
    layout: 'dagre',
    lang: options.lang ?? 'en',
    popup: false,
    trail: [],
    savedSelection: null,
    side: false,
    collapsed: false,
    headerFolded: false,
    depthLimit: null,
    depthAuto: true,
    expansion: NO_EXPANSION,
    boxSelect: false,
    canvas: 'human',
    picked: [],
    externalId: null,
    report: null,
    mode: options.mode ?? 'view',
    page: options.page ?? 'table',
    notice: false,
    stamped: null,
    unsaved: false,
    graphFailed: false,
  };
  let savedDocument = state.doc;
  let shell: ShellHandle | null = null;
  let graph: GraphBinding | null = null;
  let savedView: GraphView | null = null;
  let depthControl: DepthControl | null = null;
  let undoStack: Snapshot[] = [];
  let redoStack: Snapshot[] = [];
  let depthDrag: 'idle' | 'pending' | 'recorded' = 'idle';
  // The continuous depth value while the control moves. Null at rest, when
  // state.depthLimit is the value.
  let depthValue: number | null = null;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  let chooserOpen = false;
  let depthCache: { root: SpdxDocument['root']; scope: number | null; info: DepthInfo } | null = null;
  let wholeCache: { root: SpdxDocument['root']; scope: number | null; canvas: CanvasKind; elements: GraphElements } | null = null;
  let pendingView: GraphView | null = null;
  // Where a link of the table opened a scoped graph: the tab of the link,
  // and what the graph showed just before, which is the scope, the depth, the
  // drill, the selection, and the camera. The scope of such a jump belongs
  // to that visit of the graph: every way back to the table puts the state
  // of before the jump back, so that no chip and no narrowed tab stays
  // behind. One press of the return button also opens the tab of the link.
  // It lasts while the scope of the jump is the scope.
  let jumpReturn: { to: string | null; tab: TabId; root: SpdxDocument['root']; view: GraphView | null; backView: GraphView | null; shown: GraphShown } | null = null;
  let tablePage: TablePage | null = null;
  let shownCache: { base: readonly Row[]; query: string; type: string; sort: TableSort | null; filters: ColumnFilters; within: string; searched: readonly Row[]; rows: readonly Row[] } | null = null;
  let panelCache: { root: SpdxDocument['root']; panel: readonly PanelSection[] } | null = null;
  let countsText = '';
  let typeFilter: HTMLSelectElement | null = null;
  let elementDialog: ReturnType<typeof buildElementDialog> | null = null;
  let relationshipDialog: ReturnType<typeof buildRelationshipDialog> | null = null;
  let bulkDialog: ReturnType<typeof buildBulkDialog> | null = null;
  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  let inspectorKey: PaneKey | null = null;
  let popupKey: PaneKey | null = null;
  let validationKey: PaneKey | null = null;
  const host: SaveHost = { ...browserHost(window), ...options.host };
  let savedDialog: SavedDialog | null = null;
  let cascadeDialog: CascadeDialog | null = null;
  let rootDialog: RootDialog | null = null;
  const ask = options.confirm ?? ((message: string) => window.confirm(message));
  const doc = options.root.ownerDocument;
  const attach = options.attachGraph;
  const lang = (): Lang => state.lang;
  const liveTable = canMountTabulator(doc.defaultView);
  doc.documentElement.lang = state.lang;

  function allowEdit(): boolean {
    if (state.mode === 'edit') return true;
    state.notice = true;
    const banner = options.root.querySelector('[data-role="view-notice"]');
    if (banner instanceof HTMLElement) banner.hidden = false;
    shell?.setNotice(true);
    return false;
  }

  function snapshot(): Snapshot {
    const { doc, query, type, scope, layout, canvas, depthLimit, depthAuto, expansion, trail, savedSelection, selected, picked, externalId, popup } = state;
    return { doc, query, type, scope, layout, canvas, depthLimit, depthAuto, expansion, trail, savedSelection, selected, picked, externalId, popup };
  }

  function record(): void {
    undoStack.push(snapshot());
    if (undoStack.length > HISTORY_LIMIT) undoStack = undoStack.slice(-HISTORY_LIMIT);
    redoStack = [];
  }

  function restore(saved: Snapshot): void {
    Object.assign(state, saved);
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

  function sideShown(): boolean {
    return state.side || state.mode === 'edit' || state.page === 'table';
  }

  // What the bar of the details panel says about the selection.
  function sideLabel(): string {
    const obj = state.selected === null ? undefined : graphOf(state.doc)[state.selected];
    return obj ? `${nodeLabel(obj)} · ${primaryType(obj)}` : text(state.lang, 'noneSelected');
  }

  // The position of the element that is the scope, or null.
  // The scope is a package, a file, or a license.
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

  // The graph of a view with no filter and no depth limit: the whole
  // document, or the element that is the scope.
  function wholeElements(canvas: CanvasKind): GraphElements {
    const scope = scopeAt();
    if (wholeCache?.root === state.doc.root && wholeCache.scope === scope && wholeCache.canvas === canvas) return wholeCache.elements;
    const elements = inScope(graphElements(state.doc, { query: '', type: '' }, { canvas }));
    wholeCache = { root: state.doc.root, scope, canvas, elements };
    return elements;
  }

  function setScope(index: number | null): void {
    if (scopeIndex(state.doc, scopeId(index)) !== scopeAt()) startScope(index);
  }

  function scopeId(index: number | null): string | null {
    const obj = index === null ? undefined : graphOf(state.doc)[index];
    return (obj ? elementId(obj) : undefined) ?? null;
  }

  function startScope(index: number | null): void {
    record();
    state.scope = scopeId(index);
    dropTrail();
    depthValue = null;
    state.depthLimit = null;
    state.depthAuto = true;
    state.expansion = NO_EXPANSION;
  }

  function goPage(next: PageName): void {
    if (next === 'table') endJump(true);
    state.page = next;
    shell?.setPage(next);
    showPage(next);
    render();
    if (next === 'graph') graph?.resize?.();
    else tablePage?.redraw();
  }

  // Opens the graph page drawn with one package, file, or license as the
  // scope.
  function openPackageGraph(index: number): void {
    const { scope, depthLimit, depthAuto, expansion, trail, savedSelection, selected, picked, externalId, popup } = state;
    const shown: GraphShown = { scope, depthLimit, depthAuto, expansion, trail, savedSelection, selected, picked, externalId, popup };
    // A camera that still waits for its graph is the camera of that graph.
    const view = pendingView ?? graph?.view?.() ?? null;
    pendingView = null;
    const backView = savedView;
    startScope(index);
    jumpReturn = { to: state.scope, tab: state.tab, root: state.doc.root, view, backView, shown };
    state.report = null;
    state.externalId = null;
    state.selected = index;
    state.picked = [index];
    state.popup = false;
    goPage('graph');
  }

  // Ends the visit of the graph that a link of the table opened: brings back
  // what the graph showed just before the jump, in one step that Undo
  // covers. After an edit the positions of the elements may have moved, so
  // only the scope comes back then. A way back other than the return button
  // keeps the selection that the user leaves the graph with.
  function endJump(keepSelection: boolean): boolean {
    const saved = jumpReturn;
    jumpReturn = null;
    if (!saved || saved.to !== state.scope) return false;
    const { selected, picked, externalId, popup } = state;
    record();
    if (saved.root === state.doc.root) {
      Object.assign(state, saved.shown);
      savedView = saved.backView;
    } else {
      dropTrail();
      Object.assign(state, { scope: saved.shown.scope, depthLimit: null, depthAuto: true, expansion: NO_EXPANSION, selected: null, picked: [], externalId: null, popup: false });
    }
    if (keepSelection) Object.assign(state, { selected, picked, externalId, popup });
    depthValue = null;
    state.report = null;
    pendingView = saved.view;
    return true;
  }

  // Goes back to the table that the jump started from, on the tab of the
  // link.
  function returnFromJump(): void {
    const tab = jumpReturn?.tab;
    if (tab === undefined || !endJump(false)) return;
    state.tab = tab;
    goPage('table');
  }

  // Opens the tab that holds the selected element and scrolls to its row.
  function showInTable(): void {
    // The scope of a jump ends here, before the row is looked for.
    endJump(true);
    const selected = state.selected;
    const tab = selected === null ? undefined : tableFacts(state.doc).tabOf[selected];
    if (selected !== null && tab !== undefined) {
      state.tab = tab;
      const scope = scopeAt();
      if (scope !== null && tab !== 'document' && !tabRows(state.doc, tab, scope).some((row) => row.index === selected)) setScope(null);
      // A search inside the table that hides the row of the selection is
      // cleared, and so is a column filter that hides it.
      const within = state.tableSearch[tab] ?? '';
      if (tab !== 'document' && within !== '' && !searchRows(tabRows(state.doc, tab, scopeAt()), within).some((row) => row.index === selected)) {
        state.tableSearch = { ...state.tableSearch, [tab]: '' };
      }
      const filters = state.filters[tab];
      if (tab !== 'document' && filters && !filterRows(tabRows(state.doc, tab, scopeAt()), filters).some((row) => row.index === selected)) {
        state.filters = { ...state.filters, [tab]: NO_FILTERS };
      }
    }
    goPage('table');
    if (selected !== null) tablePage?.reveal(selected);
  }

  // Opens the graph with the selection drawn. A selection outside the
  // scope clears the scope.
  function showInGraph(): void {
    const selected = state.selected;
    if (selected !== null && scopeAt() !== null) {
      const whole = wholeElements(state.canvas);
      const drawn = whole.nodes.some((node) => node.data.index === selected) || whole.edges.some((edge) => edge.data.index === selected);
      if (!drawn) setScope(null);
    }
    goPage('graph');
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

  // The depth value that fades the scene, or null where the depth limit
  // does not apply.
  function fadeNow(): number | null {
    return depthActive() ? depthAt() : null;
  }

  function updateDepthControl(): void {
    depthControl?.update({ max: depthInfo().max, limit: state.depthLimit, value: depthValue, disabled: !depthActive() }, state.lang);
  }

  // Moves the continuous value. The scene is laid out again only when the
  // value reaches or leaves a whole depth; between two depths only the
  // opacity of the next depth moves.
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
    const id = `n${index}`;
    if ((info.depth.get(id) ?? 0) <= limit) return;
    const pinned = new Set(state.expansion.pinned);
    pinned.add(id);
    for (const ancestor of ancestorsOf(info, id)) {
      if ((info.depth.get(ancestor) ?? 0) > limit) pinned.add(ancestor);
    }
    state.expansion = { counts: state.expansion.counts, pinned };
  }

  function noteDirty(): void {
    state.unsaved = state.doc !== savedDocument;
  }

  function rememberSave(saved: SpdxDocument = state.doc): void {
    savedDocument = saved;
    noteDirty();
  }

  // The document as a save writes it. One that was edited is written with a
  // new identity: see stampEdited. The document of the page stays as it is,
  // and one that is the document that was read is written byte for byte.
  function written(): { json: string; stamp: Stamp | null } {
    const stamp = stampEdited(options.document, state.doc, { now: (options.now ?? (() => new Date()))(), version: TOOL_VERSION });
    return { json: serializeDocument(stamp?.document ?? state.doc), stamp };
  }

  // The page as one HTML file around a document.
  function pageHtml(documentJson: string): string {
    return renderPage({
      title: options.parts.title,
      css: options.parts.css,
      js: options.parts.js,
      documentJson,
      lang: state.lang,
      ...(options.parts.icon ? { icon: options.parts.icon } : {}),
    });
  }

  // Takes the saved document as the one that is saved, and says so when it
  // was written with a new identity.
  function noteSaved(saved: SpdxDocument, stamp: Stamp | null): void {
    rememberSave(saved);
    state.stamped = stamp ? { id: stamp.documentId, verified: stamp.verified } : null;
    render();
  }

  // Save as: the person chooses a file each time, and the page is written
  // to it with the edits in it. The proposed name tells an edited document
  // from the one that was read. Where the browser has no save picker, or
  // the picker fails, the file is downloaded under the proposed name.
  async function saveAs(): Promise<void> {
    const owner = options.root.ownerDocument;
    const held = state.doc;
    const { json, stamp } = written();
    const html = pageHtml(json);
    const current = locationFileName(host.location.pathname);
    const name = `${saveStem(htmlStem(current) ?? fileStem(options.parts.title), !sameDocument(options.document, held))}.html`;
    let saved = name;
    let picked = false;
    if (host.pick) {
      try {
        const target = await host.pick(name);
        if (!target) return;
        await target.write(html);
        saved = target.name;
        picked = true;
      } catch {
        download(owner, name, html, 'text/html');
      }
    } else download(owner, name, html, 'text/html');
    noteSaved(held, stamp);
    // A download never replaces the open file, so only a picked file can be
    // the one that the page was opened from.
    const same = picked && saved === current;
    savedDialog?.ask(same ? 'same' : 'other', saved, () => {
      // The open file is read again from the disk. A page that is not a
      // local file shows what was saved in a new tab.
      if (same && host.location.protocol === 'file:') host.location.reload();
      else host.open(URL.createObjectURL(new Blob([html], { type: 'text/html' })));
    });
  }

  function showPage(next: PageName): void {
    const graphPane = options.root.querySelector('#graph-pane');
    const tableWrap = options.root.querySelector('#table-wrap');
    if (graphPane instanceof HTMLElement) graphPane.style.display = next === 'graph' ? 'flex' : 'none';
    if (tableWrap instanceof HTMLElement) tableWrap.style.display = next === 'table' ? 'flex' : 'none';
  }

  // Each tab keeps its own sort.
  function toggleSort(column: ColumnId): void {
    const current = state.sorts[state.tab];
    const direction = current?.column === column && current.direction === 'asc' ? 'desc' : 'asc';
    state.sorts = { ...state.sorts, [state.tab]: { column, direction } };
    render();
  }

  function tableModel(): TablePageModel {
    const scope = scopeAt();
    const held = state.doc;
    const shared = {
      lang: state.lang,
      tab: state.tab,
      editor: (source: CellSource) => cellEditor(held, source),
      counts: tabCounts(state.doc, scope),
      selected: state.selected,
      scope: scopeName(state.doc, scope),
      document: tableFacts(state.doc).document,
    };
    if (state.tab === 'document') {
      if (panelCache?.root !== state.doc.root) panelCache = { root: state.doc.root, panel: documentPanel(state.doc) };
      return { ...shared, rows: [], total: 0, sort: null, filters: NO_FILTERS, search: '', facets: () => [], panel: panelCache.panel };
    }
    const base = tabRows(state.doc, state.tab, scope);
    const sort = state.sorts[state.tab] ?? null;
    const filters = state.filters[state.tab] ?? NO_FILTERS;
    const within = state.tableSearch[state.tab] ?? '';
    if (shownCache?.base !== base || shownCache.query !== state.query || shownCache.type !== state.type || shownCache.sort !== sort || shownCache.filters !== filters || shownCache.within !== within) {
      // The search inside the table narrows what the search of the document
      // left, and the column filters narrow that.
      const searched = searchRows(shownRows(state.doc, base, { query: state.query, type: state.type }, sort), within);
      shownCache = { base, query: state.query, type: state.type, sort, filters, within, searched, rows: filterRows(searched, filters) };
    }
    const searched = shownCache.searched;
    return {
      ...shared,
      rows: shownCache.rows,
      total: base.length,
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
      state.popup = false;
      return;
    }
    clearSelection();
  }

  function clearSelection(): void {
    state.externalId = null;
    state.selected = null;
    state.picked = [];
    state.popup = false;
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

  // The scene without the ghosts of the fading depth: what counts as shown.
  function clearElements(): GraphElements {
    return withoutGhosts(currentElements());
  }

  function select(index: number | null, origin: GraphSelectOrigin | 'table' = 'table', externalId?: string): void {
    state.report = null;
    if (externalId) {
      state.externalId = externalId;
      state.selected = null;
      state.picked = [];
      state.popup = true;
      render();
      return;
    }
    state.externalId = null;
    if (origin === 'canvas' || index === null) {
      state.selected = null;
      state.picked = [];
      state.popup = false;
      render();
      return;
    }
    if (origin === 'node' && state.boxSelect) {
      const next = new Set(state.picked);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      state.picked = [...next].sort((left, right) => left - right);
      state.selected = state.picked.includes(index) ? index : (state.picked[0] ?? null);
      state.popup = state.selected !== null && graphOf(state.doc)[state.selected] !== undefined;
      render();
      return;
    }
    state.picked = [index];
    state.selected = index;
    if (origin === 'table') reveal(index);
    if (origin === 'edge') state.popup = false;
    else if (origin === 'node') state.popup = true;
    else {
      const obj = graphOf(state.doc)[index];
      state.popup = obj !== undefined && !isRelationship(obj);
    }
    render();
  }

  function applyBox(indexes: number[]): void {
    state.externalId = null;
    state.report = null;
    const unique = [...new Set(indexes)].filter((item) => item >= 0).sort((left, right) => left - right);
    state.picked = unique;
    if (state.selected === null || !unique.includes(state.selected)) {
      state.selected = unique[0] ?? null;
      state.popup = false;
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
    state.popup = true;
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
      state.popup = true;
      render();
      return;
    }
    const saved = state.savedSelection;
    state.savedSelection = null;
    const obj = saved !== null ? graphOf(state.doc)[saved] : undefined;
    if (saved !== null && obj !== undefined) {
      state.selected = saved;
      state.picked = [saved];
      state.popup = !isRelationship(obj);
    } else {
      state.selected = null;
      state.picked = [];
      state.popup = false;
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

  // Names a toolbar button that shows an icon. The name is the tooltip and
  // the accessible name, and the button shows it, or a shorter text, only
  // where the icon alone would not say enough.
  function nameTool(role: string, name: string, shown = name): void {
    const found = options.root.querySelector(`button[data-role="${role}"]`);
    if (!found) return;
    const label = found.querySelector('[data-label]');
    if (label) label.textContent = shown;
    else found.textContent = shown;
    found.setAttribute('title', name);
    found.setAttribute('aria-label', name);
  }

  function press(selector: string, on: boolean): void {
    options.root.querySelector(selector)?.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  function applyLabels(): void {
    const current = state.lang;
    nameTool('menu', text(current, 'menu'));
    nameTool('page-graph', text(current, 'pageGraph'));
    nameTool('page-table', text(current, 'pageTable'));
    nameTool('save-as', text(current, 'saveAsHint'), text(current, 'saveAs'));
    nameTool('save-json', text(current, 'saveJson'), text(current, 'saveJsonShort'));
    nameTool('save-html', text(current, 'saveHtml'), text(current, 'saveHtmlShort'));
    writeText('[data-role="unsaved"]', text(current, 'unsaved'));
    nameTool('mode-view', text(current, 'modeView'));
    nameTool('mode-edit', text(current, 'modeEdit'));
    writeText('button[data-role="open-element"]', text(current, 'otherType'));
    writeText('button[data-role="open-relationship"]', text(current, 'openRelationship'));
    writeText('[data-role="box-select-label"]', text(current, 'boxSelect'));
    writeText('button[data-role="bulk"]', text(current, 'bulkRelationship'));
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
    writeText('[data-role="shortcuts"]', `${text(current, 'shortcuts')} ${text(current, 'shortcutsBody')}`);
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
    bulkDialog?.apply();
    cascadeDialog?.apply();
    rootDialog?.apply();
  }

  // The line above the graph: what is drawn, and what matches the filter.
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
    writeText('[data-role="counts"]', countsText);
    writeText('[data-role="bulk-status"]', bulkText);
    const back = options.root.querySelector('button[data-role="graph-back"]');
    if (back instanceof HTMLButtonElement) back.hidden = state.trail.length === 0;
    const undoButton = options.root.querySelector('button[data-role="undo"]');
    if (undoButton instanceof HTMLButtonElement) undoButton.disabled = undoStack.length === 0;
    const redoButton = options.root.querySelector('button[data-role="redo"]');
    if (redoButton instanceof HTMLButtonElement) redoButton.disabled = redoStack.length === 0;
    const sideToggle = options.root.querySelector('input[data-role="side-toggle"]');
    if (sideToggle instanceof HTMLInputElement) sideToggle.checked = state.side;
    const boxSelect = options.root.querySelector('input[data-role="box-select"]');
    if (boxSelect instanceof HTMLInputElement) boxSelect.checked = state.boxSelect;
    const bulk = options.root.querySelector('button[data-role="bulk"]');
    if (bulk instanceof HTMLButtonElement) bulk.disabled = state.picked.length === 0;
    const banner = options.root.querySelector('[data-role="view-notice"]');
    if (banner instanceof HTMLElement) banner.hidden = !state.notice;
    const saveNotice = options.root.querySelector('[data-role="save-notice"]');
    if (saveNotice instanceof HTMLElement) saveNotice.hidden = state.stamped === null;
    writeText('[data-role="save-notice-text"]', stampedText());
    writeText('button[data-role="save-notice-close"]', text(current, 'close'));
    const unsaved = options.root.querySelector('[data-role="unsaved"]');
    if (unsaved instanceof HTMLElement) unsaved.hidden = !state.unsaved;
    const shellEl = options.root.querySelector('.shell');
    if (shellEl) {
      shellEl.setAttribute('data-mode', state.mode);
      shellEl.setAttribute('data-page', state.page);
      shellEl.setAttribute('data-side', sideShown() ? 'on' : 'off');
      shellEl.setAttribute('data-collapsed', state.collapsed ? 'on' : 'off');
      shellEl.setAttribute('data-header', state.headerFolded ? 'folded' : 'open');
    }
    nameTool('header-collapse', text(current, state.headerFolded ? 'expandHeader' : 'collapseHeader'));
    options.root.querySelector('button[data-role="header-collapse"]')?.setAttribute('aria-expanded', state.headerFolded ? 'false' : 'true');
    writeText('[data-role="side-label"]', sideLabel());
    nameTool('side-collapse', text(current, state.collapsed ? 'expandPanel' : 'collapsePanel'));
    options.root.querySelector('button[data-role="side-collapse"]')?.setAttribute('aria-expanded', state.collapsed ? 'false' : 'true');
    const layoutSelect = options.root.querySelector('select[data-role="layout"]');
    if (layoutSelect instanceof HTMLSelectElement) {
      for (const option of layoutSelect.options) {
        if (option.value === state.layout) option.selected = true;
      }
    }
    press('button[data-role="view-human"]', state.canvas === 'human');
    press('button[data-role="view-graph"]', state.canvas === 'graph');
    press('button[data-role="mode-view"]', state.mode === 'view');
    press('button[data-role="mode-edit"]', state.mode === 'edit');
    press('button[data-role="page-graph"]', state.page === 'graph');
    press('button[data-role="page-table"]', state.page === 'table');
    shell?.patch({
      counts: countsText,
      backHidden: state.trail.length === 0,
      side: sideShown(),
      sideOn: state.side,
      collapsed: state.collapsed,
      headerFolded: state.headerFolded,
      sideLabel: sideLabel(),
      undoDisabled: undoStack.length === 0,
      redoDisabled: redoStack.length === 0,
      bulkStatus: bulkText,
      boxSelect: state.boxSelect,
      bulkDisabled: state.picked.length === 0,
      canvas: state.canvas,
      unsaved: state.unsaved,
      notice: state.notice,
      saveNotice: stampedText(),
      mode: state.mode,
      page: state.page,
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
      if (!graph) graph = attach(host, elements, layoutName, select, applyBox, stepDepth, connectHooks);
      else graph.update(elements, layoutName);
      graph.show(state.picked);
      graph.setBoxSelect(state.boxSelect);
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
    if (!stamped) return '';
    return `${text(state.lang, 'savedStamped', { tool: TOOL_NAME, id: stamped.id })}${stamped.verified ? ` ${text(state.lang, 'savedVerification')}` : ''}`;
  }

  function relatableId(index: number): string | undefined {
    const obj = graphOf(state.doc)[index];
    return obj && isRelatable(obj) ? elementId(obj) : undefined;
  }

  function connectSource(): number | null {
    if (state.mode !== 'edit' || state.selected === null) return null;
    return relatableId(state.selected) === undefined ? null : state.selected;
  }

  function closeChooser(): void {
    if (!chooserOpen || !shell) return;
    chooserOpen = false;
    clear(shell.chooserHost);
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
      if (!allowEdit() || !shell) return;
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
      renderChooser(shell.chooserHost, {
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

  function removeSelected(): void {
    if (state.selected === null) return;
    if (!allowEdit()) return;
    const index = state.selected;
    const asked = state.doc;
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
    // Other objects name the object in a property. The person chooses
    // whether they go with it or keep their reference.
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
    state.popup = false;
    dropTrail();
    render();
    askRoots(result.rootless);
  }

  // Asks for the new roots of each collection that the delete left without
  // one, one collection after another. A chosen root is a step of the
  // history of its own, after the step of the delete.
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
    // The places of the collections hold while only root elements are set.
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
    state.report = null;
    state.stamped = null;
    noteDirty();
  }

  // The one path of a property edit, from the inspector and from a table
  // cell: one history step, and every pane drawn from the new document.
  function setValue(index: number, key: string, value: Json): void {
    if (!allowEdit()) {
      inspectorKey = null;
      render();
      return;
    }
    edited(setProperty(state.doc, index, key, value));
    render();
  }

  function identifierTaken(index: number, id: string): boolean {
    return (documentIndex(state.doc).byId.get(id) ?? []).some((position) => position !== index);
  }

  function focusField(key: string): void {
    const fields = shell?.inspector.querySelectorAll<HTMLElement>('textarea[data-key], input[data-key]') ?? [];
    const field = [...fields].find((entry) => entry.dataset['key'] === key);
    if (!field) return;
    field.focus();
    if (typeof field.scrollIntoView === 'function') field.scrollIntoView({ block: 'nearest' });
  }

  function renderGraph(api: ShellHandle, center: number | null): void {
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
    renderLegend(api.legendHost, elements, center === null ? wholeElements(state.canvas) : null, current, center === null ? state.type : null, chooseType);
    renderTrail(api.trailHost, state.doc, state.trail, current, leaveTo);
    renderEmpty(api.emptyHost, emptyReason(elements), current, clearFilter);
    drawGraph(api.graphHost, scene, layoutName);
    graph?.setDepthFade?.(center === null ? fadeNow() : null);
    const chosen = state.selected === null ? undefined : elements.nodes.find((node) => node.data.index === state.selected)?.data;
    const badge = chosen?.collapsed ?? 0;
    const links = chosen?.collapsedBy ?? [];
    const paneKey: PaneKey = { root: state.doc.root, selected: state.selected, lang: current, popup: state.popup, externalId: state.externalId, badge, links: links.map((link) => `${link.direction} ${link.type} ${link.count}`).join('\n'), mode: state.mode };
    if (!samePane(popupKey, paneKey)) renderPopup(api.popupHost, state.doc, state.selected, state.popup, state.externalId, { count: badge, links }, current, {
      close() {
        state.popup = false;
        state.externalId = null;
        render();
      },
      drill(index) {
        drillInto(index);
      },
      table() {
        showInTable();
      },
      expand(index, link) {
        record();
        state.expansion = expandMore(state.expansion, `n${index}`, link ?? undefined);
        render();
      },
      edit() {
        state.side = true;
        state.collapsed = false;
        if (!allowEdit()) {
          render();
          return;
        }
        render();
        const focus = shell?.inspector.querySelector('input, textarea, select');
        if (focus instanceof HTMLElement) focus.focus();
      },
    });
    popupKey = paneKey;
    countsText = countsLine(elements, layoutEngine(layoutName, scene) === 'columns');
  }

  function render(): void {
    const current = state.lang;
    if (!typeFilter || !shell) return;
    closeChooser();
    if (state.trail.some((index) => graphOf(state.doc)[index] === undefined)) dropTrail();
    const center = detailOf();
    state.type = fillTypeFilter(typeFilter, state.doc, state.type, current);
    if (state.scope !== null && scopeAt() === null) state.scope = null;
    // Where the DOM has no layout the page cannot tell a hidden pane, so the
    // plain table follows every render. A browser builds the grid on its page.
    if (tablePage && (!liveTable || state.page === 'table')) tablePage.update(tableModel());
    // The return point of a jump goes when the scope of the jump goes.
    if (jumpReturn && jumpReturn.to !== state.scope) jumpReturn = null;
    renderScope(shell.scopeHost, state.doc, scopeAt(), current, clearScope, jumpReturn ? returnFromJump : null);
    // The graph is drawn only while its page is shown.
    if (state.page === 'graph') renderGraph(shell, center);
    const inspectorPane: PaneKey = { root: state.doc.root, selected: state.selected, lang: current, popup: false, externalId: null, badge: 0, links: '', mode: state.mode };
    if (!samePane(inspectorKey, inspectorPane)) renderInspector(shell.inspector, state.doc, state.selected, current, state.mode === 'edit', {
      set(key, value) {
        if (state.selected !== null) setValue(state.selected, key, value);
      },
      removeKey(key) {
        if (state.selected === null) return;
        if (!allowEdit()) return;
        edited(removeProperty(state.doc, state.selected, key));
        render();
      },
      removeObject() {
        removeSelected();
      },
      attempt() {
        allowEdit();
      },
      drill() {
        if (state.selected === null) return;
        drillInto(state.selected);
        if (state.page !== 'graph') goPage('graph');
      },
      select(index) {
        select(index);
        render();
      },
    });
    inspectorKey = inspectorPane;
    const validationPane: PaneKey = { root: state.doc.root, selected: null, lang: current, popup: false, externalId: null, badge: 0, links: '', mode: 'view' };
    if (!samePane(validationKey, validationPane)) {
      renderValidation(shell.validation, validateDocument(state.doc), checkModelConformance(state.doc), current, select);
    }
    validationKey = validationPane;
    paint();
  }

  function wire(api: ShellHandle): void {
    shell = api;
    typeFilter = el(doc, 'select');
    typeFilter.dataset['role'] = 'type-filter';
    api.typeHost.append(typeFilter);
    typeFilter.addEventListener('change', () => {
      if (!typeFilter) return;
      record();
      state.type = typeFilter.value;
      render();
    });
    depthControl = createDepthControl(api.depthHost, {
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
    tablePage = createTablePage(api.tableHost, liveTable, {
      tab(id) {
        state.tab = id;
        render();
      },
      select: (index) => select(index),
      sort: toggleSort,
      filter(column, filter) {
        const next = withFilter(state.filters[state.tab] ?? NO_FILTERS, column, filter);
        state.filters = { ...state.filters, [state.tab]: activeColumns(next).length > 0 ? next : NO_FILTERS };
        render();
      },
      clearFilters() {
        state.filters = { ...state.filters, [state.tab]: NO_FILTERS };
        render();
      },
      search(query) {
        if ((state.tableSearch[state.tab] ?? '') === query) return;
        state.tableSearch = { ...state.tableSearch, [state.tab]: query };
        render();
      },
      packageGraph: openPackageGraph,
      scope(index) {
        setScope(index);
        render();
      },
      clearScope,
      showInGraph(index) {
        select(index);
        showInGraph();
      },
      canEdit: allowEdit,
      edit(source, value) {
        // An identifier keeps the guard of the inspector: not empty, and not
        // one that another object carries.
        if (PROTECTED.has(source.key) && (typeof value !== 'string' || value.trim() === '' || identifierTaken(source.index, value))) return;
        setValue(source.index, source.key, value);
      },
      inspect(source) {
        // The field is asked for, so a folded panel opens.
        state.collapsed = false;
        select(source.index);
        focusField(source.key);
      },
    });
    elementDialog = buildElementDialog(doc, () => state.doc, lang, allowEdit, (type, name) => {
      const next = createElement(state.doc, { type, name });
      edited(next);
      dropTrail();
      state.externalId = null;
      state.selected = graphOf(next).length - 1;
      state.picked = [state.selected];
      state.popup = true;
      render();
    });
    relationshipDialog = buildRelationshipDialog(doc, () => state.doc, lang, allowEdit, (from, to, relationshipType) => {
      const next = createRelationship(state.doc, { from, to, relationshipType });
      edited(next);
      dropTrail();
      state.externalId = null;
      state.selected = graphOf(next).length - 1;
      state.picked = [state.selected];
      state.popup = false;
      render();
    });
    bulkDialog = buildBulkDialog(doc, () => state.doc, () => state.picked, lang, allowEdit, (result) => {
      edited(result.document);
      state.report = { kind: 'bulk', created: result.created, skipped: result.skipped };
      render();
    });
    savedDialog = buildSavedDialog(doc, lang);
    cascadeDialog = buildCascadeDialog(doc, lang);
    rootDialog = buildRootDialog(doc, lang);
    api.dialogHost.append(elementDialog.dialog, relationshipDialog.dialog, bulkDialog.dialog, savedDialog.dialog, cascadeDialog.dialog, rootDialog.dialog);
    const onKeyDown = (event: KeyboardEvent): void => {
      const command = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      const busy = elementDialog?.dialog.open || relationshipDialog?.dialog.open || bulkDialog?.dialog.open || savedDialog?.dialog.open || cascadeDialog?.dialog.open || rootDialog?.dialog.open;
      // Ctrl+S is Save as, in the place of the save of the browser, which
      // would write the page without the edits.
      if (command && key === 's') {
        event.preventDefault();
        if (busy) return;
        // A field that is being typed in commits when it loses the focus.
        const active = doc.activeElement;
        if (active instanceof HTMLElement && isTextTarget(active)) active.blur();
        void saveAs();
        return;
      }
      if (busy) return;
      const typing = isTextTarget(event.target);
      if (command && !typing && (key === 'z' || key === 'y')) {
        event.preventDefault();
        if (key === 'y' || event.shiftKey) redo();
        else undo();
        return;
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && !typing && state.selected !== null) {
        event.preventDefault();
        removeSelected();
        return;
      }
      if (event.key !== 'Escape') return;
      if (tablePage?.dismiss() || !state.popup) return;
      state.popup = false;
      state.externalId = null;
      render();
    };
    // Closing or reloading the tab asks first while changes are unsaved.
    const onBeforeUnload = (event: Event): void => {
      if (!state.unsaved) return;
      event.preventDefault();
      if ('returnValue' in event) event.returnValue = true;
    };
    const view = doc.defaultView;
    doc.addEventListener('keydown', onKeyDown);
    view?.addEventListener('beforeunload', onBeforeUnload);
    releasePage = () => {
      doc.removeEventListener('keydown', onKeyDown);
      view?.removeEventListener('beforeunload', onBeforeUnload);
      if (searchTimer !== null) clearTimeout(searchTimer);
    };
    applyLabels();
    render();
  }

  const bus: ShellBus = {
    search(value) {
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
      state.mode = next;
      if (next === 'edit') state.notice = false;
      shell?.setMode(next);
      if (next === 'edit') shell?.setNotice(false);
      render();
    },
    page: goPage,
    tab(id) {
      state.tab = id;
      goPage('table');
    },
    collapse(value) {
      state.collapsed = value;
      render();
      if (!liveTable || state.page === 'table') tablePage?.redraw();
    },
    foldHeader(value) {
      state.headerFolded = value;
      render();
      // The workspace changed its height, so the shown page is fitted again.
      if (state.page === 'graph') graph?.resize?.();
      else if (!liveTable || state.page === 'table') tablePage?.redraw();
    },
    validation() {
      state.side = true;
      state.collapsed = false;
      render();
      const lists = shell?.validation;
      if (lists && typeof lists.scrollIntoView === 'function') lists.scrollIntoView({ block: 'start' });
    },
    saveJson() {
      const { json, stamp } = written();
      download(doc, `${fileStem(options.parts.title)}.json`, json, 'application/ld+json');
      noteSaved(state.doc, stamp);
    },
    saveHtml() {
      const { json, stamp } = written();
      download(doc, `${fileStem(options.parts.title)}.html`, pageHtml(json), 'text/html');
      noteSaved(state.doc, stamp);
    },
    saveAs() {
      void saveAs();
    },
    openElement() {
      if (!allowEdit()) return;
      elementDialog?.open();
    },
    openRelationship() {
      if (!allowEdit()) return;
      relationshipDialog?.refresh();
      relationshipDialog?.dialog.showModal();
    },
    bulk() {
      if (!allowEdit()) return;
      bulkDialog?.refresh();
      bulkDialog?.dialog.showModal();
    },
    back() {
      leaveTo(state.trail.length - 1);
    },
    side(value) {
      state.side = value;
      if (value) state.collapsed = false;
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
      state.popup = false;
      render();
      const name = shell?.inspector.querySelector('textarea[data-key="name"]');
      if (name instanceof HTMLElement) {
        name.focus();
        if ('select' in name && typeof name.select === 'function') name.select();
      }
    },
    show(next) {
      if (next === 'table') showInTable();
      else showInGraph();
    },
    noticeEdit() {
      bus.mode('edit');
    },
    dismissSaveNotice() {
      state.stamped = null;
      render();
    },
  };

  clear(options.root);
  const app = createApp(App, {
    initialLang: state.lang,
    initialMode: state.mode,
    initialPage: state.page,
    title: options.parts.title,
    icon: options.parts.icon ?? '',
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
  drill(): void;
  // Selects another element, such as a license relationship.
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
    // The way back from a jump, before the chip so that it is seen first.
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

type Report =
  | { kind: 'bulk'; created: number; skipped: number }
  | { kind: 'deleted'; name: string; impact: DeleteImpact; referrers: number; rootless: number }
  | { kind: 'rooted'; name: string; count: number }
  | { kind: 'connected'; type: string; from: string; to: string };

function reportText(report: Report | null, lang: Lang): string {
  if (report === null) return '';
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

// The members of a collection that can be its root, in the order of its
// `element` list. The model does not let an SpdxDocument be a root.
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

// What a delete does to relationships and to member lists, in words.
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
  mode: InteractionMode;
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
  table(): void;
  expand(index: number, link: ExpansionLink | null): void;
  edit(): void;
}

// The collapsed children of the selected node, in all and by relationship.
interface Collapsed {
  count: number;
  links: readonly CollapsedLink[];
}

const NOTHING_COLLAPSED: Collapsed = { count: 0, links: [] };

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
  if (index !== null && collapsed.count > 0) {
    // An expansion draws at most EXPANSION_CAP children. The button says how
    // many the next press draws, and it stays while more remain.
    const step = (count: number): string => text(lang, 'expandMore', { count: Math.min(EXPANSION_CAP, count) });
    const expand = button(owner, step(collapsed.count), 'primary');
    expand.dataset['role'] = 'popup-expand';
    let link: CollapsedLink | null = null;
    expand.addEventListener('click', () => handlers.expand(index, link === null ? null : { type: link.type, direction: link.direction }));
    actions.append(expand);
    if (collapsed.links.length > 1) {
      const choice = el(owner, 'select', { className: 'popup-expand-type' });
      choice.dataset['role'] = 'popup-expand-type';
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
      actions.append(choice);
    }
  }
  if (index !== null) {
    const drill = button(owner, text(lang, 'drillDown'), 'action');
    drill.dataset['role'] = 'drill-down';
    drill.addEventListener('click', () => handlers.drill(index));
    const edit = button(owner, text(lang, 'popupEdit'), 'action');
    edit.dataset['role'] = 'popup-edit';
    edit.addEventListener('click', () => handlers.edit());
    const table = button(owner, text(lang, 'showInTable'), 'action');
    table.dataset['role'] = 'popup-table';
    table.addEventListener('click', () => handlers.table());
    actions.append(drill, table, edit);
  }
  const close = button(owner, text(lang, 'close'), 'action');
  close.dataset['role'] = 'popup-close';
  close.addEventListener('click', () => handlers.close());
  actions.append(close);
  return actions;
}

function renderInspector(
  section: HTMLElement,
  doc: SpdxDocument,
  index: number | null,
  lang: Lang,
  editable: boolean,
  handlers: InspectorHandlers,
): void {
  clear(section);
  section.dataset['editable'] = editable ? 'true' : 'false';
  const owner = section.ownerDocument;
  const heading = el(owner, 'h2', { text: text(lang, 'details') });
  section.append(heading);
  const obj = index === null ? undefined : graphOf(doc)[index];
  if (index === null || !obj) {
    section.append(el(owner, 'p', { text: text(lang, 'noneSelected') }));
    return;
  }
  const typeName = primaryType(obj);
  const badge = el(owner, 'p', { className: 'inspector-type' });
  badge.dataset['role'] = 'inspector-type';
  badge.append(shapeIcon(owner, nodeShape(typeName), familyColor(owner, typeFamily(typeName))), el(owner, 'span', { text: typeName }));
  section.append(badge);
  const relations = popupCard(doc, index)?.relations ?? [];
  if (relations.length > 0) {
    const list = el(owner, 'ul', { className: 'inspector-relations' });
    list.dataset['role'] = 'inspector-relations';
    for (const relation of relations) list.append(el(owner, 'li', { text: relation.text }));
    section.append(list);
  }
  const licenses = licenseNotes(doc, index);
  if (licenses.length > 0) section.append(licenseList(owner, licenses, lang, handlers.select));
  const drill = button(owner, text(lang, 'drillDown'), 'action');
  drill.dataset['role'] = 'drill-down';
  drill.addEventListener('click', () => handlers.drill());
  section.append(drill);
  const warning = referenceWarning(doc, index, lang);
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
    // The name that SPDX 2.3 gives the property, where it has one.
    const former = spdx2Field(typeName, key);
    if (former !== undefined) {
      const note = el(owner, 'small', { text: text(lang, 'spdx2Field', { field: former }), className: 'property-spdx2' });
      note.dataset['role'] = 'spdx2-field';
      note.title = text(lang, 'spdx2FieldHint', { field: former });
      label.append(note);
    }
    row.append(label);
    const taken = key === 'spdxId' || key === '@id'
      ? (id: string): boolean => (documentIndex(doc).byId.get(id) ?? []).some((position) => position !== index)
      : undefined;
    const editor = editorFor(owner, key, value, lang, (next) => handlers.set(key, next), taken, propertyCandidates(doc, typeName, key), propertyVocabulary(typeName, key).length > 0);
    if (!editable) lockEditor(editor, handlers.attempt);
    row.append(editor);
    if (!PROTECTED.has(key)) {
      const remove = button(owner, text(lang, 'removeProperty'));
      remove.dataset['key'] = key;
      remove.addEventListener('click', () => handlers.removeKey(key));
      row.append(remove);
    }
    section.append(row);
  }
  const absent = profileFields(typeName).filter((field) => !Object.hasOwn(obj, field.key));
  if (editable && absent.length > 0) section.append(classFieldList(owner, lang, absent, (field) => handlers.set(field.key, emptyValue(field))));
  section.append(addPropertyForm(owner, lang, (key) => Object.hasOwn(obj, key), (key, value) => handlers.set(key, value)));
  const removeObject = button(owner, text(lang, 'removeObject'), 'action');
  removeObject.dataset['role'] = 'delete-object';
  removeObject.addEventListener('click', () => handlers.removeObject());
  section.append(removeObject);
}

// The license relationships of the selected element: the relationship type
// with the licenses it names as the button that selects the relationship,
// and the comment of the relationship in full under it.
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
    // A value of a vocabulary: one line, with the vocabulary to choose from.
    // Enter, a chosen candidate, and a lost focus commit a changed value.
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
    // The values that the document already stores under the property are
    // offered under the field, and the field keeps its lines.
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

// Two lists that never mix: what the JSON Schema rejects, and what the SPDX
// model requires beyond the schema. Neither blocks an edit or a save.
function renderValidation(
  section: HTMLElement,
  issues: readonly ValidationIssue[],
  modelIssues: readonly ModelIssue[],
  lang: Lang,
  onSelect: (index: number) => void,
): void {
  clear(section);
  const owner = section.ownerDocument;
  section.append(el(owner, 'h2', { text: text(lang, 'validation') }));
  const issueList = (role: string, title: string, ok: string, items: readonly { label: string; role: string; graphIndex: number | null }[]): void => {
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
        const graphIndex = entry.graphIndex;
        if (graphIndex !== null) control.addEventListener('click', () => onSelect(graphIndex));
        item.append(control);
        list.append(item);
      }
      box.append(list);
    }
    section.append(box);
  };
  issueList('schema-issues', text(lang, 'schemaIssues'), text(lang, 'schemaOk'), issues.map((issue) => ({
    label: `${issue.instancePath} ${issue.message}`,
    role: 'issue',
    graphIndex: issue.graphIndex,
  })));
  issueList('model-issues', text(lang, 'modelIssues'), text(lang, 'modelOk'), modelIssues.map((issue) => ({
    label: modelIssueText(lang, issue),
    role: 'model-issue',
    graphIndex: issue.graphIndex,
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

// The most unselected candidates one list of the dialog holds. The search input narrows a longer list.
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
    if (typeof type === 'string') types.add(type);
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
