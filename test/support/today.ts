import assert from 'node:assert/strict';
import { changesReadOnly, assignRelationships, createElement, createRelationship, deleteImpact, deleteReferrers, removeElementCascade, removeProperty, renameElement, setProperty, type DeleteImpact } from '../../src/model/edit.ts';
import { readOnlyAt } from '../../src/model/classify.ts';
import { ancestorsOf } from '../../src/model/depth.ts';
import type { DiffLine } from '../../src/model/diff.ts';
import { diffCounts, diffRows, elementChange } from '../../src/model/diff-rows.ts';
import { graphOf, parseDocument, withGraph, type SpdxDocument } from '../../src/model/document.ts';
import { elementsToDraw, scopeDepth } from '../../src/model/drawn-graph.ts';
import { withNewCreationInfo, type Renames } from '../../src/model/edited-export.ts';
import { copyFragment, pasteFragment } from '../../src/model/fragment.ts';
import { documentIndex } from '../../src/model/index.ts';
import { inspect, type Inspected } from '../../src/model/inspect.ts';
import type { Json } from '../../src/model/json.ts';
import { parseOpenVex } from '../../src/model/openvex.ts';
import { popupModel, relatedOf, type RelatedKind, type RelatedList } from '../../src/model/popup.ts';
import type { GraphElements, GraphStyle } from '../../src/model/presentation.ts';
import { propertyCandidates, type Candidate } from '../../src/model/suggest.ts';
import { columnFacets, filterRows, viewRows } from '../../src/model/table-view.ts';
import { documentTabSections, NO_FILTERS, tabCounts, tabRows, type ColumnFilters, type ColumnId, type DocumentSection, type Facet, type PropertyKeys, type Row, type TableSort } from '../../src/model/tables.ts';
import type { GridTab, TabId } from '../../src/model/tabs.ts';
import type { Findings } from '../../src/model/validate.ts';
import { NO_VEX, unmatchedProducts, type UnmatchedProduct } from '../../src/model/vex.ts';
import { indented } from '../fixture.ts';
import { checkModelConformance, validateDocument } from './validation.ts';

// Every number that names an element is its place in @graph at that time.
export type Edit =
  | { do: 'create'; type: string; name: string; about?: number }
  | { do: 'relate'; from: string; to: string[]; relationshipType: string; type: string }
  | { do: 'assign'; selected: number[]; target: number; relationshipType: string; direction: 'out' | 'in' }
  | { do: 'delete'; at: number; withReferrers: boolean }
  // A new spdxId or @id renames the element.
  | { do: 'set'; at: number; key: string; value: Json }
  | { do: 'removeProperty'; at: number; key: string }
  | { do: 'paste'; text: string };

// The same elements by numbers that last: the places when the document was read, and then a number for each element that was added.
export type NumberedEdit = Edit & { nodes: number[] };

export function placesOf({ at, about, selected = [], target, places = [] }: { do: string; at?: number; about?: number; selected?: number[]; target?: number; places?: number[] }): number[] {
  return [...places, ...selected, ...[target, at, about].filter((place) => place !== undefined)];
}

export interface GraphAsk {
  style?: GraphStyle;
  scope?: number;
  center?: number;
  query?: string;
  type?: string;
  depth?: number;
  // The key is the place of a node, which can be followed by \0, 'in' or 'out', \0 and a relationship type.
  expanded?: Readonly<Record<string, number>>;
  pinned?: readonly number[];
}

export interface TableAsk {
  query?: string;
  type?: string;
  within?: string;
  sort?: TableSort;
  filters?: ColumnFilters;
}

export interface Details {
  inspected: Inspected | null;
  popup: ReturnType<typeof popupModel>;
  related: Record<RelatedKind, RelatedList>;
  change: readonly DiffLine[];
  removal: { impact: DeleteImpact; referrers: { index: number; keys: string[] }[] };
}

