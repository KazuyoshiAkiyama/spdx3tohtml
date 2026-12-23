import { servePartWorker } from '../parts/index.ts';
import { digestBuffers, digestPart } from '../model/digest.ts';

export interface DigestTask {
  kind: 'digest';
}

servePartWorker((part, _task: DigestTask) => digestPart(part.elements), digestBuffers);
