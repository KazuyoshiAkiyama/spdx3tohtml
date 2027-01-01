import { isKindOf, primaryType } from '../../src/model/classify.ts';
import { elementId, endpoints, isRelationship, refIds, type SpdxDocument } from '../../src/model/document.ts';
import { documentIndex, type DocumentIndex, type NodeLookup } from '../../src/model/index.ts';
import type { JsonObject } from '../../src/model/json.ts';
import { FROM, TO, type NamedLinks } from '../../src/model/links.ts';
import { TAB_IDS, type TabId } from '../../src/model/tabs.ts';
import { eachEnd } from './links.ts';
import { tabFor } from './tabs.ts';

// The items of a position are start[position] to start[position + 1] - 1 of items.
interface Relation {
  readonly start: Uint32Array;
  readonly items: Uint32Array;
}

export interface TableIndex {
  links: NamedLinks;
  // Of each position: the index of its tab in TAB_IDS, and of its relationship type in FACT_RELATIONSHIPS, or 255.
  tab: Uint8Array;
  relationship: Uint8Array;
  counts: Readonly<Record<TabId, number>>;
  document: number | null;
  contents: Relation;
  owners: Relation;
}

const DEPENDENCIES = ['dependsOn', 'DEPENDS_ON', 'hasPrerequisite', 'hasStaticLink', 'hasDynamicLink', 'hasOptionalDependency', 'hasProvidedDependency', 'hasOptionalComponent', 'trainedOn', 'hasDataFile', 'usesTool', 'hasInput'] as const;
const FACT_RELATIONSHIPS = ['contains', 'hasDeclaredLicense', 'hasConcludedLicense', 'generates', ...DEPENDENCIES] as const;
const CONTAINS = FACT_RELATIONSHIPS.indexOf('contains');
const GENERATES = FACT_RELATIONSHIPS.indexOf('generates');
const PACKAGES = TAB_IDS.indexOf('packages');
const FILES = TAB_IDS.indexOf('files');

const indexByRoot = new WeakMap<JsonObject, TableIndex>();

export function tableIndexOf(doc: SpdxDocument): TableIndex {
  const known = indexByRoot.get(doc.root);
  if (known) return known;
  const built = deriveTableIndex(documentIndex(doc));
  indexByRoot.set(doc.root, built);
  return built;
}

export function tabAt(tableIndex: TableIndex, at: number): TabId | undefined {
  return TAB_IDS[tableIndex.tab[at] ?? -1];
}

export function positionsIn(tableIndex: TableIndex, tab: TabId): number[] {
  const code = TAB_IDS.indexOf(tab);
  const found: number[] = [];
  for (let at = 0; at < tableIndex.tab.length; at++) if (tableIndex.tab[at] === code) found.push(at);
  return found;
}

export function itemsOf({ start, items }: Relation, at: number): Uint32Array {
  return items.subarray(start[at], start[at + 1]);
}

interface Pairs {
  keys: number[];
  items: number[];
}

function addPair(pairs: Pairs, key: number, item: number): void {
  pairs.keys.push(key);
  pairs.items.push(item);
}

function grouped(count: number, pairs: Pairs): Relation {
  const start = new Uint32Array(count + 1);
  for (const key of pairs.keys) start[key + 1]!++;
  for (let at = 0; at < count; at++) start[at + 1]! += start[at]!;
  const next = start.slice();
  const items = new Uint32Array(pairs.items.length);
  pairs.keys.forEach((key, at) => {
    items[next[key]!++] = pairs.items[at]!;
  });
  return { start, items };
}

// A target may be an id that no element has: see Links.
export function relatedTargets({ links, relationship }: TableIndex, from: number, types: readonly (typeof FACT_RELATIONSHIPS)[number][], isTarget = (_type: string, _target: number): boolean => true): number[] {
  const found = new Set<number>();
  for (let at = links.incomingStart[from]!; at < links.incomingStart[from + 1]! && links.incomingCode[at]! <= TO; at++) {
    const source = links.incoming[at]!, type = FACT_RELATIONSHIPS[relationship[source]!];
    if (links.incomingCode[at] === FROM && type !== undefined && types.includes(type)) eachEnd(links, source, TO, (target) => { if (isTarget(type, target)) found.add(target); });
  }
  return [...found];
}

const CLASSES: Readonly<Record<string, readonly string[]>> = { hasDataFile: ['ai_AIPackage', 'dataset_DatasetPackage'], usesTool: ['software_Package', 'ai_AIPackage', 'dataset_DatasetPackage'], hasInput: ['dataset_DatasetPackage'] };

export function dependenciesOf(tableIndex: TableIndex, from: number, classOf: (at: number) => string | undefined): number[] {
  const isData = classOf(from) === 'dataset_DatasetPackage';
  return relatedTargets(tableIndex, from, DEPENDENCIES, (type, target) => (type !== 'hasInput' || isData) && (CLASSES[type]?.includes(classOf(target) ?? '') ?? true));
}

