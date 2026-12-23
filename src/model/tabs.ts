import { classAssignment, isKindOf, primaryType } from './classify.ts';
import { elementId, isRelationship } from './document.ts';
import type { JsonObject } from './json.ts';

// The tab of an element and the name it shows, apart from tables.ts so that the part worker does not carry the schema tables.
export const TAB_IDS = ['packages', 'vulnerabilities', 'files', 'licenses', 'relationships', 'document', 'other'] as const;

export type TabId = (typeof TAB_IDS)[number];

export type GridTab = Exclude<TabId, 'document'>;

export const GRID_TABS: readonly GridTab[] = TAB_IDS.filter((id): id is GridTab => id !== 'document');

export function tabOfClass(type: string): GridTab {
  if (isKindOf(type, 'Relationship')) return 'relationships';
  if (isKindOf(type, 'software_Package')) return isKindOf(type, 'dataset_DatasetPackage') ? 'other' : 'packages';
  if (isKindOf(type, 'software_File') || isKindOf(type, 'software_Snippet')) return 'files';
  if (isKindOf(type, 'security_Vulnerability')) return 'vulnerabilities';
  const profile = classAssignment(type)?.profile;
  if (profile === 'simplelicensing' || profile === 'expandedlicensing') return 'licenses';
  return 'other';
}

export const gridTabFor = (obj: JsonObject): GridTab => (isRelationship(obj) ? 'relationships' : tabOfClass(primaryType(obj)));

export function tabFor(obj: JsonObject, firstDocument: boolean): TabId {
  return firstDocument && !isRelationship(obj) && isKindOf(primaryType(obj), 'SpdxDocument') ? 'document' : gridTabFor(obj);
}

export function nodeLabel(obj: JsonObject): string {
  if (typeof obj['name'] === 'string' && obj['name'] !== '') return obj['name'];
  return elementId(obj) ?? primaryType(obj);
}

export function displayName(obj: JsonObject): string {
  const expression = obj['simplelicensing_licenseExpression'];
  return typeof expression === 'string' && expression !== '' ? expression : nodeLabel(obj);
}
