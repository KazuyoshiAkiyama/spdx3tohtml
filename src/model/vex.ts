import { isKindOf, primaryType } from './classify.ts';
import { elementId, endpoints, type SpdxDocument } from './document.ts';
import { documentIndex, identifiersOf, PACKAGE_URL_TYPES, referenceOf } from './index.ts';
import { isNode, type JsonObject } from './json.ts';

const VEX_STATUSES = ['affected', 'under_investigation', 'fixed', 'not_affected'] as const;

export type VexStatus = (typeof VEX_STATUSES)[number];

export interface VexProduct {
  label: string;
  purls: readonly string[];
}

export interface VexStatement {
  source: string;
  vulnerability: string;
  aliases: readonly string[];
  status: VexStatus;
  products: readonly VexProduct[];
  justification: string;
  details: readonly string[];
}

export const NO_VEX: readonly VexStatement[] = [];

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

interface Claim {
  source: string | null;
  status: VexStatus;
  justification: string;
  details: readonly string[];
}

type Product = { kind: 'element'; index: number } | { kind: 'outside'; id: string } | { kind: 'unmatched'; label: string };

export interface Finding {
  key: string;
  vulnerability: string;
  element: number | null;
  product: Product | null;
  claims: readonly Claim[];
  assessments: readonly string[];
}

export const SPDX_SOURCE = 'SPDX';

export function overriddenClaims({ claims }: Finding): string[] {
  const last = claims.at(-1);
  return claims.filter(({ status }) => status !== last?.status).map(({ status, source }) => `${status} · ${source ?? SPDX_SOURCE}`);
}

export interface VexFacts {
  findings: readonly Finding[];
  badges: ReadonlyMap<number, readonly { status: VexStatus; count: number }[]>;
  // The findings of each package or other product, the most severe status first.
  byProduct: ReadonlyMap<number, readonly Finding[]>;
}

