import { openStore, type JsonObject, type PartPool, type PartsInDocument } from '../parts/index.ts';
import { parseDocument, rehydrateObject, withGraph, type StoredDocument } from '../model/document.ts';
import type { PartDigest } from '../model/digest.ts';
import { factsBuilder } from '../model/facts.ts';
import type { DigestTask } from './worker-entry.ts';

// Workers read every part. With legacy, the main thread also parses each part into the whole array of today's model.
export async function openDocument(found: PartsInDocument, pool: PartPool, legacy: boolean, onPart: () => void): Promise<StoredDocument> {
  let facts = factsBuilder(0, 0);
  let placed: JsonObject[] = [];
  const { root, store } = await openStore<DigestTask, PartDigest>({
    found,
    pool,
    task: { kind: 'digest' },
    asElement: rehydrateObject,
    elements: legacy,
    reader(count) {
      facts = factsBuilder(count, found.partCount);
      placed = new Array<JsonObject>(legacy ? count : 0);
      return (part, read) => {
        facts.add(part, read.keys, read.result);
        read.elements?.forEach((element, at) => {
          placed[read.keys[at] ?? 0] = element;
        });
        onPart();
      };
    },
  });
  const parsed = parseDocument(root);
  return { root: parsed.root, store, facts: facts.done(), legacy: legacy ? withGraph(parsed, placed) : null };
}

export const poolSize = (parts: number, cores: number): number => Math.max(1, Math.min(8, cores - 1, parts));
