import type { DocumentIndex } from '../../src/model/index.ts';
import type { Inspected } from '../../src/model/inspect.ts';
import { listedText, type LicenseTexts } from '../../src/model/license-texts.ts';
import { relationLines } from '../../src/model/popup.ts';
import { licenseNotes } from '../../src/model/tables.ts';

export function inspect(source: DocumentIndex, index: number, licenseTexts: LicenseTexts | null): Inspected | null {
  const element = source.at(index);
  return element ? { index, element, linked: { relations: relationLines(source, element), licenses: licenseNotes(source, element) }, listed: listedText(licenseTexts, element) } : null;
}
