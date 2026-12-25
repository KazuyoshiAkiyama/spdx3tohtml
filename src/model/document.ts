import type { Pin, PartStore } from '../parts/index.ts';
import type { ElementColumns } from './element-columns.ts';
import { bareObject, isNode, parseJsonText, type Json, type JsonObject, type ParseOptions } from './json.ts';

export class DocumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DocumentError';
  }
}

export interface SpdxDocument {
  root: JsonObject;
}

export const NOT_JSON = 'The input is not JSON';
export const ROOT_NOT_OBJECT = 'The root must be an object';
export const NOT_ARRAY = '@graph must be an array';
export const ELEMENT_NOT_OBJECT = 'Each item of @graph must be an object';

const graphs = new WeakMap<JsonObject, JsonObject[]>();

export function parseDocument(text: string, options: ParseOptions = {}): SpdxDocument {
  let value: Json;
  try {
    const source = text.startsWith('\uFEFF') ? text.slice(1) : text;
    value = parseJsonText(source, options);
  } catch {
    throw new DocumentError(NOT_JSON);
  }
  if (!isNode(value)) {
    throw new DocumentError(ROOT_NOT_OBJECT);
  }
  const root = rehydrateObject(value);
  const graph = root['@graph'];
  if (!Array.isArray(graph)) {
    throw new DocumentError(NOT_ARRAY);
  }
  const objects = graph.filter(isNode);
  if (objects.length !== graph.length) {
    throw new DocumentError(ELEMENT_NOT_OBJECT);
  }
  graphs.set(root, objects);
  return { root };
}

export function withGraph(doc: SpdxDocument, graph: JsonObject[]): SpdxDocument {
  const root = bareObject();
  for (const key of Object.keys(doc.root)) {
    if (key === '@graph') {
      root[key] = graph;
      continue;
    }
    const value = doc.root[key];
    if (value !== undefined) root[key] = value;
  }
  graphs.set(root, graph);
  return { root };
}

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

export const stringLimit = (characters: number): string => `A string holds at most ${characters} characters`;

export function graphOf(doc: SpdxDocument): JsonObject[] {
  const known = graphs.get(doc.root);
  if (known) return known;
  const graph = doc.root['@graph'];
  const objects = Array.isArray(graph) ? graph.filter(isNode) : [];
  graphs.set(doc.root, objects);
  return objects;
}

export function elementId(obj: JsonObject): string | undefined {
  if (typeof obj['spdxId'] === 'string') return obj['spdxId'];
  if (typeof obj['@id'] === 'string') return obj['@id'];
  return undefined;
}

export function isRelationship(obj: JsonObject): boolean {
  const type = obj['type'];
  if (typeof type === 'string') return isRelationshipName(type);
  if (!Array.isArray(type)) return false;
  return type.some((item) => isRelationshipName(item));
}

export function isRelatable(obj: JsonObject): boolean {
  return typeof obj['spdxId'] === 'string' && obj['spdxId'] !== '';
}

export function relatableId(doc: SpdxDocument, index: number): string | undefined {
  const obj = graphOf(doc)[index];
  return obj && isRelatable(obj) ? elementId(obj) : undefined;
}

export function endpoints(obj: JsonObject): { from: string[]; to: string[] } {
  return { from: refIds(obj['from']), to: refIds(obj['to']) };
}

export function refIds(value: Json | undefined): string[] {
  if (value === undefined) return [];
  const ids: string[] = [];
  for (const item of Array.isArray(value) ? value : [value]) {
    if (typeof item === 'string') ids.push(item);
    else if (isNode(item)) {
      const id = elementId(item);
      if (id !== undefined) ids.push(id);
    }
  }
  return ids;
}

function isRelationshipName(value: Json | undefined): boolean {
  return typeof value === 'string' && (value === 'Relationship' || value.endsWith('Relationship'));
}

export function rehydrateObject(value: JsonObject): JsonObject {
  const copy = bareObject();
  for (const key of Object.keys(value)) {
    const child = value[key];
    if (child !== undefined) copy[key] = rehydrate(child);
  }
  return copy;
}

function rehydrate(value: Json): Json {
  if (Array.isArray(value)) return value.map((item) => rehydrate(item));
  if (isNode(value)) return rehydrateObject(value);
  return value;
}

export interface StoredDocument {
  root: JsonObject;
  store: PartStore;
  columns: ElementColumns;
}

function cachedElementAt(doc: StoredDocument, position: number): JsonObject | undefined {
  const parsed = doc.store.parsed(doc.columns.partOf[position] ?? -1);
  if (parsed === undefined) return undefined;
  let low = 0;
  let high = parsed.keys.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((parsed.keys[middle] ?? 0) < position) low = middle + 1;
    else high = middle;
  }
  const found = parsed.elements[low];
  if (parsed.keys[low] !== position || found === undefined) throw new RangeError(`No element at ${position}`);
  return found;
}

const MAX_READ_ROUNDS = 32;

export type ReadElement = (position: number) => JsonObject | undefined;

// whole is true until a pass of render asks for elements of more than mostParts parts. The passes after it get false and leave out what needs so many.
export async function renderWithPinnedParts<T>(doc: StoredDocument, render: (read: ReadElement, whole: boolean) => T, mostParts = Infinity): Promise<{ value: T; pin: Pin }> {
  const holds: Pin[] = [];
  const pin: Pin = { release: () => holds.splice(0).forEach((held) => held.release()) };
  let whole = true;
  try {
    for (let round = 0; round < MAX_READ_ROUNDS; round += 1) {
      const asked = new Set<number>();
      const missed = new Set<number>();
      const value = render((position) => {
        const part = doc.columns.partOf[position] ?? -1;
        asked.add(part);
        const found = cachedElementAt(doc, position);
        if (found === undefined) missed.add(part);
        return found;
      }, whole);
      if (whole && asked.size > mostParts) {
        whole = false;
        continue;
      }
      if (missed.size === 0) return { value, pin };
      holds.push(await doc.store.pin(missed));
    }
    throw new Error(`A view needs more than ${MAX_READ_ROUNDS} rounds of reads`);
  } catch (error) {
    pin.release();
    throw error;
  }
}
