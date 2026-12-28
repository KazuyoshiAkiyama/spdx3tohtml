import { listedTypes } from './classify.ts';
import { isNode, type Json, type JsonObject } from './json.ts';

export interface Filter {
  query: string;
  type: string;
}

export function needleOf(query: string): string {
  return query.trim().toLowerCase();
}

export function objectMatches(obj: JsonObject, filter: Filter): boolean {
  if (filter.type !== '' && !listedTypes(obj).includes(filter.type)) return false;
  const needle = needleOf(filter.query);
  if (needle === '') return true;
  return containsText(obj, needle);
}

function containsText(value: Json, needle: string): boolean {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value).toLowerCase().includes(needle);
  }
  if (Array.isArray(value)) return value.some((item) => containsText(item, needle));
  if (isNode(value)) {
    return Object.keys(value).some((key) => {
      const child = value[key];
      return child !== undefined && containsText(child, needle);
    });
  }
  return false;
}
