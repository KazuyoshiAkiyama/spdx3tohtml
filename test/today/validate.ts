import { graphOf, type SpdxDocument } from '../../src/model/document.ts';
import type { ValidationSource } from '../../src/model/validate.ts';

export const sourceOf = (doc: SpdxDocument): ValidationSource => ({
  root: doc.root,
  * members(size) {
    const graph = graphOf(doc);
    for (let from = 0; from === 0 || from < graph.length; from += size) yield graph.slice(from, from + size);
  },
});
