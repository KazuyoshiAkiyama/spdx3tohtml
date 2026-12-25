import { endpoints, isRelationship } from '../../src/model/document.ts';
import { propertyRefs } from '../../src/model/index.ts';
import type { JsonObject } from '../../src/model/json.ts';

interface Referrer {
  index: number;
  key: string;
}

// The two maps that the document index built before the links replaced them, kept as the simple reference for the links.
export function linkMaps(graph: readonly JsonObject[]): { relationshipsById: Map<string, number[]>; referrersById: Map<string, Referrer[]> } {
  const relationshipsById = new Map<string, number[]>();
  const referrersById = new Map<string, Referrer[]>();
  graph.forEach((obj, index) => {
    if (isRelationship(obj)) {
      const ends = endpoints(obj);
      for (const end of new Set([...ends.from, ...ends.to])) push(relationshipsById, end, index);
    }
    const seen = new Set<string>();
    for (const ref of propertyRefs(obj)) {
      const mark = `${ref.key}\0${ref.id}`;
      if (seen.has(mark)) continue;
      seen.add(mark);
      push(referrersById, ref.id, { index, key: ref.key });
    }
  });
  return { relationshipsById, referrersById };
}

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}
