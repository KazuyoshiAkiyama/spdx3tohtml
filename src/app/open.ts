import { checkedElementCount, openStore, partPool, readParts, type FoundParts, type PartsInDocument } from '../parts/index.ts';
import workerSource from 'virtual:part-worker';
import { parseDocument, rehydrateObject, withGraph, type SpdxDocument, type StoredDocument } from '../model/document.ts';
import type { PartDigest } from '../model/digest.ts';
import { factsBuilder } from '../model/facts.ts';
import type { DigestTask } from './worker-entry.ts';

// The whole model, read on the main thread.
export async function readLegacy(found: FoundParts, onPart: () => void): Promise<SpdxDocument> {
  const { root, elements } = await readParts(found, rehydrateObject, onPart);
  return withGraph(parseDocument(root), elements);
}

export async function openDocument(found: PartsInDocument, cacheCharacters: number, onPart: () => void): Promise<StoredDocument> {
  const facts = factsBuilder(checkedElementCount(found));
  const { root, store } = await openStore({
    found,
    pool: partPool<DigestTask, PartDigest>(workerSource, poolSize(found.partCount, navigator.hardwareConcurrency || 1)),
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

const poolSize = (parts: number, cores: number): number => Math.max(1, Math.min(8, cores - 1, parts));
