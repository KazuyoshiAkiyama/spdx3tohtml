import { elementId, isRelationship, refIds } from '../../src/model/document.ts';
import type { DocumentIndex } from '../../src/model/index.ts';
import { relationsOf, type RelatedElement, type RelatedKind, type RelatedList } from '../../src/model/popup.ts';
import { nodeLabel } from '../../src/model/tabs.ts';
import { eachReferrer } from './links.ts';
import { EDGE_PROPERTY_KEYS } from './query.ts';

const RELATED_LIST_LIMIT = 50;

export function relatedOf(source: DocumentIndex, position: number, kind: RelatedKind): RelatedList {
  const listed: RelatedElement[] = [];
  let total = 0;
  const obj = source.at(position);
  const id = obj ? elementId(obj) : undefined;
  if (!obj || id === undefined) return { listed, total };
  const seen = new Set<string>();
  const take = (index: number, type: string): void => {
    const relative = source.at(index);
    if (!relative || index === position || isRelationship(relative) || seen.has(`${index} ${type}`)) return;
    total += 1;
    if (listed.length < RELATED_LIST_LIMIT) listed.push({ index, type, name: nodeLabel(relative) });
  };
  const takeId = (ref: string, type: string): void => {
    const index = source.first(ref);
    if (index === undefined) return;
    take(index, type);
    seen.add(`${index} ${type}`);
  };
  const [near, far] = kind === 'referencedBy' ? (['to', 'from'] as const) : (['from', 'to'] as const);
  for (const relation of relationsOf(source, id)) {
    if (relation[near].includes(id)) for (const end of relation[far]) takeId(end, relation.type);
  }
  if (kind === 'references') {
    for (const key of EDGE_PROPERTY_KEYS) for (const ref of refIds(obj[key])) takeId(ref, key);
    return { listed, total };
  }
  // Each referrer comes once for a key, so seen does not grow with them: every element of a document may refer to one id.
  eachReferrer(source, id, (at, key) => {
    if (EDGE_PROPERTY_KEYS.some((linkKey) => linkKey === key) && refIds(source.at(at)?.[key]).includes(id)) take(at, key);
  });
  return { listed, total };
}
