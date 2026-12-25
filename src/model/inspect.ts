import type { ElementSource } from './index.ts';
import type { JsonObject } from './json.ts';
import { listedText, type LicenseTexts, type ListedText } from './license-texts.ts';
import { relationLines, type PopupRelation } from './popup.ts';
import { licenseNotes, type LicenseNote } from './tables.ts';

export interface Inspected {
  index: number;
  element: JsonObject;
  relations: readonly PopupRelation[];
  licenses: readonly LicenseNote[];
  listed: ListedText | null;
}

export function inspect(source: ElementSource, index: number, licenseTexts: LicenseTexts | null): Inspected | null {
  const element = source.at(index);
  return element ? { index, element, relations: relationLines(source, element), licenses: licenseNotes(source, element), listed: listedText(licenseTexts, element) } : null;
}
