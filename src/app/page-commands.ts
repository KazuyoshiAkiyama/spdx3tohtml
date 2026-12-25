import { elementId, graphOf, isRelationship, type SpdxDocument } from '../model/document.ts';
import { ancestorsOf, collapseAt, drawnAt, expandMore, NO_EXPANSION, withoutFadingNodes, type DepthInfo, type Expansion, type ExpansionLink } from '../model/depth.ts';
import { primaryType } from '../model/classify.ts';
import { neighborElements } from '../model/neighbor-graph.ts';
import { draws, graphElements, type GraphStyle, type GraphElements } from '../model/presentation.ts';
import { nodeLabel, type GridTab, type TabId } from '../model/tabs.ts';
import { objectMatches } from '../model/query.ts';
import { depthElements, documentElements, elementsToDraw, scopeDepth, scopedElements } from '../model/drawn-graph.ts';
import type { Renames } from '../model/edited-export.ts';
import type { VexStatement } from '../model/vex.ts';
import { diffRows, type DiffBase } from '../model/diff-rows.ts';
import { tabAt, tableIndexOf } from '../model/table-index.ts';
import { activeColumns, NO_FILTERS, scopeIndex, tabRows, withFilter, type ColumnFilter, type ColumnFilters, type ColumnId, type PropertyKeys, type Row, type TableSort } from '../model/tables.ts';
import { filterRows, searchRows, shownRows } from '../model/table-view.ts';
import type { Lang } from '../html/page.ts';
import { text } from './i18n.ts';
import type { GraphBinding, GraphSelectOrigin, GraphView } from './graph-binding.ts';
import { popupRequested, type PopupContent, type ViewName, type Screen, type ScreenEvent } from './screen.ts';
import type { LayoutName } from './shell.ts';
import type { IssuePlace } from './validation-view.ts';
import type { Report } from './report.ts';
import type { Nav } from './nav-history.ts';
import type { TablePage } from './table-page.ts';

const HISTORY_LIMIT = 100;

export interface PageState {
  doc: SpdxDocument;
  selected: number | null;
  // The chosen row of the Vulnerabilities tab, or a removed row. It counts only while the selection stays.
  selectedRow: { tab: TabId; key: string; selected: number | null } | null;
  query: string;
  type: string;
  sorts: Partial<Record<TabId, TableSort>>;
  filters: Partial<Record<TabId, ColumnFilters>>;
  tableSearch: Partial<Record<TabId, string>>;
  scope: string | null;
  layout: LayoutName;
  lang: Lang;
  breadcrumb: number[];
  savedSelection: number | null;
  depthLimit: number | null;
  depthAuto: boolean;
  expansion: Expansion;
  boxSelect: boolean;
  graphStyle: GraphStyle;
  picked: number[];
  renames: Renames;
  externalId: string | null;
  report: Report | null;
  graphFailed: boolean;
  screen: Screen;
}

type GraphState = Pick<PageState, 'scope' | 'depthLimit' | 'depthAuto' | 'expansion' | 'breadcrumb' | 'savedSelection' | 'selected' | 'picked' | 'externalId'>;

type TableReturn = { to: string | null; tab: TabId; root: SpdxDocument['root']; view: GraphView | null; backView: GraphView | null; graphState: GraphState };

type Snapshot = Pick<PageState, 'doc' | 'query' | 'type' | 'scope' | 'layout' | 'graphStyle' | 'depthLimit' | 'depthAuto' | 'expansion' | 'breadcrumb' | 'savedSelection' | 'selected' | 'selectedRow' | 'picked' | 'externalId' | 'renames'> & { popup: PopupContent };

export interface Session {
  graph: GraphBinding | null;
  savedView: GraphView | null;
  pendingView: GraphView | null;
  tableReturn: TableReturn | null;
  tablePage: TablePage | null;
}

export interface UndoHistory {
  undoStack: Snapshot[];
  redoStack: Snapshot[];
  restoring: boolean;
  undoStep: { before: Snapshot; recorded: boolean } | null;
}

function initialGraphState(scope: string | null, selected: number | null): GraphState {
  return { scope, depthLimit: null, depthAuto: true, expansion: NO_EXPANSION, breadcrumb: [], savedSelection: null, selected, picked: selected === null ? [] : [selected], externalId: null };
}

interface CommandContext {
  state: Omit<PageState, 'screen'> & { readonly screen: Screen };
  session: Session;
  history: UndoHistory;
  base: DiffBase | null;
  propertyKeysOf: PropertyKeys;
  vex: readonly VexStatement[];
  depth: { fade(): number | null; forget(): void };
  send(event: ScreenEvent): void;
  render(): void;
  paint(): void;
  onGraph(task: () => void): void;
  focusField(key: string): void;
  showQuery(): void;
  applyTyped(): void;
}

