import type { Lang } from '../html/page.ts';
import { COLUMN_PROPERTY, isPropertyColumn, propertyKeyOf, type Column, type ColumnId, type ColumnLevel, type KnownColumnId } from '../model/tables.ts';
import type { TabId } from '../model/tabs.ts';
import { text, type CopyKey } from './i18n.ts';

export const TAB_LABEL = {
  packages: 'tabPackages',
  vulnerabilities: 'tabVulnerabilities',
  files: 'tabFiles',
  licenses: 'tabLicenses',
  relationships: 'tabRelationships',
  document: 'tabDocument',
  other: 'tabOther',
} as const satisfies Record<TabId, CopyKey>;

const COLUMN_LABEL = {
  name: 'columnName',
  version: 'columnVersion',
  supplier: 'columnSupplier',
  originator: 'columnOriginator',
  declared: 'columnDeclared',
  concluded: 'columnConcluded',
  purl: 'columnPurl',
  cpe: 'columnCpe',
  notice: 'columnNotice',
  download: 'columnDownload',
  hashes: 'columnHashes',
  files: 'columnFiles',
  dependencyCount: 'columnDependencyCount',
  dependencies: 'columnDependencies',
  vulnerabilities: 'tabVulnerabilities',
  purpose: 'columnPurpose',
  id: 'columnId',
  kind: 'columnKind',
  package: 'columnPackage',
  fromFile: 'columnFromFile',
  contentType: 'columnContentType',
  copyright: 'columnCopyright',
  text: 'columnText',
  usedBy: 'columnUsedBy',
  from: 'relationshipFrom',
  relationshipType: 'columnRelationshipType',
  to: 'relationshipTo',
  scope: 'columnScope',
  class: 'columnClass',
  comment: 'columnComment',
  type: 'columnType',
  profile: 'columnProfile',
  summary: 'columnSummary',
  homePage: 'columnHomePage',
  vex: 'columnVex',
  vulnerability: 'columnVulnerability',
  status: 'columnStatus',
  conflict: 'columnConflict',
  product: 'columnProduct',
  justification: 'columnJustification',
  details: 'columnDetails',
  assessments: 'columnAssessments',
  source: 'columnSource',
  change: 'columnChange',
} as const satisfies Record<KnownColumnId | 'change', CopyKey>;

export const LEVEL_LABEL = {
  required: 'levelRequired',
  recommended: 'levelRecommended',
  optional: 'levelOptional',
} as const satisfies Record<ColumnLevel, CopyKey>;

export const columnLabel = (lang: Lang, column: KnownColumnId): string => text(lang, COLUMN_LABEL[column]);

export function columnTitle(lang: Lang, column: ColumnId): string {
  if (isPropertyColumn(column)) return propertyKeyOf(column);
  return (column === 'change' ? undefined : COLUMN_PROPERTY[column]) ?? text(lang, COLUMN_LABEL[column]);
}

export function columnHint(lang: Lang, column: Column): string {
  const label = isPropertyColumn(column.id) ? propertyKeyOf(column.id) : text(lang, COLUMN_LABEL[column.id]);
  const head = column.level === undefined ? label : `${label} · ${text(lang, LEVEL_LABEL[column.level])}`;
  return column.help === undefined ? head : `${head}\n${column.help}`;
}
