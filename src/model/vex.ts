import { isKindOf, primaryType } from './classify.ts';
import { elementId, endpoints, type SpdxDocument } from './document.ts';
import { EDITED_WITH } from './edited-export.ts';
import { documentIndex, identifiersOf, inlineOrReferencedNodes, PACKAGE_URL_TYPES, referenceOf, type DocumentIndex } from './index.ts';
import { isNode, str, type JsonObject } from './json.ts';

export const VEX_STATUSES = ['affected', 'under_investigation', 'fixed', 'not_affected'] as const;

export type VexStatus = (typeof VEX_STATUSES)[number];

export interface VexProduct {
  label: string;
  purls: readonly string[];
}

// What a claim says, with '' for what it does not say.
export interface Statement {
  status: VexStatus;
  justification: string;
  notes: string;
  impact: string;
  action: string;
}

export interface VexStatement extends Statement {
  source: string;
  vulnerability: string;
  aliases: readonly string[];
  products: readonly VexProduct[];
  // When it was made or last updated, or ''.
  time: string;
}

export const NO_VEX: readonly VexStatement[] = [];
export const NOT_JUDGED: ReadonlySet<string> = new Set();

export interface PurlParts {
  path: string;
  version: string;
  qualifiersAndSubpath: string;
}

export function purlParts(purl: string): PurlParts | null {
  const [, named = '', rest = ''] = /^pkg:\/*([^#?]*)(.*)$/is.exec(purl) ?? [];
  const at = named.lastIndexOf('@');
  try {
    const [type, ...names] = (at < 0 ? named : named.slice(0, at)).split('/').filter((part) => part !== '').map((part) => encodeURIComponent(decodeURIComponent(part).toLowerCase()));
    if (type === undefined || names.length === 0) return null;
    return { path: `pkg:${[type, ...names].join('/')}`, version: at < 0 ? '' : decodeURIComponent(named.slice(at + 1)), qualifiersAndSubpath: rest };
  } catch {
    return null;
  }
}

export function purlKey(purl: string): string | null {
  const parts = purlParts(purl);
  return parts === null || parts.version === '' ? null : `${parts.path}@${parts.version}`;
}

interface Claim extends Statement {
  source: string | null;
  // The place in the graph of its assessment, or null for a claim of an OpenVEX file.
  at: number | null;
  // When it was made, as Date.parse gives it. NaN if nothing says it, and also for an assessment that this tool did not edit.
  time: number;
}

const INSTANT = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/i;
const instant = (time: string): number => (INSTANT.test(time) ? Date.parse(time) : NaN);

export const detailsOfClaim = ({ notes, impact, action }: Statement): string[] => [notes, impact, action].filter((line) => line !== '');

type Product = { kind: 'element'; index: number } | { kind: 'external'; id: string } | { kind: 'unmatched'; label: string };

export interface Finding {
  key: string;
  // The same for all findings of one vulnerability, and of no other: `groupLabel` reads it. A new vulnerability with one of its names can change it.
  group: string;
  vulnerability: string;
  element: number | null;
  // The id by which the document names a vulnerability that it does not have.
  outsideId: string | null;
  product: Product | null;
  claims: readonly Claim[];
  assessments: readonly string[];
}

// The main name of the vulnerability, after the number that tells those with one name apart.
export const groupLabel = (group: string): string => group.slice(group.indexOf(' ') + 1);

export const SPDX_SOURCE = 'SPDX';

export function overriddenClaims({ claims }: Finding): string[] {
  const last = claims.at(-1);
  return claims.filter(({ status }) => status !== last?.status).map(({ status, source }) => `${status} · ${source ?? SPDX_SOURCE}`);
}

export interface VexFindings {
  findings: readonly Finding[];
  badges: ReadonlyMap<number, readonly { status: VexStatus; count: number }[]>;
  // The findings of each package or other product, the most severe status first.
  byProduct: ReadonlyMap<number, readonly Finding[]>;
}

export const VEX_RELATIONSHIPS: Readonly<Record<VexStatus, { type: string; relationshipType: string }>> = {
  affected: { type: 'security_VexAffectedVulnAssessmentRelationship', relationshipType: 'affects' },
  under_investigation: { type: 'security_VexUnderInvestigationVulnAssessmentRelationship', relationshipType: 'underInvestigationFor' },
  fixed: { type: 'security_VexFixedVulnAssessmentRelationship', relationshipType: 'fixedIn' },
  not_affected: { type: 'security_VexNotAffectedVulnAssessmentRelationship', relationshipType: 'doesNotAffect' },
};

const ASSESSMENTS: Readonly<Record<string, (obj: JsonObject) => string>> = {
  security_CvssV2VulnAssessmentRelationship: (obj) => said('CVSS v2', obj['security_score'], obj['security_severity']),
  security_CvssV3VulnAssessmentRelationship: (obj) => said('CVSS v3', obj['security_score'], obj['security_severity']),
  security_CvssV4VulnAssessmentRelationship: (obj) => said('CVSS v4', obj['security_score'], obj['security_severity']),
  security_EpssVulnAssessmentRelationship: (obj) => said('EPSS', obj['security_probability'], obj['security_percentile'] === undefined ? undefined : `percentile ${String(obj['security_percentile'])}`),
  security_SsvcVulnAssessmentRelationship: (obj) => said('SSVC', obj['security_decisionType']),
  security_ExploitCatalogVulnAssessmentRelationship: (obj) => said('Exploit catalog', obj['security_catalogType'], obj['security_exploited'] === undefined ? undefined : obj['security_exploited'] ? 'exploited' : 'not exploited'),
};

function said(...parts: unknown[]): string {
  return parts.filter((part) => typeof part === 'string' || typeof part === 'number').join(' ');
}

export const CVE = /^CVE-\d{4}-\d{4,}$/;

interface Named {
  at: number;
  names: readonly string[];
  cves: readonly string[];
}

function nearestCves(statements: readonly VexStatement[], vulnerabilities: readonly Named[]): (name: string) => { cves: string[]; others: string[] } {
  const linked = new Map<string, Set<string>>();
  const link = (from: string, to: string): void => {
    const existing = linked.get(from) ?? new Set<string>();
    linked.set(from, existing.add(to));
  };
  for (const { vulnerability, aliases } of statements) {
    for (const alias of aliases) {
      link(vulnerability, alias);
      link(alias, vulnerability);
    }
  }
  for (const { names: [name], cves } of vulnerabilities) {
    if (name !== undefined && linked.has(name)) for (const cve of cves) link(name, cve);
  }
  return (name) => {
    const others: string[] = [];
    const seen = new Set([name]);
    for (let near = [name]; near.length > 0;) {
      const cves = near.filter((found) => CVE.test(found));
      if (cves.length > 0) return { cves, others: [name] };
      others.push(...near);
      near = [...new Set(near.flatMap((found) => [...linked.get(found) ?? []]))].filter((found) => !seen.has(found));
      for (const found of near) seen.add(found);
    }
    return { cves: [], others };
  };
}

function productKey(product: Product, unlabelled: number): string {
  if (product.kind === 'element') return `e${product.index}`;
  if (product.kind === 'external') return `o${product.id}`;
  return product.label === '' ? `n${unlabelled}` : `u${purlKey(product.label) ?? product.label}`;
}

const findingsByRoot = new WeakMap<JsonObject, WeakMap<readonly VexStatement[], VexFindings>>();

// `judged` has the ids of the assessments that a user judged on this page.
export function vexFindings(doc: SpdxDocument, statements: readonly VexStatement[] = NO_VEX, judged: ReadonlySet<string> = NOT_JUDGED): VexFindings {
  if (judged.size > 0) return deriveFindings(doc, statements, judged);
  const byStatements = findingsByRoot.get(doc.root) ?? new WeakMap<readonly VexStatement[], VexFindings>();
  findingsByRoot.set(doc.root, byStatements);
  const known = byStatements.get(statements);
  if (known) return known;
  const built = deriveFindings(doc, statements, judged);
  byStatements.set(statements, built);
  return built;
}

interface Pair {
  element: number | null;
  product: Product | null;
  claims: Claim[];
  assessments: string[];
}

interface VulnerabilityGroup {
  label: string;
  outsideId: string | null;
  elements: number[];
  pairs: Map<string, Pair>;
}

// Whether the CreationInfo of the element says that this tool edited it.
const isEdited = (index: DocumentIndex, obj: JsonObject): boolean => inlineOrReferencedNodes(index, obj['creationInfo']).some((info) => str(info, 'comment').startsWith(EDITED_WITH));

// The last claim counts. The claims of OpenVEX files come after those of the document, but a judgment that this tool wrote comes after the last claim that is not newer than it. One of this page, whose time is Infinity, comes after all.
function inForce(claims: readonly Claim[]): Claim[] {
  const own = claims.filter(({ at }) => at !== null), stated = claims.filter(({ at }) => at === null);
  const placeOf = ({ time }: Claim): number => (time === Infinity ? stated.length : stated.reduce((place, claim, at) => (claim.time <= time ? at + 1 : place), 0));
  return [...own.filter((claim) => placeOf(claim) === 0), ...stated.flatMap((claim, at) => [claim, ...own.filter((judgment) => placeOf(judgment) === at + 1)])];
}

function deriveFindings(doc: SpdxDocument, statements: readonly VexStatement[], judged: ReadonlySet<string>): VexFindings {
  const index = documentIndex(doc);
  const { graph, byId, relationships } = index;
  const packages = new Map<string, number[]>();
  const vulnerabilities: Named[] = [];
  const groups: VulnerabilityGroup[] = [];
  const groupOfName = new Map<string, VulnerabilityGroup>();
  const groupOfCve = new Map<string, VulnerabilityGroup>();
  const groupOfElement = new Map<number, VulnerabilityGroup>();
  const labels = new Map<number, string>();
  const groupOfExternalId = new Map<string, VulnerabilityGroup>();
  const addGroup = (label: string, outsideId: string | null = null): VulnerabilityGroup => {
    const group: VulnerabilityGroup = { label, outsideId, elements: [], pairs: new Map() };
    groups.push(group);
    return group;
  };
  graph.forEach((obj, at) => {
    const type = primaryType(obj);
    if (isKindOf(type, 'software_Package')) {
      for (const key of [str(obj, 'software_packageUrl'), ...identifiersOf(index, obj['externalIdentifier'], PACKAGE_URL_TYPES)].map(purlKey)) {
        if (key === null) continue;
        const existing = packages.get(key) ?? [];
        if (!existing.includes(at)) packages.set(key, [...existing, at]);
      }
    }
    if (!isKindOf(type, 'security_Vulnerability')) return;
    const names = [str(obj, 'name'), ...identifiersOf(index, obj['externalIdentifier'], ['cve'])].filter((name) => name !== '');
    vulnerabilities.push({ at, names, cves: names.filter((name) => CVE.test(name)) });
    labels.set(at, names[0] ?? elementId(obj) ?? '');
  });

  const nearest = nearestCves(statements, vulnerabilities);
  for (const { at, names, cves: own } of vulnerabilities) {
    const [name] = names;
    const known = own.length === 0 && name !== undefined ? nearest(name) : { cves: own, others: [] };
    const cves = own.length > 0 || known.cves.length === 1 ? known.cves : [];
    const joined = known.cves.length > 0 ? cves.map((cve) => groupOfCve.get(cve)) : known.others.filter((other) => other !== name).map((other) => groupOfName.get(other));
    const group = joined.find((existing) => existing !== undefined) ?? addGroup(labels.get(at) ?? '');
    group.elements.push(at);
    groupOfElement.set(at, group);
    for (const cve of cves) if (!groupOfCve.has(cve)) groupOfCve.set(cve, group);
    for (const existing of [...names, ...cves]) if (!groupOfName.has(existing)) groupOfName.set(existing, group);
  }

  const pairOf = (group: VulnerabilityGroup, product: Product, element = group.elements[0] ?? null): Pair => {
    const key = productKey(product, group.pairs.size);
    const existing = group.pairs.get(key) ?? { element, product, claims: [], assessments: [] };
    group.pairs.set(key, existing);
    return existing;
  };
  const pairAt = (id: string, product: Product): Pair | undefined => {
    const at = byId.get(id)?.[0];
    const group = at === undefined ? groupOfExternalId.get(id) ?? addGroup(id, id) : groupOfElement.get(at);
    if (at === undefined && group) groupOfExternalId.set(id, group);
    return group && pairOf(group, product, at);
  };
  const productOf = (id: string): Product => {
    const at = byId.get(id)?.[0];
    return at === undefined ? { kind: 'external', id } : { kind: 'element', index: at };
  };

  for (const at of relationships) {
    const obj = graph[at];
    if (!obj) continue;
    const { from, to } = endpoints(obj);
    if (obj['relationshipType'] === 'hasAssociatedVulnerability') {
      for (const id of to) for (const owner of from) pairAt(id, productOf(owner));
      continue;
    }
    const type = primaryType(obj);
    if (!isKindOf(type, 'security_VulnAssessmentRelationship') || str(obj, 'security_withdrawnTime') !== '') continue;
    const status = VEX_STATUSES.find((name) => isKindOf(type, VEX_RELATIONSHIPS[name].type));
    const assess = Object.entries(ASSESSMENTS).find(([name]) => isKindOf(type, name))?.[1];
    if (status === undefined && assess === undefined) continue;
    const spdx: Claim | null = status === undefined ? null : {
      source: null,
      at,
      time: judged.has(elementId(obj) ?? '') ? Infinity : isEdited(index, obj) ? instant(str(obj, 'security_modifiedTime')) : NaN,
      status,
      justification: str(obj, 'security_justificationType'),
      notes: str(obj, 'security_statusNotes'),
      impact: str(obj, 'security_impactStatement'),
      action: str(obj, 'security_actionStatement'),
    };
    for (const id of from) {
      for (const target of to) {
        const existing = pairAt(id, productOf(target));
        if (spdx) existing?.claims.push(spdx);
        if (assess) existing?.assessments.push(assess(obj));
      }
    }
  }

  const groupNamed = (name: string): VulnerabilityGroup => {
    const group = groupOfName.get(name) ?? addGroup(name);
    groupOfName.set(name, group);
    return group;
  };
  const groupsOf = (name: string): Set<VulnerabilityGroup> => {
    const { cves, others } = nearest(name);
    const existing = others.flatMap((other) => groupOfName.get(other) ?? []);
    if (cves.length > 0) return new Set([...cves.map(groupNamed), ...existing]);
    return new Set(existing.length > 0 ? existing : [groupNamed(name)]);
  };

  for (const statement of statements) {
    const claimed = groupsOf(statement.vulnerability), { source, status, justification, notes, impact, action } = statement;
    const made: Claim = { source, at: null, time: instant(statement.time), status, justification, notes, impact, action };
    for (const product of statement.products) {
      const matched = [...new Set(product.purls.flatMap((purl) => packages.get(purlKey(purl) ?? '') ?? []))];
      for (const group of claimed) {
        if (matched.length === 0) pairOf(group, { kind: 'unmatched', label: product.label }).claims.push(made);
        for (const index of matched) pairOf(group, { kind: 'element', index }).claims.push(made);
      }
    }
  }

  const findings: Finding[] = [];
  const tally = new Map<number, Map<VexStatus, number>>();
  const sameLabel = new Map<string, number>();
  for (const group of groups) {
    const nth = (sameLabel.get(group.label) ?? 0) + 1, id = `${nth} ${group.label}`;
    sameLabel.set(group.label, nth);
    const pairs = Array.from(group.pairs.values(), (pair) => ({ ...pair, claims: inForce(pair.claims) }));
    const paired = new Set(pairs.map((pair) => pair.element));
    const alone = group.elements.filter((element) => !paired.has(element)).map((element): Pair => ({ element, product: null, claims: [], assessments: [] }));
    for (const { element, product, claims, assessments } of [...pairs, ...alone]) {
      findings.push({ key: String(findings.length), group: id, vulnerability: labels.get(element ?? -1) ?? group.label, element, outsideId: group.outsideId, product, claims, assessments });
      const last = claims.at(-1);
      if (product?.kind !== 'element' || !last) continue;
      const existing = tally.get(product.index) ?? new Map<VexStatus, number>();
      existing.set(last.status, (existing.get(last.status) ?? 0) + 1);
      tally.set(product.index, existing);
    }
  }
  const badges = new Map([...tally].map(([index, existing]) => [index, VEX_STATUSES.flatMap((status) => (existing.has(status) ? [{ status, count: existing.get(status) ?? 0 }] : []))]));
  const byProduct = new Map<number, Finding[]>();
  for (const finding of findings) {
    if (finding.product?.kind !== 'element') continue;
    const existing = byProduct.get(finding.product.index) ?? [];
    existing.push(finding);
    byProduct.set(finding.product.index, existing);
  }
  const severity = ({ claims }: Finding): number => {
    const last = claims.at(-1);
    return last ? VEX_STATUSES.indexOf(last.status) : VEX_STATUSES.length;
  };
  for (const existing of byProduct.values()) existing.sort((left, right) => severity(left) - severity(right));
  return { findings, badges, byProduct };
}

export interface UnmatchedProduct {
  source: string;
  label: string;
}

// What unmatchedProducts reads, the identifiers before the packages that refer to them.
export const PACKAGES_READ = {
  classes: ['ExternalIdentifier', 'software_Package'],
  properties: ['type', 'spdxId', '@id', 'externalIdentifierType', 'identifier', 'externalIdentifier', 'software_packageUrl'],
} as const;

export function unmatchedProducts(statements: readonly VexStatement[]): { add(obj: JsonObject): void; products(): UnmatchedProduct[] } {
  const named = new Set(statements.flatMap(({ products }) => products.flatMap(({ purls }) => purls.flatMap((purl) => purlKey(purl) ?? []))));
  const found = new Set<string>();
  const matchedKeyById = new Map<string, string>();
  // Millions of loose id strings would double the --vex memory, so full batches wait as JSON text.
  const pendingBatches: string[] = [];
  let pending: string[] = [];
  const namedKey = (purl: string): string | null => {
    const key = purlKey(purl);
    return key !== null && named.has(key) ? key : null;
  };
  const identifierKey = (item: JsonObject): string | null => (PACKAGE_URL_TYPES.includes(str(item, 'externalIdentifierType')) ? namedKey(str(item, 'identifier')) : null);
  const keep = (key: string | null | undefined): void => {
    if (key) found.add(key);
  };
  return {
    add(obj) {
      if (named.size === 0) return;
      const id = elementId(obj);
      if (id !== undefined && !matchedKeyById.has(id) && obj['externalIdentifierType'] !== undefined) {
        const key = identifierKey(obj);
        if (key !== null) matchedKeyById.set(id, key);
      }
      if (!isKindOf(primaryType(obj), 'software_Package')) return;
      keep(namedKey(str(obj, 'software_packageUrl')));
      const value = obj['externalIdentifier'];
      for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
        const reference = referenceOf(item);
        if (reference === undefined) keep(isNode(item) ? identifierKey(item) : null);
        else if (matchedKeyById.has(reference)) keep(matchedKeyById.get(reference));
        else if (pending.push(reference) === 4096) {
          pendingBatches.push(JSON.stringify(pending));
          pending = [];
        }
      }
    },
    products: () => {
      for (const text of [...pendingBatches, JSON.stringify(pending)]) {
        for (const reference of JSON.parse(text) as string[]) keep(matchedKeyById.get(reference));
      }
      return statements.flatMap(({ source, products }) => products
        .filter(({ purls }) => !purls.some((purl) => found.has(purlKey(purl) ?? '')))
        .map(({ label }) => ({ source, label })));
    },
  };
}
