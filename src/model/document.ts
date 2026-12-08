import { bareObject, isJsonObject, type Json, type JsonObject } from './json.ts';

export class DocumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DocumentError';
  }
}

export interface SpdxDocument {
  root: JsonObject;
}

export function parseDocument(text: string): SpdxDocument {
  let value: unknown;
  try {
    value = JSON.parse(text);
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
  if (!graph.every((item) => isJsonObject(item))) {
    throw new DocumentError('Each element of @graph must be an object');
  }
  return { root };
}

export function serializeDocument(doc: SpdxDocument): string {
  return `${JSON.stringify(doc.root, null, 2)}\n`;
}

export function graphOf(doc: SpdxDocument): JsonObject[] {
  const graph = doc.root['@graph'];
  if (!Array.isArray(graph)) return [];
  return graph.filter(isJsonObject);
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

export function endpoints(obj: JsonObject): { from: string[]; to: string[] } {
  return { from: idList(obj['from']), to: idList(obj['to']) };
}

function isRelationshipName(value: Json | undefined): boolean {
  return typeof value === 'string' && (value === 'Relationship' || value.endsWith('Relationship'));
}

function idList(value: Json | undefined): string[] {
  if (typeof value === 'string') return [value];
  if (!Array.isArray(value)) return [];
  const ids: string[] = [];
  for (const item of value) {
    if (typeof item === 'string') ids.push(item);
  }
  return ids;
}

function rehydrateObject(value: JsonObject): JsonObject {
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