const VEX_CLASSES: Readonly<Record<string, VexStatus>> = {
  security_VexAffectedVulnAssessmentRelationship: 'affected',
  security_VexUnderInvestigationVulnAssessmentRelationship: 'under_investigation',
  security_VexFixedVulnAssessmentRelationship: 'fixed',
  security_VexNotAffectedVulnAssessmentRelationship: 'not_affected',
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

function str(obj: JsonObject, key: string): string {
  const value = obj[key];
  return typeof value === 'string' ? value : '';
}

const CVE = /^CVE-\d{4}-\d{4,}$/;

interface Named {
  at: number;
  names: readonly string[];
  cves: readonly string[];
}

function nearestCves(statements: readonly VexStatement[], vulnerabilities: readonly Named[]): (name: string) => { cves: string[]; others: string[] } {
  const linked = new Map<string, Set<string>>();
  const link = (from: string, to: string): void => {
    const held = linked.get(from) ?? new Set<string>();
    linked.set(from, held.add(to));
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
  if (product.kind === 'outside') return `o${product.id}`;
  return product.label === '' ? `n${unlabelled}` : `u${purlKey(product.label) ?? product.label}`;
}

const factsByRoot = new WeakMap<JsonObject, WeakMap<readonly VexStatement[], VexFacts>>();

export function vexFacts(doc: SpdxDocument, statements: readonly VexStatement[] = NO_VEX): VexFacts {
  const byStatements = factsByRoot.get(doc.root) ?? new WeakMap<readonly VexStatement[], VexFacts>();
  factsByRoot.set(doc.root, byStatements);
  const known = byStatements.get(statements);
  if (known) return known;
  const built = deriveFacts(doc, statements);
  byStatements.set(statements, built);
  return built;
}

interface Pair {
  element: number | null;
  product: Product | null;
  claims: Claim[];
  assessments: string[];
}

interface Slot {
  label: string;
  elements: number[];
  pairs: Map<string, Pair>;
}

function deriveFacts(doc: SpdxDocument, statements: readonly VexStatement[]): VexFacts {
  const index = documentIndex(doc);
  const { graph, byId, relationships } = index;
  const packages = new Map<string, number[]>();
  const vulnerabilities: Named[] = [];
  const slots: Slot[] = [];
  const slotOfName = new Map<string, Slot>();
  const slotOfCve = new Map<string, Slot>();
  const slotOfElement = new Map<number, Slot>();
  const labels = new Map<number, string>();
  const slotOutside = new Map<string, Slot>();
  const addSlot = (label: string): Slot => {
    const slot: Slot = { label, elements: [], pairs: new Map() };
    slots.push(slot);
    return slot;
  };
  graph.forEach((obj, at) => {
    const type = primaryType(obj);
    if (isKindOf(type, 'software_Package')) {
      for (const key of [str(obj, 'software_packageUrl'), ...identifiersOf(index, obj['externalIdentifier'], PACKAGE_URL_TYPES)].map(purlKey)) {
        if (key === null) continue;
        const held = packages.get(key) ?? [];
        if (!held.includes(at)) packages.set(key, [...held, at]);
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
    const joined = known.cves.length > 0 ? cves.map((cve) => slotOfCve.get(cve)) : known.others.filter((other) => other !== name).map((other) => slotOfName.get(other));
    const slot = joined.find((held) => held !== undefined) ?? addSlot(labels.get(at) ?? '');
    slot.elements.push(at);
    slotOfElement.set(at, slot);
    for (const cve of cves) if (!slotOfCve.has(cve)) slotOfCve.set(cve, slot);
    for (const held of [...names, ...cves]) if (!slotOfName.has(held)) slotOfName.set(held, slot);
  }

  const pairOf = (slot: Slot, product: Product, element = slot.elements[0] ?? null): Pair => {
    const key = productKey(product, slot.pairs.size);
    const held = slot.pairs.get(key) ?? { element, product, claims: [], assessments: [] };
    slot.pairs.set(key, held);
    return held;
  };
  const pairAt = (id: string, product: Product): Pair | undefined => {
    const at = byId.get(id)?.[0];
    const slot = at === undefined ? slotOutside.get(id) ?? addSlot(id) : slotOfElement.get(at);
    if (at === undefined && slot) slotOutside.set(id, slot);
    return slot && pairOf(slot, product, at);
  };
  const productOf = (id: string): Product => {
    const at = byId.get(id)?.[0];
    return at === undefined ? { kind: 'outside', id } : { kind: 'element', index: at };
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
    const status = Object.entries(VEX_CLASSES).find(([name]) => isKindOf(type, name))?.[1];
    const assess = Object.entries(ASSESSMENTS).find(([name]) => isKindOf(type, name))?.[1];
    if (status === undefined && assess === undefined) continue;
    const spdx: Claim | null = status === undefined ? null : {
      source: null,
      status,
      justification: str(obj, 'security_justificationType'),
      details: ['security_statusNotes', 'security_impactStatement', 'security_actionStatement'].map((key) => str(obj, key)).filter((line) => line !== ''),
    };
    for (const id of from) {
      for (const target of to) {
        const held = pairAt(id, productOf(target));
        if (spdx) held?.claims.push(spdx);
        if (assess) held?.assessments.push(assess(obj));
      }
    }
  }

  const slotNamed = (name: string): Slot => {
    const slot = slotOfName.get(name) ?? addSlot(name);
    slotOfName.set(name, slot);
    return slot;
  };
  const slotsOf = (name: string): Set<Slot> => {
    const { cves, others } = nearest(name);
    const held = others.flatMap((other) => slotOfName.get(other) ?? []);
    if (cves.length > 0) return new Set([...cves.map(slotNamed), ...held]);
    return new Set(held.length > 0 ? held : [slotNamed(name)]);
  };

  for (const statement of statements) {
    const claimed = slotsOf(statement.vulnerability);
    const made: Claim = { source: statement.source, status: statement.status, justification: statement.justification, details: statement.details };
    for (const product of statement.products) {
      const matched = [...new Set(product.purls.flatMap((purl) => packages.get(purlKey(purl) ?? '') ?? []))];
      for (const slot of claimed) {
        if (matched.length === 0) pairOf(slot, { kind: 'unmatched', label: product.label }).claims.push(made);
        for (const index of matched) pairOf(slot, { kind: 'element', index }).claims.push(made);
      }
    }
  }

  const findings: Finding[] = [];
  const tally = new Map<number, Map<VexStatus, number>>();
  for (const slot of slots) {
    const pairs = [...slot.pairs.values()];
    const paired = new Set(pairs.map((pair) => pair.element));
    const alone = slot.elements.filter((element) => !paired.has(element)).map((element): Pair => ({ element, product: null, claims: [], assessments: [] }));
    for (const { element, product, claims, assessments } of [...pairs, ...alone]) {
      findings.push({ key: String(findings.length), vulnerability: labels.get(element ?? -1) ?? slot.label, element, product, claims, assessments });
      const last = claims.at(-1);
      if (product?.kind !== 'element' || !last) continue;
      const held = tally.get(product.index) ?? new Map<VexStatus, number>();
      held.set(last.status, (held.get(last.status) ?? 0) + 1);
      tally.set(product.index, held);
    }
  }
  const badges = new Map([...tally].map(([index, held]) => [index, VEX_STATUSES.flatMap((status) => (held.has(status) ? [{ status, count: held.get(status) ?? 0 }] : []))]));
  const byProduct = new Map<number, Finding[]>();
  for (const finding of findings) {
    if (finding.product?.kind !== 'element') continue;
    const held = byProduct.get(finding.product.index) ?? [];
    held.push(finding);
    byProduct.set(finding.product.index, held);
  }
  const severity = ({ claims }: Finding): number => {
    const last = claims.at(-1);
    return last ? VEX_STATUSES.indexOf(last.status) : VEX_STATUSES.length;
  };
  for (const held of byProduct.values()) held.sort((left, right) => severity(left) - severity(right));
  return { findings, badges, byProduct };
}

export interface UnmatchedProduct {
  source: string;
  label: string;
}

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
