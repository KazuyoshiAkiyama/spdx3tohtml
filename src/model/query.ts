import { listedTypes } from './classify.ts';
import { isNode, type Json, type JsonObject } from './json.ts';

export interface Filter {
  query: string;
  type: string;
}

// For a comparison without case. `toLowerCase` gives a Σ at the end of a word another letter, ς.
export function folded(text: string): string {
  return text.toLowerCase().replaceAll('ς', 'σ');
}

export function needleOf(query: string): string {
  return folded(query.trim());
}

export function objectMatches(obj: JsonObject, filter: Filter): boolean {
  if (filter.type !== '' && !listedTypes(obj).includes(filter.type)) return false;
  const needle = needleOf(filter.query);
  if (needle === '') return true;
  return containsText(obj, needle);
}

function containsText(value: Json, needle: string): boolean {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return folded(String(value)).includes(needle);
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
