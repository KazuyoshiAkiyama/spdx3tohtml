import { classFields } from './catalog.ts';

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

const NONE: readonly string[] = [];

// The values to offer while a property of a class is edited: the vocabulary
// of a single-valued enum property, in the order of the schema. The list is
// an aid, and a value outside it can still be stored.
export function propertyCandidates(type: string, key: string): readonly string[] {
  const field = classFields(type).find((entry) => entry.key === key);
  return field?.kind === 'enum' && !field.many ? field.values ?? NONE : NONE;
}
