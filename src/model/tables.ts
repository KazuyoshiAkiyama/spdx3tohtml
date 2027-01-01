import { classProperties, SUPPORTED_CLASSES, PROFILE_TITLE } from './catalog.ts';
import { classAssignment, type ProfileId } from './classify.ts';
import { diffLineText, type ChangeKind } from './diff.ts';
import { elementId, endpoints, refIds } from './document.ts';
import { firstNode, type DocumentIndex, type NodeLookup } from './index.ts';
import { isNode, str, type Json, type JsonObject } from './json.ts';
import { relationshipsOf } from './links.ts';
import { individualLabel } from './presentation.ts';
import { displayName, tabOfClass, type GridTab } from './tabs.ts';
import { propertyCellKind, type Cell, type CellKind, type CellSource, type Chip } from './cell.ts';
import type { PropertyFact } from './schema-facts.generated.ts';

type RowAdd = { kind: 'create'; type: string } | { kind: 'element'; type?: string } | { kind: 'relationship' };

export const ADD_ROW: Readonly<Record<GridTab, RowAdd>> = {
  packages: { kind: 'create', type: 'software_Package' },
  vulnerabilities: { kind: 'element', type: 'security_Vulnerability' },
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

export type Cells = Readonly<Partial<Record<ColumnId, Cell>>>;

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

export function columnCheck(layout: TableLayout): (tab: GridTab, id: string) => id is ColumnId {
  return (tab, id): id is ColumnId => layout[tab].columns.some((column) => column.id === id);
}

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
    name: 'link', vex: 'statuses', id: 'text', type: 'text', version: 'text', supplier: 'chips', originator: 'chips',
    download: 'text', hashes: 'overflow', homePage: 'text', concluded: 'chips', declared: 'chips',
    copyright: 'text', purl: 'text', cpe: 'text', notice: 'overflow', comment: 'text', purpose: 'text',
    files: 'number', dependencyCount: 'number', dependencies: 'chips', vulnerabilities: 'findings',
  },
  vulnerabilities: {
    vulnerability: 'text', status: 'statuses', conflict: 'overflow', product: 'link', justification: 'text',
    details: 'overflow', comment: 'text', assessments: 'overflow', source: 'text', id: 'text',
  },
  files: {
    name: 'link', kind: 'text', purpose: 'text', package: 'chips', fromFile: 'chips', contentType: 'text',
    hashes: 'overflow', concluded: 'chips', declared: 'chips', copyright: 'text', comment: 'text', id: 'text',
  },
  licenses: { name: 'link', kind: 'text', text: 'text', comment: 'text', usedBy: 'number', id: 'text' },
  relationships: { from: 'chips', relationshipType: 'text', to: 'chips', scope: 'text', class: 'text', comment: 'text', id: 'text' },
  other: { name: 'text', type: 'text', purpose: 'text', profile: 'text', summary: 'text', comment: 'text', id: 'text' },
};

export function visibleColumns(columns: readonly Column[], hidden: ReadonlySet<ColumnId>): readonly Column[] {
  return columns.filter((column, place) => place === 0 || !hidden.has(column.id));
}

export interface Row {
  key: string;
  // The position in the graph of the document the rows were built from; null for a removed row of the diff, which has removedElement.
  index: number | null;
  // Built on the first call and kept, but rebuilt once reading other tables pushes it out: never compare it by identity across such reads, and never mutate it.
  cells(): Cells;
  marked: boolean;
  change?: ChangeKind;
  removedElement?: JsonObject;
}

const propertiesByTab = new Map<GridTab, ReadonlyMap<string, PropertyFact>>();

export function tabProperties(tab: GridTab): ReadonlyMap<string, PropertyFact> {
  const known = propertiesByTab.get(tab);
  if (known) return known;
  const facts = new Map<string, PropertyFact>();
  for (const type of SUPPORTED_CLASSES) {
    if (tabOfClass(type) !== tab) continue;
    for (const field of classProperties(type)) if (!facts.has(field.key)) facts.set(field.key, field);
  }
  const sorted = new Map([...facts].sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)));
  propertiesByTab.set(tab, sorted);
  return sorted;
}

