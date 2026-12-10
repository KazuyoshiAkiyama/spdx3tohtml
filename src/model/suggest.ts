import { classFields } from './catalog.ts';
import type { SpdxDocument } from './document.ts';
import { documentIndex, type DocumentIndex } from './index.ts';

export const SUGGESTION_LIMIT = 100;

export interface Suggestions {
  shown: readonly string[];
  more: number;
}

export function filterCandidates(values: readonly string[], query: string, limit: number = SUGGESTION_LIMIT): Suggestions {
  const needle = query.trim().toLowerCase();
  let matched: readonly string[] = values;
  if (needle !== '') {
    const starts: string[] = [];
    const contains: string[] = [];
    for (const value of values) {
      const at = value.toLowerCase().indexOf(needle);
      if (at === 0) starts.push(value);
      else if (at > 0) contains.push(value);
    }
    matched = [...starts, ...contains];
  }
  const shown = matched.slice(0, Math.max(0, limit));
  return { shown, more: matched.length - shown.length };
}

export interface Candidate {
  value: string;
  count: number;
}

export const CANDIDATE_LENGTH_LIMIT = 200;

const IDENTITY_KEYS = new Set(['spdxId', '@id']);
const NONE: readonly Candidate[] = [];
const known = new WeakMap<DocumentIndex, Map<string, readonly Candidate[]>>();

export function propertyVocabulary(type: string, key: string): readonly string[] {
  const field = classFields(type).find((entry) => entry.key === key);
  return field?.kind === 'enum' && !field.many ? field.values ?? [] : [];
}

export function propertyCandidates(doc: SpdxDocument, type: string, key: string): readonly Candidate[] {
  if (IDENTITY_KEYS.has(key)) return NONE;
  const index = documentIndex(doc);
  let cache = known.get(index);
  if (!cache) {
    cache = new Map();
    known.set(index, cache);
  }
  const mark = `${type}\0${key}`;
  const cached = cache.get(mark);
  if (cached) return cached;
  const vocabulary = propertyVocabulary(type, key);
  const counts = index.valuesByKey.get(key);
  const built: Candidate[] = vocabulary.map((value) => ({ value, count: counts?.get(value) ?? 0 }));
  if (counts) {
    const listed = new Set(vocabulary);
    const stored: Candidate[] = [];
    for (const [value, count] of counts) {
      if (listed.has(value) || value === '' || value.length > CANDIDATE_LENGTH_LIMIT || value.includes('\n')) continue;
      stored.push({ value, count });
    }
    stored.sort((a, b) => b.count - a.count || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
    built.push(...stored);
  }
  const result = built.length > 0 ? built : NONE;
  cache.set(mark, result);
  return result;
}
