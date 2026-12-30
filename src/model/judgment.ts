// The judgment of a user about one vulnerability in one package, and the edit that writes it as an assessment of the SPDX 3 Security profile.
import { classProperties, timestamp } from './catalog.ts';
import { listedTypes } from './classify.ts';
import { elementId, endpoints, graphOf, refIds, withGraph, type SpdxDocument } from './document.ts';
import { createElement, created, creationInfoValue, newSpdxId, relationshipObject, setProperty } from './edit.ts';
import { withKey } from './integrity.ts';
import { bareObject, str, type JsonObject } from './json.ts';
import { CVE, VEX_RELATIONSHIPS, type Statement } from './vex.ts';

export type Judgment = { notes: string } & (
  | { status: 'affected'; action: string }
  | { status: 'not_affected'; justification: string; impact: string }
  | { status: 'fixed' }
  | { status: 'under_investigation' });

export const JUSTIFICATIONS: readonly string[] = classProperties(VEX_RELATIONSHIPS.not_affected.type).find(({ key }) => key === 'security_justificationType')?.values ?? [];

// OpenVEX writes the same names with underscores.
export function knownJustification(name: string): string {
  const plain = (text: string): string => text.replaceAll('_', '').toLowerCase();
  return JUSTIFICATIONS.find((known) => plain(known) === plain(name)) ?? '';
}

export type JudgmentFailure = 'judgmentNeedsAction' | 'judgmentNeedsReason';

// Keeps what belongs to the status, or says what the status needs: SPDX requires the action, and VEX a reason for not_affected.
export function judgmentOf(said: Statement): Judgment | JudgmentFailure {
  const { status, justification } = said, [notes, impact, action] = [said.notes.trim(), said.impact.trim(), said.action.trim()];
  if (status === 'affected') return action === '' ? 'judgmentNeedsAction' : { status, notes, action };
  if (status === 'not_affected') return justification === '' && impact === '' ? 'judgmentNeedsReason' : { status, notes, justification, impact };
  return { status, notes };
}

const TEXTS = ['security_statusNotes', 'security_actionStatement', 'security_justificationType', 'security_impactStatement'] as const;

const textsOf = (judgment: Judgment): Partial<Record<(typeof TEXTS)[number], string>> => ({
  security_statusNotes: judgment.notes,
  ...(judgment.status === 'affected' && { security_actionStatement: judgment.action }),
  ...(judgment.status === 'not_affected' && { security_justificationType: judgment.justification, security_impactStatement: judgment.impact }),
});

const VEX_TYPES = Object.values(VEX_RELATIONSHIPS).map(({ type }) => type);

function judged(assessment: JsonObject, judgment: Judgment, now: string): JsonObject {
  const { type, relationshipType } = VEX_RELATIONSHIPS[judgment.status], texts = textsOf(judgment), listed = listedTypes(assessment).map((name) => (VEX_TYPES.includes(name) ? type : name));
  const next: JsonObject = Object.assign(bareObject(), assessment, { type: Array.isArray(assessment['type']) ? [...new Set(listed)] : type, relationshipType, security_modifiedTime: now });
  for (const key of TEXTS) {
    const value = texts[key] ?? '';
    if (value !== '' && value === str(assessment, key).trim()) continue;
    // The time of a text is that of the former one.
    delete next[`${key}Time`];
    if (value === '') delete next[key];
    else next[key] = value;
  }
  return next;
}

export interface JudgedPair {
  // The id of the vulnerability, which can be outside of the document, or the name of one that only an OpenVEX file has.
  vulnerability: { id: string } | { name: string };
  product: string;
  // The places in the graph of the assessments of the pair that change. Each has one `from`. Without one, the judgment is a new assessment.
  assessments: readonly number[];
}

interface Made { document: SpdxDocument; id: string }

// Gives the ids of the assessments that now have the judgment.
export function judge(doc: SpdxDocument, { vulnerability, product, assessments }: JudgedPair, judgment: Judgment, newId: () => string = () => newSpdxId(doc), now = timestamp()): { document: SpdxDocument; ids: string[] } {
  if (assessments.length === 0) {
    const { document, id: from } = 'id' in vulnerability ? { document: doc, id: vulnerability.id } : addVulnerability(doc, vulnerability.name, newId, now);
    const made = addAssessment(document, from, product, judgment, newId, now);
    return { document: made.document, ids: [made.id] };
  }
  return assessments.reduce<{ document: SpdxDocument; ids: string[] }>(({ document, ids }, at) => {
    const made = change(document, at, product, judgment, newId, now);
    return { document: made.document, ids: [...ids, made.id] };
  }, { document: doc, ids: [] });
}

function change(doc: SpdxDocument, at: number, product: string, judgment: Judgment, newId: () => string, now: string): Made {
  const graph = graphOf(doc), held = graph[at]!, id = elementId(held)!, others = [held['to'] ?? []].flat().filter((end) => refIds(end)[0] !== product);
  if (others.length === 0) return { document: withGraph(doc, graph.map((element) => (element === held ? judged(held, judgment, now) : element))), id };
  const left = withGraph(doc, graph.map((element) => (element === held ? withKey(held, 'to', others) : element))), kept = ['comment', 'suppliedBy', 'security_assessedElement'].filter((key) => typeof held[key] === 'string');
  const made = addAssessment(left, endpoints(held).from[0]!, product, judgment, newId, now, Object.fromEntries(kept.map((key) => [key, held[key]!])));
  const isRoot = (element: JsonObject): boolean => refIds(element['rootElement']).includes(id);
  return { ...made, document: withGraph(made.document, graphOf(made.document).map((element) => (isRoot(element) ? withKey(element, 'rootElement', [element['rootElement']!, made.id].flat()) : element))) };
}

function addAssessment(doc: SpdxDocument, from: string, product: string, judgment: Judgment, newId: () => string, now: string, more: JsonObject = {}): Made {
  const made = Object.assign(judged(relationshipObject({ from, to: [product], ...VEX_RELATIONSHIPS[judgment.status] }, creationInfoValue(doc), newId), judgment, now), more);
  return { document: created(withGraph(doc, [...graphOf(doc), made]), [made]), id: elementId(made)! };
}

function addVulnerability(doc: SpdxDocument, name: string, newId: () => string, now: string): Made {
  const added = createElement(doc, { type: 'security_Vulnerability', name, now }, newId), at = graphOf(added).length - 1;
  const document = CVE.test(name) ? setProperty(added, at, 'externalIdentifier', [{ type: 'ExternalIdentifier', externalIdentifierType: 'cve', identifier: name }]) : added;
  return { document, id: elementId(graphOf(document)[at]!)! };
}
