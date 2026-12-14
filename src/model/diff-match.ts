import { isKindOf, primaryType } from './classify.ts';
import { elementId, endpoints, isRelationship, refIds, type SpdxDocument } from './document.ts';
import { documentIndex } from './index.ts';
import type { Json, JsonObject } from './json.ts';
import { purlParts, type PurlParts } from './vex.ts';

export type Basis = 'spdxId' | 'packageUrl' | 'name' | 'root';

export const NOT_COMPARED = new Set(['spdxId', '@id', 'creationInfo']);
// Blank nodes and relationships can name each other, and without a limit a small document takes minutes.
export const MAX_NESTING = 6;

export interface Source {
  doc: SpdxDocument;
  graph: readonly JsonObject[];
  byId: ReadonlyMap<string, readonly number[]>;
  root: number | null;
}

function str(obj: JsonObject | undefined, key: string): string {
  const value = obj?.[key];
  return typeof value === 'string' ? value : '';
}

export function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function sourceOf(doc: SpdxDocument): Source {
  const { graph, byId } = documentIndex(doc);
  const document = graph.find((obj) => isKindOf(primaryType(obj), 'SpdxDocument'));
  const roots = refIds(document?.['rootElement']).flatMap((id) => byId.get(id)?.[0] ?? []);
  const [root] = roots;
  return { doc, graph, byId, root: roots.length === 1 && root !== undefined && isKindOf(primaryType(graph[root] ?? {}), 'ElementCollection') ? root : null };
}

// A blank node has no identity outside its document.
function compared(obj: JsonObject): boolean {
  const type = primaryType(obj);
  const id = elementId(obj);
  const identified = id === undefined ? nameOf(obj) !== '' : !id.startsWith('_:');
  return identified && !isRelationship(obj) && !isKindOf(type, 'SpdxDocument') && !isKindOf(type, 'CreationInfo');
}

export function nameOf(obj: JsonObject): string {
  const name = str(obj, 'name') || str(obj, 'simplelicensing_licenseExpression');
  if (name !== '') return name;
  const known = obj['externalIdentifier'];
  return (Array.isArray(known) ? known : []).filter(isObject).map((item) => str(item, 'identifier')).find((id) => id !== '') ?? '';
}

function purls(obj: JsonObject): string[] {
  const known = obj['externalIdentifier'];
  const named = (Array.isArray(known) ? known : []).filter(isObject).filter((item) => str(item, 'externalIdentifierType') === 'packageUrl');
  return [str(obj, 'software_packageUrl'), ...named.map((item) => str(item, 'identifier'))].filter((purl) => purl !== '');
}

export type Canon = (value: Json) => string;

// JSON-LD arrays have no order, so the items are sorted.
function canonOf(source: Source, sameAs: (id: string) => string): Canon {
  const open = new Set<string>();
  const canon: Canon = (value) => {
    if (typeof value === 'string') {
      const node = source.graph[source.byId.get(value)?.[0] ?? -1];
      if (node && isKindOf(primaryType(node), 'SpdxDocument')) return '"document"';
      const link = node !== undefined && isRelationship(node);
      if (node === undefined || (!link && !value.startsWith('_:'))) return JSON.stringify(sameAs(value));
      if (open.has(value) || open.size >= MAX_NESTING) return '"_:"';
      open.add(value);
      const { from, relationshipType } = node;
      const text = canon(link ? { from: from ?? null, relationshipType: relationshipType ?? null, to: endpoints(node).to } : node);
      open.delete(value);
      return text;
    }
    if (Array.isArray(value)) return value.length === 1 && value[0] !== undefined ? canon(value[0]) : `[${value.map(canon).sort().join(',')}]`;
    if (!isObject(value)) return JSON.stringify(value);
    const keys = Object.keys(value).filter((key) => key !== 'creationInfo' && !(key === '@id' && str(value, key).startsWith('_:'))).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canon(value[key] ?? null)}`).join(',')}}`;
  };
  return canon;
}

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

export interface Edge {
  key: string;
  at: number;
  from: string;
  to: string;
  type: string;
  // The keys of the rows that repeat a target of the same relationship.
  copies: string[];
}

