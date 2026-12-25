import { servePartWorker } from '../parts/index.ts';
import { partIndexBuffers, indexPart, type PartIndex } from '../model/part-index.ts';
import { linked, linkedBuffers, type IdLookupAndLinks, type UnresolvedEdges } from '../model/element-columns.ts';

export interface IndexTask {
  kind: 'index';
}

servePartWorker<IndexTask, PartIndex, UnresolvedEdges, IdLookupAndLinks>({
  run: (part) => indexPart(part.elements),
  runBuffers: partIndexBuffers,
  finish: linked,
  finishBuffers: linkedBuffers,
});
