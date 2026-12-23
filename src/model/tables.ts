import { classFields, IN_SCOPE_CLASSES, MAJOR_PROFILES, PROFILE_TITLE } from './catalog.ts';
import { classAssignment, CREATABLE_SECURITY_CLASS, isKindOf, primaryType, type ProfileId } from './classify.ts';
import { patchText, type ChangeKind } from './diff.ts';
import { elementId, endpoints, isRelationship, refIds, type SpdxDocument } from './document.ts';
import { relationshipRowsOf } from './digest.ts';
import { documentIndex, identifiersOf, inlineOrReferencedNodes, PACKAGE_URL_TYPES, type DocumentIndex, type NodeLookup } from './index.ts';
import { isJsonObject, type Json, type JsonObject } from './json.ts';
import { individualLabel } from './presentation.ts';
import { displayName, nodeLabel, tabFor, tabOfClass, type GridTab, type TabId } from './tabs.ts';
import { propertyCell, propertyCellKind, type Cell, type CellKind, type CellSource, type Chip } from './cell.ts';
import { objectMatches, type Filter } from './query.ts';
import type { PropertyFact } from './schema-facts.generated.ts';
import { NO_VEX, overriddenClaims, SPDX_SOURCE, vexFacts, type Finding, type VexFacts, type VexStatement } from './vex.ts';
import { webAddress } from './web-address.ts';

export type RowAdd = { kind: 'create'; type: string } | { kind: 'element'; type?: string } | { kind: 'relationship' };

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

export type PropertyColumnId = `property:${string}`;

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

export type ColumnAlign = 'left' | 'center' | 'right';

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
    copyright: 'text', purl: 'text', cpe: 'text', notice: 'overflow', purpose: 'text',
    files: 'number', dependencyCount: 'number', dependencies: 'chips', vulnerabilities: 'findings',
  },
  vulnerabilities: {
    vulnerability: 'text', status: 'statuses', conflict: 'overflow', product: 'jump', justification: 'text',
    details: 'overflow', assessments: 'overflow', source: 'text', id: 'text',
  },
  files: {
    name: 'jump', kind: 'text', purpose: 'text', package: 'chips', fromFile: 'chips', contentType: 'text',
    hashes: 'overflow', concluded: 'chips', declared: 'chips', copyright: 'text', id: 'text',
  },
  licenses: { name: 'jump', kind: 'text', text: 'text', usedBy: 'number', id: 'text' },
  relationships: { from: 'chips', relationshipType: 'text', to: 'chips', scope: 'text', class: 'text', comment: 'text', id: 'text' },
  other: { name: 'text', type: 'text', purpose: 'text', profile: 'text', summary: 'text', id: 'text' },
};

export function visibleColumns(columns: readonly Column[], hidden: ReadonlySet<ColumnId>): readonly Column[] {
  return columns.filter((column, place) => place === 0 || !hidden.has(column.id));
}

export interface Row {
  key: string;
  index: number | null;
  cells: Readonly<Partial<Record<ColumnId, Cell>>>;
  marked: boolean;
  change?: ChangeKind;
  removedElement?: JsonObject;
}

// The elements that the cells of a row read: the whole model, or the held parts of a document past the heap guard.
export interface RowLookup extends NodeLookup {
  at(position: number): JsonObject | undefined;
  first(id: string): number | undefined;
}

const indexLookup = (index: DocumentIndex): RowLookup => ({ at: (position) => index.graph[position], first: (id) => first(index, id), node: index.node });

// The columns whose cells need the relationships of the whole document.
export const RELATED_COLUMNS: Readonly<Record<GridTab, readonly KnownColumnId[]>> = {
  packages: ['vex', 'concluded', 'declared', 'notice', 'files', 'dependencyCount', 'dependencies', 'vulnerabilities'],
  files: ['package', 'concluded', 'declared'],
  licenses: ['usedBy'],
  vulnerabilities: [],
  relationships: [],
  other: [],
};