function edgesOf(source: Source): Edge[] {
  return documentIndex(source.doc).relationships.flatMap((at) => {
    const obj = source.graph[at] ?? {};
    const ends = endpoints(obj);
    const type = str(obj, 'relationshipType');
    const targets = ends.to.length > 0 ? ends.to : [''];
    const byEnds = new Map<string, Edge>();
    (ends.from.length > 0 ? ends.from : ['']).forEach((from, fromAt) => targets.forEach((to, toAt) => {
      const key = `${at}:${fromAt}:${toAt}`;
      const known = byEnds.get(`${from}\n${to}`);
      if (known) known.copies.push(key);
      else byEnds.set(`${from}\n${to}`, { key, at, from, to, type, copies: [] });
    }));
    return [...byEnds.values()];
  });
}

interface Link {
  incoming: boolean;
  type: string;
  other: string;
}

function incident(source: Source, edges: readonly Edge[]): ReadonlyMap<number, readonly Link[]> {
  const links = new Map<number, Link[]>();
  const add = (id: string, link: Link): void => {
    const at = source.byId.get(id)?.[0];
    if (at === undefined) return;
    const held = links.get(at);
    if (held) held.push(link);
    else links.set(at, [link]);
  };
  for (const { from, to, type } of edges) {
    add(from, { incoming: false, type, other: to });
    add(to, { incoming: true, type, other: from });
  }
  // A property such as suppliedBy points at an element too.
  const follow = (value: Json | undefined, type: string, owner: string): void => {
    if (typeof value === 'string') {
      if (source.byId.has(value)) add(value, { incoming: true, type, other: owner });
    } else if (Array.isArray(value)) for (const item of value) follow(item, type, owner);
    else if (isObject(value)) for (const item of Object.values(value)) follow(item, type, owner);
  };
  for (const obj of source.graph) {
    if (!compared(obj)) continue;
    for (const key of Object.keys(obj)) if (!NOT_COMPARED.has(key) && key !== 'element') follow(obj[key], key, elementId(obj) ?? '');
  }
  return links;
}

export function propertiesText(obj: JsonObject, canon: Canon, skip: ReadonlySet<string> = new Set()): string {
  return Object.keys(obj).filter((key) => !NOT_COMPARED.has(key) && !skip.has(key)).sort().map((key) => `${key}:${canon(obj[key] ?? null)}`).join('\n');
}

interface Side {
  source: Source;
  canon: Canon;
  edges: readonly Edge[];
  links: ReadonlyMap<number, readonly Link[]>;
  // The elements without a partner.
  alone: Set<number>;
}

function sideOf(source: Source, canon: Canon): Side {
  const edges = edgesOf(source);
  return { source, canon, edges, links: incident(source, edges), alone: new Set(source.graph.flatMap((obj, at) => (compared(obj) ? [at] : []))) };
}

type Trait = (side: Side, at: number) => string;

const properties: Trait = ({ source, canon }, at) => propertiesText(source.graph[at] ?? {}, canon);

// An element that still has no partner is named by its type and name, because its id may differ between the documents.
const linksOf = (incomingOnly: boolean): Trait => ({ source, canon, links, alone }, at) => (links.get(at) ?? [])
  .filter(({ incoming }) => incoming || !incomingOnly)
  .map(({ incoming, type, other }) => {
    const position = source.byId.get(other)?.[0];
    const obj = position !== undefined && alone.has(position) ? source.graph[position] : undefined;
    return `${incoming ? '<' : '>'}${type} ${obj ? `${primaryType(obj)} ${nameOf(obj)}` : canon(other)}`;
  }).sort().join('\n');

const whole: Trait = (side, at) => `${properties(side, at)}\n${linksOf(false)(side, at)}`;

// The strictest first. Elements with equal properties and links are interchangeable, so the last one pairs them in order.
const TRAITS: readonly { of: Trait; ties: boolean }[] = [
  { of: whole, ties: false },
  { of: properties, ties: false },
  { of: linksOf(true), ties: false },
  { of: whole, ties: true },
];

export interface Match {
  match: ReadonlyMap<number, number>;
  basis: ReadonlyMap<number, Basis>;
  removed: ReadonlySet<number>;
  added: ReadonlySet<number>;
  oldEdges: readonly Edge[];
  newEdges: readonly Edge[];
  canonBefore: Canon;
  canonAfter: Canon;
}

