import { isKindOf, primaryType } from './classify.ts';
import { elementId, type SpdxDocument } from './document.ts';
import { referenceOf, valueNode } from './index.ts';
import { groupBy, matchElements, nameOf, NOT_COMPARED, MAX_NESTING, propertiesText, sourceOf, type MatchKey, type ComparedRelationship, type ComparedDocument } from './diff-match.ts';
import { isNode, type Json, type JsonObject } from './json.ts';
import { overriddenClaims, vexFindings, type Finding, type VexStatement, type VexStatus } from './vex.ts';

export type Detail =
  | { kind: 'property'; key: string; before: readonly string[]; after: readonly string[] }
  | { kind: 'relationship'; change: 'added' | 'removed'; type: string; target: string }
  | { kind: 'vex'; vulnerability: string; before: VexStatus | null; after: VexStatus | null };

export interface DiffLine {
  sign: '+' | '-';
  text: string;
}

export function diffLineText(line: DiffLine): string {
  return `${line.sign} ${line.text}`;
}

export type Change =
  | { kind: 'added' }
  | { kind: 'removed' }
  | { kind: 'changed'; matchedBy: MatchKey | null; details: readonly Detail[] }
  | { kind: 'same'; matchedBy: MatchKey | null };

export type ChangeKind = Change['kind'];

export const MARKED_CHANGES = ['added', 'removed', 'changed'] as const satisfies readonly ChangeKind[];

export type MarkedChange = (typeof MARKED_CHANGES)[number];

type GraphPosition = number;
type EdgeKey = string;
type FindingKey = string;

export interface DiffSide {
  elements: ReadonlyMap<GraphPosition, Change>;
  edges: ReadonlyMap<EdgeKey, Change>;
  findings: ReadonlyMap<FindingKey, Change>;
}

export interface DocumentDiff {
  before: DiffSide;
  after: DiffSide;
  newPositionOf: ReadonlyMap<GraphPosition, GraphPosition>;
}

const SHOWN_FIRST = ['software_packageVersion', 'name'];
const EDGE_ENDS = new Set(['from', 'to', 'relationshipType']);

function byInterest(left: string, right: string): number {
  const rank = (key: string): number => (SHOWN_FIRST.includes(key) ? SHOWN_FIRST.indexOf(key) : SHOWN_FIRST.length);
  return rank(left) - rank(right) || (left < right ? -1 : 1);
}

function note(held: Map<number, Detail[]>, owner: number, detail: Detail): void {
  const list = held.get(owner);
  if (list) list.push(detail);
  else held.set(owner, [detail]);
}

function items(value: Json | undefined): readonly Json[] {
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}

type DocumentSide = 'before' | 'after';

function pairOff<T>(olds: readonly T[], news: readonly T[], keyOf: (value: T, side: DocumentSide) => string, paired?: (old: T, other: T) => void): [T[], T[]] {
  const waiting = groupBy(news, (value) => [keyOf(value, 'after')]);
  const unpaired = olds.filter((old) => {
    const other = waiting.get(keyOf(old, 'before'))?.shift();
    if (other === undefined) return true;
    paired?.(old, other);
    return false;
  });
  return [unpaired, [...waiting.values()].flat()];
}

const productOf = ({ product }: Finding): number | undefined => (product?.kind === 'element' ? product.index : undefined);

let last: { before: JsonObject; after: JsonObject; vex: readonly VexStatement[]; diff: DocumentDiff } | null = null;

export function diffDocuments(before: SpdxDocument, after: SpdxDocument, vex: readonly VexStatement[]): DocumentDiff {
  if (last?.before !== before.root || last.after !== after.root || last.vex !== vex) {
    last = { before: before.root, after: after.root, vex, diff: derive(sourceOf(before), sourceOf(after), vex) };
  }
  return last.diff;
}

