import { checkedElementCount, openStore, partPool, readParts, type FoundParts, type PartsInDocument } from '../parts/index.ts';
import workerSource from 'virtual:part-worker';
import { parseDocument, rehydrateObject, withGraph, type SpdxDocument, type StoredDocument } from '../model/document.ts';
import type { PartIndex } from '../model/part-index.ts';
import { elementColumnsBuilder, unlinkedBuffers, type IdLookupAndLinks, type UnresolvedEdges } from '../model/element-columns.ts';
import type { IndexTask } from './worker-entry.ts';

// The whole model, read on the main thread.
export async function readLegacy(found: FoundParts, onPart: () => void): Promise<SpdxDocument> {
  const { root, elements } = await readParts(found, rehydrateObject, onPart);
  return withGraph(parseDocument(root), elements);
}

export async function openDocument(found: PartsInDocument, cacheCharacters: number, onPart: () => void): Promise<StoredDocument> {
  const builder = elementColumnsBuilder(checkedElementCount(found));
  const pool = partPool<IndexTask, PartIndex, UnresolvedEdges, IdLookupAndLinks>(workerSource, poolSize(found.partCount, navigator.hardwareConcurrency || 1));
  const { root, store } = await openStore({
    found,
    pool,
    task: { kind: 'index' },
    asElement: rehydrateObject,
    cacheCharacters,
    onPart(part, read) {
      builder.add(part, read.keys, read.result);
      onPart();
    },
  });
  const { columns, unlinked } = builder.done();
  try {
    return { root: parseDocument(root).root, store, columns: { ...columns, ...(await pool.finish(unlinked, unlinkedBuffers(unlinked))) } };
  } catch (error) {
    pool.close();
    throw error;
  }
}

const poolSize = (parts: number, cores: number): number => Math.max(1, Math.min(8, cores - 1, parts));
