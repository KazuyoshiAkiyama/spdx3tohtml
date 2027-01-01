import assert from 'node:assert/strict';
import { changesReadOnly, assignRelationships, createElement, createRelationship, removeProperty, renameElement, setProperty } from '../../src/model/edit.ts';
import { DocumentError, elementId, graphOf, parseDocument, withGraph, type SpdxDocument } from '../../src/model/document.ts';
import { elementsToDraw, scopeDepth } from '../today/drawn-graph.ts';
import type { Renames } from '../../src/model/edited-export.ts';
import { copyFragment, pasteFragment } from '../../src/model/fragment.ts';
import { documentIndex } from '../../src/model/index.ts';
import { inspect } from '../today/inspect.ts';
import { parseOpenVex } from '../../src/model/openvex.ts';
import { popupModel } from '../../src/model/popup.ts';
import { propertyCandidates } from '../../src/model/suggest.ts';
import { columnFacets, filterRows, viewRows } from '../today/table-view.ts';
import { NO_FILTERS, wholeText, type PropertyKeys } from '../../src/model/tables.ts';
import { GRID_TABS, type GridTab } from '../../src/model/tabs.ts';
import { NO_VEX, unmatchedProducts, type VexStatement } from '../../src/model/vex.ts';
import { indented } from '../fixture.ts';
import { chooseDelete, choosePaste, chooseRename, makeRandom, nextEdit } from '../random-edits.ts';
import { apply, CREATED_AT, type Answers, type Choose, type Edit, type Extra, type Open, type Step, type TableAsk } from './expected.ts';
import { checkModelConformance, validateDocument } from './validation.ts';
import { readOnlyAt } from '../today/classify.ts';
import { ancestorsOf } from '../today/depth.ts';
import { diffCounts, diffRows, elementChange } from '../today/diff-rows.ts';
import { deleteImpact, deleteReferrers, removeElementCascade } from '../today/edit.ts';
import { withNewCreationInfo } from '../today/edited-export.ts';
import { relatedOf } from '../today/popup.ts';
import { documentTabSections, scopeIndex, tabCounts, tabRows } from '../today/tables.ts';

function placesOf({ at, about, selected = [], target, places = [] }: { do: string; at?: number; about?: number; selected?: number[]; target?: number; places?: number[] }): number[] {
  return [...places, ...selected, ...[target, at, about].filter((place) => place !== undefined)];
}

type Today = Answers & { readonly doc: SpdxDocument; readonly nodes: readonly number[] };

interface State {
  doc: SpdxDocument;
  renames: Renames;
  nodes: readonly number[];
}

const NO_KEYS = Object.fromEntries(GRID_TABS.map((tab) => [tab, []])) as unknown as PropertyKeys;
const NODE = 'spdx3tohtmlNode';

// The nodes that a removal leaves. A mark goes with each element, because the removal also rewrites elements.
export function nodesLeft(doc: SpdxDocument, at: number, withReferrers: boolean, nodes: readonly number[]): number[] {
  const marked = withGraph(doc, graphOf(doc).map((obj, at) => ({ ...obj, [NODE]: at })));
  return graphOf(removeElementCascade(marked, at, withReferrers).document).map((obj) => nodes[Number(obj[NODE])] ?? -1);
}

export const statementsOf = ({ vex }: Extra): readonly VexStatement[] => vex?.flatMap(({ name, text }) => parseOpenVex(text, name)) ?? NO_VEX;

export function answersOf(first: SpdxDocument, extra: Extra = {}): Today {
  const vex = statementsOf(extra);
  const base = extra.before === undefined ? null : { name: 'before', doc: parseDocument(extra.before) };
  const start: State = { doc: first, renames: new Map(), nodes: graphOf(first).map((_, at) => at) };
  const states = [start];
  let now = 0;
  let known = start.nodes.length;
  const state = (): State => states[now] ?? start;
  const rows: Answers['rows'] = (tab, scope = null, keys = []) => (base ? diffRows(base, state().doc, tab, scope, keys, vex) : tabRows(state().doc, tab, scope, keys, vex));
  const seen = (tab: GridTab, { query = '', type = '', within = '', sort, filters = NO_FILTERS, scope, keys }: TableAsk) => viewRows(state().doc, rows(tab, scope, keys), { query, type, within, sort: sort ?? null, filters });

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
    offersScope(at) {
      const { doc } = state();
      return scopeIndex(doc, elementId(graphOf(doc)[at] ?? {}) ?? null) === at;
    },
    counts: (scope) => (base ? diffCounts(base, state().doc, scope, NO_KEYS, vex) : tabCounts(state().doc, scope, NO_KEYS, vex)),
    rows,
    view(tab, ask) {
      const { searched, rows: shown } = seen(tab, ask);
      return { searched: searched.map((row) => row.key), shown: shown.map((row) => row.key) };
    },
    facets: (tab, ask, column) => columnFacets(filterRows(seen(tab, ask).searched, ask.filters ?? NO_FILTERS, column), column),
    texts: (tab, ask, column) => seen(tab, ask).rows.map((row) => wholeText(row.cells()[column])),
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
    issues: () => ({ issues: validateDocument(state().doc), modelIssues: checkModelConformance(state().doc), hints: [] }),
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
      const left = edit.do === 'delete' ? nodesLeft(doc, edit.at, edit.withReferrers, nodes) : nodes;
      const added = Array.from({ length: graphOf(next.doc).length - left.length }, () => known++);
      states.splice(now + 1, Infinity, { renames, ...next, nodes: [...left, ...added] });
      now += 1;
      return true;
    },
    undo() { now = Math.max(0, now - 1); },
    redo() { now = Math.min(states.length - 1, now + 1); },
  };
}

export const openToday: Open = async (text, extra) => {
  try {
    return answersOf(parseDocument(text), extra);
  } catch (error) {
    // A document that is nested too deep overflows the stack here, and the kernel refuses it.
    if (error instanceof DocumentError || error instanceof RangeError) return null;
    throw error;
  }
};

const STEPS = 20;

export const chooseRun: Choose = ({ text }, seed) => {
  const [first, doc, random] = [answersOf(parseDocument(text)), answersOf(parseDocument(text)), makeRandom(seed)];
  const steps: Step[] = [];
  while (steps.length < STEPS) {
    const kind = random.int(10);
    const chosen = kind < 2 ? [chooseRename(doc.doc, random)]
      : kind < 4 ? [chooseDelete(doc.doc, random)]
      : kind < 5 ? [choosePaste(first.doc, doc.doc, random)]
      : nextEdit(doc.doc, random)?.applied.kept;
    if (!chosen) break;
    for (const edit of chosen) {
      if (!edit) continue;
      const nodes = placesOf(edit).map((at) => (edit.do === 'paste' && edit.of === 'first' ? at : doc.nodes[at] ?? -1));
      const step = { ...edit, nodes };
      apply(first, doc, step, steps.push(step));
    }
  }
  return [{ seed, steps }];
};
