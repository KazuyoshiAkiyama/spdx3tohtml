import { isKindOf, primaryType } from './classify.ts';
import { elementId, type SpdxDocument } from './document.ts';
import { groupBy, isObject, matchElements, nameOf, NOT_COMPARED, MAX_NESTING, propertiesText, sourceOf, type Basis, type Canon, type Edge, type Source } from './diff-match.ts';
import type { Json, JsonObject } from './json.ts';
import { vexFacts, type Finding, type VexStatement, type VexStatus } from './vex.ts';

export type { Basis };

export type Detail =
  | { kind: 'property'; key: string; before: readonly string[]; after: readonly string[] }
  | { kind: 'relationship'; change: 'added' | 'removed'; type: string; target: string }
  | { kind: 'vex'; vulnerability: string; before: VexStatus | null; after: VexStatus | null };

export type Change =
  | { kind: 'added' }
  | { kind: 'removed' }
  | { kind: 'changed'; basis: Basis | null; details: readonly Detail[] }
  | { kind: 'same'; basis: Basis | null };

export type ChangeKind = Change['kind'];

type GraphPosition = number;
type EdgeKey = string;
type FindingKey = string;

export interface Side {
  elements: ReadonlyMap<GraphPosition, Change>;
  edges: ReadonlyMap<EdgeKey, Change>;
  findings: ReadonlyMap<FindingKey, Change>;
}

