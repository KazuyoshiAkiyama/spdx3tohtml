import { openStore, readParts, rootCount, type FoundParts, type PartPool, type PartsInDocument } from '../parts/index.ts';
import { parseDocument, rehydrateObject, withGraph, type SpdxDocument, type StoredDocument } from '../model/document.ts';
import type { PartDigest } from '../model/digest.ts';
import { factsBuilder } from '../model/facts.ts';
import type { DigestTask } from './worker-entry.ts';

// The whole model, read on the main thread.
export async function readLegacy(found: FoundParts, onPart: () => void): Promise<SpdxDocument> {
  const { root, elements } = await readParts(found, rehydrateObject, onPart);
  return withGraph(parseDocument(root), elements);
}

export async function openDocument(found: PartsInDocument, pool: PartPool, cacheCharacters: number, onPart: () => void): Promise<StoredDocument> {
  const facts = factsBuilder(rootCount(found));
  const { root, store } = await openStore<DigestTask, PartDigest>({
    found,
    pool,
    task: { kind: 'digest' },
    asElement: rehydrateObject,
    cacheCharacters,
    onPart(part, read) {
      facts.add(part, read.keys, read.result);
      onPart();
    },
  });
  return { root: parseDocument(root).root, store, facts: facts.done() };
}

export const poolSize = (parts: number, cores: number): number => Math.max(1, Math.min(8, cores - 1, parts));