interface Related {
  facts: TableFacts;
  security: VexFacts;
}

export interface TableFacts {
  tabOf: readonly TabId[];
  counts: Readonly<Record<TabId, number>>;
  document: number | null;
  contents: ReadonlyMap<number, readonly number[]>;
  owners: ReadonlyMap<number, readonly number[]>;
  dependencies: ReadonlyMap<number, readonly number[]>;
  declared: ReadonlyMap<number, readonly string[]>;
  concluded: ReadonlyMap<number, readonly string[]>;
  licenseUsers: ReadonlyMap<number, number>;
}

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

function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (!list) map.set(key, [value]);
  else if (!list.includes(value)) list.push(value);
}

function first(index: DocumentIndex, id: string): number | undefined {
  return index.byId.get(id)?.[0];
}

function addTo<K, V>(map: Map<K, Set<V>>, key: K, value: V): void {
  const set = map.get(key);
  if (set) set.add(value);
  else map.set(key, new Set([value]));
}

const listed = <K, V>(map: ReadonlyMap<K, ReadonlySet<V>>): Map<K, V[]> => new Map([...map].map(([key, set]) => [key, [...set]]));

function resolved(index: DocumentIndex, ids: readonly string[]): number[] {
  const found = new Set<number>();
  for (const id of ids) {
    const at = first(index, id);
    if (at !== undefined) found.add(at);
  }
  return [...found];
}

function deriveFacts(index: DocumentIndex): TableFacts {
  const graph = index.graph;
  const tabOf: TabId[] = [];
  const counts: Record<TabId, number> = { packages: 0, vulnerabilities: 0, files: 0, licenses: 0, relationships: 0, document: 0, other: 0 };
  let documentAt: number | null = null;
  graph.forEach((obj, at) => {
    const tab = tabFor(obj, documentAt === null);
    if (tab === 'document') documentAt = at;
    tabOf.push(tab);
    if (tab !== 'relationships') counts[tab] += 1;
  });

  const containsOut = new Map<number, Set<number>>();
  const dependencies = new Map<number, Set<number>>();
  const declared = new Map<number, Set<string>>();
  const concluded = new Map<number, Set<string>>();
  const users = new Map<number, Set<string>>();
  for (const at of index.relationships) {
    const obj = graph[at];
    if (!obj) continue;
    const ends = endpoints(obj);
    counts.relationships += relationshipRowsOf(obj);
    const type = obj['relationshipType'];
    const sources = resolved(index, ends.from);
    const targets = resolved(index, ends.to);
    for (const target of targets) {
      if (tabOf[target] !== 'licenses') continue;
      const set = users.get(target) ?? new Set<string>();
      for (const id of ends.from) set.add(id);
      users.set(target, set);
    }
    for (const source of sources) {
      if (type === 'contains') for (const target of targets) addTo(containsOut, source, target);
      if (type === 'dependsOn') for (const target of targets) addTo(dependencies, source, target);
      if (type === 'hasDeclaredLicense') for (const id of ends.to) addTo(declared, source, id);
      if (type === 'hasConcludedLicense') for (const id of ends.to) addTo(concluded, source, id);
    }
  }

  const licenseUsers = new Map<number, number>();
  tabOf.forEach((tab, at) => {
    if (tab !== 'licenses') return;
    const obj = graph[at];
    const id = obj ? elementId(obj) : undefined;
    const set = users.get(at) ?? new Set<string>();
    if (id !== undefined) {
      for (const referrer of index.referrersById.get(id) ?? []) {
        if (referrer.index === at) continue;
        const from = graph[referrer.index];
        set.add((from ? elementId(from) : undefined) ?? `#${referrer.index}`);
      }
      set.delete(id);
    }
    licenseUsers.set(at, set.size);
  });

  const containedOutsideNestedPackages = (start: number): number[] => {
    const seen = new Set<number>([start]);
    const queue = [...(containsOut.get(start) ?? [])];
    const found: number[] = [];
    for (let next = 0; next < queue.length; next += 1) {
      const at = queue[next];
      if (at === undefined || seen.has(at)) continue;
      seen.add(at);
      found.push(at);
      if (tabOf[at] !== 'packages') queue.push(...(containsOut.get(at) ?? []));
    }
    return found;
  };

  const contents = new Map<number, number[]>();
  const owners = new Map<number, number[]>();
  tabOf.forEach((tab, at) => {
    if (tab !== 'packages') return;
    const own = containedOutsideNestedPackages(at);
    contents.set(at, own);
    for (const member of own) if (tabOf[member] === 'files') pushTo(owners, member, at);
  });
  graph.forEach((obj, at) => {
    const type = primaryType(obj);
    if (tabOf[at] === 'packages' || !isKindOf(type, 'ElementCollection') || isKindOf(type, 'SpdxDocument')) return;
    const listed = resolved(index, [...refIds(obj['element']), ...refIds(obj['rootElement'])]);
    for (const member of new Set([...containedOutsideNestedPackages(at), ...listed])) {
      const held = owners.get(member);
      if (tabOf[member] !== 'files' || member === at) continue;
      if (held?.some((owner) => tabOf[owner] === 'packages')) continue;
      pushTo(owners, member, at);
    }
  });
  graph.forEach((obj, at) => {
    if (tabOf[at] !== 'files' || owners.has(at)) return;
    const file = resolved(index, refIds(obj['software_snippetFromFile']))[0];
    if (file === undefined) return;
    for (const owner of owners.get(file) ?? []) {
      pushTo(owners, at, owner);
      const own = contents.get(owner);
      if (own && !own.includes(at)) own.push(at);
    }
  });
  for (const own of contents.values()) own.sort((left, right) => left - right);

  return { tabOf, counts, document: documentAt, contents, owners, dependencies: listed(dependencies), declared: listed(declared), concluded: listed(concluded), licenseUsers };
}

