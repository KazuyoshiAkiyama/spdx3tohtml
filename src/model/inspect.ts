import type { JsonObject } from './json.ts';
import type { ListedText } from './license-texts.ts';
import type { PopupRelationship } from './popup.ts';
import type { LicenseNote } from './tables.ts';

export interface Inspected {
  index: number;
  element: JsonObject;
  linked: { relations: readonly PopupRelationship[]; licenses: readonly LicenseNote[] };
  listed: ListedText | null;
}
