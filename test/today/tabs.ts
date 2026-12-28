import { isKindOf, primaryType } from '../../src/model/classify.ts';
import { isRelationship } from '../../src/model/document.ts';
import type { JsonObject } from '../../src/model/json.ts';
import { gridTabFor, type TabId } from '../../src/model/tabs.ts';

export function tabFor(obj: JsonObject, firstDocument: boolean): TabId {
  return firstDocument && !isRelationship(obj) && isKindOf(primaryType(obj), 'SpdxDocument') ? 'document' : gridTabFor(obj);
}
