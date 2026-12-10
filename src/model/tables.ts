import { MAJOR_PROFILES, PROFILE_TITLE } from './catalog.ts';
import { classAssignment, isKindOf, primaryType, type ProfileId } from './classify.ts';
import { elementId, endpoints, isRelationship, refIds, type SpdxDocument } from './document.ts';
import { documentIndex, type DocumentIndex } from './index.ts';
import { isJsonObject, type Json, type JsonObject } from './json.ts';
import { individualLabel, nodeLabel, shortenId } from './presentation.ts';
import { objectMatches, type Filter } from './query.ts';

export const TAB_IDS = ['packages', 'files', 'licenses', 'relationships', 'document', 'other'] as const;

export type TabId = (typeof TAB_IDS)[number];

export type GridTab = Exclude<TabId, 'document'>;

// A reference to an element. The index is null when the document holds no
// object with that identifier, and the chip is then drawn as text.
export interface Chip {
  index: number | null;
  id: string;
  label: string;
}

// The property that a cell shows as the element stores it. A cell that is
// derived from several properties or from other elements has no source, and
// it is not edited in place.
export interface CellSource {
  // The position of the element in @graph.
  index: number;
  key: string;
}

export type Cell =
  | { kind: 'text'; text: string; source?: CellSource }
  | { kind: 'number'; value: number; source?: CellSource }
  | { kind: 'chips'; chips: readonly Chip[]; unowned: boolean; source?: CellSource }
  | { kind: 'overflow'; first: string; values: readonly string[]; source?: CellSource }
  | { kind: 'jump'; text: string };

export function cellSource(cell: Cell | undefined): CellSource | undefined {
  return cell === undefined || cell.kind === 'jump' ? undefined : cell.source;
}

export type CellKind = Cell['kind'];

export type ColumnId =
  | 'name' | 'version' | 'supplier' | 'originator' | 'declared' | 'concluded' | 'purl' | 'cpe'
  | 'notice' | 'download' | 'hashes' | 'files' | 'dependencyCount' | 'dependencies' | 'purpose' | 'id'
  | 'kind' | 'package' | 'fromFile' | 'contentType' | 'copyright'
  | 'text' | 'usedBy'
  | 'from' | 'relationshipType' | 'to' | 'scope' | 'class' | 'comment'
  | 'type' | 'profile' | 'summary'
  | 'homePage';

// How much a document is expected to fill a column. On the Packages tab the
// SPDX 3.0.1 Lite profile decides: required is what Lite or the model makes
// mandatory for a package, and recommended is what Lite recommends. On the
// other tabs required is what the model or the schema makes mandatory.
export type ColumnLevel = 'required' | 'recommended' | 'optional';

export const COLUMN_LEVELS: readonly ColumnLevel[] = ['required', 'recommended', 'optional'];

export interface Column {
  id: ColumnId;
  kind: CellKind;
  // Absent for a column that is derived from other elements.
  level?: ColumnLevel;
}