export function propertyColumnKind(tab: GridTab, key: string): CellKind | undefined {
  const fact = tabProperties(tab).get(key);
  return fact === undefined ? undefined : propertyCellKind(fact);
}

export const LICENSE_RELATIONSHIPS = ['hasDeclaredLicense', 'hasConcludedLicense'] as const;

export interface LicenseNote {
  relationship: number;
  type: (typeof LICENSE_RELATIONSHIPS)[number];
  licenses: readonly Chip[];
  comment: string;
}

export function licenseNotes(source: DocumentIndex, obj: JsonObject): readonly LicenseNote[] {
  const id = elementId(obj);
  if (id === undefined) return [];
  const notes: LicenseNote[] = [];
  for (const position of relationshipsOf(source, id)) {
    const relationship = source.at(position);
    if (!relationship) continue;
    const type = LICENSE_RELATIONSHIPS.find((name) => name === relationship['relationshipType']);
    const ends = endpoints(relationship);
    if (type === undefined || !ends.from.includes(id)) continue;
    notes.push({ relationship: position, type, licenses: ends.to.map((end) => chipFor(source, end)), comment: str(relationship, 'comment') });
  }
  return notes;
}

export type PropertyKeys = Readonly<Record<GridTab, readonly string[]>>;

export function layoutPropertyKeys(layout: TableLayout): PropertyKeys {
  const keysOf = (tab: GridTab): readonly string[] => layout[tab].columns.flatMap(({ id }) => (isPropertyColumn(id) ? [propertyKeyOf(id)] : []));
  return { packages: keysOf('packages'), vulnerabilities: keysOf('vulnerabilities'), files: keysOf('files'), licenses: keysOf('licenses'), relationships: keysOf('relationships'), other: keysOf('other') };
}

export function text(value: string, source?: CellSource): Cell {
  return source ? { kind: 'text', text: value, source } : { kind: 'text', text: value };
}

export function showsIdentifier(chip: Chip): boolean {
  return chip.label === chip.id;
}

export function chipFor(lookup: NodeLookup, id: string): Chip {
  const at = lookup.first(id);
  const obj = at === undefined ? undefined : lookup.at(at);
  if (at === undefined || !obj) return { index: null, id, label: individualLabel(id) ?? id };
  return { index: at, id, label: displayName(obj) };
}

export function chips(lookup: NodeLookup, ids: readonly string[], source?: CellSource): Cell {
  const cell: Cell = { kind: 'chips', chips: [...new Set(ids)].map((id) => chipFor(lookup, id)), withoutPackage: false };
  return source ? { ...cell, source } : cell;
}

export function strings(value: Json | undefined): string[] {
  if (typeof value === 'string') return [value];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

export function withoutSource(cell: Cell): Cell {
  if (!('source' in cell)) return cell;
  const { source: _source, ...rest } = cell;
  return rest;
}

const MAJOR_TITLES = new Map<string, string>(Object.entries(PROFILE_TITLE));

export function profileTitle(profile: ProfileId | undefined): string {
  if (profile === undefined) return '';
  return MAJOR_TITLES.get(profile) ?? 'Extension';
}

export function cellText(cell: Cell | undefined): string {
  if (!cell) return '';
  switch (cell.kind) {
    case 'text':
    case 'link':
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
      return [cell.matchedBy === null ? cell.change : `${cell.change}: ${cell.matchedBy}`, ...cell.details.flat().map(diffLineText)].join('\n');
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

export type DocumentSectionId = 'document' | 'creation' | 'profiles' | 'root';

export interface DocumentSection {
  id: DocumentSectionId;
  rows: readonly { key: string; cell: Cell }[];
}

interface DocumentSectionSource {
  root: JsonObject;
  document: JsonObject | undefined;
  lookup: NodeLookup;
  typeCounts: ReadonlyMap<string, number>;
}

export function documentSections(source: DocumentSectionSource): readonly DocumentSection[] {
  const obj = source.document;
  const chipsOf = (value: Json | undefined): Cell => chips(source.lookup, refIds(value));
  const sections: DocumentSection[] = [];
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
