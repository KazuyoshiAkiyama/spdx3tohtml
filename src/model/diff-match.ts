import { isKindOf, primaryType } from './classify.ts';
import { elementId, endpoints, isRelationship, refIds, type SpdxDocument } from './document.ts';
import { documentIndex, identifiersOf, inlineOrReferencedNodes, PACKAGE_URL_TYPES, referenceOf, valueNode, type NodeLookup } from './index.ts';
import { isNode, str, type Json, type JsonObject } from './json.ts';
import { purlParts, type PurlParts } from './vex.ts';

export type MatchKey = 'spdxId' | 'packageUrl' | 'name' | 'content' | 'root';

export const NOT_COMPARED = new Set(['spdxId', '@id', 'creationInfo']);
// Blank nodes and relationships can name each other, and without a limit a small document takes minutes.
export const MAX_NESTING = 6;

export interface ComparedDocument extends NodeLookup {
  doc: SpdxDocument;
  graph: readonly JsonObject[];
  byId: ReadonlyMap<string, readonly number[]>;
  root: number | null;
}

export function sourceOf(doc: SpdxDocument): ComparedDocument {
  const { graph, byId, at, first } = documentIndex(doc);
  const document = graph.find((obj) => isKindOf(primaryType(obj), 'SpdxDocument'));
  const roots = refIds(document?.['rootElement']).flatMap((id) => byId.get(id)?.[0] ?? []);
  const [root] = roots;
  return { doc, graph, byId, at, first, root: roots.length === 1 && root !== undefined && isKindOf(primaryType(graph[root] ?? {}), 'ElementCollection') ? root : null };
}

function compared(source: ComparedDocument, obj: JsonObject): boolean {
  const type = primaryType(obj);
  const id = elementId(obj);
  const identified = id === undefined ? nameOf(source, obj) !== '' : !id.startsWith('_:');
  return identified && !isRelationship(obj) && isKindOf(type, 'Element') && !isKindOf(type, 'SpdxDocument');
}

export function nameOf(source: ComparedDocument, obj: JsonObject): string {
  const name = str(obj, 'simplelicensing_licenseExpression') || str(obj, 'name');
  if (name !== '') return name;
  return inlineOrReferencedNodes(source, obj['externalIdentifier']).map((item) => str(item, 'identifier')).find((id) => id !== '') ?? '';
}

function purls(source: ComparedDocument, obj: JsonObject): string[] {
  return [str(obj, 'software_packageUrl'), ...identifiersOf(source, obj['externalIdentifier'], PACKAGE_URL_TYPES)].filter((purl) => purl !== '');
}

type CanonicalText = (value: Json) => string;

function canonicalTextOf(source: ComparedDocument, sameAs: (id: string) => string | null): CanonicalText {
  const open = new Set<string>();
  const canonicalText: CanonicalText = (value) => {
    const id = referenceOf(value);
    if (id !== undefined) {
      const node = source.graph[source.byId.get(id)?.[0] ?? -1];
      if (node && isKindOf(primaryType(node), 'SpdxDocument')) return '"document"';
      const link = node !== undefined && isRelationship(node);
      const same = node === undefined || (!link && !valueNode(source, id)) ? sameAs(id) : null;
      if (node === undefined || same !== null) return JSON.stringify(same ?? id);
      if (open.has(id) || open.size >= MAX_NESTING) return '"_:"';
      open.add(id);
      const { from, relationshipType } = node;
      const text = canonicalText(link ? { from: from ?? null, relationshipType: relationshipType ?? null, to: endpoints(node).to } : node);
      open.delete(id);
      return text;
    }
    // JSON-LD arrays have no order.
    if (Array.isArray(value)) return value.length === 1 && value[0] !== undefined ? canonicalText(value[0]) : `[${value.map(canonicalText).sort().join(',')}]`;
    if (!isNode(value)) return JSON.stringify(value);
    const isElement = isKindOf(primaryType(value), 'Element');
    const keys = Object.keys(value).filter((key) => !NOT_COMPARED.has(key) || (isElement && key !== 'creationInfo' && !str(value, key).startsWith('_:'))).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalText(value[key] ?? null)}`).join(',')}}`;
  };
  return canonicalText;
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

export interface ComparedRelationship {
  key: string;
  at: number;
  from: string;
  to: string;
  type: string;
  repeatedKeys: string[];
}

