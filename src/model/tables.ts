import { classFields, IN_SCOPE_CLASSES, PROFILE_TITLE } from './catalog.ts';
import { classAssignment, CREATABLE_SECURITY_CLASS, isKindOf, primaryType, type ProfileId } from './classify.ts';
import { patchText, type ChangeKind } from './diff.ts';
import { elementId, endpoints, refIds, type SpdxDocument } from './document.ts';
import { relationshipRowsOf } from './digest.ts';
import { documentIndex, firstNode, identifiersOf, inlineOrReferencedNodes, PACKAGE_URL_TYPES, type DocumentIndex, type NodeLookup } from './index.ts';
import { isNode, str, type Json, type JsonObject } from './json.ts';
import { eachEnd, FROM, linksOf, relationshipsOf, TO, type Links } from './links.ts';
import { individualLabel } from './presentation.ts';
import { displayName, nodeLabel, TAB_IDS, tabFor, tabOfClass, type GridTab, type TabId } from './tabs.ts';
import { propertyCell, propertyCellKind, type Cell, type CellKind, type CellSource, type Chip } from './cell.ts';
import { otherOrder } from './tab-rules.ts';
import { asRow, TableCells, type BuiltRow, type Cells } from './table-cells.ts';
import type { PropertyFact } from './schema-facts.generated.ts';
import { NO_VEX, overriddenClaims, SPDX_SOURCE, vexFacts, type Finding, type VexFacts, type VexStatement } from './vex.ts';
import { webAddress } from './web-address.ts';

type RowAdd = { kind: 'create'; type: string } | { kind: 'element'; type?: string } | { kind: 'relationship' };

export const ADD_ROW: Readonly<Record<GridTab, RowAdd>> = {
  packages: { kind: 'create', type: 'software_Package' },
  vulnerabilities: { kind: 'element', type: CREATABLE_SECURITY_CLASS },
  files: { kind: 'create', type: 'software_File' },
  licenses: { kind: 'element', type: 'simplelicensing_LicenseExpression' },
  relationships: { kind: 'relationship' },
  other: { kind: 'element' },
};

export function offersDelete(tab: GridTab): boolean {
  return tab !== 'vulnerabilities';
}

export function cellSource(cell: Cell | undefined): CellSource | undefined {
  return cell !== undefined && 'source' in cell ? cell.source : undefined;
}

export type KnownColumnId =
  | 'name' | 'version' | 'supplier' | 'originator' | 'declared' | 'concluded' | 'purl' | 'cpe'
  | 'notice' | 'download' | 'hashes' | 'files' | 'dependencyCount' | 'dependencies' | 'purpose' | 'id'
  | 'kind' | 'package' | 'fromFile' | 'contentType' | 'copyright'
  | 'text' | 'usedBy'
  | 'from' | 'relationshipType' | 'to' | 'scope' | 'class' | 'comment'
  | 'type' | 'profile' | 'summary'
  | 'homePage'
  | 'vex' | 'vulnerabilities' | 'vulnerability' | 'status' | 'conflict' | 'product' | 'justification' | 'details' | 'assessments' | 'source';

type PropertyColumnId = `property:${string}`;

export type ConfigurableColumnId = KnownColumnId | PropertyColumnId;

export type ColumnId = ConfigurableColumnId | 'change';

const PROPERTY_PREFIX = 'property:';

export function propertyColumnId(key: string): PropertyColumnId {
  return `${PROPERTY_PREFIX}${key}`;
}

export function isPropertyColumn(id: ColumnId): id is PropertyColumnId {
  return id.startsWith(PROPERTY_PREFIX);
}

export function propertyKeyOf(id: PropertyColumnId): string {
  return id.slice(PROPERTY_PREFIX.length);
}

export type ColumnLevel = 'required' | 'recommended' | 'optional';

export const COLUMN_LEVELS: readonly ColumnLevel[] = ['required', 'recommended', 'optional'];

export const DEFAULT_COLUMN_WIDTH = 170;

type ColumnAlign = 'left' | 'center' | 'right';

export interface Column {
  id: ColumnId;
  kind: CellKind;
  level?: ColumnLevel;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  align?: ColumnAlign;
  help?: string;
  monospace?: boolean;
  wrap?: boolean;
}

export interface TableSpec {
  pinned: boolean;
  columns: readonly Column[];
}

export type TableLayout = Readonly<Record<GridTab, TableSpec>>;

export const COLUMN_PROPERTY: Readonly<Partial<Record<KnownColumnId, string>>> = {
  name: 'name',
  id: 'spdxId',
  type: 'type',
  class: 'type',
  version: 'software_packageVersion',
  supplier: 'suppliedBy',
  originator: 'originatedBy',
  download: 'software_downloadLocation',
  hashes: 'verifiedUsing',
  homePage: 'software_homePage',
  concluded: 'hasConcludedLicense',
  declared: 'hasDeclaredLicense',
  copyright: 'software_copyrightText',
  purl: 'software_packageUrl',
  purpose: 'software_primaryPurpose',
  fromFile: 'software_snippetFromFile',
  contentType: 'contentType',
  from: 'from',
  relationshipType: 'relationshipType',
  to: 'to',
  scope: 'scope',
  comment: 'comment',
};