export interface DocumentDiff {
  before: Side;
  after: Side;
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

function multisetDifference<T>(left: readonly T[], right: readonly T[], keyOf: (value: T, side: 'left' | 'right') => string): [T[], T[]] {
  const waiting = groupBy(right, (value) => [keyOf(value, 'right')]);
  const alone = left.filter((value) => waiting.get(keyOf(value, 'left'))?.shift() === undefined);
  return [alone, [...waiting.values()].flat()];
}

let last: { before: JsonObject; after: JsonObject; vex: readonly VexStatement[]; diff: DocumentDiff } | null = null;

export function diffDocuments(before: SpdxDocument, after: SpdxDocument, vex: readonly VexStatement[]): DocumentDiff {
  if (last?.before !== before.root || last.after !== after.root || last.vex !== vex) {
    last = { before: before.root, after: after.root, vex, diff: derive(sourceOf(before), sourceOf(after), vex) };
  }
  return last.diff;
}

function derive(before: Source, after: Source, vex: readonly VexStatement[]): DocumentDiff {
  const { match, basis, removed, added, oldEdges, newEdges, canonBefore, canonAfter } = matchElements(before, after);

  const label = (source: Source, id: string): string => {
    const obj = source.graph[source.byId.get(id)?.[0] ?? -1];
    return (obj && nameOf(obj)) || id;
  };
  const shown = (source: Source, value: Json, nesting = 0): string => {
    if (typeof value === 'string') {
      const node = value.startsWith('_:') && nesting < MAX_NESTING ? source.graph[source.byId.get(value)?.[0] ?? -1] : undefined;
      return node ? shown(source, node, nesting + 1) : label(source, value);
    }
    if (!isObject(value)) return JSON.stringify(value);
    return Object.keys(value).filter((key) => key !== 'type' && key !== '@id' && key !== 'creationInfo').map((key) => items(value[key]).map((item) => shown(source, item, nesting)).join(', ')).join(' ');
  };
  const raw = (value: Json): string => (typeof value === 'string' ? value : JSON.stringify(value));
  const propertyDetails = (old: JsonObject, obj: JsonObject, skip: ReadonlySet<string>): Detail[] =>
    [...new Set([...Object.keys(old), ...Object.keys(obj)])].filter((key) => !NOT_COMPARED.has(key) && !skip.has(key)).sort(byInterest).flatMap((key): Detail[] => {
      const [gone, came] = multisetDifference(items(old[key]), items(obj[key]), (value, side) => (side === 'left' ? canonBefore : canonAfter)(value));
      if (gone.length + came.length === 0) return [];
      const was = gone.map((value) => shown(before, value));
      const is = came.map((value) => shown(after, value));
      if (was.join('\n') !== is.join('\n')) return [{ kind: 'property', key, before: was, after: is }];
      return [{ kind: 'property', key, before: gone.map(raw), after: came.map(raw) }];
    });

  const edgeIdentity = (edge: Edge, canon: Canon): string => `${edge.type}\n${canon(edge.from)}\n${canon(edge.to)}`;
  const edges = { before: new Map<string, Change>(), after: new Map<string, Change>() };
  const relations = new Map<number, Detail[]>();
  const noteRelation = (source: Source, edge: Edge, change: 'added' | 'removed', owner: number | undefined): void => {
    edges[change === 'added' ? 'after' : 'before'].set(edge.key, { kind: change });
    if (owner === undefined || isKindOf(primaryType(source.graph[edge.at] ?? {}), 'security_VulnAssessmentRelationship')) return;
    note(relations, owner, { kind: 'relationship', change, type: edge.type, target: label(source, edge.to) });
  };
  const edgeDetail = (edge: Edge, source: Source, canon: Canon): string => propertiesText(source.graph[edge.at] ?? {}, canon, EDGE_ENDS);
  const pairEdges = (olds: readonly Edge[], news: readonly Edge[], more: typeof edgeDetail, paired: (old: Edge, other: Edge) => void): [Edge[], Edge[]] => {
    const waiting = groupBy(news, (edge) => [`${edgeIdentity(edge, canonAfter)}\n${more(edge, after, canonAfter)}`]);
    const alone = olds.filter((old) => {
      const group = waiting.get(`${edgeIdentity(old, canonBefore)}\n${more(old, before, canonBefore)}`);
      const other = group?.pop();
      if (other) paired(old, other);
      return other === undefined;
    });
    return [alone, [...waiting.values()].flat()];
  };
  const [oldRest, newRest] = pairEdges(oldEdges, newEdges, edgeDetail, (_old, other) => edges.after.set(other.key, { kind: 'same', basis: null }));
  const [goneEdges, cameEdges] = pairEdges(oldRest, newRest, () => '', (old, other) => {
    edges.after.set(other.key, { kind: 'changed', basis: null, details: propertyDetails(before.graph[old.at] ?? {}, after.graph[other.at] ?? {}, EDGE_ENDS) });
  });
  for (const edge of goneEdges) noteRelation(before, edge, 'removed', match.get(before.byId.get(edge.from)?.[0] ?? -1));
  for (const edge of cameEdges) noteRelation(after, edge, 'added', after.byId.get(edge.from)?.[0]);
  for (const [held, list] of [[edges.before, oldEdges], [edges.after, newEdges]] as const) {
    for (const { key, copies } of list) {
      const change = held.get(key);
      if (change) for (const copy of copies) held.set(copy, change);
    }
  }

  const findings = { before: new Map<string, Change>(), after: new Map<string, Change>() };
  const statuses = new Map<number, Detail[]>();
  const findingIdentity = (source: Source, canon: Canon, { element, vulnerability, product }: Finding, nameOnly: boolean): string => {
    const id = (at: number): string => canon(elementId(source.graph[at] ?? {}) ?? '');
    const held = product === null ? '' : product.kind === 'element' ? id(product.index) : product.kind === 'outside' ? product.id : product.label;
    return `${element === null || nameOnly ? vulnerability : id(element)}\n${held}`;
  };
  const statusOf = (finding: Finding | undefined): VexStatus | null => finding?.claims.at(-1)?.status ?? null;
  const noteStatus = (finding: Finding, owner: number | undefined, was: VexStatus | null, is: VexStatus | null): void => {
    if (owner !== undefined && was !== is) note(statuses, owner, { kind: 'vex', vulnerability: finding.vulnerability, before: was, after: is });
  };
  const textsOf = (finding: Finding): Record<'assessments' | 'justification' | 'details', readonly string[]> => {
    const claim = finding.claims.at(-1);
    return { assessments: finding.assessments, justification: claim?.justification ? [claim.justification] : [], details: claim?.details ?? [] };
  };
  const claimDetails = (old: Finding, finding: Finding): Detail[] => {
    const status: Detail = { kind: 'vex', vulnerability: finding.vulnerability, before: statusOf(old), after: statusOf(finding) };
    const was = textsOf(old);
    const is = textsOf(finding);
    const texts = (['assessments', 'justification', 'details'] as const).flatMap((key): Detail[] => {
      const [gone, came] = multisetDifference(was[key], is[key], (text) => text);
      return gone.length + came.length === 0 ? [] : [{ kind: 'property', key, before: gone, after: came }];
    });
    return status.before === status.after ? texts : [status, ...texts];
  };
  const pairFindings = (olds: readonly Finding[], news: readonly Finding[], nameOnly: boolean): [Finding[], Finding[]] => {
    const waiting = groupBy(news, (finding) => [findingIdentity(after, canonAfter, finding, nameOnly)]);
    const alone = olds.filter((old) => {
      const finding = waiting.get(findingIdentity(before, canonBefore, old, nameOnly))?.shift();
      if (!finding) return true;
      const details = claimDetails(old, finding);
      findings.after.set(finding.key, details.length === 0 ? { kind: 'same', basis: null } : { kind: 'changed', basis: null, details });
      noteStatus(finding, finding.product?.kind === 'element' ? finding.product.index : undefined, statusOf(old), statusOf(finding));
      return false;
    });
    return [alone, [...waiting.values()].flat()];
  };
  const [oldFindings, newFindings] = pairFindings(vexFacts(before.doc, vex).findings, vexFacts(after.doc, vex).findings, false);
  const [goneFindings, cameFindings] = pairFindings(oldFindings, newFindings, true);
  for (const finding of goneFindings) {
    findings.before.set(finding.key, { kind: 'removed' });
    noteStatus(finding, finding.product?.kind === 'element' ? match.get(finding.product.index) : undefined, statusOf(finding), null);
  }
  for (const finding of cameFindings) {
    findings.after.set(finding.key, { kind: 'added' });
    noteStatus(finding, finding.product?.kind === 'element' ? finding.product.index : undefined, null, statusOf(finding));
  }

  const elements = { before: new Map<number, Change>(), after: new Map<number, Change>() };
  for (const at of removed) elements.before.set(at, { kind: 'removed' });
  for (const at of added) elements.after.set(at, { kind: 'added' });
  for (const [old, at] of match) {
    const was = before.graph[old] ?? {};
    const is = after.graph[at] ?? {};
    const by = basis.get(at) ?? null;
    const skip = new Set(isKindOf(primaryType(is), 'ElementCollection') ? ['element', ...(by === 'root' ? ['name'] : [])] : []);
    const details = [...propertyDetails(was, is, skip), ...relations.get(at) ?? [], ...statuses.get(at) ?? []];
    elements.after.set(at, details.length === 0 ? { kind: 'same', basis: by } : { kind: 'changed', basis: by, details });
  }
  return {
    before: { elements: elements.before, edges: edges.before, findings: findings.before },
    after: { elements: elements.after, edges: edges.after, findings: findings.after },
    newPositionOf: match,
  };
}
