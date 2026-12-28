import { graphOf, type SpdxDocument } from '../../src/model/document.ts';
import type { Json } from '../../src/model/json.ts';

export function rootJson(doc: SpdxDocument, graph: Json, space?: number): string {
  return JSON.stringify(doc.root, function (this: unknown, key, value: unknown) {
    return this === doc.root && key === '@graph' ? graph : value;
  }, space);
}

// In pieces, because V8 holds at most 536,870,888 characters in one string.
export function* indentedPieces(doc: SpdxDocument): Generator<string> {
  const mark = `@graph ${Math.random()}`;
  const [before = '', after = ''] = rootJson(doc, mark, 2).split(JSON.stringify(mark));
  let piece = `${before}[`;
  let first = true;
  for (const obj of graphOf(doc)) {
    piece += `${first ? '' : ','}\n    ${JSON.stringify(obj, null, 2).replaceAll('\n', '\n    ')}`;
    first = false;
    if (piece.length < 1 << 16) continue;
    yield piece;
    piece = '';
  }
  yield `${piece}${first ? ']' : '\n  ]'}${after}\n`;
}