export const TAB_CELL_KINDS: Readonly<Record<GridTab, Readonly<Partial<Record<KnownColumnId, CellKind>>>>> = {
  packages: {
    name: 'jump', vex: 'statuses', id: 'text', type: 'text', version: 'text', supplier: 'chips', originator: 'chips',
    download: 'text', hashes: 'overflow', homePage: 'text', concluded: 'chips', declared: 'chips',
    copyright: 'text', purl: 'text', cpe: 'text', notice: 'overflow', comment: 'text', purpose: 'text',
    files: 'number', dependencyCount: 'number', dependencies: 'chips', vulnerabilities: 'findings',
  },
  vulnerabilities: {
    vulnerability: 'text', status: 'statuses', conflict: 'overflow', product: 'jump', justification: 'text',
    details: 'overflow', comment: 'text', assessments: 'overflow', source: 'text', id: 'text',
  },
  files: {
    name: 'jump', kind: 'text', purpose: 'text', package: 'chips', fromFile: 'chips', contentType: 'text',
    hashes: 'overflow', concluded: 'chips', declared: 'chips', copyright: 'text', comment: 'text', id: 'text',
  },
  licenses: { name: 'jump', kind: 'text', text: 'text', comment: 'text', usedBy: 'number', id: 'text' },
  relationships: { from: 'chips', relationshipType: 'text', to: 'chips', scope: 'text', class: 'text', comment: 'text', id: 'text' },
  other: { name: 'text', type: 'text', purpose: 'text', profile: 'text', summary: 'text', comment: 'text', id: 'text' },
};

export function visibleColumns(columns: readonly Column[], hidden: ReadonlySet<ColumnId>): readonly Column[] {
  return columns.filter((column, place) => place === 0 || !hidden.has(column.id));
}

export interface Row {
  key: string;
  // The position in the graph of the document the rows were built from; null for a removed row of the diff, which carries removedElement.
  index: number | null;
  // Built on the first call and kept, but rebuilt once reading other tables pushes it out: never compare it by identity across such reads, and never mutate it.
  cells(): Cells;
  marked: boolean;
  change?: ChangeKind;
  removedElement?: JsonObject;
}

interface Related {
  facts: TableFacts;
  security: VexFacts;
}

interface RowContext extends Related {
  within: ReadonlySet<number> | null;
  scope: number | null;
}

// The keys that have items, in ascending order: the items of keys[k] are start[k] to start[k + 1] - 1 of items.
interface Relation {
  readonly keys: Uint32Array;
  readonly start: Uint32Array;
  readonly items: Uint32Array;
}

export interface TableFacts {
  links: Links;
  // Of each position: the index of its tab in TAB_IDS, and of its relationship type in FACT_RELATIONSHIPS, or 255.
  tab: Uint8Array;
  relationship: Uint8Array;
  counts: Readonly<Record<TabId, number>>;
  document: number | null;
  contents: Relation;
  owners: Relation;
  // One item for each license that something uses: the number of its users.
  licenseUsers: Relation;
}

const FACT_RELATIONSHIPS = ['contains', 'dependsOn', 'hasDeclaredLicense', 'hasConcludedLicense'] as const;
const CONTAINS = FACT_RELATIONSHIPS.indexOf('contains');
const PACKAGES = TAB_IDS.indexOf('packages');
const FILES = TAB_IDS.indexOf('files');
const LICENSES = TAB_IDS.indexOf('licenses');

const factsByRoot = new WeakMap<JsonObject, TableFacts>();
const rowsByRoot = new WeakMap<JsonObject, WeakMap<readonly VexStatement[], Map<string, readonly Row[]>>>();

export function tableFacts(doc: SpdxDocument): TableFacts {
  const known = factsByRoot.get(doc.root);
  if (known) return known;
  const built = deriveFacts(documentIndex(doc));
  factsByRoot.set(doc.root, built);
  return built;
}

const propertiesByTab = new Map<GridTab, ReadonlyMap<string, PropertyFact>>();

export function tabProperties(tab: GridTab): ReadonlyMap<string, PropertyFact> {
  const known = propertiesByTab.get(tab);
  if (known) return known;
  const facts = new Map<string, PropertyFact>();
  for (const type of IN_SCOPE_CLASSES) {
    if (tabOfClass(type) !== tab) continue;
    for (const field of classFields(type)) if (!facts.has(field.key)) facts.set(field.key, field);
  }
  const sorted = new Map([...facts].sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)));
  propertiesByTab.set(tab, sorted);
  return sorted;
}

export function propertyColumnKind(tab: GridTab, key: string): CellKind | undefined {
  const fact = tabProperties(tab).get(key);
  return fact === undefined ? undefined : propertyCellKind(fact);
}

export function tabAt(facts: TableFacts, at: number): TabId | undefined {
  return TAB_IDS[facts.tab[at] ?? -1];
}

export function positionsIn(facts: TableFacts, tab: TabId): number[] {
  const code = TAB_IDS.indexOf(tab);
  const found: number[] = [];
  for (let at = 0; at < facts.tab.length; at++) if (facts.tab[at] === code) found.push(at);
  return found;
}

