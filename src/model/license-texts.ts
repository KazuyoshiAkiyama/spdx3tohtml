import { isKindOf, primaryType } from './classify.ts';
import { graphOf, type SpdxDocument } from './document.ts';
import type { JsonObject } from './json.ts';

export interface LicenseTexts {
  version: string;
  texts: Readonly<Record<string, string>>;
}

export interface ListedText {
  license: string;
  version: string;
  text: string;
}

const LISTED_ADDRESS = /^https?:\/\/spdx\.org\/licenses\/([^/]+?)(?:\.html|\.json|\.txt)?$/;

function candidateIds(obj: JsonObject): string[] {
  const trimmed = (key: string): string => {
    const value = obj[key];
    return typeof value === 'string' ? value.trim() : '';
  };
  if (trimmed('simplelicensing_licenseText') !== '') return [];
  const type = primaryType(obj);
  const ids = isKindOf(type, 'simplelicensing_LicenseExpression') ? [trimmed('simplelicensing_licenseExpression')]
    : isKindOf(type, 'expandedlicensing_ListedLicense') ? [LISTED_ADDRESS.exec(trimmed('spdxId'))?.[1] ?? '', trimmed('name')]
    : [];
  return ids.filter((id) => id !== '');
}

// SPDX compares license identifiers without regard to case.
function finderOf(list: LicenseTexts): (obj: JsonObject) => string | undefined {
  const byId = new Map(Object.keys(list.texts).map((license) => [license.toLowerCase(), license]));
  return (obj) => candidateIds(obj).map((id) => byId.get(id.toLowerCase())).find((license) => license !== undefined);
}

export function listedText(list: LicenseTexts | null, obj: JsonObject): ListedText | null {
  const license = list ? finderOf(list)(obj) : undefined;
  return list && license !== undefined ? { license, version: list.version, text: list.texts[license] ?? '' } : null;
}

export function namesLicense(doc: SpdxDocument): boolean {
  return graphOf(doc).some((obj) => candidateIds(obj).length > 0);
}

export function textCollector(list: LicenseTexts): { add(obj: JsonObject): void; texts(): LicenseTexts | null } {
  const find = finderOf(list);
  const used = new Set<string>();
  return {
    add(obj) {
      const license = find(obj);
      if (license !== undefined) used.add(license);
    },
    texts: () => used.size === 0 ? null : { version: list.version, texts: Object.fromEntries([...used].sort().map((license) => [license, list.texts[license] ?? ''])) },
  };
}

export function usedTexts(list: LicenseTexts, doc: SpdxDocument): LicenseTexts | null {
  const collector = textCollector(list);
  for (const obj of graphOf(doc)) collector.add(obj);
  return collector.texts();
}