function derive(before: ComparedDocument, after: ComparedDocument, vex: readonly VexStatement[]): DocumentDiff {
  const { match, matchedBy, removed, added, oldEdges, newEdges, canonicalBefore, canonicalAfter } = matchElements(before, after);
  const sources = { before, after };
  const canonicalTexts = { before: canonicalBefore, after: canonicalAfter };

  const label = (source: ComparedDocument, id: string): string => {
    const obj = source.graph[source.byId.get(id)?.[0] ?? -1];
    return (obj && nameOf(source, obj)) || id;
  };
  const shown = (source: ComparedDocument, value: Json, nesting = 0): string => {
    const id = referenceOf(value);
    if (id !== undefined) {
      const node = nesting < MAX_NESTING ? valueNode(source, id) : undefined;
      return node ? shown(source, node, nesting + 1) : label(source, id);
    }
    if (!isNode(value)) return JSON.stringify(value);
    return Object.keys(value).filter((key) => key !== 'type' && !NOT_COMPARED.has(key)).map((key) => items(value[key]).map((item) => shown(source, item, nesting)).join(', ')).join(' ');
  };
  const raw = (value: Json): string => referenceOf(value) ?? JSON.stringify(value);
  const propertyDetails = (old: JsonObject, obj: JsonObject, skip: ReadonlySet<string>): Detail[] =>
    [...new Set([...Object.keys(old), ...Object.keys(obj)])].filter((key) => !NOT_COMPARED.has(key) && !skip.has(key)).sort(byInterest).flatMap((key): Detail[] => {
      const [gone, came] = pairOff(items(old[key]), items(obj[key]), (value, side) => canonicalTexts[side](value));
      if (gone.length + came.length === 0) return [];
      const was = gone.map((value) => shown(before, value));
      const is = came.map((value) => shown(after, value));
      if (was.join('\n') !== is.join('\n')) return [{ kind: 'property', key, before: was, after: is }];
      return [{ kind: 'property', key, before: gone.map(raw), after: came.map(raw) }];
    });

  const edgeIdentity = (edge: ComparedRelationship, side: DocumentSide): string => `${edge.type}\n${canonicalTexts[side](edge.from)}\n${canonicalTexts[side](edge.to)}`;
  const edges = { before: new Map<string, Change>(), after: new Map<string, Change>() };
  const relations = new Map<number, Detail[]>();
  const noteRelation = (source: ComparedDocument, edge: ComparedRelationship, change: 'added' | 'removed', owner: number | undefined): void => {
    edges[change === 'added' ? 'after' : 'before'].set(edge.key, { kind: change });
    if (owner === undefined || isKindOf(primaryType(source.graph[edge.at] ?? {}), 'security_VulnAssessmentRelationship')) return;
    note(relations, owner, { kind: 'relationship', change, type: edge.type, target: label(source, edge.to) });
  };
  const wholeEdge = (edge: ComparedRelationship, side: DocumentSide): string => `${edgeIdentity(edge, side)}\n${propertiesText(sources[side].graph[edge.at] ?? {}, canonicalTexts[side], EDGE_ENDS)}`;
  const [oldRest, newRest] = pairOff(oldEdges, newEdges, wholeEdge, (_old, other) => edges.after.set(other.key, { kind: 'same', matchedBy: null }));
  const [goneEdges, cameEdges] = pairOff(oldRest, newRest, edgeIdentity, (old, other) => {
    edges.after.set(other.key, { kind: 'changed', matchedBy: null, details: propertyDetails(before.graph[old.at] ?? {}, after.graph[other.at] ?? {}, EDGE_ENDS) });
  });
  const noteRelations = (unpaired: readonly ComparedRelationship[], side: DocumentSide, others: readonly ComparedRelationship[], otherSide: DocumentSide, change: 'added' | 'removed', ownerOf: (id: string) => number | undefined): void => {
    if (unpaired.length === 0) return;
    const inOther = new Set(others.map((edge) => wholeEdge(edge, otherSide)));
    for (const edge of unpaired) noteRelation(sources[side], edge, change, inOther.has(wholeEdge(edge, side)) ? undefined : ownerOf(edge.from));
  };
  noteRelations(goneEdges, 'before', newEdges, 'after', 'removed', (id) => match.get(before.byId.get(id)?.[0] ?? -1));
  noteRelations(cameEdges, 'after', oldEdges, 'before', 'added', (id) => after.byId.get(id)?.[0]);
  for (const [held, list] of [[edges.before, oldEdges], [edges.after, newEdges]] as const) {
    for (const { key, repeatedKeys } of list) {
      const change = held.get(key);
      if (change) for (const copy of repeatedKeys) held.set(copy, change);
    }
  }

  const findings = { before: new Map<string, Change>(), after: new Map<string, Change>() };
  const statuses = new Map<number, Detail[]>();
  const findingIdentity = (nameOnly: boolean) => ({ element, vulnerability, product }: Finding, side: DocumentSide): string => {
    const id = (at: number): string => canonicalTexts[side](elementId(sources[side].graph[at] ?? {}) ?? '');
    const held = product === null ? '' : product.kind === 'element' ? id(product.index) : product.kind === 'external' ? product.id : product.label;
    return `${element === null || nameOnly ? vulnerability : id(element)}\n${held}`;
  };
  const statusOf = (finding: Finding | undefined): VexStatus | null => finding?.claims.at(-1)?.status ?? null;
  const noteStatus = (finding: Finding, owner: number | undefined, was: VexStatus | null, is: VexStatus | null): void => {
    if (owner !== undefined && was !== is) note(statuses, owner, { kind: 'vex', vulnerability: finding.vulnerability, before: was, after: is });
  };
  const textsOf = (finding: Finding): Record<'assessments' | 'justification' | 'details' | 'conflict', readonly string[]> => {
    const claim = finding.claims.at(-1);
    return { assessments: finding.assessments, justification: claim?.justification ? [claim.justification] : [], details: claim?.details ?? [], conflict: overriddenClaims(finding) };
  };
  const claimDetails = (old: Finding, finding: Finding): Detail[] => {
    const status: Detail = { kind: 'vex', vulnerability: finding.vulnerability, before: statusOf(old), after: statusOf(finding) };
    const was = textsOf(old);
    const is = textsOf(finding);
    const texts = (['assessments', 'justification', 'details', 'conflict'] as const).flatMap((key): Detail[] => {
      const [gone, came] = pairOff(was[key], is[key], (text) => text);
      return gone.length + came.length === 0 ? [] : [{ kind: 'property', key, before: gone, after: came }];
    });
    return status.before === status.after ? texts : [status, ...texts];
  };
  const compareFindings = (old: Finding, finding: Finding): void => {
    const details = claimDetails(old, finding);
    findings.after.set(finding.key, details.length === 0 ? { kind: 'same', matchedBy: null } : { kind: 'changed', matchedBy: null, details });
    noteStatus(finding, productOf(finding), statusOf(old), statusOf(finding));
  };
  const [oldFindings, newFindings] = pairOff(vexFindings(before.doc, vex).findings, vexFindings(after.doc, vex).findings, findingIdentity(false), compareFindings);
  const [goneFindings, cameFindings] = pairOff(oldFindings, newFindings, findingIdentity(true), compareFindings);
  for (const finding of goneFindings) {
    findings.before.set(finding.key, { kind: 'removed' });
    noteStatus(finding, match.get(productOf(finding) ?? -1), statusOf(finding), null);
  }
  for (const finding of cameFindings) {
    findings.after.set(finding.key, { kind: 'added' });
    noteStatus(finding, productOf(finding), null, statusOf(finding));
  }

  const elements = { before: new Map<number, Change>(), after: new Map<number, Change>() };
  for (const at of removed) elements.before.set(at, { kind: 'removed' });
  for (const at of added) elements.after.set(at, { kind: 'added' });
  for (const [old, at] of match) {
    const was = before.graph[old] ?? {};
    const is = after.graph[at] ?? {};
    const by = matchedBy.get(at) ?? null;
    const skip = new Set(isKindOf(primaryType(is), 'ElementCollection') ? ['element', ...(by === 'root' ? ['name'] : [])] : []);
    const details = [...propertyDetails(was, is, skip), ...relations.get(at) ?? [], ...statuses.get(at) ?? []];
    elements.after.set(at, details.length === 0 ? { kind: 'same', matchedBy: by } : { kind: 'changed', matchedBy: by, details });
  }
  return {
    before: { elements: elements.before, edges: edges.before, findings: findings.before },
    after: { elements: elements.after, edges: edges.after, findings: findings.after },
    newPositionOf: match,
  };
}
