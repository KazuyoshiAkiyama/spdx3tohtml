import { isReadOnly } from '../../src/model/classify.ts';
import { graphOf, type SpdxDocument } from '../../src/model/document.ts';

export function readOnlyAt(doc: SpdxDocument, index: number): boolean {
  const obj = graphOf(doc)[index];
  return obj !== undefined && isReadOnly(obj);
}