// What the page and the command ask of one open document. The kernel answers the same questions.
export interface Answers {
  size(): number;
  counts(scope: number | null, keys: PropertyKeys): Readonly<Record<TabId, number>>;
  rows(tab: GridTab, scope?: number | null, keys?: readonly string[]): readonly Row[];
  // The keys of the rows that the search finds, and of those that the filters leave.
  view(tab: GridTab, ask: TableAsk): { searched: readonly string[]; shown: readonly string[] };
  // The values of a column in the rows that the filters of the other columns leave.
  facets(tab: GridTab, ask: TableAsk, column: ColumnId): readonly Facet[];
  documentTab(): readonly DocumentSection[];
  details(at: number): Details;
  suggestions(type: string, key: string): readonly Candidate[];
  graph(ask: GraphAsk): GraphElements;
  ancestors(node: string, scope: number | null): readonly string[];
  issues(): Findings;
  unmatchedProducts(): readonly UnmatchedProduct[];
  exported(): string;
  // The export with the new CreationInfo, or null when the document is the one that was read.
  editedExport(now: Date, version: string): string | null;
  copy(places: readonly number[]): string;
  // Whether the edit was made. A refused one leaves nothing to undo.
  edit(edit: NumberedEdit): boolean;
  undo(): void;
  redo(): void;
}

export interface Extra {
  vex?: readonly { name: string; text: string }[];
  before?: string;
}

const CREATED_AT = '2026-01-01T00:00:00Z';

export type Today = Answers & { readonly doc: SpdxDocument; readonly nodes: readonly number[] };

interface State {
  doc: SpdxDocument;
  renames: Renames;
  nodes: readonly number[];
}

const NODE = 'spdx3tohtmlNode';

// The nodes that a removal leaves. A mark goes with each element, because the removal also rewrites elements.
function nodesLeft(doc: SpdxDocument, edit: Edit & { do: 'delete' }, nodes: readonly number[]): number[] {
  const marked = withGraph(doc, graphOf(doc).map((obj, at) => ({ ...obj, [NODE]: at })));
  return graphOf(removeElementCascade(marked, edit.at, edit.withReferrers).document).map((obj) => nodes[Number(obj[NODE])] ?? -1);
}