// The SPDX name that heads a column: the property as the document writes it,
// or the relationship type that the column follows. The heading is the same
// in every language. A column that is counted or gathered from other
// elements has no such name, and its heading is a label of the interface.
export const COLUMN_PROPERTY: Readonly<Partial<Record<ColumnId, string>>> = {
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

type ColumnSpec = readonly [ColumnId, CellKind] | readonly [ColumnId, CellKind, ColumnLevel];

function columns(...specs: readonly ColumnSpec[]): readonly Column[] {
  return specs.map(([id, kind, level]) => (level === undefined ? { id, kind } : { id, kind, level }));
}

// The Packages tab follows the order of the package fields of SPDX 2.3:
// name, identifier, version, supplier, originator, download location,
// checksum, home page, concluded license, declared license, copyright
// text, external references, attribution, and purpose. The comments on a
// license have no column: they are mostly empty, and the inspector shows
// them. The columns that the page derives come last.
export const TAB_COLUMNS: Readonly<Record<GridTab, readonly Column[]>> = {
  packages: columns(
    ['name', 'jump', 'required'], ['id', 'text', 'required'], ['type', 'text', 'optional'],
    ['version', 'text', 'required'], ['supplier', 'chips', 'required'], ['originator', 'chips', 'recommended'],
    ['download', 'text', 'recommended'], ['hashes', 'overflow', 'recommended'], ['homePage', 'text', 'recommended'],
    ['concluded', 'chips', 'required'], ['declared', 'chips', 'required'],
    ['copyright', 'text', 'required'], ['purl', 'text', 'recommended'], ['cpe', 'text'],
    ['notice', 'overflow'], ['purpose', 'text', 'optional'],
    ['files', 'number'], ['dependencyCount', 'number'], ['dependencies', 'chips'],
  ),
  files: columns(
    ['name', 'jump', 'required'], ['kind', 'text'], ['purpose', 'text', 'optional'], ['package', 'chips'],
    ['fromFile', 'chips', 'optional'], ['contentType', 'text', 'optional'], ['hashes', 'overflow', 'optional'],
    ['concluded', 'chips', 'optional'], ['declared', 'chips', 'optional'], ['copyright', 'text', 'optional'],
    ['id', 'text', 'required'],
  ),
  // On the Licenses tab a column has a level only where every class of the
  // tab that has its property needs it alike. The text is the license text
  // or the addition text, which each class that has one must carry. The
  // first column rolls up the expression and the name, whose needs differ.
  licenses: columns(['name', 'jump'], ['kind', 'text'], ['text', 'text', 'required'], ['usedBy', 'number'], ['id', 'text', 'required']),
  relationships: columns(
    ['from', 'chips', 'required'], ['relationshipType', 'text', 'required'], ['to', 'chips', 'optional'],
    ['scope', 'text', 'optional'], ['class', 'text', 'optional'], ['comment', 'text', 'optional'], ['id', 'text', 'required'],
  ),
  other: columns(
    ['name', 'text', 'optional'], ['type', 'text', 'optional'], ['purpose', 'text', 'optional'], ['profile', 'text'],
    ['summary', 'text'], ['id', 'text', 'required'],
  ),
};

// The columns of a tab without the hidden ones. The person chooses them on
// every tab that is a grid. The first column names the
// row, so it is always shown.
export function visibleColumns(tab: GridTab, hidden: ReadonlySet<ColumnId>): readonly Column[] {
  return TAB_COLUMNS[tab].filter((column, place) => place === 0 || !hidden.has(column.id));
}

export interface Row {
  // Unique in its tab. One relationship element gives several rows.
  key: string;
  // The position of the row's element in @graph.
  index: number;
  cells: Readonly<Partial<Record<ColumnId, Cell>>>;
  // The row of the element that is the scope.
  marked: boolean;
}

export interface TableFacts {
  tabOf: readonly TabId[];
  counts: Readonly<Record<TabId, number>>;
  // The first SpdxDocument, which the Document tab shows.
  document: number | null;
  // Package → its own contents, in document order.
  contents: ReadonlyMap<number, readonly number[]>;
  // File or snippet → the packages, or else the collections, that own it.
  owners: ReadonlyMap<number, readonly number[]>;
  // Element → the targets of its dependsOn relationships.
  dependencies: ReadonlyMap<number, readonly number[]>;
  // Element → the identifiers its license relationships name.
  declared: ReadonlyMap<number, readonly string[]>;
  concluded: ReadonlyMap<number, readonly string[]>;
  // License → the number of distinct elements that point at it.
  licenseUsers: ReadonlyMap<number, number>;
}

const factsByRoot = new WeakMap<JsonObject, TableFacts>();
const rowsByRoot = new WeakMap<JsonObject, Map<string, readonly Row[]>>();

// The facts the tabs share, derived once for each document.
export function tableFacts(doc: SpdxDocument): TableFacts {
  const known = factsByRoot.get(doc.root);
  if (known) return known;
  const built = deriveFacts(documentIndex(doc));
  factsByRoot.set(doc.root, built);
  return built;
}

function tabFor(obj: JsonObject, firstDocument: boolean): TabId {
  if (isRelationship(obj)) return 'relationships';
  const type = primaryType(obj);
  if (isKindOf(type, 'SpdxDocument')) return firstDocument ? 'document' : 'other';
  if (isKindOf(type, 'software_Package')) return isKindOf(type, 'dataset_DatasetPackage') ? 'other' : 'packages';
  if (isKindOf(type, 'software_File') || isKindOf(type, 'software_Snippet')) return 'files';
  const profile = classAssignment(type)?.profile;
  if (profile === 'simplelicensing' || profile === 'expandedlicensing') return 'licenses';
  return 'other';
}

function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (!list) map.set(key, [value]);
  else if (!list.includes(value)) list.push(value);
}

