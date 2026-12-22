import { elementId, endpoints, graphOf, isRelatable, isRelationship, withGraph, type SpdxDocument } from './document.ts';
import { isKindOf, isShownOnly, primaryType } from './classify.ts';
import { countOf, requiredCount } from './conformance.ts';
import { created, creationInfoValue, mintSpdxId, randomUuid } from './edit.ts';
import { documentIndex } from './index.ts';
import { ELEMENT_REFERENCE_KEYS, NODE_REFERENCE_KEYS, needsNoMap, withKey } from './integrity.ts';
import { bareObject, cloneJson, isJsonObject, parseJsonText, type Json, type JsonObject } from './json.ts';

export const CLIPBOARD_KEY = 'spdx3tohtmlClipboard';

export interface Copied {
  text: string;
  elements: number;
  relationships: number;
  skipped: number;
}

function pastable(obj: JsonObject): boolean {
  return !isShownOnly(obj) && !isKindOf(primaryType(obj), 'SpdxDocument');
}

function blankIds(value: Json, found: Set<string>): void {
  if (typeof value === 'string') {
    if (value.startsWith('_:')) found.add(value);
  } else if (Array.isArray(value)) {
    for (const item of value) blankIds(item, found);
  } else if (isJsonObject(value)) {
    for (const key of Object.keys(value)) {
      const child = value[key];
      if (child !== undefined) blankIds(child, found);
    }
  }
}

export function copyFragment(doc: SpdxDocument, indexes: readonly number[], onlyPastable = true): Copied {
  const graph = graphOf(doc);
  const chosen = new Map<number, JsonObject>();
  let skipped = 0;
  for (const index of new Set(indexes)) {
    const obj = graph[index];
    if (!obj || !isRelatable(obj)) continue;
    if (onlyPastable && !pastable(obj)) skipped += 1;
    else chosen.set(index, obj);
  }
  const ids = new Set([...chosen.values()].map((obj) => elementId(obj)));
  const parts = new Map(chosen);
  graph.forEach((obj, index) => {
    if (chosen.has(index) || !isRelationship(obj) || !isRelatable(obj) || (onlyPastable && !pastable(obj))) return;
    const { from, to } = endpoints(obj);
    if (from.length === 0 || !from.every((id) => ids.has(id)) || !to.some((id) => ids.has(id))) return;
    parts.set(index, withKey(obj, 'to', to.filter((id) => ids.has(id))));
  });
  const blanks = new Map<string, number>();
  graph.forEach((obj, index) => {
    const id = obj['@id'];
    if (typeof id === 'string' && id.startsWith('_:') && !isRelatable(obj)) blanks.set(id, index);
  });
  const queue = [...parts.values()];
  for (const obj of queue) {
    const used = new Set<string>();
    blankIds(obj, used);
    for (const id of used) {
      const at = blanks.get(id);
      const blank = at === undefined ? undefined : graph[at];
      if (at === undefined || !blank || parts.has(at)) continue;
      parts.set(at, blank);
      queue.push(blank);
    }
  }
  const objects = [...parts].sort(([left], [right]) => left - right).map(([, obj]) => obj);
  const root = bareObject();
  const context = doc.root['@context'];
  if (context !== undefined) root['@context'] = context;
  root['@graph'] = objects;
  root[CLIPBOARD_KEY] = { version: 1 };
  return {
    text: chosen.size === 0 ? '' : JSON.stringify(root, null, 2),
    elements: [...chosen.values()].filter((obj) => !isRelationship(obj)).length,
    relationships: [...parts.values()].filter((obj) => isRelatable(obj) && isRelationship(obj)).length,
    skipped,
  };
}

export type PasteRefusal = { refused: 'format' | 'empty' | 'readonly' } | { refused: 'number'; number: string };

export interface Pasted {
  document: SpdxDocument;
  elements: number;
  relationships: number;
  skipped: number;
  dropped: number;
  added: number[];
}