export function matchElements(before: Source, after: Source): Match {
  const match = new Map<number, number>();
  const basis = new Map<number, Basis>();
  const newIdOf = new Map<string, string>();
  const old = sideOf(before, canonOf(before, (id) => newIdOf.get(id) ?? id));
  const now = sideOf(after, canonOf(after, (id) => id));
  const pair = (was: number, is: number, by: Basis): void => {
    match.set(was, is);
    basis.set(is, by);
    old.alone.delete(was);
    now.alone.delete(is);
    const oldId = elementId(before.graph[was] ?? {});
    const newId = elementId(after.graph[is] ?? {});
    if (oldId !== undefined && newId !== undefined) newIdOf.set(oldId, newId);
  };

  const pairBy = (by: Basis, keysOf: (obj: JsonObject) => readonly string[]): void => {
    const olds = groupBy(old.alone, (at) => keysOf(before.graph[at] ?? {}));
    const news = groupBy(now.alone, (at) => keysOf(after.graph[at] ?? {}));
    let groups = [...olds].flatMap(([key, held]) => (news.has(key) ? [{ held, found: news.get(key) ?? [] }] : []));
    // True when the step paired at least one element.
    const step = (pairGroup: (held: readonly number[], found: readonly number[]) => void): boolean => {
      const waiting = old.alone.size;
      const open = (group: (typeof groups)[number]): (typeof groups)[number] => ({ held: group.held.filter((at) => old.alone.has(at)), found: group.found.filter((at) => now.alone.has(at)) });
      for (const group of groups) {
        const { held, found } = open(group);
        pairGroup(held, found);
      }
      groups = groups.map(open).filter(({ held, found }) => held.length > 0 && found.length > 0);
      return old.alone.size < waiting;
    };
    const pairLast = (): boolean => step(([was, ...moreOld], [is, ...moreNew]) => {
      if (was !== undefined && is !== undefined && moreOld.length + moreNew.length === 0) pair(was, is, by);
    });
    const pairAlike = ({ of, ties }: (typeof TRAITS)[number]): boolean => step((held, found) => {
      const alike = groupBy(found, (at) => [of(now, at)]);
      for (const [trait, ats] of groupBy(held, (at) => [of(old, at)])) {
        const partners = alike.get(trait) ?? [];
        if (trait === '' || (!ties && ats.length + partners.length !== 2)) continue;
        ats.forEach((was, place) => {
          const is = partners[place];
          if (is !== undefined) pair(was, is, by);
        });
      }
    });
    pairLast();
    while (groups.length > 0 && (TRAITS.some(pairAlike) || pairLast()));
  };

  for (const was of [...old.alone]) {
    const is = after.byId.get(elementId(before.graph[was] ?? {}) ?? '')?.find((position) => now.alone.has(position));
    if (is !== undefined) pair(was, is, 'spdxId');
  }
  if (before.root !== null && after.root !== null && old.alone.has(before.root) && now.alone.has(after.root)) pair(before.root, after.root, 'root');
  const purlKeys = (keyOf: (parts: PurlParts) => string) => (obj: JsonObject): string[] => {
    if (!isKindOf(primaryType(obj), 'software_Package')) return [];
    return purls(obj).flatMap((purl) => {
      const parts = purlParts(purl);
      return parts ? [keyOf(parts)] : [];
    });
  };
  pairBy('packageUrl', purlKeys(({ path, version, qualifiersAndSubpath }) => `${path}@${version}${qualifiersAndSubpath}`));
  pairBy('packageUrl', purlKeys(({ path, qualifiersAndSubpath }) => `${path}${qualifiersAndSubpath}`));
  pairBy('packageUrl', purlKeys(({ path }) => path));
  const nameKeys = (more: (obj: JsonObject) => string) => (obj: JsonObject): string[] => (nameOf(obj) === '' ? [] : [`${primaryType(obj)}\n${nameOf(obj)}\n${more(obj)}`]);
  pairBy('name', nameKeys((obj) => str(obj, 'software_primaryPurpose')));
  pairBy('name', nameKeys(() => ''));

  return { match, basis, removed: old.alone, added: now.alone, oldEdges: old.edges, newEdges: now.edges, canonBefore: old.canon, canonAfter: now.canon };
}
