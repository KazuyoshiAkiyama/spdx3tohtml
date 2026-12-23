import { openStore, readParts, type FoundParts, type PartPool, type PartsInDocument } from '../parts/index.ts';
import { parseDocument, rehydrateObject, withGraph, type SpdxDocument, type StoredDocument } from '../model/document.ts';
import type { PartDigest } from '../model/digest.ts';
import { factsBuilder } from '../model/facts.ts';
import type { DigestTask } from './worker-entry.ts';

// The whole model, read on the main thread.
export async function readLegacy(found: FoundParts, onPart: () => void): Promise<SpdxDocument> {
  const { root, elements } = await readParts(found, rehydrateObject, onPart);
  return withGraph(parseDocument(root), elements);
}

// Workers read every part into the store and digest it into the facts.
export async function openDocument(found: PartsInDocument, pool: PartPool, legacy: SpdxDocument | null, onPart: () => void): Promise<StoredDocument> {
  let facts = factsBuilder(0, 0);
  const { root, store } = await openStore<DigestTask, PartDigest>({
    found,
    pool,
    task: { kind: 'digest' },
    asElement: rehydrateObject,
    reader(count) {
      facts = factsBuilder(count, found.partCount);
      return (part, read) => {
        facts.add(part, read.keys, read.result);
        onPart();
      };
    },
  });
  return { root: parseDocument(root).root, store, facts: facts.done(), legacy };
}

export const poolSize = (parts: number, cores: number): number => Math.max(1, Math.min(8, cores - 1, parts));
