import type { Change, Detail } from './diff.ts';
import { detailsOfClaim, overriddenClaims, type Finding, type VexStatus } from './vex.ts';

export type DocumentSide = 'before' | 'after';

export function groupBy<T>(values: Iterable<T>, keysOf: (value: T) => readonly string[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const value of values) {
    for (const key of new Set(keysOf(value))) {
      const group = groups.get(key);
      if (group) group.push(value);
      else groups.set(key, [value]);
    }
  }
  return groups;
}

export function pairOff<T>(olds: readonly T[], news: readonly T[], keyOf: (value: T, side: DocumentSide) => string, paired?: (old: T, other: T) => void): [T[], T[]] {
  const waiting = groupBy(news, (value) => [keyOf(value, 'after')]);
  const unpaired = olds.filter((old) => {
    const other = waiting.get(keyOf(old, 'before'))?.shift();
    if (other === undefined) return true;
    paired?.(old, other);
    return false;
  });
  return [unpaired, [...waiting.values()].flat()];
}

type VexDetail = Extract<Detail, { kind: 'vex' }>;

const productOf = ({ product }: Finding): number | undefined => (product?.kind === 'element' ? product.index : undefined);
const statusOf = (finding: Finding | undefined): VexStatus | null => finding?.claims.at(-1)?.status ?? null;

function textsOf(finding: Finding): Record<'assessments' | 'justification' | 'details' | 'conflict', readonly string[]> {
  const claim = finding.claims.at(-1);
  return { assessments: finding.assessments, justification: claim?.justification ? [claim.justification] : [], details: claim ? detailsOfClaim(claim) : [], conflict: overriddenClaims(finding) };
}

function claimDetails(old: Finding, finding: Finding): Detail[] {
  const status: Detail = { kind: 'vex', vulnerability: finding.vulnerability, before: statusOf(old), after: statusOf(finding) };
  const was = textsOf(old);
  const is = textsOf(finding);
  const texts = (['assessments', 'justification', 'details', 'conflict'] as const).flatMap((key): Detail[] => {
    const [gone, came] = pairOff(was[key], is[key], (text) => text);
    return gone.length + came.length === 0 ? [] : [{ kind: 'property', key, before: gone, after: came }];
  });
  return status.before === status.after ? texts : [status, ...texts];
}

// idText is the canonical text of the id of an element. The statuses are the changes that each product in the new document notes.
export function compareFindings(before: readonly Finding[], after: readonly Finding[], idText: (at: number, side: DocumentSide) => string, newPositionOf: (at: number) => number | undefined) {
  const findings = { before: new Map<string, Change>(), after: new Map<string, Change>() };
  const statuses = new Map<number, VexDetail[]>();
  const identity = (nameOnly: boolean) => ({ element, vulnerability, product }: Finding, side: DocumentSide): string => {
    const held = product === null ? '' : product.kind === 'element' ? idText(product.index, side) : product.kind === 'external' ? product.id : product.label;
    return `${element === null || nameOnly ? vulnerability : idText(element, side)}\n${held}`;
  };
  const noteStatus = (finding: Finding, owner: number | undefined, was: VexStatus | null, is: VexStatus | null): void => {
    if (owner === undefined || was === is) return;
    const noted = statuses.get(owner) ?? [];
    statuses.set(owner, noted);
    noted.push({ kind: 'vex', vulnerability: finding.vulnerability, before: was, after: is });
  };
  const compare = (old: Finding, finding: Finding): void => {
    const details = claimDetails(old, finding);
    findings.after.set(finding.key, details.length === 0 ? { kind: 'same', matchedBy: null } : { kind: 'changed', matchedBy: null, details });
    noteStatus(finding, productOf(finding), statusOf(old), statusOf(finding));
  };
  const [oldRest, newRest] = pairOff(before, after, identity(false), compare);
  const [gone, came] = pairOff(oldRest, newRest, identity(true), compare);
  for (const finding of gone) {
    findings.before.set(finding.key, { kind: 'removed' });
    const product = productOf(finding);
    noteStatus(finding, product === undefined ? undefined : newPositionOf(product), statusOf(finding), null);
  }
  for (const finding of came) {
    findings.after.set(finding.key, { kind: 'added' });
    noteStatus(finding, productOf(finding), null, statusOf(finding));
  }
  return { findings, statuses };
}
