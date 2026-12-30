import { isKindOf, primaryType } from './classify.ts';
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

// What candidateIds reads.
export const LICENSES_READ = {
  classes: ['simplelicensing_LicenseExpression', 'expandedlicensing_ListedLicense'],
  properties: ['type', 'spdxId', 'name', 'simplelicensing_licenseExpression', 'simplelicensing_licenseText'],
} as const;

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

type ElementsOf = (type: string, properties: readonly string[]) => AsyncIterable<{ elements: readonly JsonObject[] }>;

// The texts that a document needs. The list is large, so it loads only for a document that names a license.
export async function usedTexts(elementsOf: ElementsOf, load: () => LicenseTexts): Promise<LicenseTexts | null> {
  let list: LicenseTexts | undefined;
  let find: ((obj: JsonObject) => string | undefined) | undefined;
  const used = new Set<string>();
  for (const name of LICENSES_READ.classes) {
    for await (const { elements } of elementsOf(name, LICENSES_READ.properties)) {
      for (const obj of elements) {
        if (candidateIds(obj).length === 0) continue;
        find ??= finderOf(list = load());
        const license = find(obj);
        if (license !== undefined) used.add(license);
      }
    }
  }
  return list === undefined || used.size === 0 ? null : { version: list.version, texts: Object.fromEntries([...used].sort().map((license) => [license, list!.texts[license] ?? ''])) };
}
