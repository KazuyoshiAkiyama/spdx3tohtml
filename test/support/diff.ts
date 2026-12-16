import type { DocumentDiff } from '../../src/model/diff.ts';
import type { Json, JsonObject } from '../../src/model/json.ts';

export const marked = (diff: DocumentDiff): number => [diff.before, diff.after].flatMap((side) => [side.elements, side.edges, side.findings]).flatMap((held) => [...held.values()]).filter(({ kind }) => kind !== 'same').length;

export function withNewIdsReversed(text: string): string {
  const root = JSON.parse(text) as { '@graph': JsonObject[] };
  const ids = new Map(root['@graph'].flatMap(({ spdxId }, at) => (typeof spdxId === 'string' ? [[spdxId, `urn:fresh:${at}`]] : [])));
  const renamed = (value: Json): Json => {
    if (typeof value === 'string') return ids.get(value) ?? value;
    if (Array.isArray(value)) return value.map(renamed);
    return typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value).map(([key, held]) => [key, renamed(held ?? null)])) : value;
  };
  return JSON.stringify({ ...root, '@graph': root['@graph'].map(renamed).reverse() });
}
