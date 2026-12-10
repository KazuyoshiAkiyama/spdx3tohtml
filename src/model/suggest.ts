import { classFields } from './catalog.ts';
import type { SpdxDocument } from './document.ts';
import { documentIndex, type DocumentIndex } from './index.ts';

// The most candidates a list shows. Typing narrows a longer list.
export const SUGGESTION_LIMIT = 100;

export interface Suggestions {
  shown: readonly string[];
  // The number of matching candidates that the limit left out.
  more: number;
}

// The candidates that a typed text leaves, compared without case. An empty
// text leaves them all in the order given. Otherwise the candidates that
// start with the text come first and those that only contain it follow, each
// group in the order given.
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

// A value to offer, with the number of times the document stores it under
// the property. A value of a vocabulary that the document does not use has
// a count of zero.
export interface Candidate {
  value: string;
  count: number;
}

// A longer text is prose, not a value to choose again.
export const CANDIDATE_LENGTH_LIMIT = 200;

// An identifier names one object, so the identifiers in use are not offered.
const IDENTITY_KEYS = new Set(['spdxId', '@id']);
const NONE: readonly Candidate[] = [];
const known = new WeakMap<DocumentIndex, Map<string, readonly Candidate[]>>();

// The vocabulary of a single-valued enum property, in the order of the
// schema. Another property has none.
export function propertyVocabulary(type: string, key: string): readonly string[] {
  const field = classFields(type).find((entry) => entry.key === key);
  return field?.kind === 'enum' && !field.many ? field.values ?? [] : [];
}

// The values to offer while a property of a class is edited. The vocabulary
// of a single-valued enum property comes first, in the order of the schema.
// The values that the document already stores under the property follow,
// the most frequent first and equally frequent ones in code order. A text of
// several lines and a long text are left out. The list is an aid, and a
// value outside it can still be stored.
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
