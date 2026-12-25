// What the index needs to know about classes and property names. It comes from the source of today, for both sides that read an image.
import { isKindOf, primaryType, listedTypes } from '../src/model/classify.ts';
import { isRelationship } from '../src/model/document.ts';
import { TAB_IDS, gridTabFor } from '../src/model/tabs.ts';
import { REFERENCE_KEYS } from '../src/model/schema-facts.generated.ts';
import { decodeLone } from './format.mjs';

export const NO_LINK = 255;
export const RELATIONSHIP = 1, DOCUMENT = 2, COLLECTION = 4, SNIPPET = 8, VALUE_CLASS = 16;
export const LINK_KEYS = ['from', 'to', ...REFERENCE_KEYS.filter((key) => key !== 'from' && key !== 'to')];
// The number of a name is its place here, from 1.
export const ROLES = ['type', 'name', 'spdxId', '@id', 'relationshipType', 'simplelicensing_licenseExpression', 'software_snippetFromFile', 'verifiedUsing', 'element', 'rootElement', 'software_fileKind', 'algorithm', 'hashValue'];
const FACTS = ['contains', 'dependsOn', 'hasDeclaredLicense', 'hasConcludedLicense'];

export function tablesOf(image) {
  const utf8 = new TextDecoder();
  const names = keyNames(image);
  const link = Uint8Array.from(names, (name) => (LINK_KEYS.includes(name) ? LINK_KEYS.indexOf(name) : NO_LINK));
  const role = Uint8Array.from(names, (name) => ROLES.indexOf(name) + 1);
  // 4 words a kind: tab, relationship that the index follows (4 for none), flags, place of the primary type in a list of types.
  const kinds = JSON.parse(utf8.decode(image.kinds)).flatMap(([type, relationshipType]) => {
    const obj = { type }, primary = primaryType(obj);
    const relationship = isRelationship(obj), document = !relationship && isKindOf(primary, 'SpdxDocument');
    const flags = (relationship ? RELATIONSHIP : 0) | (document ? DOCUMENT : 0)
      | (isKindOf(primary, 'ElementCollection') && !isKindOf(primary, 'SpdxDocument') ? COLLECTION : 0)
      | (isKindOf(primary, 'software_Snippet') ? SNIPPET : 0) | (isKindOf(primary, 'Element') ? 0 : VALUE_CLASS);
    const fact = FACTS.indexOf(relationshipType);
    return [TAB_IDS.indexOf(gridTabFor(obj)), fact < 0 ? 4 : fact, flags, listedTypes(obj).length > 0 && Array.isArray(type) ? type.indexOf(primary) : 0];
  });
  return { link, role, kinds: Uint32Array.from(kinds) };
}

export const keyNames = ({ keyStart, keyBytes }) => Array.from({ length: keyStart.length - 1 }, (_, i) => decodeLone(keyBytes.subarray(keyStart[i], keyStart[i + 1] - 1)));
