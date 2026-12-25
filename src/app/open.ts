import { checkedElementCount, openStore, partPool, readParts, type FoundParts, type PartsInDocument } from '../parts/index.ts';
import workerSource from 'virtual:part-worker';
import { parseDocument, rehydrateObject, withGraph, type SpdxDocument, type StoredDocument } from '../model/document.ts';
import type { PartDigest } from '../model/digest.ts';
import { factsBuilder, unlinkedBuffers, type LinkedFacts, type UnlinkedFacts } from '../model/facts.ts';
import type { DigestTask } from './worker-entry.ts';

// The whole model, read on the main thread.
export async function readLegacy(found: FoundParts, onPart: () => void): Promise<SpdxDocument> {
  const { root, elements } = await readParts(found, rehydrateObject, onPart);
  return withGraph(parseDocument(root), elements);
}

export async function openDocument(found: PartsInDocument, cacheCharacters: number, onPart: () => void): Promise<StoredDocument> {
  const builder = factsBuilder(checkedElementCount(found));
  const pool = partPool<DigestTask, PartDigest, UnlinkedFacts, LinkedFacts>(workerSource, poolSize(found.partCount, navigator.hardwareConcurrency || 1));
  const { root, store } = await openStore({
    found,
    pool,
    task: { kind: 'digest' },
    asElement: rehydrateObject,
    cacheCharacters,
    onPart(part, read) {
      builder.add(part, read.keys, read.result);
      onPart();
    },
  });
  const { facts, unlinked } = builder.done();
  try {
    return { root: parseDocument(root).root, store, facts: { ...facts, ...(await pool.finish(unlinked, unlinkedBuffers(unlinked))) } };
  } catch (error) {
    pool.close();
    throw error;
  }
}

const poolSize = (parts: number, cores: number): number => Math.max(1, Math.min(8, cores - 1, parts));
