import { elementId, graphOf, isRelationship, type SpdxDocument } from '../model/document.ts';
import { withoutGhosts, type DepthInfo, type Expansion } from '../model/depth.ts';
import { primaryType } from '../model/classify.ts';
import type { CanvasKind, GraphElements } from '../model/presentation.ts';
import { nodeLabel } from '../model/tabs.ts';
import { sceneElements, scopeDepth, scopedElements } from '../model/scene.ts';
import type { Renames } from '../model/stamp.ts';
import type { VexStatement } from '../model/vex.ts';
import { diffRows, type DiffBase } from '../model/diff-rows.ts';
import { scopeIndex, tabRows, type ColumnFilters, type PropertyKeys, type Row, type TableSort } from '../model/tables.ts';
import type { GridTab, TabId } from '../model/tabs.ts';
import type { Lang } from '../html/page.ts';
import { text } from './i18n.ts';
import type { PaneKey } from './node-actions.ts';
import type { GraphBinding, GraphView } from './graph-binding.ts';
import { cardWanted, type Card, type Screen } from './screen.ts';
import type { LayoutName } from './shell.ts';
import type { Report } from './report.ts';
import type { TablePage } from './table-page.ts';

const HISTORY_LIMIT = 100;

export const NO_FILTERS: ColumnFilters = {};

export interface PageState {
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
  layout: LayoutName;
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

export type GraphShown = Pick<PageState, 'scope' | 'depthLimit' | 'depthAuto' | 'expansion' | 'trail' | 'savedSelection' | 'selected' | 'picked' | 'externalId'>;

export type JumpReturn = { to: string | null; tab: TabId; root: SpdxDocument['root']; view: GraphView | null; backView: GraphView | null; shown: GraphShown };

type Snapshot = Pick<PageState, 'doc' | 'query' | 'type' | 'scope' | 'layout' | 'canvas' | 'depthLimit' | 'depthAuto' | 'expansion' | 'trail' | 'savedSelection' | 'selected' | 'entry' | 'picked' | 'externalId' | 'renames'> & { card: Card };

export interface Session {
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

export interface UndoHistory {
  undoStack: Snapshot[];
  redoStack: Snapshot[];
  restoring: boolean;
  jump: { before: Snapshot; recorded: boolean } | null;
}

interface CommandPort {
  state: Omit<PageState, 'screen'> & { readonly screen: Screen };
  session: Session;
  history: UndoHistory;
  base: DiffBase | null;
  propertyKeysOf: PropertyKeys;
  vex: readonly VexStatement[];
  depth: { fade(): number | null; forget(): void };
  setCard(card: Card): void;
  render(): void;
  showQuery(): void;
  applyTyped(): void;
}

export function pageCommands({ state, session, history, base, propertyKeysOf, vex, depth, setCard, render, showQuery, applyTyped }: CommandPort) {
  function cardOfSelection(): Card {
    if (state.externalId !== null) return 'outside';
    const obj = state.selected === null ? undefined : graphOf(state.doc)[state.selected];
    return obj !== undefined && !isRelationship(obj) ? 'element' : 'none';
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

  function idAt(index: number | null): string | null {
    const obj = index === null ? undefined : graphOf(state.doc)[index];
    return (obj ? elementId(obj) : undefined) ?? null;
  }

  function rowsOf(tab: GridTab, scope: number | null): readonly Row[] {
    return base ? diffRows(base, state.doc, tab, scope, propertyKeysOf[tab], vex) : tabRows(state.doc, tab, scope, propertyKeysOf[tab], vex);
  }

  function shownEntry(): string | null {
    return state.entry?.tab === state.screen.tab && state.entry.selected === state.selected ? state.entry.key : null;
  }

  function currentElements(): GraphElements {
    const filter = { query: state.query, type: state.type };
    return sceneElements({ doc: state.doc, scope: scopeAt(), canvas: state.canvas, filter, center: detailOf(), depth: depth.fade(), expansion: state.expansion });
  }

  function clearElements(): GraphElements {
    return withoutGhosts(currentElements());
  }

  function rowsBehind(index: number): number {
    return state.screen.tab === 'document' ? 0 : rowsOf(state.screen.tab, scopeAt()).filter((row) => row.index === index).length;
  }

  return { cardOfSelection, snapshot, record, undo, redo, detailOf, sideLabel, scopeAt, depthInfo, elementsOfScope, idAt, rowsOf, shownEntry, currentElements, clearElements, rowsBehind };
}
