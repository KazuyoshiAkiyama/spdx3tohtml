import { classProperties } from './catalog.ts';
import { graphOf, type SpdxDocument } from './document.ts';
import type { Json, JsonObject } from './json.ts';
import { folded, needleOf } from './query.ts';

const SUGGESTION_LIMIT = 100;

interface Suggestions {
  shown: readonly Candidate[];
  more: number;
}

export function filterCandidates(candidates: readonly Candidate[], query: string): Suggestions {
  const needle = needleOf(query);
  let matched = candidates;
  if (needle !== '') {
    const starts: Candidate[] = [];
    const contains: Candidate[] = [];
    for (const candidate of candidates) {
      const at = folded(candidate.value).indexOf(needle);
      if (at === 0) starts.push(candidate);
      else if (at > 0) contains.push(candidate);
    }
    matched = [...starts, ...contains];
  }
  const shown = matched.slice(0, SUGGESTION_LIMIT);
  return { shown, more: matched.length - shown.length };
}

export interface Candidate {
  value: string;
  count: number;
}

const CANDIDATE_LENGTH_LIMIT = 200;

const IDENTITY_KEYS = new Set(['spdxId', '@id']);
const NONE: readonly Candidate[] = [];
const known = new WeakMap<JsonObject, Map<string, readonly Candidate[]>>();

export function propertyVocabulary(type: string, key: string): readonly string[] {
  const field = classProperties(type).find((entry) => entry.key === key);
  return field?.kind === 'enum' && !field.many ? field.values ?? [] : [];
}

function isOffered(value: Json | undefined): boolean {
  return typeof value === 'string' && value !== '' && value.length <= CANDIDATE_LENGTH_LIMIT && !value.includes('\n');
}

// Whether propertyCandidates() has an entry for the key, without the count. The answer needs the other objects only
// when the element shown holds a value that is no candidate.
export function hasPropertyCandidates(doc: SpdxDocument, type: string, key: string, shown: string): boolean {
  if (IDENTITY_KEYS.has(key)) return false;
  return isOffered(shown) || propertyVocabulary(type, key).length > 0 || graphOf(doc).some((obj) => {
    const value = obj[key];
    return Array.isArray(value) ? value.some(isOffered) : isOffered(value);
  });
}

export function propertyCandidates(doc: SpdxDocument, type: string, key: string): readonly Candidate[] {
  if (IDENTITY_KEYS.has(key)) return NONE;
  let cache = known.get(doc.root);
  if (!cache) {
    cache = new Map();
    known.set(doc.root, cache);
  }
  const mark = `${type}\0${key}`;
  const cached = cache.get(mark);
  if (cached) return cached;
  const vocabulary = propertyVocabulary(type, key);
  const counts = valueCounts(graphOf(doc), key);
  const built: Candidate[] = vocabulary.map((value) => ({ value, count: counts.get(value) ?? 0 }));
  const listed = new Set(vocabulary);
  const stored: Candidate[] = [];
  for (const [value, count] of counts) {
    if (listed.has(value) || !isOffered(value)) continue;
    stored.push({ value, count });
  }
  stored.sort((a, b) => b.count - a.count || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
  built.push(...stored);
  const result = built.length > 0 ? built : NONE;
  cache.set(mark, result);
  return result;
}

function valueCounts(graph: readonly JsonObject[], key: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const obj of graph) {
    const value = obj[key];
    for (const item of Array.isArray(value) ? value : [value]) {
      if (typeof item === 'string') counts.set(item, (counts.get(item) ?? 0) + 1);
    }
  }
  return counts;
}