export function openToday(text: string, extra: Extra = {}): Today {
  const first = parseDocument(text);
  const vex = extra.vex?.flatMap((file) => parseOpenVex(file.text, file.name)) ?? NO_VEX;
  const base = extra.before === undefined ? null : { name: 'before', doc: parseDocument(extra.before) };
  const start: State = { doc: first, renames: new Map(), nodes: graphOf(first).map((_, at) => at) };
  const states = [start];
  let now = 0;
  let known = start.nodes.length;
  const state = (): State => states[now] ?? start;
  const rows: Answers['rows'] = (tab, scope = null, keys = []) => (base ? diffRows(base, state().doc, tab, scope, keys, vex) : tabRows(state().doc, tab, scope, keys, vex));
  const seen = (tab: GridTab, { query = '', type = '', within = '', sort, filters = NO_FILTERS }: TableAsk) => viewRows(state().doc, rows(tab), { query, type, within, sort: sort ?? null, filters });

  function edited(edit: Edit): { doc: SpdxDocument; renames?: Renames } | null {
    const { doc, renames } = state();
    const unlessReadOnly = (at: number, next: SpdxDocument) => (changesReadOnly(doc, next, at) ? null : { doc: next });
    switch (edit.do) {
      case 'create':
        return { doc: createElement(doc, { type: edit.type, name: edit.name, now: CREATED_AT, ...(edit.about === undefined ? {} : { about: edit.about }) }) };
      case 'relate':
        return { doc: createRelationship(doc, edit) };
      case 'assign':
        return { doc: assignRelationships(doc, edit).document };
      case 'delete':
        return readOnlyAt(doc, edit.at) ? null : { doc: removeElementCascade(doc, edit.at, edit.withReferrers).document };
      case 'set': {
        if ((edit.key !== 'spdxId' && edit.key !== '@id') || typeof edit.value !== 'string') return unlessReadOnly(edit.at, setProperty(doc, edit.at, edit.key, edit.value));
        const renamed = renameElement(doc, edit.at, edit.key, edit.value, renames);
        return changesReadOnly(doc, renamed.document, edit.at) ? null : { doc: renamed.document, renames: renamed.renames };
      }
      case 'removeProperty':
        return unlessReadOnly(edit.at, removeProperty(doc, edit.at, edit.key));
      case 'paste': {
        const pasted = pasteFragment(doc, edit.text);
        return 'refused' in pasted ? null : { doc: pasted.document };
      }
    }
  }

  return {
    get doc() { return state().doc; },
    get nodes() { return state().nodes; },
    size: () => graphOf(state().doc).length,
    counts: (scope, keys) => (base ? diffCounts(base, state().doc, scope, keys, vex) : tabCounts(state().doc, scope, keys, vex)),
    rows,
    view(tab, ask) {
      const { searched, rows: shown } = seen(tab, ask);
      return { searched: searched.map((row) => row.key), shown: shown.map((row) => row.key) };
    },
    facets: (tab, ask, column) => columnFacets(filterRows(seen(tab, ask).searched, ask.filters ?? NO_FILTERS, column), column),
    documentTab: () => documentTabSections(state().doc),
    details(at) {
      const { doc } = state();
      const source = documentIndex(doc);
      return {
        inspected: inspect(source, at, null),
        popup: popupModel(doc, at),
        related: { referencedBy: relatedOf(source, at, 'referencedBy'), references: relatedOf(source, at, 'references') },
        change: base ? elementChange(base, doc, vex, at) : [],
        removal: { impact: deleteImpact(doc, at), referrers: deleteReferrers(doc, at) },
      };
    },
    suggestions: (type, key) => propertyCandidates(state().doc, type, key),
    graph: ({ style = 'simplified', scope = null, center = null, query = '', type = '', depth = null, expanded = {}, pinned = [] }) => elementsToDraw({
      doc: state().doc, scope, graphStyle: style, center, depth, filter: { query, type },
      expansion: { counts: new Map(Object.entries(expanded).map(([node, count]) => [`n${node}`, count])), pinned: new Set(pinned.map((at) => `n${at}`)) },
    }),
    ancestors: (node, scope) => ancestorsOf(scopeDepth(state().doc, scope, 'simplified'), node),
    issues: () => ({ issues: validateDocument(state().doc), modelIssues: checkModelConformance(state().doc) }),
    unmatchedProducts() {
      const unmatched = unmatchedProducts(vex);
      for (const obj of graphOf(state().doc)) unmatched.add(obj);
      return unmatched.products();
    },
    exported: () => indented(state().doc),
    editedExport(at, version) {
      const result = withNewCreationInfo(first, state().doc, { now: at, version, renames: state().renames });
      return result && indented(result.document);
    },
    copy: (places) => copyFragment(state().doc, places).text,
    edit(edit) {
      const { doc, renames, nodes } = state();
      if (edit.do !== 'paste') assert.deepEqual(edit.nodes, placesOf(edit).map((at) => nodes[at]), 'the nodes are those of the places');
      const next = edited(edit);
      if (next === null || next.doc === doc) return false;
      const left = edit.do === 'delete' ? nodesLeft(doc, edit, nodes) : nodes;
      const added = Array.from({ length: graphOf(next.doc).length - left.length }, () => known++);
      states.splice(now + 1, Infinity, { renames, ...next, nodes: [...left, ...added] });
      now += 1;
      return true;
    },
    undo() { now = Math.max(0, now - 1); },
    redo() { now = Math.min(states.length - 1, now + 1); },
  };
}