export function itemsOf({ keys, start, items }: Relation, key: number): number[] {
  let low = 0;
  let high = keys.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (keys[middle]! < key) low = middle + 1;
    else high = middle;
  }
  const found: number[] = [];
  if (keys[low] === key) for (let at = start[low]!; at < start[low + 1]!; at++) found.push(items[at]!);
  return found;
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
  const next = new Uint32Array(count);
  for (const key of pairs.keys) next[key]!++;
  const keys: number[] = [];
  const start = [0];
  let end = 0;
  for (let key = 0; key < count; key++) {
    const size = next[key]!;
    if (size === 0) continue;
    keys.push(key);
    next[key] = end;
    end += size;
    start.push(end);
  }
  const items = new Uint32Array(end);
  pairs.keys.forEach((key, at) => {
    items[next[key]!++] = pairs.items[at]!;
  });
  return { keys: Uint32Array.from(keys), start: Uint32Array.from(start), items };
}

// A target may be an id that no element carries: see Links.
function relatedTargets({ links, relationship }: TableFacts, from: number, type: (typeof FACT_RELATIONSHIPS)[number]): number[] {
  const wanted = FACT_RELATIONSHIPS.indexOf(type);
  const found = new Set<number>();
  for (let at = links.intoStart[from]!; at < links.intoStart[from + 1]! && links.intoCode[at]! <= TO; at++) {
    const source = links.into[at]!;
    if (links.intoCode[at] === FROM && relationship[source] === wanted) eachEnd(links, source, TO, (target) => found.add(target));
  }
  return [...found];
}

export function dependenciesOf(facts: TableFacts, from: number): number[] {
  return relatedTargets(facts, from, 'dependsOn').filter((target) => target < facts.tab.length);
}

