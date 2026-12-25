import { servePartWorker } from '../parts/index.ts';
import { digestBuffers, digestPart, type PartDigest } from '../model/digest.ts';
import { linked, linkedBuffers, type LinkedFacts, type UnlinkedFacts } from '../model/facts.ts';

export interface DigestTask {
  kind: 'digest';
}

servePartWorker<DigestTask, PartDigest, UnlinkedFacts, LinkedFacts>({
  run: (part) => digestPart(part.elements),
  runBuffers: digestBuffers,
  finish: linked,
  finishBuffers: linkedBuffers,
});