function first(index: DocumentIndex, id: string): number | undefined {
  return index.byId.get(id)?.[0];
}

function resolved(index: DocumentIndex, ids: readonly string[]): number[] {
  const found: number[] = [];
  for (const id of ids) {
    const at = first(index, id);
    if (at !== undefined && !found.includes(at)) found.push(at);
  }
  return found;
}

function deriveFacts(index: DocumentIndex): TableFacts {
  const graph = index.graph;
  const tabOf: TabId[] = [];
  const counts: Record<TabId, number> = { packages: 0, files: 0, licenses: 0, relationships: 0, document: 0, other: 0 };
  let documentAt: number | null = null;
  graph.forEach((obj, at) => {
    const tab = tabFor(obj, documentAt === null);
    if (tab === 'document') documentAt = at;
    tabOf.push(tab);
    if (tab !== 'relationships') counts[tab] += 1;
  });

  const containsOut = new Map<number, number[]>();
  const dependencies = new Map<number, number[]>();
  const declared = new Map<number, string[]>();
  const concluded = new Map<number, string[]>();
  const users = new Map<number, Set<string>>();
  for (const at of index.relationships) {
    const obj = graph[at];
    if (!obj) continue;
    const ends = endpoints(obj);
    counts.relationships += Math.max(1, ends.from.length) * Math.max(1, ends.to.length);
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
      if (type === 'contains') for (const target of targets) pushTo(containsOut, source, target);
      if (type === 'dependsOn') for (const target of targets) pushTo(dependencies, source, target);
      if (type === 'hasDeclaredLicense') for (const id of ends.to) pushTo(declared, source, id);
      if (type === 'hasConcludedLicense') for (const id of ends.to) pushTo(concluded, source, id);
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

  // The walk passes through files and other elements and stops at a package,
  // so the files of a nested package belong to that package alone.
  const reach = (start: number): number[] => {
    const seen = new Set<number>([start]);
    const queue = [...(containsOut.get(start) ?? [])];
    const found: number[] = [];
    while (queue.length > 0) {
      const at = queue.shift();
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
    const own = reach(at);
    contents.set(at, own);
    for (const member of own) if (tabOf[member] === 'files') pushTo(owners, member, at);
  });
  graph.forEach((obj, at) => {
    const type = primaryType(obj);
    if (tabOf[at] === 'packages' || !isKindOf(type, 'ElementCollection') || isKindOf(type, 'SpdxDocument')) return;
    const listed = resolved(index, [...refIds(obj['element']), ...refIds(obj['rootElement'])]);
    for (const member of new Set([...reach(at), ...listed])) {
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

  return { tabOf, counts, document: documentAt, contents, owners, dependencies, declared, concluded, licenseUsers };
}

// The tabs whose first column opens the graph of the row's element.
const SCOPE_TABS: ReadonlySet<TabId> = new Set<TabId>(['packages', 'files', 'licenses']);

// The position of the element that an identifier names, or null when the
// identifier names no row of the Packages, the Files, or the Licenses tab.
export function scopeIndex(doc: SpdxDocument, id: string | null): number | null {
  if (id === null) return null;
  const at = first(documentIndex(doc), id);
  return at !== undefined && SCOPE_TABS.has(tableFacts(doc).tabOf[at] ?? 'other') ? at : null;
}

// True when the scope is a package. Only a package narrows the tables.
export function isPackageScope(doc: SpdxDocument, scope: number | null): boolean {
  return scope !== null && tableFacts(doc).tabOf[scope] === 'packages';
}

const LICENSE_RELATIONSHIPS = ['hasDeclaredLicense', 'hasConcludedLicense'] as const;

// One license relationship that starts at an element: the licenses it
// names and the comment it carries. The table rolls the licenses up into
// two columns, and the inspector shows the comment beside them.
export interface LicenseNote {
  // The position of the relationship in @graph.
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
    notes.push({ relationship: position, type, licenses: ends.to.map((end) => chipFor(index, end)), comment: str(relationship, 'comment') });
  }
  return notes;
}

// The package and its own contents: what the scoped tabs show.
export function scopeContents(doc: SpdxDocument, scope: number): ReadonlySet<number> {
  return new Set([scope, ...(tableFacts(doc).contents.get(scope) ?? [])]);
}

// The count on each tab button. Files and Relationships follow a package
// scope.
export function tabCounts(doc: SpdxDocument, scope: number | null): Readonly<Record<TabId, number>> {
  const counts = tableFacts(doc).counts;
  if (scope === null) return counts;
  return { ...counts, files: tabRows(doc, 'files', scope).length, relationships: tabRows(doc, 'relationships', scope).length };
}

// The rows of a tab before the search, the type filter, and the sort. The
// same array is returned until the document or the scope changes.
export function tabRows(doc: SpdxDocument, tab: GridTab, scope: number | null): readonly Row[] {
  const cache = rowsByRoot.get(doc.root) ?? new Map<string, readonly Row[]>();
  rowsByRoot.set(doc.root, cache);
  const scoped = tab === 'other' ? null : scope;
  const key = `${tab}\u0000${scoped ?? ''}`;
  const known = cache.get(key);
  if (known) return known;
  const built = buildRows(doc, tab, scoped);
  cache.set(key, built);
  return built;
}

function buildRows(doc: SpdxDocument, tab: GridTab, scope: number | null): Row[] {
  const index = documentIndex(doc);
  const facts = tableFacts(doc);
  // A file or a license as the scope marks its row and narrows no tab.
  const within = scope !== null && isPackageScope(doc, scope) ? scopeContents(doc, scope) : null;
  const rows: Row[] = [];
  if (tab === 'relationships') {
    for (const at of index.relationships) {
      const obj = index.graph[at];
      if (obj) rows.push(...relationshipRows(index, obj, at, within));
    }
    return rows;
  }
  facts.tabOf.forEach((held, at) => {
    const obj = index.graph[at];
    if (held !== tab || !obj) return;
    if (tab === 'files' && within !== null && !within.has(at)) return;
    rows.push({ key: String(at), index: at, cells: cellsFor(tab, index, facts, obj, at), marked: at === scope });
  });
  if (tab === 'other') {
    const order = new Intl.Collator('en');
    const rank = (row: Row): number => profileRank(index.graph[row.index]);
    rows.sort((left, right) => rank(left) - rank(right)
      || order.compare(cellText(left.cells.type), cellText(right.cells.type))
      || left.index - right.index);
  }
  return rows;
}

function cellsFor(tab: Exclude<GridTab, 'relationships'>, index: DocumentIndex, facts: TableFacts, obj: JsonObject, at: number): Row['cells'] {
  switch (tab) {
    case 'packages':
      return packageCells(index, facts, obj, at);
    case 'files':
      return fileCells(index, facts, obj, at);
    case 'licenses':
      return {
        name: { kind: 'jump', text: displayName(obj) },
        kind: text(primaryType(obj)),
        text: text(typeof obj['simplelicensing_licenseText'] === 'string' ? 'licenseText' : typeof obj['expandedlicensing_additionText'] === 'string' ? 'additionText' : ''),
        usedBy: { kind: 'number', value: facts.licenseUsers.get(at) ?? 0 },
        id: identifier(obj, at),
      };
    case 'other': {
      const summary = SUMMARY_KEYS.find((key) => str(obj, key) !== '');
      return {
        name: text(nodeLabel(obj), { index: at, key: 'name' }),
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

// The cell of one string property.
function property(obj: JsonObject, at: number, key: string, shown: (value: string) => string = (value) => value): Cell {
  return text(shown(str(obj, key)), { index: at, key });
}

function identifier(obj: JsonObject, at: number): Cell {
  const key = ['spdxId', '@id'].find((name) => typeof obj[name] === 'string');
  return text(elementId(obj) ?? '', key === undefined ? undefined : { index: at, key });
}

const SUMMARY_KEYS = ['summary', 'statement', 'description', 'comment'];

function str(obj: JsonObject, key: string): string {
  const value = obj[key];
  return typeof value === 'string' ? value : '';
}

// The primary purpose of a software artifact, such as install, archive, or
// library. An element of another class has none, and its cell is empty.
function purpose(obj: JsonObject, at: number): Cell {
  return property(obj, at, 'software_primaryPurpose');
}

// The license expression of a license element, and the label of any other.
export function displayName(obj: JsonObject): string {
  const expression = str(obj, 'simplelicensing_licenseExpression');
  return expression !== '' ? expression : nodeLabel(obj);
}

function chipFor(index: DocumentIndex, id: string): Chip {
  const at = first(index, id);
  const obj = at === undefined ? undefined : index.graph[at];
  if (at === undefined || !obj) return { index: null, id, label: individualLabel(id) ?? shortenId(id) };
  return { index: at, id, label: displayName(obj) };
}

function chips(index: DocumentIndex, ids: readonly string[], source?: CellSource): Cell {
  const cell: Cell = { kind: 'chips', chips: [...new Set(ids)].map((id) => chipFor(index, id)), unowned: false };
  return source ? { ...cell, source } : cell;
}

// The cell of one property that names elements.
function references(index: DocumentIndex, obj: JsonObject, at: number, key: string): Cell {
  return chips(index, refIds(obj[key]), { index: at, key });
}

function chipsAt(index: DocumentIndex, positions: readonly number[]): Chip[] {
  return positions.flatMap((at) => {
    const obj = index.graph[at];
    return obj ? [{ index: at, id: elementId(obj) ?? '', label: displayName(obj) }] : [];
  });
}

const HASH_SHOWN = 12;

function hashes(obj: JsonObject, at: number): Cell {
  const value = obj['verifiedUsing'];
  const values: string[] = [];
  let brief = '';
  for (const item of Array.isArray(value) ? value : []) {
    if (!isJsonObject(item)) continue;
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

function identifiers(obj: JsonObject, types: readonly string[]): string[] {
  const value = obj['externalIdentifier'];
  const found: string[] = [];
  for (const item of Array.isArray(value) ? value : []) {
    if (!isJsonObject(item) || !types.includes(str(item, 'externalIdentifierType'))) continue;
    const identifier = str(item, 'identifier');
    if (identifier !== '') found.push(identifier);
  }
  return found;
}

function packageCells(index: DocumentIndex, facts: TableFacts, obj: JsonObject, at: number): Row['cells'] {
  const own = facts.contents.get(at) ?? [];
  const notices = new Set<string>();
  for (const holder of [obj, ...own.map((member) => index.graph[member])]) {
    if (!holder) continue;
    for (const value of noticeTexts(holder)) if (!NO_TEXT.has(value.trim())) notices.add(value);
  }
  const notice = [...notices];
  const depends = facts.dependencies.get(at) ?? [];
  const purl = new Set([...strings(obj['software_packageUrl']), ...identifiers(obj, ['packageUrl'])]);
  return {
    name: { kind: 'jump', text: nodeLabel(obj) },
    id: identifier(obj, at),
    type: text(primaryType(obj)),
    version: property(obj, at, 'software_packageVersion'),
    supplier: references(index, obj, at, 'suppliedBy'),
    originator: references(index, obj, at, 'originatedBy'),
    download: property(obj, at, 'software_downloadLocation'),
    hashes: hashes(obj, at),
    homePage: property(obj, at, 'software_homePage'),
    concluded: chips(index, facts.concluded.get(at) ?? []),
    declared: chips(index, facts.declared.get(at) ?? []),
    copyright: property(obj, at, 'software_copyrightText', firstLine),
    purl: text([...purl].join(', ')),
    cpe: text(identifiers(obj, ['cpe22', 'cpe23']).join(', ')),
    notice: { kind: 'overflow', first: firstLine(notice[0] ?? ''), values: notice },
    purpose: purpose(obj, at),
    files: { kind: 'number', value: own.filter((member) => facts.tabOf[member] === 'files').length },
    dependencyCount: { kind: 'number', value: depends.length },
    dependencies: { kind: 'chips', chips: chipsAt(index, depends), unowned: false },
  };
}

function firstLine(value: string): string {
  return value.split('\n', 1)[0] ?? '';
}

function fileCells(index: DocumentIndex, facts: TableFacts, obj: JsonObject, at: number): Row['cells'] {
  const snippet = isKindOf(primaryType(obj), 'software_Snippet');
  const owners = facts.owners.get(at) ?? [];
  return {
    name: { kind: 'jump', text: nodeLabel(obj) },
    kind: text(snippet ? 'snippet' : str(obj, 'software_fileKind') === 'directory' ? 'directory' : 'file'),
    purpose: purpose(obj, at),
    package: { kind: 'chips', chips: chipsAt(index, owners), unowned: owners.length === 0 },
    fromFile: references(index, obj, at, 'software_snippetFromFile'),
    contentType: property(obj, at, 'contentType'),
    hashes: hashes(obj, at),
    concluded: chips(index, facts.concluded.get(at) ?? []),
    declared: chips(index, facts.declared.get(at) ?? []),
    copyright: property(obj, at, 'software_copyrightText', firstLine),
    id: identifier(obj, at),
  };
}

function relationshipRows(index: DocumentIndex, obj: JsonObject, at: number, within: ReadonlySet<number> | null): Row[] {
  const ends = endpoints(obj);
  const inScope = (id: string | undefined): boolean => {
    const end = id === undefined ? undefined : first(index, id);
    return end !== undefined && within !== null && within.has(end);
  };
  const shared = {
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
          from: chips(index, from === undefined ? [] : [from], { index: at, key: 'from' }),
          to: chips(index, to === undefined ? [] : [to], { index: at, key: 'to' }),
        },
        marked: false,
      });
    });
  });
  return rows;
}

const PROFILE_ORDER: readonly string[] = MAJOR_PROFILES;

function profileRank(obj: JsonObject | undefined): number {
  const profile = obj ? classAssignment(primaryType(obj))?.profile : undefined;
  const rank = profile === undefined ? -1 : PROFILE_ORDER.indexOf(profile);
  return rank < 0 ? PROFILE_ORDER.length : rank;
}

const MAJOR_TITLES = new Map<string, string>(Object.entries(PROFILE_TITLE));

function profileTitle(profile: ProfileId | undefined): string {
  if (profile === undefined) return '';
  return MAJOR_TITLES.get(profile) ?? 'Extension';
}

// The text of a cell, which the search reads and the sort compares.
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
    default: {
      const exhaustive: never = cell;
      return exhaustive;
    }
  }
}

export interface TableSort {
  column: ColumnId;
  direction: 'asc' | 'desc';
}

const CELL_ORDER = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

// The rows that the search and the type filter keep, in the sorted order.
// A row stays when its element matches the search text, or when the text of
// one of its cells does: a search for a license name finds the packages that
// declare it.
export function shownRows(doc: SpdxDocument, rows: readonly Row[], filter: Filter, sort: TableSort | null): readonly Row[] {
  const graph = documentIndex(doc).graph;
  const needle = filter.query.trim().toLowerCase();
  let kept = rows;
  if (needle !== '' || filter.type !== '') {
    const typed = { query: '', type: filter.type };
    kept = rows.filter((row) => {
      const obj = graph[row.index];
      if (!obj || !objectMatches(obj, typed)) return false;
      if (needle === '' || objectMatches(obj, { query: needle, type: '' })) return true;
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

// What one column asks of a row. Both parts must hold.
export interface ColumnFilter {
  // Text that the cell must contain, compared without case. Empty asks nothing.
  contains: string;
  // The values the cell may hold. Null allows every value.
  values: readonly string[] | null;
}

export type ColumnFilters = Readonly<Partial<Record<ColumnId, ColumnFilter>>>;

export interface Facet {
  value: string;
  count: number;
}

// The columns whose values are long or nearly unique. A list of their
// distinct values would be as long as the tab, so they filter by text only.
const TEXT_ONLY: ReadonlySet<ColumnId> = new Set<ColumnId>(['purl', 'cpe', 'download', 'homePage', 'id', 'copyright', 'comment', 'summary']);

// True when the filter of a column offers its distinct values to check.
export function offersValues(column: Column): boolean {
  return column.kind !== 'overflow' && !TEXT_ONLY.has(column.id);
}

// The values a cell counts under. A cell of chips counts under each chip,
// and an empty cell counts under the empty value.
export function filterValues(cell: Cell | undefined): readonly string[] {
  if (cell?.kind === 'chips') {
    const labels = cell.unowned ? [] : [...new Set(cell.chips.map((chip) => chip.label))];
    return labels.length > 0 ? labels : [''];
  }
  return [cellText(cell)];
}

export function filterActive(filter: ColumnFilter | undefined): filter is ColumnFilter {
  return filter !== undefined && (filter.contains.trim() !== '' || filter.values !== null);
}

// The columns that narrow the rows, in no particular order.
export function activeColumns(filters: ColumnFilters): ColumnId[] {
  return (Object.keys(filters) as ColumnId[]).filter((column) => filterActive(filters[column]));
}

// The filters with one column set, or cleared when the filter asks nothing.
export function withFilter(filters: ColumnFilters, column: ColumnId, filter: ColumnFilter | null): ColumnFilters {
  const next: Partial<Record<ColumnId, ColumnFilter>> = { ...filters };
  if (filter !== null && filterActive(filter)) next[column] = { contains: filter.contains.trim(), values: filter.values === null ? null : [...filter.values] };
  else delete next[column];
  return next;
}

// The rows that pass the filter of every column, in the order given. The
// column named by `except` is left out: its popup lists the values that the
// other filters leave.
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

// The rows of one tab with the text in a cell, in any column and without
// regard to case. This is the search inside a table: it reads what the
// cells show and nothing else of the element.
export function searchRows(rows: readonly Row[], query: string): readonly Row[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return rows;
  return rows.filter((row) => Object.values(row.cells).some((cell) => cellText(cell).toLowerCase().includes(needle)));
}

// The distinct values of a column with the number of rows under each, in
// reading order with the empty value last.
export function columnFacets(rows: readonly Row[], column: ColumnId): readonly Facet[] {
  const tally = new Map<string, number>();
  for (const row of rows) {
    for (const value of filterValues(row.cells[column])) tally.set(value, (tally.get(value) ?? 0) + 1);
  }
  return [...tally]
    .map(([value, count]) => ({ value, count }))
    .sort((left, right) => (left.value === '' ? 1 : 0) - (right.value === '' ? 1 : 0) || CELL_ORDER.compare(left.value, right.value));
}

export type PanelSectionId = 'document' | 'creation' | 'profiles';

export interface PanelSection {
  id: PanelSectionId;
  rows: readonly { key: string; cell: Cell }[];
}

// The Document tab: the first SpdxDocument, the creation information that it
// names, and the objects of @graph counted by profile.
export function documentPanel(doc: SpdxDocument): readonly PanelSection[] {
  const index = documentIndex(doc);
  const facts = tableFacts(doc);
  const obj = facts.document === null ? undefined : index.graph[facts.document];
  const sections: PanelSection[] = [];
  if (obj) {
    const namespaces = listOf(obj['namespaceMap']).map((item) => `${str(item, 'prefix')} → ${str(item, 'namespace')}`);
    sections.push({
      id: 'document',
      rows: [
        { key: 'name', cell: text(str(obj, 'name')) },
        { key: 'spdxId', cell: text(elementId(obj) ?? '') },
        { key: 'dataLicense', cell: chips(index, refIds(obj['dataLicense'])) },
        { key: 'rootElement', cell: chips(index, refIds(obj['rootElement'])) },
        { key: 'profileConformance', cell: text(strings(obj['profileConformance']).join(', ')) },
        { key: 'namespaceMap', cell: { kind: 'overflow', first: namespaces[0] ?? '', values: namespaces } },
        { key: 'import', cell: { kind: 'number', value: listOf(obj['import']).length } },
      ],
    });
    const named = obj['creationInfo'];
    const info = isJsonObject(named) ? named : index.graph[resolved(index, refIds(named))[0] ?? -1];
    if (info) {
      sections.push({
        id: 'creation',
        rows: [
          { key: 'created', cell: text(str(info, 'created')) },
          { key: 'createdBy', cell: chips(index, refIds(info['createdBy'])) },
          { key: 'createdUsing', cell: chips(index, refIds(info['createdUsing'])) },
          { key: 'specVersion', cell: text(str(info, 'specVersion')) },
          { key: 'comment', cell: text(str(info, 'comment')) },
        ],
      });
    }
  }
  const tally = new Map<string, number>();
  for (const item of index.graph) {
    const title = profileTitle(classAssignment(primaryType(item))?.profile) || 'Other';
    tally.set(title, (tally.get(title) ?? 0) + 1);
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
  return sections;
}

function listOf(value: Json | undefined): JsonObject[] {
  return Array.isArray(value) ? value.filter(isJsonObject) : [];
}
