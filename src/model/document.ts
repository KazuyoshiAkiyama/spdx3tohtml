import type { Hold, PartStore } from '../parts/index.ts';
import type { Facts } from './facts.ts';
import { bareObject, isJsonObject, parseJsonText, type Json, type JsonObject, type ParseOptions } from './json.ts';

export class DocumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DocumentError';
  }
}

export interface SpdxDocument {
  root: JsonObject;
}

const graphs = new WeakMap<JsonObject, JsonObject[]>();

export function parseDocument(text: string, options: ParseOptions = {}): SpdxDocument {
  let value: unknown;
  try {
    const source = text.startsWith('\uFEFF') ? text.slice(1) : text;
    value = parseJsonText(source, options);
  } catch {
    throw new DocumentError('The input is not JSON');
  }
  if (!isJsonObject(value)) {
    throw new DocumentError('The root must be an object');
  }
  const root = rehydrateObject(value);
  const graph = root['@graph'];
  if (!Array.isArray(graph)) {
    throw new DocumentError('@graph must be an array');
  }
  const objects = graph.filter(isJsonObject);
  if (objects.length !== graph.length) {
    throw new DocumentError('Each element of @graph must be an object');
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

export const isStackOverflow = (error: RangeError): boolean => error.message.includes('call stack');

export const stringLimit = (characters: number): string => `A string holds at most ${characters} characters`;

// The caller passes the string limit, because the browser has no constant for it.
export function serializeWhole(doc: SpdxDocument, maxLength: number): string {
  try {
    return [...indentedPieces(doc)].join('');
  } catch (error) {
    if (!(error instanceof RangeError) || isStackOverflow(error)) throw error;
    throw new DocumentError(`The indented JSON of the document is too large for one string. ${stringLimit(maxLength)}`);
  }
}

export function graphOf(doc: SpdxDocument): JsonObject[] {
  const known = graphs.get(doc.root);
  if (known) return known;
  const graph = doc.root['@graph'];
  const objects = Array.isArray(graph) ? graph.filter(isJsonObject) : [];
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

export function endpoints(obj: JsonObject): { from: string[]; to: string[] } {
  return { from: refIds(obj['from']), to: refIds(obj['to']) };
}

export function refIds(value: Json | undefined): string[] {
  if (value === undefined) return [];
  const ids: string[] = [];
  for (const item of Array.isArray(value) ? value : [value]) {
    if (typeof item === 'string') ids.push(item);
    else if (isJsonObject(item)) {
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
  if (isJsonObject(value)) return rehydrateObject(value);
  return value;
}

// Every page reads its documents into a store of parts and the facts. A document within the heap guard also has legacy, the whole array, until U11.
export interface StoredDocument {
  root: JsonObject;
  store: PartStore;
  facts: Facts;
  legacy: SpdxDocument | null;
}

export class NotHeld extends Error {
  readonly part: number;

  constructor(part: number) {
    super(`Part ${part} is not held`);
    this.part = part;
    this.name = 'NotHeld';
  }
}

export function elementAt(doc: StoredDocument, position: number): JsonObject {
  const known = doc.legacy && graphOf(doc.legacy)[position];
  if (known) return known;
  const part = doc.facts.partOf[position] ?? -1;
  const parsed = doc.store.parsed(part);
  if (parsed === undefined) throw new NotHeld(part);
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

const RESOLVED_ROUNDS = 32;

// render reads elements with elementAt. Each part it misses is held, and render runs again. A render that needs more parts is a scan.
export async function resolved<T>(doc: StoredDocument, render: () => T): Promise<{ value: T; hold: Hold }> {
  const holds: Hold[] = [];
  const hold: Hold = { release: () => holds.splice(0).forEach((held) => held.release()) };
  try {
    for (let round = 0; round < RESOLVED_ROUNDS; round += 1) {
      try {
        return { value: render(), hold };
      } catch (error) {
        if (!(error instanceof NotHeld)) throw error;
        holds.push(await doc.store.hold([error.part]));
      }
    }
    throw new Error(`A view needs more than ${RESOLVED_ROUNDS} parts`);
  } catch (error) {
    hold.release();
    throw error;
  }
}
