import { hasLinks, type StoredSource } from './index.ts';
import type { JsonObject } from './json.ts';
import { listedText, type LicenseTexts, type ListedText } from './license-texts.ts';
import { relationLines, type PopupRelationship } from './popup.ts';
import { licenseNotes, type LicenseNote } from './tables.ts';

export interface Inspected {
  index: number;
  element: JsonObject;
  // null when the source has no links, which is not the same as an element without relationships.
  linked: { relations: readonly PopupRelationship[]; licenses: readonly LicenseNote[] } | null;
  listed: ListedText | null;
}

export function inspect(source: StoredSource, index: number, licenseTexts: LicenseTexts | null): Inspected | null {
  const element = source.at(index);
  return element ? { index, element, linked: hasLinks(source) ? { relations: relationLines(source, element), licenses: licenseNotes(source, element) } : null, listed: listedText(licenseTexts, element) } : null;
}