export function pasteFragment(doc: SpdxDocument, source: string, newId: () => string = () => mintSpdxId(doc)): Pasted | PasteRefusal {
  const inexact = new Map<object, string>();
  let root: Json;
  try {
    root = parseJsonText(source, { onInexactNumber: (number, holder) => { if (!inexact.has(holder)) inexact.set(holder, number); } });
  } catch {
    return { refused: 'format' };
  }
  if (!isJsonObject(root)) return { refused: 'format' };
  const meta = root[CLIPBOARD_KEY];
  const items = root['@graph'];
  if (!isJsonObject(meta) || meta['version'] !== 1 || !Array.isArray(items) || !items.every(isJsonObject)) return { refused: 'format' };
  const blanks: JsonObject[] = [];
  const elements: JsonObject[] = [];
  let skipped = 0;
  for (const obj of items) {
    if (isRelatable(obj)) {
      if (pastable(obj)) elements.push(obj);
      else skipped += 1;
    } else if (typeof obj['@id'] === 'string' && obj['@id'].startsWith('_:') && !isKindOf(primaryType(obj), 'CreationInfo')) blanks.push(obj);
  }
  if (elements.length === 0) return { refused: skipped > 0 ? 'readonly' : 'empty' };

  const minted = new Map<string, string>();
  const collect = (value: Json): void => {
    if (Array.isArray(value)) value.forEach(collect);
    else if (isJsonObject(value)) {
      const id = value['spdxId'];
      if (typeof id === 'string' && id !== '' && !minted.has(id)) minted.set(id, newId());
      for (const key of Object.keys(value)) collect(value[key] ?? null);
    }
  };
  elements.forEach(collect);
  const renamed = new Map(blanks.map((blank) => [String(blank['@id']), `_:spdx3tohtml-${randomUuid()}`]));

  const defined = documentIndex(doc).byId;
  const info = creationInfoValue(doc);
  let dropped = 0;
  const leftOut = new Set<string>();
  const reference = (value: string): string | undefined => {
    const known = minted.get(value) ?? renamed.get(value);
    if (known !== undefined && !leftOut.has(value)) return known;
    if (known === undefined && !value.startsWith('_:') && (needsNoMap(value) || defined.has(value))) return value;
    dropped += 1;
    return undefined;
  };
  const rewrite = (value: Json, key: string): Json | undefined => {
    if (typeof value === 'string') {
      if (key === 'spdxId' || key === '@id') return minted.get(value) ?? renamed.get(value) ?? value;
      if (!NODE_REFERENCE_KEYS.has(key)) return value;
      return renamed.get(value) ?? (ELEMENT_REFERENCE_KEYS.has(key) ? reference(value) : value);
    }
    if (Array.isArray(value)) {
      const kept = value.flatMap((item) => {
        const next = rewrite(item, key);
        return next === undefined ? [] : [next];
      });
      return kept.length === 0 && value.length > 0 ? undefined : kept;
    }
    if (!isJsonObject(value)) return value;
    const copy = bareObject();
    for (const field of Object.keys(value)) {
      const next = rewrite(value[field] ?? null, field);
      if (next !== undefined) copy[field] = next;
    }
    if (isRelatable(copy)) {
      if (info === undefined) delete copy['creationInfo'];
      else copy['creationInfo'] = cloneJson(info);
    }
    return copy;
  };

  // An element that loses a reference it requires is left out, and so is one that requires a left-out element.
  const losesRequired = (obj: JsonObject, next: JsonObject): boolean =>
    Object.keys(obj).some((key) => ELEMENT_REFERENCE_KEYS.has(key) && countOf(next[key]) < countOf(obj[key]) && countOf(next[key]) < requiredCount(primaryType(next), key));
  let made: JsonObject[] = [];
  for (let grew = true; grew;) {
    grew = false;
    dropped = 0;
    made = [];
    for (const obj of elements) {
      const id = String(obj['spdxId']);
      if (leftOut.has(id)) continue;
      const next = rewrite(obj, '');
      if (!isJsonObject(next)) continue;
      if (losesRequired(obj, next)) {
        leftOut.add(id);
        grew = true;
      } else made.push(next);
    }
  }
  if (made.length === 0) return { refused: 'empty' };
  const used = new Set<string>();
  blankIds(made, used);
  const kept = new Set<JsonObject>();
  const blankCopies = new Map<JsonObject, JsonObject>();
  for (let grew = true; grew;) {
    grew = false;
    for (const blank of blanks) {
      const copy = blankCopies.get(blank) ?? (rewrite(blank, '') as JsonObject);
      blankCopies.set(blank, copy);
      if (kept.has(blank) || !used.has(String(copy['@id']))) continue;
      kept.add(blank);
      blankIds(copy, used);
      grew = true;
    }
  }
  const inexactIn = (value: Json): string | undefined => {
    if (typeof value !== 'object' || value === null) return undefined;
    const own = inexact.get(value);
    if (own !== undefined) return own;
    for (const child of Object.values(value)) {
      const found = inexactIn(child);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  for (const obj of [...elements.filter((obj) => !leftOut.has(String(obj['spdxId']))), ...kept]) {
    const number = inexactIn(obj);
    if (number !== undefined) return { refused: 'number', number };
  }
  const added = [...kept].map((blank) => blankCopies.get(blank)).filter((blank): blank is JsonObject => blank !== undefined);
  const graph = graphOf(doc);
  const next = created(withGraph(doc, [...graph, ...added, ...made]), made);
  const start = graph.length + added.length;
  return {
    document: next,
    elements: made.filter((obj) => !isRelationship(obj)).length,
    relationships: made.filter(isRelationship).length,
    skipped: skipped + leftOut.size,
    dropped,
    added: made.flatMap((obj, offset) => (isRelationship(obj) ? [] : [start + offset])),
  };
}
