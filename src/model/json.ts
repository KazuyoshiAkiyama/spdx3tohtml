export type Json = null | boolean | number | string | Json[] | JsonObject;

export interface JsonObject {
  [key: string]: Json;
}

export function bareObject(): JsonObject {
  const value: JsonObject = Object.create(null);
  return value;
}

export function isJsonObject(value: unknown): value is JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  for (const key of Object.keys(value)) {
    if (!isJson(Reflect.get(value, key))) return false;
  }
  return true;
}

export function isJson(value: unknown): value is Json {
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return true;
  }
  if (Array.isArray(value)) return value.every((item) => isJson(item));
  return isJsonObject(value);
}

export function parseJsonValue(text: string): Json {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('The text is not JSON');
  }
  if (!isJson(value)) throw new Error('The text is not JSON');
  return cloneJson(value);
}

export function cloneJson(value: Json): Json {
  if (Array.isArray(value)) return value.map((item) => cloneJson(item));
  if (isJsonObject(value)) return cloneObject(value);
  return value;
}

export function cloneObject(value: JsonObject): JsonObject {
  const copy = bareObject();
  for (const key of Object.keys(value)) {
    const child = value[key];
    if (child !== undefined) copy[key] = cloneJson(child);
  }
  return copy;
}
