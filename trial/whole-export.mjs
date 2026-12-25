// The file of Export JSON-LD: the root of today around the elements that a side writes.
import { parseDocument, rootJson } from '../src/model/document.ts';

export function* wholeExport(side) {
  const mark = '@graph of the trial';
  const [before, after] = rootJson(parseDocument(side.root), mark, 2).split(JSON.stringify(mark));
  yield `${before}[`;
  if (side.n > 0) yield* side.exportPieces();
  yield `${side.n > 0 ? '\n  ]' : ']'}${after}\n`;
}