function comparedRelationships(source: ComparedDocument): ComparedRelationship[] {
  return documentIndex(source.doc).relationships.flatMap((at) => {
    const obj = source.graph[at] ?? {};
    const ends = endpoints(obj);
    const type = str(obj, 'relationshipType');
    const targets = ends.to.length > 0 ? ends.to : [''];
    const byEnds = new Map<string, ComparedRelationship>();
    (ends.from.length > 0 ? ends.from : ['']).forEach((from, fromAt) => targets.forEach((to, toAt) => {
      const key = `${at}:${fromAt}:${toAt}`;
      const known = byEnds.get(`${from}\n${to}`);
      if (known) known.repeatedKeys.push(key);
      else byEnds.set(`${from}\n${to}`, { key, at, from, to, type, repeatedKeys: [] });
    }));
    return [...byEnds.values()];
  });
}

interface ComparedReference {
  incoming: boolean;
  type: string;
  other: string;
}

function incident(source: ComparedDocument, edges: readonly ComparedRelationship[]): ReadonlyMap<number, readonly ComparedReference[]> {
  const links = new Map<number, ComparedReference[]>();
  const add = (id: string, link: ComparedReference): void => {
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
  const addPropertyLinks = (value: Json | undefined, type: string, owner: string): void => {
    if (typeof value === 'string') {
      add(value, { incoming: true, type, other: owner });
    } else if (Array.isArray(value)) for (const item of value) addPropertyLinks(item, type, owner);
    else if (isNode(value)) for (const item of Object.values(value)) addPropertyLinks(item, type, owner);
  };
  for (const obj of source.graph) {
    if (!compared(source, obj)) continue;
    for (const key of Object.keys(obj)) if (!NOT_COMPARED.has(key) && key !== 'element') addPropertyLinks(obj[key], key, elementId(obj) ?? '');
  }
  return links;
}

export function propertiesText(obj: JsonObject, canonicalText: CanonicalText, skip: ReadonlySet<string> = new Set()): string {
  return Object.keys(obj).filter((key) => !NOT_COMPARED.has(key) && !skip.has(key)).sort().map((key) => `${key}:${canonicalText(obj[key] ?? null)}`).join('\n');
}

interface MatchSide {
  source: ComparedDocument;
  canonicalText: CanonicalText;
  edges: readonly ComparedRelationship[];
  links: ReadonlyMap<number, readonly ComparedReference[]>;
  unpaired: Set<number>;
}

function matchSideOf(source: ComparedDocument, newId: (id: string) => string): MatchSide {
  const edges = comparedRelationships(source);
  const unpaired = new Set(source.graph.flatMap((obj, at) => (compared(source, obj) ? [at] : [])));
  // The id of an element without a partner may differ between the documents, so its type and name stand for it, or its content when it has no name.
  const canonicalText = canonicalTextOf(source, (id) => {
    const at = source.byId.get(id)?.[0];
    const obj = at !== undefined && unpaired.has(at) ? source.graph[at] : undefined;
    if (!obj) return newId(id);
    const name = nameOf(source, obj);
    return name === '' ? null : `${primaryType(obj)} ${name}`;
  });
  return { source, canonicalText, edges, links: incident(source, edges), unpaired };
}

type Fingerprint = (side: MatchSide, at: number) => string;

const properties: Fingerprint = ({ source, canonicalText }, at) => propertiesText(source.graph[at] ?? {}, canonicalText);

const referencesText = (incomingOnly: boolean): Fingerprint => ({ canonicalText, links }, at) => (links.get(at) ?? [])
  .filter(({ incoming }) => incoming || !incomingOnly)
  .map(({ incoming, type, other }) => `${incoming ? '<' : '>'}${type} ${canonicalText(other)}`).sort().join('\n');

const whole: Fingerprint = (side, at) => `${properties(side, at)}\n${referencesText(false)(side, at)}`;

const FINGERPRINTS_STRICTEST_FIRST: readonly Fingerprint[] = [whole, properties, referencesText(true)];

interface Match {
  match: ReadonlyMap<number, number>;
  matchedBy: ReadonlyMap<number, MatchKey>;
  removed: ReadonlySet<number>;
  added: ReadonlySet<number>;
  oldEdges: readonly ComparedRelationship[];
  newEdges: readonly ComparedRelationship[];
  canonicalBefore: CanonicalText;
  canonicalAfter: CanonicalText;
}

export function matchElements(before: ComparedDocument, after: ComparedDocument): Match {
  const match = new Map<number, number>();
  const matchedBy = new Map<number, MatchKey>();
  const newIdOf = new Map<string, string>();
  const renamed = (id: string): string => newIdOf.get(id) ?? id;
  const old = matchSideOf(before, renamed);
  const now = matchSideOf(after, (id) => id);
  const pair = (was: number, is: number, by: MatchKey): void => {
    match.set(was, is);
    matchedBy.set(is, by);
    old.unpaired.delete(was);
    now.unpaired.delete(is);
    const oldId = elementId(before.graph[was] ?? {});
    const newId = elementId(after.graph[is] ?? {});
    if (oldId !== undefined && newId !== undefined) newIdOf.set(oldId, newId);
  };

  type KeysOf = (source: ComparedDocument, obj: JsonObject) => readonly string[];
  const pairBy = (by: MatchKey, keysOf: KeysOf, alike: 'identical' | 'similar' = 'similar'): void => {
    const olds = groupBy(old.unpaired, (at) => keysOf(before, before.graph[at] ?? {}));
    const news = groupBy(now.unpaired, (at) => keysOf(after, after.graph[at] ?? {}));
    let groups = [...olds].flatMap(([key, held]) => {
      const found = news.get(key);
      return found ? [{ held, found }] : [];
    });
    const pairedAny = (pairGroup: (held: readonly number[], found: readonly number[]) => void): boolean => {
      const waiting = old.unpaired.size;
      const open = (group: (typeof groups)[number]): (typeof groups)[number] => ({ held: group.held.filter((at) => old.unpaired.has(at)), found: group.found.filter((at) => now.unpaired.has(at)) });
      for (const group of groups) {
        const { held, found } = open(group);
        pairGroup(held, found);
      }
      groups = groups.map(open).filter(({ held, found }) => held.length > 0 && found.length > 0);
      return old.unpaired.size < waiting;
    };
    const pairLast = (): boolean => pairedAny(([was, ...moreOld], [is, ...moreNew]) => {
      if (was !== undefined && is !== undefined && moreOld.length + moreNew.length === 0) pair(was, is, by);
    });
    const pairUnique = (of: Fingerprint): boolean => pairedAny((held, found) => {
      const alike = groupBy(found, (at) => [of(now, at)]);
      for (const [fingerprint, [was, ...moreOld]] of groupBy(held, (at) => [of(old, at)])) {
        const [is, ...moreNew] = alike.get(fingerprint) ?? [];
        if (fingerprint !== '' && was !== undefined && is !== undefined && moreOld.length + moreNew.length === 0) pair(was, is, by);
      }
    });
    const neighbours = ({ source, links, unpaired }: MatchSide, at: number): number[] =>
      [...new Set((links.get(at) ?? []).flatMap(({ other }) => source.byId.get(other)?.[0] ?? []))].filter((position) => unpaired.has(position));
    // Elements that look alike are interchangeable only together with their neighbours, so each pair brings its neighbours along.
    const pairTogether = (first: number, partner: number): void => {
      const enter = (was: number, is: number): { waiting: number[]; found: Map<string, number[]> } => {
        pair(was, is, by);
        return { waiting: neighbours(old, was), found: groupBy(neighbours(now, is), (at) => keysOf(after, after.graph[at] ?? {})) };
      };
      const path = [enter(first, partner)];
      for (let here = path.at(-1); here; here = path.at(-1)) {
        const { waiting, found } = here;
        const was = waiting.pop();
        if (was === undefined) {
          path.pop();
          continue;
        }
        if (!old.unpaired.has(was)) continue;
        const fingerprint = whole(old, was);
        const is = keysOf(before, before.graph[was] ?? {}).flatMap((key) => found.get(key) ?? []).find((at) => now.unpaired.has(at) && whole(now, at) === fingerprint);
        if (is !== undefined) path.push(enter(was, is));
      }
    };
    const pairInterchangeable = (): boolean => pairedAny((held, found) => {
      const alike = groupBy(found, (at) => [whole(now, at)]);
      for (const [fingerprint, ats] of groupBy(held, (at) => [whole(old, at)])) {
        const partners = alike.get(fingerprint) ?? [];
        let next = 0;
        for (const was of ats) {
          if (!old.unpaired.has(was)) continue;
          while (next < partners.length && !now.unpaired.has(partners[next] ?? -1)) next += 1;
          const is = partners[next];
          if (is === undefined) break;
          if (whole(old, was) === whole(now, is)) pairTogether(was, is);
        }
      }
    });
    if (alike === 'identical') {
      while (pairUnique(whole) || (by === 'content' && pairInterchangeable()));
      return;
    }
    pairLast();
    while (groups.length > 0 && (FINGERPRINTS_STRICTEST_FIRST.some(pairUnique) || pairInterchangeable() || pairLast()));
  };

  const pairById = (agree: (was: number, is: number) => boolean): void => {
    for (const was of [...old.unpaired]) {
      const is = after.byId.get(elementId(before.graph[was] ?? {}) ?? '')?.find((position) => now.unpaired.has(position));
      if (is !== undefined && agree(was, is)) pair(was, is, 'spdxId');
    }
  };
  const typeAndName = (source: ComparedDocument, obj: JsonObject): string => {
    const name = nameOf(source, obj);
    return name === '' ? '' : `${primaryType(obj)}\n${name}`;
  };
  const oldName = (at: number): string => typeAndName(before, before.graph[at] ?? {});
  const newName = (at: number): string => typeAndName(after, after.graph[at] ?? {});
  if (before.root !== null && after.root !== null) pair(before.root, after.root, elementId(before.graph[before.root] ?? {}) === elementId(after.graph[after.root] ?? {}) ? 'spdxId' : 'root');
  pairById((was, is) => oldName(was) !== '' && oldName(was) === newName(is));
  const purlKeys = (keyOf: (parts: PurlParts) => string): KeysOf => (source, obj) => {
    if (!isKindOf(primaryType(obj), 'software_Package')) return [];
    return purls(source, obj).flatMap((purl) => {
      const parts = purlParts(purl);
      return parts ? [keyOf(parts)] : [];
    });
  };
  const nameKeys = (more: (obj: JsonObject) => string): KeysOf => (source, obj) => (typeAndName(source, obj) === '' ? [] : [`${typeAndName(source, obj)}\n${more(obj)}`]);
  const withoutPackageUrl: KeysOf = (source, obj) => (purls(source, obj).length > 0 ? [] : nameKeys(() => '')(source, obj));
  pairBy('name', withoutPackageUrl, 'identical');
  pairBy('packageUrl', purlKeys(({ path, version, qualifiersAndSubpath }) => `${path}@${version}${qualifiersAndSubpath}`));
  pairBy('packageUrl', purlKeys(({ path, qualifiersAndSubpath }) => `${path}${qualifiersAndSubpath}`));
  pairBy('packageUrl', purlKeys(({ path }) => path));
  pairBy('name', nameKeys((obj) => `${str(obj, 'software_primaryPurpose')}\n${str(obj, 'software_packageVersion')}`));
  pairBy('name', nameKeys((obj) => str(obj, 'software_primaryPurpose')));
  pairBy('name', nameKeys(() => ''));
  const isExpression = (obj: JsonObject | undefined): boolean => isKindOf(primaryType(obj ?? {}), 'simplelicensing_LicenseExpression');
  const idSuffices = (was: number, is: number): boolean => !isExpression(before.graph[was]) && !isExpression(after.graph[is]);
  pairById((was, is) => oldName(was) !== '' && newName(is) !== '' && idSuffices(was, is));
  pairBy('content', (source, obj) => (nameOf(source, obj) === '' ? [primaryType(obj)] : []), 'identical');
  pairById(idSuffices);

  // The new document can give the id of a removed element to another element.
  const reused = (id: string): boolean => after.byId.has(id) && old.unpaired.has(before.byId.get(id)?.[0] ?? -1);
  return { match, matchedBy, removed: old.unpaired, added: now.unpaired, oldEdges: old.edges, newEdges: now.edges, canonicalBefore: canonicalTextOf(before, (id) => (reused(id) ? `removed ${id}` : renamed(id))), canonicalAfter: canonicalTextOf(after, (id) => id) };
}