function deriveTableIndex(index: DocumentIndex): TableIndex {
  const { graph, links } = index;
  const n = graph.length;
  const tab = new Uint8Array(n);
  const relationship = new Uint8Array(n);
  const counts: Record<TabId, number> = { packages: 0, vulnerabilities: 0, files: 0, licenses: 0, relationships: 0, document: 0, other: 0 };
  let document: number | null = null;
  graph.forEach((obj, at) => {
    const of = tabFor(obj, document === null);
    if (of === 'document') document = at;
    tab[at] = TAB_IDS.indexOf(of);
    counts[of] += of === 'relationships' ? relationshipRowsOf(obj) : 1;
    relationship[at] = (FACT_RELATIONSHIPS as readonly unknown[]).indexOf(obj['relationshipType']);
  });
  const isPackage = (at: number): boolean => tab[at] === PACKAGES;
  const isFile = (at: number): boolean => tab[at] === FILES;

  const joinedBy = (type: number): Relation => {
    const pairs: Pairs = { keys: [], items: [] };
    for (const at of index.relationships) {
      if (relationship[at] !== type) continue;
      eachEnd(links, at, FROM, (from) => eachEnd(links, at, TO, (to) => {
        if (from < n && to < n) addPair(pairs, from, to);
      }));
    }
    return grouped(n, pairs);
  };
  const contains = joinedBy(CONTAINS), generates = joinedBy(GENERATES);
  const generatedFiles = (at: number): number[] => (isPackage(at) ? [...new Set(itemsOf(generates, at))].filter(isFile).sort((a, b) => a - b) : []);

  const lastWalkTo = new Uint32Array(n + links.unknown.length);
  let walk = 0;
  const meets = (target: number): boolean => {
    if (lastWalkTo[target] === walk) return false;
    lastWalkTo[target] = walk;
    return true;
  };

  const containedOutsideNestedPackages = (holder: number): number[] => {
    walk += 1;
    meets(holder);
    const found = [...itemsOf(contains, holder)].filter(meets);
    for (const at of found) {
      if (isPackage(at)) continue;
      for (const member of itemsOf(contains, at)) if (meets(member)) found.push(member);
    }
    return [...found, ...generatedFiles(holder).filter(meets)];
  };

  const contentPairs: Pairs = { keys: [], items: [] };
  const ownerPairs: Pairs = { keys: [], items: [] };
  const inPackage = new Uint8Array(n);
  for (let at = 0; at < n; at++) {
    for (const file of generatedFiles(at)) {
      addPair(ownerPairs, file, at);
      inPackage[file] = 1;
    }
  }
  for (let at = 0; at < n; at++) {
    if (!isPackage(at)) continue;
    const made = new Set(generatedFiles(at));
    for (const member of containedOutsideNestedPackages(at)) {
      addPair(contentPairs, at, member);
      if (!isFile(member) || made.has(member)) continue;
      addPair(ownerPairs, member, at);
      inPackage[member] = 1;
    }
  }
  graph.forEach((obj, at) => {
    const type = primaryType(obj);
    if (isPackage(at) || !isKindOf(type, 'ElementCollection') || isKindOf(type, 'SpdxDocument')) return;
    const members = containedOutsideNestedPackages(at);
    // From the element and not from the links, which also hold the references of the elements that are written inside it.
    for (const id of [...refIds(obj['element']), ...refIds(obj['rootElement'])]) {
      const member = index.first(id);
      if (member !== undefined && meets(member)) members.push(member);
    }
    for (const member of members) if (isFile(member) && inPackage[member] === 0) addPair(ownerPairs, member, at);
  });
  const direct = grouped(n, ownerPairs);
  // In document order: a snippet of a snippet that comes later has no owner.
  const snippetHolder = new Map<number, number>();
  graph.forEach((obj, at) => {
    if (!isFile(at)) return;
    const file = refIds(obj['software_snippetFromFile']).map(index.first).find((found) => found !== undefined);
    if (file === undefined || itemsOf(direct, at).length > 0) return;
    const holder = snippetHolder.get(file) ?? file;
    snippetHolder.set(at, holder);
    for (const owner of itemsOf(direct, holder)) {
      addPair(ownerPairs, at, owner);
      if (isPackage(owner)) addPair(contentPairs, owner, at);
    }
  });
  const contents = grouped(n, contentPairs);
  for (let at = 0; at < n; at++) itemsOf(contents, at).sort();

  return { links, tab, relationship, counts, document, contents, owners: grouped(n, ownerPairs) };
}

// The number of elements that use a license. Elements that share an id are one user.
export function licenseUsers(lookup: NodeLookup, { links }: TableIndex, at: number): number {
  const firstWithSameId = (position: number): number | undefined => {
    const id = elementId(lookup.at(position)!);
    return id === undefined ? undefined : lookup.first(id);
  };
  const license = firstWithSameId(at);
  if (license === undefined) return 0;
  const users = new Set<number>();
  for (let edge = links.incomingStart[license]!; edge < links.incomingStart[license + 1]!; edge++) {
    const source = links.incoming[edge]!;
    const code = links.incomingCode[edge]!;
    if (code > TO) users.add(firstWithSameId(source) ?? source);
    else if (code === TO && license === at) eachEnd(links, source, FROM, (user) => users.add(user));
  }
  users.delete(license);
  return users.size;
}

function relationshipRowsOf(obj: JsonObject): number {
  if (!isRelationship(obj)) return 0;
  const ends = endpoints(obj);
  return Math.max(1, ends.from.length) * Math.max(1, ends.to.length);
}