export function pageCommands({ state, session, history, base, propertyKeysOf, vex, depth, send, render, paint, onGraph, focusField, showQuery, applyTyped }: CommandContext) {
  function setPopup(popup: PopupContent): void {
    send({ type: 'popup', popup });
  }

  function popupOfSelection(): PopupContent {
    if (state.externalId !== null) return 'external';
    const obj = state.selected === null ? undefined : graphOf(state.doc)[state.selected];
    return obj !== undefined && !isRelationship(obj) ? 'element' : 'none';
  }

  function snapshot(): Snapshot {
    const { doc, query, type, scope, layout, graphStyle, depthLimit, depthAuto, expansion, breadcrumb, savedSelection, selected, selectedRow, picked, externalId, renames } = state;
    return { doc, query, type, scope, layout, graphStyle, depthLimit, depthAuto, expansion, breadcrumb, savedSelection, selected, selectedRow, picked, externalId, renames, popup: popupRequested(state.screen) };
  }

  function record(): void {
    if (history.restoring || history.undoStep?.recorded) return;
    history.undoStack.push(history.undoStep?.before ?? snapshot());
    if (history.undoStep) history.undoStep.recorded = true;
    if (history.undoStack.length > HISTORY_LIMIT) history.undoStack = history.undoStack.slice(-HISTORY_LIMIT);
    history.redoStack = [];
  }

  function restore(saved: Snapshot): void {
    const { popup, ...rest } = saved;
    Object.assign(state, rest);
    setPopup(popup);
    depth.forget();
    state.report = null;
    session.savedView = null;
    session.pendingView = null;
    showQuery();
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

  function neighborGraphCenter(): number | null {
    return state.breadcrumb.at(-1) ?? null;
  }

  function detailsLabel(): string {
    const obj = state.selected === null ? undefined : graphOf(state.doc)[state.selected];
    return obj ? `${nodeLabel(obj)} · ${primaryType(obj)}` : text(state.lang, 'noneSelected');
  }

  function scopeAt(): number | null {
    return scopeIndex(state.doc, state.scope);
  }

  function depthInfo(): DepthInfo {
    return scopeDepth(state.doc, scopeAt(), state.graphStyle);
  }

  function elementsOfScope(): GraphElements {
    return scopedElements(state.doc, scopeAt(), state.graphStyle);
  }

  function idAt(index: number | null): string | null {
    const obj = index === null ? undefined : graphOf(state.doc)[index];
    return (obj ? elementId(obj) : undefined) ?? null;
  }

  function rowsOf(tab: GridTab, scope: number | null): readonly Row[] {
    return base ? diffRows(base, state.doc, tab, scope, propertyKeysOf[tab], vex) : tabRows(state.doc, tab, scope, propertyKeysOf[tab], vex);
  }

  function selectedRowKey(): string | null {
    return state.selectedRow?.tab === state.screen.tab && state.selectedRow.selected === state.selected ? state.selectedRow.key : null;
  }

  function currentElements(): GraphElements {
    const filter = { query: state.query, type: state.type };
    return elementsToDraw({ doc: state.doc, scope: scopeAt(), graphStyle: state.graphStyle, filter, center: neighborGraphCenter(), depth: depth.fade(), expansion: state.expansion });
  }

  function opaqueElements(): GraphElements {
    return withoutFadingNodes(currentElements());
  }

  function currentNav(): Nav {
    return {
      page: state.screen.views === 'both' ? state.screen.page.kind : 'table',
      tab: state.screen.tab,
      element: idAt(state.selected),
      row: selectedRowKey(),
      scope: state.scope,
      breadcrumb: state.breadcrumb.flatMap((index) => idAt(index) ?? []),
      type: state.type,
      filters: state.filters,
      graphReturnsToTable: session.tableReturn !== null,
    };
  }

  function applyNav(want: Nav): void {
    const find = (id: string | null): number => (id === null ? -1 : graphOf(state.doc).findIndex((obj) => elementId(obj) === id));
    history.restoring = true;
    try {
      send({ type: 'editNoticeClosed' });
      send({ type: 'tab', tab: want.tab });
      state.type = want.type;
      state.filters = want.filters;
      const scope = find(want.scope);
      setScope(scope < 0 ? null : scope);
      session.tableReturn = want.page === 'graph' && want.graphReturnsToTable ? session.tableReturn ?? tableReturnFromUrl(scopeAt(), want.tab) : null;
      const breadcrumb = want.breadcrumb.map((id) => find(id)).filter((index) => index >= 0);
      if (breadcrumb.join() !== state.breadcrumb.join()) {
        clearBreadcrumb();
        for (const index of breadcrumb) openNeighbors(index);
      }
      const index = find(want.element);
      const row = want.row === null || want.tab === 'document' ? undefined : rowsOf(want.tab, scopeAt()).find((row) => row.key === want.row);
      if (row) selectRow(row);
      else select(index < 0 ? null : index);
      if (state.screen.views === 'both' && state.screen.page.kind !== want.page) goToView(want.page);
      if (state.screen.page.kind === 'table') {
        if (row) session.tablePage?.showRow(row.key);
        else if (index >= 0) session.tablePage?.scrollToElement(index);
      }
    } finally {
      history.restoring = false;
    }
  }

  function setScope(index: number | null): void {
    if (scopeIndex(state.doc, idAt(index)) !== scopeAt()) startScope(index);
  }

  function startScope(index: number | null): void {
    record();
    session.tableReturn = null;
    state.scope = idAt(index);
    clearBreadcrumb();
    depth.forget();
    state.depthLimit = null;
    state.depthAuto = true;
    state.expansion = NO_EXPANSION;
  }

  function goToView(next: ViewName, popup = popupOfSelection()): void {
    if (next === 'table') {
      leavePackageGraph(true);
      send({ type: 'page', page: 'table' });
    } else send({ type: 'page', page: 'graph', popup });
    render();
    if (next === 'graph') onGraph(() => session.graph?.resize());
    else session.tablePage?.redraw();
  }

  function openPackageGraph(index: number): void {
    const { scope, depthLimit, depthAuto, expansion, breadcrumb, savedSelection, selected, picked, externalId } = state;
    const graphState: GraphState = { scope, depthLimit, depthAuto, expansion, breadcrumb, savedSelection, selected, picked, externalId };
    const view = session.pendingView ?? session.graph?.view() ?? null;
    session.pendingView = null;
    const backView = session.savedView;
    startScope(index);
    session.tableReturn = { to: state.scope, tab: state.screen.tab, root: state.doc.root, view, backView, graphState };
    state.report = null;
    state.externalId = null;
    state.selected = index;
    state.picked = [index];
    goToView('graph', 'none');
  }

  function leavePackageGraph(keepSelection: boolean): boolean {
    const saved = session.tableReturn;
    session.tableReturn = null;
    if (!saved || saved.to !== state.scope) return false;
    const { selected, picked, externalId } = state;
    record();
    if (saved.root === state.doc.root) {
      Object.assign(state, saved.graphState);
      session.savedView = saved.backView;
    } else {
      clearBreadcrumb();
      Object.assign(state, initialGraphState(saved.graphState.scope, null));
    }
    if (keepSelection) Object.assign(state, { selected, picked, externalId });
    depth.forget();
    state.report = null;
    session.pendingView = saved.view;
    return true;
  }

  function tableReturnFromUrl(scope: number | null, tab: TabId): TableReturn | null {
    return scope === null || state.screen.views !== 'both' ? null : { to: state.scope, tab, root: state.doc.root, view: null, backView: null, graphState: initialGraphState(null, scope) };
  }

  function returnToTable(): void {
    const tab = session.tableReturn?.tab;
    if (tab === undefined || !leavePackageGraph(false)) return;
    send({ type: 'tab', tab });
    goToView('table');
  }

  function clearFiltersThatHide(tab: GridTab, asked: (row: Row) => boolean): void {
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

  function selectRow(row: Row): void {
    select(row.index);
    state.selectedRow = { tab: state.screen.tab, key: row.key, selected: state.selected };
    render();
  }

  function openFinding(key: string, within: number | null): void {
    const row = rowsOf('vulnerabilities', null).find((row) => row.key === key);
    if (!row) return;
    if (within !== null) {
      setScope(within);
      state.tableSearch = { ...state.tableSearch, vulnerabilities: '' };
      state.filters = { ...state.filters, vulnerabilities: NO_FILTERS };
      if (state.query !== '' || state.type !== '') clearFilter();
    }
    send({ type: 'tab', tab: 'vulnerabilities' });
    clearFiltersThatHide('vulnerabilities', (row) => row.key === key);
    selectRow(row);
    session.tablePage?.showRow(key);
  }

  function showInTable(): void {
    leavePackageGraph(true);
    const selected = state.selected;
    const tab = selected === null ? undefined : tabAt(tableIndexOf(state.doc), selected);
    if (selected !== null && tab !== undefined) {
      send({ type: 'tab', tab });
      if (tab !== 'document') clearFiltersThatHide(tab, (row) => row.index === selected);
    }
    goToView('table');
    if (selected !== null) session.tablePage?.scrollToElement(selected);
  }

  function showInGraph(): void {
    const selected = state.selected;
    if (selected !== null && scopeAt() !== null && !draws(elementsOfScope(), selected)) setScope(null);
    goToView('graph');
  }

  function centerInGraph(index: number): void {
    const obj = graphOf(state.doc)[index];
    if (!obj) return;
    if (!draws(elementsOfScope(), index) && !draws(documentElements(state.doc, state.graphStyle), index)) {
      const other = state.graphStyle === 'simplified' ? 'full' : 'simplified';
      state.report = { kind: 'notDrawn', type: primaryType(obj), here: state.graphStyle, other: draws(graphElements(state.doc, { query: '', type: '' }, { graphStyle: other }), index) ? other : null };
      paint();
      return;
    }
    if (!draws(elementsOfScope(), index)) setScope(null);
    const center = neighborGraphCenter();
    if (center !== null && !draws(neighborElements(state.doc, center), index)) {
      record();
      clearBreadcrumb();
    }
    depth.forget();
    pinElement(index);
    if (!draws(currentElements(), index)) clearFilter();
    else render();
    onGraph(() => session.graph?.center(index));
  }

  function showMatch(step: 1 | -1): void {
    const filter = { query: state.query, type: state.type };
    const objects = graphOf(state.doc);
    const elements = neighborGraphCenter() === null ? elementsOfScope() : currentElements();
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
    state.report = { kind: 'found', at: place + 1, count: found.length, name: detailsLabel() };
    paint();
  }

  function goToIssue({ graphIndex, field }: IssuePlace): void {
    if (graphIndex === null && state.screen.views !== 'graph') {
      send({ type: 'tab', tab: 'document' });
      goToView('table');
      if (field !== null) session.tablePage?.focusRoot(field);
      return;
    }
    const index = graphIndex ?? tableIndexOf(state.doc).document;
    if (index === null) {
      state.report = { kind: 'rootNotDrawn' };
      paint();
      return;
    }
    const before = snapshot();
    history.undoStep = { before, recorded: false };
    try {
      select(index);
      if (state.screen.page.kind === 'table') showInTable();
      else centerInGraph(index);
      if (state.expansion !== before.expansion) record();
    } finally {
      history.undoStep = null;
    }
    if (graphIndex !== null && field !== null) focusField(field);
  }

  function pinElement(index: number): void {
    const limit = state.depthLimit;
    if (limit === null) return;
    const info = depthInfo();
    const whole = depthElements(state.doc, scopeAt(), state.graphStyle);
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

  function chooseGraphStyle(next: GraphStyle): void {
    if (state.graphStyle === next) return;
    record();
    state.graphStyle = next;
    if (neighborGraphCenter() === null) keepDrawnSelection();
    render();
  }

  function keepDrawnSelection(): void {
    if (state.externalId !== null) {
      const id = state.externalId;
      if (opaqueElements().nodes.some((node) => node.data.external === id)) return;
      clearSelection();
      return;
    }
    const selected = state.selected;
    if (selected === null) return;
    const elements = opaqueElements();
    if (elements.nodes.some((node) => node.data.index === selected)) return;
    if (elements.edges.some((edge) => edge.data.index === selected)) {
      setPopup('none');
      return;
    }
    clearSelection();
  }

  function clearSelection(): void {
    state.externalId = null;
    state.selected = null;
    state.picked = [];
    setPopup('none');
  }

  function select(index: number | null, origin: GraphSelectOrigin | 'table' = 'table', externalId?: string): void {
    state.report = null;
    state.selectedRow = null;
    if (index !== state.selected) send({ type: 'editNoticeClosed' });
    if (externalId) {
      state.externalId = externalId;
      state.selected = null;
      state.picked = [];
      setPopup('external');
      render();
      return;
    }
    state.externalId = null;
    if (origin === 'background' || index === null) {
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
      setPopup(state.selected !== null && graphOf(state.doc)[state.selected] !== undefined ? 'element' : 'none');
      render();
      return;
    }
    state.picked = [index];
    state.selected = index;
    if (origin === 'table') pinElement(index);
    if (origin === 'edge') setPopup('none');
    else if (origin === 'node') setPopup('element');
    else setPopup(popupOfSelection());
    render();
  }

  function applyBox(indexes: number[]): void {
    state.externalId = null;
    state.report = null;
    const unique = [...new Set(indexes)].filter((item) => item >= 0).sort((left, right) => left - right);
    state.picked = unique;
    if (state.selected === null || !unique.includes(state.selected)) {
      state.selected = unique[0] ?? null;
      setPopup('none');
    }
    render();
  }

  function openNeighbors(index: number): void {
    if (graphOf(state.doc)[index] === undefined) return;
    if (neighborGraphCenter() !== index) record();
    if (state.breadcrumb.length === 0) {
      state.savedSelection = state.selected;
      session.savedView = session.graph?.view() ?? null;
    }
    const known = state.breadcrumb.indexOf(index);
    if (known >= 0) state.breadcrumb = state.breadcrumb.slice(0, known + 1);
    else state.breadcrumb = [...state.breadcrumb, index];
    state.externalId = null;
    state.selected = index;
    state.picked = [index];
    setPopup('element');
    render();
  }

  function leaveTo(level: number): void {
    if (level >= state.breadcrumb.length) return;
    record();
    state.breadcrumb = state.breadcrumb.slice(0, Math.max(0, level));
    state.externalId = null;
    const center = neighborGraphCenter();
    if (center !== null) {
      state.selected = center;
      state.picked = [center];
      setPopup('element');
      render();
      return;
    }
    const saved = state.savedSelection;
    state.savedSelection = null;
    if (saved !== null && graphOf(state.doc)[saved] !== undefined) {
      state.selected = saved;
      state.picked = [saved];
      setPopup(popupOfSelection());
    } else clearSelection();
    session.pendingView = session.savedView;
    session.savedView = null;
    render();
  }

  function clearBreadcrumb(): void {
    state.breadcrumb = [];
    state.savedSelection = null;
    session.savedView = null;
  }

  function adopt(picked: number[], popup: PopupContent): void {
    clearBreadcrumb();
    state.externalId = null;
    state.picked = picked;
    state.selected = picked[0] ?? null;
    setPopup(popup);
  }

  function clearFilter(): void {
    record();
    state.query = '';
    state.type = '';
    showQuery();
    render();
  }

  function setQuery(query: string): void {
    if (query === state.query) return;
    record();
    state.query = query;
    render();
  }

  function findNext(query: string, step: 1 | -1): void {
    if (query !== state.query) record();
    state.query = query;
    render();
    if (state.screen.page.kind === 'graph') showMatch(step);
  }

  function chooseLayout(value: LayoutName): void {
    if (value !== state.layout) record();
    state.layout = value;
    render();
  }

  function setType(type: string): void {
    record();
    state.type = type;
    render();
  }

  function filterColumn(column: ColumnId, filter: ColumnFilter | null): void {
    const next = withFilter(state.filters[state.screen.tab] ?? NO_FILTERS, column, filter);
    state.filters = { ...state.filters, [state.screen.tab]: activeColumns(next).length > 0 ? next : NO_FILTERS };
    render();
  }

  function clearColumnFilters(): void {
    state.filters = { ...state.filters, [state.screen.tab]: NO_FILTERS };
    render();
  }

  function chooseScope(index: number): void {
    setScope(index);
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

  function showNewElement(): void {
    if (state.screen.page.kind !== 'table') return;
    showInTable();
    const made = state.selected;
    const key = made === null || state.screen.tab === 'document' ? undefined : rowsOf(state.screen.tab, scopeAt()).find((row) => row.index === made)?.key;
    if (key !== undefined) session.tablePage?.showRow(key);
  }

  function expand(index: number, link: ExpansionLink | null): void {
    record();
    state.expansion = expandMore(state.expansion, `n${index}`, link ?? undefined);
    render();
  }

  function goToRelated(index: number): void {
    goToIssue({ graphIndex: index, field: null });
  }

  function collapse(index: number): void {
    record();
    state.expansion = collapseAt(state.expansion, `n${index}`);
    const drawn = new Set(opaqueElements().nodes.map((node) => node.data.index));
    state.picked = state.picked.filter((picked) => drawn.has(picked));
    render();
  }

  return {
    record, undo, redo, neighborGraphCenter, detailsLabel, scopeAt, depthInfo, elementsOfScope, rowsOf, selectedRowKey, currentElements,
    currentNav, applyNav, goToView, openPackageGraph, returnToTable, selectRow, openFinding, showInTable, showInGraph, goToIssue, pinElement,
    tableSearch, toggleSort, chooseGraphStyle, keepDrawnSelection, select, applyBox, openNeighbors, leaveTo, clearBreadcrumb, adopt, clearFilter,
    setQuery, findNext, chooseLayout, setType, filterColumn, clearColumnFilters, chooseScope, clearScope, chooseType,
    showNewElement, expand, goToRelated, collapse,
  };
}