const SCOPE_TABS: ReadonlySet<TabId> = new Set<TabId>(['packages', 'files', 'licenses']);

export function scopeIndex(doc: SpdxDocument, id: string | null): number | null {
  if (id === null) return null;
  const at = first(documentIndex(doc), id);
  return at !== undefined && SCOPE_TABS.has(tableFacts(doc).tabOf[at] ?? 'other') ? at : null;
}

export function isPackageScope(doc: SpdxDocument, scope: number | null): boolean {
  return scope !== null && tableFacts(doc).tabOf[scope] === 'packages';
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
  for (const position of index.relationshipsById.get(id) ?? []) {
    const relationship = index.graph[position];
    if (!relationship) continue;
    const type = LICENSE_RELATIONSHIPS.find((name) => name === relationship['relationshipType']);
    const ends = endpoints(relationship);
    if (type === undefined || !ends.from.includes(id)) continue;
    notes.push({ relationship: position, type, licenses: ends.to.map((end) => chipFor(indexLookup(index), end)), comment: str(relationship, 'comment') });
  }
  return notes;
}

function scopeContents(doc: SpdxDocument, scope: number): ReadonlySet<number> {
  return new Set([scope, ...(tableFacts(doc).contents.get(scope) ?? [])]);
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

function propertyCells(lookup: RowLookup, tab: GridTab, obj: JsonObject, at: number, keys: readonly string[]): Row['cells'] {
  const facts = tabProperties(tab);
  return Object.fromEntries(keys.map((key) => {
    const cell = propertyCell(obj, at, key, facts.get(key), (ids, source) => chips(lookup, ids, source));
    return [propertyColumnId(key), key === DOWNLOAD ? withAddress(cell) : cell];
  }));
}

function buildRows(doc: SpdxDocument, tab: GridTab, scope: number | null, keys: readonly string[], vex: readonly VexStatement[]): Row[] {
  const index = documentIndex(doc);
  const lookup = indexLookup(index);
  const facts = tableFacts(doc);
  const within = scope !== null && isPackageScope(doc, scope) ? scopeContents(doc, scope) : null;
  const rows: Row[] = [];
  if (tab === 'vulnerabilities') return vulnerabilityRows(doc, lookup, facts, within, keys, vex);
  if (tab === 'relationships') {
    for (const at of index.relationships) {
      const obj = index.graph[at];
      if (obj) rows.push(...relationshipRows(lookup, obj, at, within, propertyCells(lookup, tab, obj, at, keys)));
    }
    return rows;
  }
  const related = { facts, security: vexFacts(doc, vex) };
  facts.tabOf.forEach((held, at) => {
    const obj = index.graph[at];
    if (held !== tab || !obj) return;
    if (tab === 'files' && within !== null && !within.has(at)) return;
    rows.push({ key: String(at), index: at, cells: { ...cellsFor(tab, lookup, related, obj, at), ...propertyCells(lookup, tab, obj, at, keys) }, marked: at === scope });
  });
  if (tab === 'other') {
    const rank = (row: Row): number => profileRank(primaryType(index.graph[row.index ?? -1] ?? {}));
    rows.sort((left, right) => rank(left) - rank(right)
      || TYPE_ORDER.compare(cellText(left.cells.type), cellText(right.cells.type))
      || (left.index ?? 0) - (right.index ?? 0));
  }
  return rows;
}

// The rows of one element of a document past the heap guard, none until its part is held. Their cells read
// the element and the elements it names, and leave out the columns of RELATED_COLUMNS.
export function ownRows(lookup: RowLookup, tab: Exclude<GridTab, 'vulnerabilities'>, at: number, keys: readonly string[]): Row[] {
  const obj = lookup.at(at);
  if (obj === undefined) return [];
  const own = propertyCells(lookup, tab, obj, at, keys);
  if (tab === 'relationships') return relationshipRows(lookup, obj, at, null, own);
  return [{ key: String(at), index: at, cells: { ...cellsFor(tab, lookup, null, obj, at), ...own }, marked: false }];
}

// The order of the Other tab, from the type of each element.
export function otherOrder(positions: Uint32Array, typeOf: (position: number) => string): Uint32Array {
  const ranks = new Map<string, number>();
  const rank = (position: number): number => {
    const type = typeOf(position);
    let known = ranks.get(type);
    if (known === undefined) ranks.set(type, (known = profileRank(type)));
    return known;
  };
  return positions.slice().sort((left, right) => rank(left) - rank(right) || TYPE_ORDER.compare(typeOf(left), typeOf(right)) || left - right);
}

function cellsFor(tab: Exclude<GridTab, 'relationships' | 'vulnerabilities'>, lookup: RowLookup, related: Related | null, obj: JsonObject, at: number): Row['cells'] {
  switch (tab) {
    case 'packages':
      return packageCells(lookup, related, obj, at);
    case 'files':
      return fileCells(lookup, related, obj, at);
    case 'licenses':
      return {
        ...(related && { usedBy: { kind: 'number', value: related.facts.licenseUsers.get(at) ?? 0 } }),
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

function str(obj: JsonObject, key: string): string {
  const value = obj[key];
  return typeof value === 'string' ? value : '';
}

function purpose(obj: JsonObject, at: number): Cell {
  return property(obj, at, 'software_primaryPurpose');
}

function chipFor(lookup: RowLookup, id: string): Chip {
  const at = lookup.first(id);
  const obj = at === undefined ? undefined : lookup.at(at);
  if (at === undefined || !obj) return { index: null, id, label: individualLabel(id) ?? id };
  return { index: at, id, label: displayName(obj) };
}

function chips(lookup: RowLookup, ids: readonly string[], source?: CellSource): Cell {
  const cell: Cell = { kind: 'chips', chips: [...new Set(ids)].map((id) => chipFor(lookup, id)), unowned: false };
  return source ? { ...cell, source } : cell;
}

function references(lookup: RowLookup, obj: JsonObject, at: number, key: string): Cell {
  return chips(lookup, refIds(obj[key]), { index: at, key });
}

function chipsAt(lookup: RowLookup, positions: readonly number[]): Chip[] {
  return positions.flatMap((at) => {
    const obj = lookup.at(at);
    return obj ? [{ index: at, id: elementId(obj) ?? '', label: displayName(obj) }] : [];
  });
}

const HASH_SHOWN = 12;

function hashes(lookup: RowLookup, obj: JsonObject, at: number): Cell {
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

function packageCells(lookup: RowLookup, related: Related | null, obj: JsonObject, at: number): Row['cells'] {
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

function relatedPackageCells(lookup: RowLookup, { facts, security: { badges, byProduct } }: Related, obj: JsonObject, at: number): Row['cells'] {
  const own = facts.contents.get(at) ?? [];
  const notices = new Set<string>();
  for (const holder of [obj, ...own.map((member) => lookup.at(member))]) {
    if (!holder) continue;
    for (const value of noticeTexts(holder)) if (!NO_TEXT.has(value.trim())) notices.add(value);
  }
  const notice = [...notices];
  const depends = facts.dependencies.get(at) ?? [];
  return {
    vex: { kind: 'statuses', statuses: badges.get(at) ?? [] },
    concluded: chips(lookup, facts.concluded.get(at) ?? []),
    declared: chips(lookup, facts.declared.get(at) ?? []),
    notice: { kind: 'overflow', first: firstLine(notice[0] ?? ''), values: notice },
    files: { kind: 'number', value: own.filter((member) => facts.tabOf[member] === 'files').length },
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

function fileCells(lookup: RowLookup, related: Related | null, obj: JsonObject, at: number): Row['cells'] {
  const snippet = isKindOf(primaryType(obj), 'software_Snippet');
  const owners = related?.facts.owners.get(at) ?? [];
  return {
    ...(related && {
      package: { kind: 'chips', chips: chipsAt(lookup, owners), unowned: owners.length === 0 },
      concluded: chips(lookup, related.facts.concluded.get(at) ?? []),
      declared: chips(lookup, related.facts.declared.get(at) ?? []),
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

function relationshipRows(lookup: RowLookup, obj: JsonObject, at: number, within: ReadonlySet<number> | null, generic: Row['cells']): Row[] {
  const ends = endpoints(obj);
  const inScope = (id: string | undefined): boolean => {
    const end = id === undefined ? undefined : lookup.first(id);
    return end !== undefined && within !== null && within.has(end);
  };
  const shared = {
    ...generic,
    relationshipType: property(obj, at, 'relationshipType'),
    scope: property(obj, at, 'scope'),
    class: text(primaryType(obj)),
    comment: property(obj, at, 'comment', firstLine),
    id: identifier(obj, at),
  };
  const rows: Row[] = [];
  const sources: (string | undefined)[] = ends.from.length > 0 ? ends.from : [undefined];
  const targets: (string | undefined)[] = ends.to.length > 0 ? ends.to : [undefined];
  sources.forEach((from, fromAt) => {
    targets.forEach((to, toAt) => {
      if (within !== null && !inScope(from) && !inScope(to)) return;
      rows.push({
        key: `${at}:${fromAt}:${toAt}`,
        index: at,
        cells: {
          ...shared,
          from: chips(lookup, from === undefined ? [] : [from], { index: at, key: 'from' }),
          to: chips(lookup, to === undefined ? [] : [to], { index: at, key: 'to' }),
        },
        marked: false,
      });
    });
  });
  return rows;
}

function withoutSource(cell: Cell): Cell {
  if (!('source' in cell)) return cell;
  const { source: _source, ...rest } = cell;
  return rest;
}

function productCell(lookup: RowLookup, facts: TableFacts, product: Finding['product']): Cell {
  if (product === null) return text('');
  if (product.kind === 'unmatched') return { kind: 'jump', text: product.label, target: null };
  if (product.kind === 'outside') return { kind: 'text', text: product.id, identifier: true };
  const obj = lookup.at(product.index);
  if (!obj) return text('');
  const shown = labelOf(obj, displayName(obj));
  return SCOPE_TABS.has(facts.tabOf[product.index] ?? 'other') ? { kind: 'jump', ...shown, target: product.index } : { kind: 'text', ...shown };
}

function listCell(values: readonly string[], first = values[0] ?? ''): Cell {
  return { kind: 'overflow', first, values };
}

function vulnerabilityRows(doc: SpdxDocument, lookup: RowLookup, facts: TableFacts, within: ReadonlySet<number> | null, keys: readonly string[], vex: readonly VexStatement[]): Row[] {
  const rows: Row[] = [];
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
        assessments: listCell(finding.assessments),
        source: text(last ? last.source ?? SPDX_SOURCE : ''),
        id: { kind: 'text', text: (obj && elementId(obj)) ?? '', identifier: true },
      },
      marked: false,
    });
  }
  return rows;
}

const PROFILE_ORDER: readonly string[] = MAJOR_PROFILES;

const TYPE_ORDER = new Intl.Collator('en');

function profileRank(type: string): number {
  const profile = classAssignment(type)?.profile;
  const rank = profile === undefined ? -1 : PROFILE_ORDER.indexOf(profile);
  return rank < 0 ? PROFILE_ORDER.length : rank;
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

const CELL_ORDER = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

export function shownRows(doc: SpdxDocument, rows: readonly Row[], filter: Filter, sort: TableSort | null): readonly Row[] {
  const graph = documentIndex(doc).graph;
  const needle = filter.query.trim().toLowerCase();
  let kept = rows;
  if (needle !== '' || filter.type !== '') {
    const typed = { query: '', type: filter.type };
    kept = rows.filter((row) => {
      const obj = row.index === null ? row.removedElement : graph[row.index];
      if (obj ? !objectMatches(obj, typed) : filter.type !== '') return false;
      if (needle === '' || (obj && objectMatches(obj, { query: needle, type: '' }))) return true;
      return Object.values(row.cells).some((cell) => cellText(cell).toLowerCase().includes(needle));
    });
  }
  if (sort === null) return kept;
  const flip = sort.direction === 'asc' ? 1 : -1;
  const place = new Map(kept.map((row, at) => [row, at]));
  return [...kept].sort((left, right) => {
    const a = left.cells[sort.column];
    const b = right.cells[sort.column];
    let compared: number;
    if (a?.kind === 'number' && b?.kind === 'number') compared = (a.value - b.value) * flip;
    else {
      const leftText = cellText(a);
      const rightText = cellText(b);
      if (leftText === '' || rightText === '') compared = leftText === rightText ? 0 : leftText === '' ? 1 : -1;
      else compared = CELL_ORDER.compare(leftText, rightText) * flip;
    }
    return compared || (place.get(left) ?? 0) - (place.get(right) ?? 0);
  });
}

export interface ColumnFilter {
  contains: string;
  values: readonly string[] | null;
}

export type ColumnFilters = Readonly<Partial<Record<ColumnId, ColumnFilter>>>;

export interface Facet {
  value: string;
  count: number;
  identifier?: true;
}

const TEXT_ONLY: ReadonlySet<ColumnId> = new Set<KnownColumnId>(['purl', 'cpe', 'download', 'homePage', 'id', 'copyright', 'comment', 'summary']);

export function offersValues(column: Column): boolean {
  return column.kind !== 'overflow' && !TEXT_ONLY.has(column.id);
}

function filterValues(cell: Cell | undefined): readonly string[] {
  if (cell?.kind === 'chips') {
    const labels = cell.unowned ? [] : [...new Set(cell.chips.map((chip) => chip.label))];
    return labels.length > 0 ? labels : [''];
  }
  if (cell?.kind === 'statuses') return cell.statuses.length > 0 ? cell.statuses.map(({ status }) => status) : [''];
  if (cell?.kind === 'change') return [cell.change];
  if (cell?.kind === 'findings') return cell.findings.length > 0 ? [...new Set(cell.findings.map(({ label }) => label))] : [''];
  return [cellText(cell)];
}

function identifierValues(cell: Cell | undefined): readonly string[] {
  if (cell?.kind === 'chips') return cell.chips.filter(showsIdentifier).map((chip) => chip.label);
  return (cell?.kind === 'text' || cell?.kind === 'jump') && cell.identifier ? [cell.text] : [];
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

export function filterRows(rows: readonly Row[], filters: ColumnFilters, except?: ColumnId): readonly Row[] {
  const tests = activeColumns(filters).filter((column) => column !== except).map((column) => {
    const filter = filters[column];
    const needle = filter?.contains.trim().toLowerCase() ?? '';
    const allowed = filter?.values ? new Set(filter.values) : null;
    return (row: Row): boolean => {
      const cell = row.cells[column];
      if (needle !== '' && !cellText(cell).toLowerCase().includes(needle)) return false;
      return allowed === null || filterValues(cell).some((value) => allowed.has(value));
    };
  });
  if (tests.length === 0) return rows;
  return rows.filter((row) => tests.every((test) => test(row)));
}

export function searchRows(rows: readonly Row[], query: string): readonly Row[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return rows;
  return rows.filter((row) => Object.values(row.cells).some((cell) => cellText(cell).toLowerCase().includes(needle)));
}

export function columnFacets(rows: readonly Row[], column: ColumnId): readonly Facet[] {
  const tally = new Map<string, number>();
  const identifiers = new Set<string>();
  for (const row of rows) {
    const cell = row.cells[column];
    for (const value of filterValues(cell)) tally.set(value, (tally.get(value) ?? 0) + 1);
    for (const value of identifierValues(cell)) identifiers.add(value);
  }
  return [...tally]
    .map(([value, count]): Facet => (identifiers.has(value) ? { value, count, identifier: true } : { value, count }))
    .sort((left, right) => (left.value === '' ? 1 : 0) - (right.value === '' ? 1 : 0) || CELL_ORDER.compare(left.value, right.value));
}

export type PanelSectionId = 'document' | 'creation' | 'profiles' | 'root';

export interface PanelSection {
  id: PanelSectionId;
  rows: readonly { key: string; cell: Cell }[];
}

export interface PanelSource {
  root: JsonObject;
  document: JsonObject | undefined;
  firstById(id: string): { at: number; obj: JsonObject } | undefined;
  typeCounts: ReadonlyMap<string, number>;
}

export function documentPanel(doc: SpdxDocument): readonly PanelSection[] {
  const index = documentIndex(doc);
  const document = tableFacts(doc).document;
  const typeCounts = new Map<string, number>();
  for (const item of index.graph) typeCounts.set(primaryType(item), (typeCounts.get(primaryType(item)) ?? 0) + 1);
  return panelOf({
    root: doc.root,
    document: document === null ? undefined : index.graph[document],
    firstById(id) {
      const at = first(index, id);
      const obj = at === undefined ? undefined : index.graph[at];
      return at === undefined || !obj ? undefined : { at, obj };
    },
    typeCounts,
  });
}

export function panelOf(source: PanelSource): readonly PanelSection[] {
  const obj = source.document;
  const chipsOf = (value: Json | undefined): Cell => ({
    kind: 'chips',
    chips: [...new Set(refIds(value))].map((id) => {
      const found = source.firstById(id);
      return found ? { index: found.at, id, label: displayName(found.obj) } : { index: null, id, label: individualLabel(id) ?? id };
    }),
    unowned: false,
  });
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
    const info = isJsonObject(named) ? named : refIds(named).map((id) => source.firstById(id)?.obj).find((found) => found !== undefined);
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
  return Array.isArray(value) ? value.filter(isJsonObject) : [];
}