function deriveFacts(index: DocumentIndex): TableFacts {
  const { graph } = index;
  const n = graph.length;
  const links = linksOf(index);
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

  const containsPairs: Pairs = { keys: [], items: [] };
  for (const at of index.relationships) {
    if (relationship[at] !== CONTAINS) continue;
    eachEnd(links, at, FROM, (from) => eachEnd(links, at, TO, (to) => {
      if (from < n && to < n) addPair(containsPairs, from, to);
    }));
  }
  const contains = grouped(n, containsPairs);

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
    const found = itemsOf(contains, holder).filter(meets);
    for (const at of found) {
      if (isPackage(at)) continue;
      for (const member of itemsOf(contains, at)) if (meets(member)) found.push(member);
    }
    return found;
  };

  const contentPairs: Pairs = { keys: [], items: [] };
  const ownerPairs: Pairs = { keys: [], items: [] };
  const inPackage = new Uint8Array(n);
  for (let at = 0; at < n; at++) {
    if (!isPackage(at)) continue;
    for (const member of containedOutsideNestedPackages(at)) {
      addPair(contentPairs, at, member);
      if (!isFile(member)) continue;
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
  for (let k = 0; k < contents.keys.length; k++) contents.items.subarray(contents.start[k], contents.start[k + 1]).sort();

  // Elements that share an id are one user.
  const firstCarrier = (at: number): number => {
    const id = elementId(graph[at]!);
    return id === undefined ? at : index.first(id)!;
  };
  const userPairs: Pairs = { keys: [], items: [] };
  for (let at = 0; at < n; at++) {
    const id = tab[at] === LICENSES ? elementId(graph[at]!) : undefined;
    if (id === undefined) continue;
    walk += 1;
    const license = index.first(id)!;
    meets(license);
    let users = 0;
    const count = (user: number): void => {
      if (meets(user)) users += 1;
    };
    for (let edge = links.intoStart[license]!; edge < links.intoStart[license + 1]!; edge++) {
      const source = links.into[edge]!;
      const code = links.intoCode[edge]!;
      if (code > TO) count(firstCarrier(source));
      else if (code === TO && license === at) eachEnd(links, source, FROM, count);
    }
    if (users > 0) addPair(userPairs, at, users);
  }

  return { links, tab, relationship, counts, document, contents, owners: grouped(n, ownerPairs), licenseUsers: grouped(n, userPairs) };
}

const SCOPE_TABS: ReadonlySet<TabId> = new Set<TabId>(['packages', 'files', 'licenses']);

export function scopeIndex(doc: SpdxDocument, id: string | null): number | null {
  if (id === null) return null;
  const at = documentIndex(doc).first(id);
  return at !== undefined && SCOPE_TABS.has(tabAt(tableFacts(doc), at) ?? 'other') ? at : null;
}

export function isPackageScope(doc: SpdxDocument, scope: number | null): boolean {
  return scope !== null && tabAt(tableFacts(doc), scope) === 'packages';
}

const LICENSE_RELATIONSHIPS = ['hasDeclaredLicense', 'hasConcludedLicense'] as const;

export interface LicenseNote {
  relationship: number;
  type: (typeof LICENSE_RELATIONSHIPS)[number];
  licenses: readonly Chip[];
  comment: string;
}

export function licenseNotes(doc: SpdxDocument, at: number): readonly LicenseNote[] {
  const index = documentIndex(doc);
  const obj = index.graph[at];
  const id = obj ? elementId(obj) : undefined;
  if (id === undefined) return [];
  const notes: LicenseNote[] = [];
  for (const position of relationshipsOf(index, id)) {
    const relationship = index.graph[position];
    if (!relationship) continue;
    const type = LICENSE_RELATIONSHIPS.find((name) => name === relationship['relationshipType']);
    const ends = endpoints(relationship);
    if (type === undefined || !ends.from.includes(id)) continue;
    notes.push({ relationship: position, type, licenses: ends.to.map((end) => chipFor(index, end)), comment: str(relationship, 'comment') });
  }
  return notes;
}

function scopeContents(doc: SpdxDocument, scope: number): ReadonlySet<number> {
  return new Set([scope, ...itemsOf(tableFacts(doc).contents, scope)]);
}

export type PropertyKeys = Readonly<Record<GridTab, readonly string[]>>;

const NO_KEYS: PropertyKeys = { packages: [], vulnerabilities: [], files: [], licenses: [], relationships: [], other: [] };

export function layoutPropertyKeys(layout: TableLayout): PropertyKeys {
  const keysOf = (tab: GridTab): readonly string[] => layout[tab].columns.flatMap(({ id }) => (isPropertyColumn(id) ? [propertyKeyOf(id)] : []));
  return { packages: keysOf('packages'), vulnerabilities: keysOf('vulnerabilities'), files: keysOf('files'), licenses: keysOf('licenses'), relationships: keysOf('relationships'), other: keysOf('other') };
}

export function tabCounts(doc: SpdxDocument, scope: number | null, keys: PropertyKeys = NO_KEYS, vex: readonly VexStatement[] = NO_VEX): Readonly<Record<TabId, number>> {
  const counts = { ...tableFacts(doc).counts, vulnerabilities: tabRows(doc, 'vulnerabilities', scope, keys.vulnerabilities, vex).length };
  if (scope === null) return counts;
  return { ...counts, files: tabRows(doc, 'files', scope, keys.files).length, relationships: tabRows(doc, 'relationships', scope, keys.relationships).length };
}

export function tabRows(doc: SpdxDocument, tab: GridTab, scope: number | null, keys: readonly string[] = [], vex: readonly VexStatement[] = NO_VEX): readonly Row[] {
  const byVex = rowsByRoot.get(doc.root) ?? new WeakMap<readonly VexStatement[], Map<string, readonly Row[]>>();
  rowsByRoot.set(doc.root, byVex);
  const cache = byVex.get(vex) ?? new Map<string, readonly Row[]>();
  byVex.set(vex, cache);
  const scoped = tab === 'other' ? null : scope;
  const wanted = [...new Set(keys)].sort();
  const key = `${tab}\u0000${scoped ?? ''}\u0000${wanted.join('\u0000')}`;
  const known = cache.get(key);
  if (known) return known;
  const built = buildRows(doc, tab, scoped, wanted, vex);
  cache.set(key, built);
  return built;
}

function propertyCells(lookup: NodeLookup, tab: GridTab, obj: JsonObject, at: number, keys: readonly string[]): Cells {
  const facts = tabProperties(tab);
  return Object.fromEntries(keys.map((key) => {
    const cell = propertyCell(obj, at, key, facts.get(key), (ids, source) => chips(lookup, ids, source));
    return [propertyColumnId(key), key === DOWNLOAD ? withAddress(cell) : cell];
  }));
}

function buildRows(doc: SpdxDocument, tab: GridTab, scope: number | null, keys: readonly string[], vex: readonly VexStatement[]): readonly Row[] {
  const index = documentIndex(doc);
  const facts = tableFacts(doc);
  const within = scope !== null && isPackageScope(doc, scope) ? scopeContents(doc, scope) : null;
  if (tab === 'vulnerabilities') return vulnerabilityRows(doc, index, facts, within, keys, vex).map(asRow);
  const context = { facts, security: vexFacts(doc, vex), within, scope };
  const held = tab === 'relationships' ? index.relationships : positionsIn(facts, tab);
  const order = tab === 'other' ? otherOrder(Uint32Array.from(held), (at) => primaryType(index.graph[at] ?? {})) : held;
  return new TableCells(order, (at) => placesOf(index, tab, at, context), (at) => builtRows(index, tab, at, keys, context)).rows;
}

export function rowsOf(lookup: NodeLookup, tab: Exclude<GridTab, 'vulnerabilities'>, at: number, keys: readonly string[]): Row[] {
  return builtRows(lookup, tab, at, keys, null).map(asRow);
}

function builtRows(lookup: NodeLookup, tab: Exclude<GridTab, 'vulnerabilities'>, at: number, keys: readonly string[], context: RowContext | null): BuiltRow[] {
  const obj = lookup.at(at);
  const places = placesOf(lookup, tab, at, context);
  if (obj === undefined || places.length === 0) return [];
  const own = propertyCells(lookup, tab, obj, at, keys);
  if (tab === 'relationships') return relationshipRows(lookup, obj, at, places, own);
  const cells = { ...cellsFor(tab, lookup, context, obj, at), comment: property(obj, at, 'comment', firstLine), ...own };
  return places.map(({ key, marked }) => ({ key, index: at, cells, marked }));
}

function cellsFor(tab: Exclude<GridTab, 'relationships' | 'vulnerabilities'>, lookup: NodeLookup, related: Related | null, obj: JsonObject, at: number): Cells {
  switch (tab) {
    case 'packages':
      return packageCells(lookup, related, obj, at);
    case 'files':
      return fileCells(lookup, related, obj, at);
    case 'licenses':
      return {
        ...(related && { usedBy: { kind: 'number', value: itemsOf(related.facts.licenseUsers, at)[0] ?? 0 } }),
        name: { kind: 'jump', ...labelOf(obj, displayName(obj)) },
        kind: text(primaryType(obj)),
        text: text(typeof obj['simplelicensing_licenseText'] === 'string' ? 'licenseText' : typeof obj['expandedlicensing_additionText'] === 'string' ? 'additionText' : ''),
        id: identifier(obj, at),
      };
    case 'other': {
      const summary = SUMMARY_KEYS.find((key) => str(obj, key) !== '');
      return {
        name: { kind: 'text', ...labelOf(obj, nodeLabel(obj)), source: { index: at, key: 'name' } },
        type: text(primaryType(obj)),
        purpose: purpose(obj, at),
        profile: text(profileTitle(classAssignment(primaryType(obj))?.profile)),
        summary: summary === undefined ? text('') : property(obj, at, summary),
        id: identifier(obj, at),
      };
    }
    default: {
      const exhaustive: never = tab;
      return exhaustive;
    }
  }
}

function text(value: string, source?: CellSource): Cell {
  return source ? { kind: 'text', text: value, source } : { kind: 'text', text: value };
}

function property(obj: JsonObject, at: number, key: string, shown: (value: string) => string = (value) => value): Cell {
  const whole = str(obj, key);
  const cut = shown(whole);
  const source = { index: at, key };
  return cut === whole ? text(whole, source) : { kind: 'text', text: cut, whole, source };
}

const DOWNLOAD = 'software_downloadLocation';

function withAddress(cell: Cell): Cell {
  const href = cell.kind === 'text' ? webAddress(wholeText(cell)) : null;
  return cell.kind === 'text' && href !== null ? { ...cell, href } : cell;
}

function identifier(obj: JsonObject, at: number): Cell {
  const key = ['spdxId', '@id'].find((name) => typeof obj[name] === 'string');
  const cell: Cell = { kind: 'text', text: elementId(obj) ?? '', identifier: true };
  return key === undefined ? cell : { ...cell, source: { index: at, key } };
}

function labelOf(obj: JsonObject, label: string): { text: string; identifier?: true } {
  return label === elementId(obj) ? { text: label, identifier: true } : { text: label };
}

export function showsIdentifier(chip: Chip): boolean {
  return chip.label === chip.id;
}

const SUMMARY_KEYS = ['summary', 'statement', 'description', 'comment'];

function purpose(obj: JsonObject, at: number): Cell {
  return property(obj, at, 'software_primaryPurpose');
}

function chipFor(lookup: NodeLookup, id: string): Chip {
  const at = lookup.first(id);
  const obj = at === undefined ? undefined : lookup.at(at);
  if (at === undefined || !obj) return { index: null, id, label: individualLabel(id) ?? id };
  return { index: at, id, label: displayName(obj) };
}

function chips(lookup: NodeLookup, ids: readonly string[], source?: CellSource): Cell {
  const cell: Cell = { kind: 'chips', chips: [...new Set(ids)].map((id) => chipFor(lookup, id)), unowned: false };
  return source ? { ...cell, source } : cell;
}

function references(lookup: NodeLookup, obj: JsonObject, at: number, key: string): Cell {
  return chips(lookup, refIds(obj[key]), { index: at, key });
}

function licenseChips(lookup: NodeLookup, facts: TableFacts, at: number, type: (typeof LICENSE_RELATIONSHIPS)[number]): Cell {
  const n = facts.tab.length;
  const shown = relatedTargets(facts, at, type).flatMap((target) => (target < n ? chipsAt(lookup, [target]) : chipFor(lookup, facts.links.unknown[target - n]!)));
  return { kind: 'chips', chips: shown, unowned: false };
}

function chipsAt(lookup: NodeLookup, positions: readonly number[]): Chip[] {
  return positions.flatMap((at) => {
    const obj = lookup.at(at);
    return obj ? [{ index: at, id: elementId(obj) ?? '', label: displayName(obj) }] : [];
  });
}

const HASH_SHOWN = 12;

function hashes(lookup: NodeLookup, obj: JsonObject, at: number): Cell {
  const values: string[] = [];
  let brief = '';
  for (const item of inlineOrReferencedNodes(lookup, obj['verifiedUsing'])) {
    const hash = str(item, 'hashValue');
    if (hash === '') continue;
    const algorithm = str(item, 'algorithm');
    const lead = algorithm === '' ? '' : `${algorithm}: `;
    if (values.length === 0) brief = `${lead}${hash.length > HASH_SHOWN ? `${hash.slice(0, HASH_SHOWN)}…` : hash}`;
    values.push(`${lead}${hash}`);
  }
  return { kind: 'overflow', first: brief, values, source: { index: at, key: 'verifiedUsing' } };
}

function strings(value: Json | undefined): string[] {
  if (typeof value === 'string') return [value];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

const NO_TEXT = new Set(['', 'NONE', 'NOASSERTION']);

function noticeTexts(obj: JsonObject): string[] {
  return [...strings(obj['software_copyrightText']), ...strings(obj['software_attributionText'])];
}

function packageCells(lookup: NodeLookup, related: Related | null, obj: JsonObject, at: number): Cells {
  const purl = new Set([...strings(obj['software_packageUrl']), ...identifiersOf(lookup, obj['externalIdentifier'], PACKAGE_URL_TYPES)]);
  return {
    ...(related && relatedPackageCells(lookup, related, obj, at)),
    name: { kind: 'jump', ...labelOf(obj, nodeLabel(obj)) },
    id: identifier(obj, at),
    type: text(primaryType(obj)),
    version: property(obj, at, 'software_packageVersion'),
    supplier: references(lookup, obj, at, 'suppliedBy'),
    originator: references(lookup, obj, at, 'originatedBy'),
    download: withAddress(property(obj, at, DOWNLOAD)),
    hashes: hashes(lookup, obj, at),
    homePage: property(obj, at, 'software_homePage'),
    copyright: property(obj, at, 'software_copyrightText', firstLine),
    purl: text([...purl].join(', ')),
    cpe: text(identifiersOf(lookup, obj['externalIdentifier'], ['cpe22', 'cpe23']).join(', ')),
    purpose: purpose(obj, at),
  };
}

function relatedPackageCells(lookup: NodeLookup, { facts, security: { badges, byProduct } }: Related, obj: JsonObject, at: number): Cells {
  const own = itemsOf(facts.contents, at);
  const notices = new Set<string>();
  for (const holder of [obj, ...own.map((member) => lookup.at(member))]) {
    if (!holder) continue;
    for (const value of noticeTexts(holder)) if (!NO_TEXT.has(value.trim())) notices.add(value);
  }
  const notice = [...notices];
  const depends = dependenciesOf(facts, at);
  return {
    vex: { kind: 'statuses', statuses: badges.get(at) ?? [] },
    concluded: licenseChips(lookup, facts, at, 'hasConcludedLicense'),
    declared: licenseChips(lookup, facts, at, 'hasDeclaredLicense'),
    notice: { kind: 'overflow', first: firstLine(notice[0] ?? ''), values: notice },
    files: { kind: 'number', value: own.filter((member) => facts.tab[member] === FILES).length },
    dependencyCount: { kind: 'number', value: depends.length },
    dependencies: { kind: 'chips', chips: chipsAt(lookup, depends), unowned: false },
    vulnerabilities: {
      kind: 'findings',
      findings: (byProduct.get(at) ?? []).map(({ key, vulnerability, claims }) => {
        const status = claims.at(-1)?.status;
        return { key, label: vulnerability, ...(status === undefined ? {} : { status }) };
      }),
    },
  };
}

function firstLine(value: string): string {
  return value.split(/\r?\n/, 1)[0] ?? '';
}

function fileCells(lookup: NodeLookup, related: Related | null, obj: JsonObject, at: number): Cells {
  const snippet = isKindOf(primaryType(obj), 'software_Snippet');
  const owners = related ? itemsOf(related.facts.owners, at) : [];
  return {
    ...(related && {
      package: { kind: 'chips', chips: chipsAt(lookup, owners), unowned: owners.length === 0 },
      concluded: licenseChips(lookup, related.facts, at, 'hasConcludedLicense'),
      declared: licenseChips(lookup, related.facts, at, 'hasDeclaredLicense'),
    }),
    name: { kind: 'jump', ...labelOf(obj, nodeLabel(obj)) },
    kind: text(snippet ? 'snippet' : str(obj, 'software_fileKind') === 'directory' ? 'directory' : 'file'),
    purpose: purpose(obj, at),
    fromFile: references(lookup, obj, at, 'software_snippetFromFile'),
    contentType: property(obj, at, 'contentType'),
    hashes: hashes(lookup, obj, at),
    copyright: property(obj, at, 'software_copyrightText', firstLine),
    id: identifier(obj, at),
  };
}

interface RowPlace {
  key: string;
  marked: boolean;
  from?: string;
  to?: string;
}

function placesOf(lookup: NodeLookup, tab: Exclude<GridTab, 'vulnerabilities'>, at: number, context: RowContext | null): RowPlace[] {
  const obj = lookup.at(at);
  const within = context?.within ?? null;
  if (obj === undefined || (tab === 'files' && within !== null && !within.has(at))) return [];
  if (tab !== 'relationships') return [{ key: String(at), marked: at === context?.scope }];
  const ends = endpoints(obj);
  const inScope = (id: string | undefined): boolean => {
    const end = id === undefined ? undefined : lookup.first(id);
    return end !== undefined && within !== null && within.has(end);
  };
  const places: RowPlace[] = [];
  const sources: (string | undefined)[] = ends.from.length > 0 ? ends.from : [undefined];
  const targets: (string | undefined)[] = ends.to.length > 0 ? ends.to : [undefined];
  sources.forEach((from, fromAt) => {
    targets.forEach((to, toAt) => {
      if (within === null || inScope(from) || inScope(to)) places.push({ key: `${at}:${fromAt}:${toAt}`, marked: false, from, to });
    });
  });
  return places;
}

function relationshipRows(lookup: NodeLookup, obj: JsonObject, at: number, places: readonly RowPlace[], generic: Cells): BuiltRow[] {
  const shared = {
    ...generic,
    relationshipType: property(obj, at, 'relationshipType'),
    scope: property(obj, at, 'scope'),
    class: text(primaryType(obj)),
    comment: property(obj, at, 'comment', firstLine),
    id: identifier(obj, at),
  };
  return places.map(({ key, marked, from, to }) => ({
    key,
    index: at,
    cells: {
      ...shared,
      from: chips(lookup, from === undefined ? [] : [from], { index: at, key: 'from' }),
      to: chips(lookup, to === undefined ? [] : [to], { index: at, key: 'to' }),
    },
    marked,
  }));
}

export function withoutSource(cell: Cell): Cell {
  if (!('source' in cell)) return cell;
  const { source: _source, ...rest } = cell;
  return rest;
}

function productCell(lookup: NodeLookup, facts: TableFacts, product: Finding['product']): Cell {
  if (product === null) return text('');
  if (product.kind === 'unmatched') return { kind: 'jump', text: product.label, target: null };
  if (product.kind === 'outside') return { kind: 'text', text: product.id, identifier: true };
  const obj = lookup.at(product.index);
  if (!obj) return text('');
  const shown = labelOf(obj, displayName(obj));
  return SCOPE_TABS.has(tabAt(facts, product.index) ?? 'other') ? { kind: 'jump', ...shown, target: product.index } : { kind: 'text', ...shown };
}

function listCell(values: readonly string[], first = values[0] ?? ''): Cell {
  return { kind: 'overflow', first, values };
}

function vulnerabilityRows(doc: SpdxDocument, lookup: NodeLookup, facts: TableFacts, within: ReadonlySet<number> | null, keys: readonly string[], vex: readonly VexStatement[]): BuiltRow[] {
  const rows: BuiltRow[] = [];
  for (const finding of vexFacts(doc, vex).findings) {
    const { product, element } = finding;
    if (within !== null && !(product?.kind === 'element' && within.has(product.index))) continue;
    const obj = element === null ? undefined : lookup.at(element);
    const last = finding.claims.at(-1);
    const overridden = overriddenClaims(finding);
    const own = Object.fromEntries(Object.entries(propertyCells(lookup, 'vulnerabilities', obj ?? {}, element ?? -1, keys)).map(([id, cell]) => [id, cell && withoutSource(cell)]));
    rows.push({
      key: finding.key,
      index: element,
      cells: {
        ...own,
        vulnerability: text(finding.vulnerability),
        status: { kind: 'statuses', statuses: last ? [{ status: last.status }] : [] },
        conflict: listCell(overridden, overridden.length === 0 ? '' : `⚠ ${overridden[0]}`),
        product: productCell(lookup, facts, product),
        justification: text(last?.justification ?? ''),
        details: listCell(last?.details ?? [], firstLine(last?.details[0] ?? '')),
        comment: withoutSource(property(obj ?? {}, element ?? -1, 'comment', firstLine)),
        assessments: listCell(finding.assessments),
        source: text(last ? last.source ?? SPDX_SOURCE : ''),
        id: { kind: 'text', text: (obj && elementId(obj)) ?? '', identifier: true },
      },
      marked: false,
    });
  }
  return rows;
}

const MAJOR_TITLES = new Map<string, string>(Object.entries(PROFILE_TITLE));

function profileTitle(profile: ProfileId | undefined): string {
  if (profile === undefined) return '';
  return MAJOR_TITLES.get(profile) ?? 'Extension';
}

export function cellText(cell: Cell | undefined): string {
  if (!cell) return '';
  switch (cell.kind) {
    case 'text':
    case 'jump':
      return cell.text;
    case 'number':
      return String(cell.value);
    case 'chips':
      return cell.chips.map((chip) => chip.label).join(', ');
    case 'overflow':
      return cell.values.join('\n');
    case 'statuses':
      return cell.statuses.map(({ status, count }) => (count === undefined ? status : `${status} ${count}`)).join(', ');
    case 'findings':
      return cell.findings.map(({ label, status }) => (status === undefined ? label : `${label} ${status}`)).join(', ');
    case 'change':
      return [cell.basis === null ? cell.change : `${cell.change}: ${cell.basis}`, ...cell.details.flat().map(patchText)].join('\n');
    default: {
      const exhaustive: never = cell;
      return exhaustive;
    }
  }
}

export function wholeText(cell: Cell | undefined): string {
  if (cell && (cell.kind === 'text' || cell.kind === 'overflow') && cell.whole !== undefined) return cell.whole;
  return cellText(cell);
}

export interface TableSort {
  column: ColumnId;
  direction: 'asc' | 'desc';
}

export interface ColumnFilter {
  contains: string;
  values: readonly string[] | null;
}

export type ColumnFilters = Readonly<Partial<Record<ColumnId, ColumnFilter>>>;

export const NO_FILTERS: ColumnFilters = {};

export interface Facet {
  value: string;
  count: number;
  identifier?: true;
}

const TEXT_ONLY: ReadonlySet<ColumnId> = new Set<KnownColumnId>(['purl', 'cpe', 'download', 'homePage', 'id', 'copyright', 'comment', 'summary']);

export function offersValues(column: Column): boolean {
  return column.kind !== 'overflow' && !TEXT_ONLY.has(column.id);
}

export function filterActive(filter: ColumnFilter | undefined): filter is ColumnFilter {
  return filter !== undefined && (filter.contains.trim() !== '' || filter.values !== null);
}

export function activeColumns(filters: ColumnFilters): ColumnId[] {
  return (Object.keys(filters) as ColumnId[]).filter((column) => filterActive(filters[column]));
}

export function withFilter(filters: ColumnFilters, column: ColumnId, filter: ColumnFilter | null): ColumnFilters {
  const next: Partial<Record<ColumnId, ColumnFilter>> = { ...filters };
  if (filter !== null && filterActive(filter)) next[column] = { contains: filter.contains.trim(), values: filter.values === null ? null : [...filter.values] };
  else delete next[column];
  return next;
}

export type PanelSectionId = 'document' | 'creation' | 'profiles' | 'root';

export interface PanelSection {
  id: PanelSectionId;
  rows: readonly { key: string; cell: Cell }[];
}

interface PanelSource {
  root: JsonObject;
  document: JsonObject | undefined;
  lookup: NodeLookup;
  typeCounts: ReadonlyMap<string, number>;
}

const panelByRoot = new WeakMap<JsonObject, readonly PanelSection[]>();

export function documentPanel(doc: SpdxDocument): readonly PanelSection[] {
  const known = panelByRoot.get(doc.root);
  if (known) return known;
  const index = documentIndex(doc);
  const document = tableFacts(doc).document;
  const typeCounts = new Map<string, number>();
  for (const item of index.graph) typeCounts.set(primaryType(item), (typeCounts.get(primaryType(item)) ?? 0) + 1);
  const built = panelOf({
    root: doc.root,
    document: document === null ? undefined : index.graph[document],
    lookup: index,
    typeCounts,
  });
  panelByRoot.set(doc.root, built);
  return built;
}

export function panelOf(source: PanelSource): readonly PanelSection[] {
  const obj = source.document;
  const chipsOf = (value: Json | undefined): Cell => chips(source.lookup, refIds(value));
  const sections: PanelSection[] = [];
  if (obj) {
    const namespaces = listOf(obj['namespaceMap']).map((item) => `${str(item, 'prefix')} → ${str(item, 'namespace')}`);
    sections.push({
      id: 'document',
      rows: [
        { key: 'name', cell: text(str(obj, 'name')) },
        { key: 'spdxId', cell: text(elementId(obj) ?? '') },
        { key: 'dataLicense', cell: chipsOf(obj['dataLicense']) },
        { key: 'rootElement', cell: chipsOf(obj['rootElement']) },
        { key: 'profileConformance', cell: text(strings(obj['profileConformance']).join(', ')) },
        { key: 'namespaceMap', cell: { kind: 'overflow', first: namespaces[0] ?? '', values: namespaces } },
        { key: 'import', cell: { kind: 'number', value: listOf(obj['import']).length } },
      ],
    });
    const named = obj['creationInfo'];
    const info = isNode(named) ? named : refIds(named).map((id) => firstNode(source.lookup, id)).find((found) => found !== undefined);
    if (info) {
      sections.push({
        id: 'creation',
        rows: [
          { key: 'created', cell: text(str(info, 'created')) },
          { key: 'createdBy', cell: chipsOf(info['createdBy']) },
          { key: 'createdUsing', cell: chipsOf(info['createdUsing']) },
          { key: 'specVersion', cell: text(str(info, 'specVersion')) },
          { key: 'comment', cell: text(str(info, 'comment')) },
        ],
      });
    }
  }
  const tally = new Map<string, number>();
  for (const [type, count] of source.typeCounts) {
    const title = profileTitle(classAssignment(type)?.profile) || 'Other';
    tally.set(title, (tally.get(title) ?? 0) + count);
  }
  const titles = [...Object.values(PROFILE_TITLE), 'Extension', 'Other'];
  sections.push({
    id: 'profiles',
    rows: titles.flatMap((title) => {
      const value = tally.get(title);
      const cell: Cell = { kind: 'number', value: value ?? 0 };
      return value === undefined ? [] : [{ key: title, cell }];
    }),
  });
  const outside = Object.keys(source.root).filter((key) => key !== '@graph' && key !== '@context');
  sections.push({
    id: 'root',
    rows: ['@context', ...outside].map((key) => ({ key, cell: text(rootText(source.root[key])) })),
  });
  return sections;
}

function rootText(value: Json | undefined): string {
  if (value === undefined) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function listOf(value: Json | undefined): JsonObject[] {
  return Array.isArray(value) ? value.filter(isNode) : [];
}
