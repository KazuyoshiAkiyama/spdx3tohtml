import { classProperties, PALETTE_CLASSES, type ClassProperty } from '../src/model/catalog.ts';
import { isKindOf, primaryType } from '../src/model/classify.ts';
import { assignRelationships, createElement, createRelationship, deleteReferrers, removeElementCascade, removeProperty, rootCandidates, setProperty } from '../src/model/edit.ts';
import { elementId, graphOf, isRelatable, type SpdxDocument } from '../src/model/document.ts';
import type { Json, JsonObject } from '../src/model/json.ts';
import { legalRelationshipClasses, legalRelationshipTypes } from '../src/model/relationship-rules.ts';
import type { Edit } from './support/today.ts';

const NOW = '2026-01-01T00:00:00Z';

export interface Random {
  next(): number;
  int(below: number): number;
  pick<T>(items: readonly T[]): T | undefined;
  id(): string;
}

export function makeRandom(seed: number): Random {
  let state = seed >>> 0;
  let issued = 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  const int = (below: number): number => Math.floor(next() * below);
  return {
    next,
    int,
    pick: (items) => items[int(items.length)],
    id: () => `urn:spdx:random-edit:${seed}:${(issued += 1)}`,
  };
}

// An edit as test/expected/ keeps it. A paste names what it copies: places in the document as it was read, or as it is.
export type KeptEdit = Exclude<Edit, { do: 'paste' }> | { do: 'paste'; of: 'first' | 'now'; places: number[] };

export interface Applied {
  document: SpdxDocument;
  touched: string[];
  // The edits that give the document again, apart from the new identifiers.
  kept: KeptEdit[];
  // What setProperty or removeProperty was asked to write. No value: the property was removed.
  set?: { at: number; key: string; value?: Json };
  removed?: number;
}

type Choose = (doc: SpdxDocument, random: Random) => Applied | null;

function relatable(doc: SpdxDocument): number[] {
  return graphOf(doc).flatMap((obj, index) => (isRelatable(obj) ? [index] : []));
}

function objectAt(doc: SpdxDocument, index: number): JsonObject {
  const obj = graphOf(doc)[index];
  if (!obj) throw new Error(`No element at ${index}`);
  return obj;
}

function idAt(doc: SpdxDocument, index: number): string {
  return elementId(objectAt(doc, index)) ?? '';
}

function added(before: SpdxDocument, after: SpdxDocument): string[] {
  const known = new Set(graphOf(before).map((obj) => elementId(obj)));
  return graphOf(after).flatMap((obj) => {
    const id = elementId(obj);
    return id === undefined || known.has(id) ? [] : [id];
  });
}

function some<T>(random: Random, items: readonly T[], most: number): T[] {
  const chosen = new Set<T>();
  for (let count = 1 + random.int(most); count > 0; count -= 1) {
    const item = random.pick(items);
    if (item !== undefined) chosen.add(item);
  }
  return [...chosen];
}

export function countOf(doc: SpdxDocument, cls: string): number {
  return graphOf(doc).filter((obj) => primaryType(obj) === cls).length;
}

const AWKWARD = [
  'quote " backslash \\ slash / apostrophe \'',
  'line\nbreak\ttab',
  '<b>&amp; </script>',
  '日本語 üñí 😀   ',
  ' padded  spaces ',
  '{"a":[1]}',
  '__proto__',
  'null',
];

function scalarValue(field: ClassProperty, random: Random): Json {
  switch (field.kind) {
    case 'uri':
      return `https://example.org/r/${random.int(1000)}`;
    case 'dateTime':
      return new Date(Date.UTC(2020, 0, 1) + random.int(1e9) * 1000).toISOString().replace(/\.\d+Z$/, 'Z');
    case 'enum':
      return random.pick(field.values ?? []) ?? '';
    case 'number':
      return (field.minimum ?? 0) + random.int(400) / 4;
    case 'integer':
      return (field.minimum ?? 0) + random.int(100);
    case 'boolean':
      return random.next() < 0.5;
    default:
      return PATTERNED[field.key] ?? random.pick(AWKWARD) ?? '';
  }
}

// classProperties does not contain the pattern that the schema sets on a string property.
const PATTERNED: Record<string, string> = { simplelicensing_licenseListVersion: '3.21.0', contentType: 'text/plain' };

const SCALAR_KINDS = ['string', 'uri', 'dateTime', 'enum', 'number', 'integer', 'boolean'];

function create(doc: SpdxDocument, random: Random, about: boolean): Applied | null {
  const type = random.pick(PALETTE_CLASSES);
  const selected = about ? random.pick(relatable(doc)) : undefined;
  if (type === undefined || (about && selected === undefined)) return null;
  const next = createElement(doc, { type, name: `New ${type}`, now: NOW, ...(selected === undefined ? {} : { about: selected }) }, random.id);
  return { document: next, touched: added(doc, next), kept: [{ do: 'create', type, name: `New ${type}`, ...(selected === undefined ? {} : { about: selected }) }] };
}

// Left out on purpose: edits that the page allows and that make the document
// invalid or leave a reference dangling (removing a required property or the
// import map, free text of the wrong form, "leave the references" in the
// delete dialog, changing an spdxId, and a delete that takes an SpdxDocument or
// the last CreationInfo with it).
export const EDITS: Record<string, Choose> = {
  create: (doc, random) => create(doc, random, false),
  createAbout: (doc, random) => create(doc, random, true),

  relate(doc, random) {
    const indexes = relatable(doc);
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const source = random.pick(indexes);
      const target = random.pick(indexes);
      const choice = source === undefined || target === undefined ? undefined : random.pick(legalRelationshipClasses(doc, source, target));
      const type = choice && random.pick(choice.types);
      if (source === undefined || target === undefined || !choice || !type) continue;
      const input = { from: idAt(doc, source), to: [idAt(doc, target)], relationshipType: type, type: choice.cls };
      const next = createRelationship(doc, input, random.id);
      return { document: next, touched: added(doc, next), kept: [{ do: 'relate', ...input }] };
    }
    return null;
  },

  assign(doc, random) {
    const indexes = relatable(doc);
    const target = random.pick(indexes);
    if (target === undefined) return null;
    const direction = random.next() < 0.5 ? 'out' : 'in';
    const legal = (index: number): string[] => (direction === 'out' ? legalRelationshipTypes(doc, index, target) : legalRelationshipTypes(doc, target, index));
    const chosen = some(random, indexes.filter((index) => index !== target), 4);
    const relationshipType = random.pick(chosen.flatMap(legal));
    if (relationshipType === undefined) return null;
    const request = { selected: chosen.filter((index) => legal(index).includes(relationshipType)), target, relationshipType, direction } as const;
    const result = assignRelationships(doc, request, random.id);
    return result.created === 0 ? null : { document: result.document, touched: added(doc, result.document), kept: [{ do: 'assign', ...request }] };
  },

  delete(doc, random) {
    const index = random.pick(relatable(doc));
    if (index === undefined) return null;
    const withReferrers = deleteReferrers(doc, index).length > 0;
    const result = removeElementCascade(doc, index, withReferrers);
    const kept: KeptEdit[] = [{ do: 'delete', at: index, withReferrers }];
    let next = result.document;
    if (countOf(next, 'SpdxDocument') < countOf(doc, 'SpdxDocument') || countOf(next, 'CreationInfo') === 0) return null;
    for (const at of result.withoutRootElement) {
      const collection = graphOf(next)[at];
      const candidates = collection ? rootCandidates(next, collection).map((candidate) => candidate.id) : [];
      if (candidates.length === 0) continue;
      const value = some(random, candidates, candidates.length);
      next = setProperty(next, at, 'rootElement', value);
      kept.push({ do: 'set', at, key: 'rootElement', value });
    }
    return { document: next, touched: [idAt(doc, index)], kept, removed: index };
  },

  setScalar(doc, random) {
    const index = random.pick(relatable(doc));
    const obj = index === undefined ? undefined : objectAt(doc, index);
    const field = obj && random.pick(classProperties(primaryType(obj)).filter((entry) => !entry.many && SCALAR_KINDS.includes(entry.kind) && entry.key !== 'spdxId'));
    if (index === undefined || !field) return null;
    const value = scalarValue(field, random);
    return { document: setProperty(doc, index, field.key, value), touched: [idAt(doc, index)], kept: [{ do: 'set', at: index, key: field.key, value }], set: { at: index, key: field.key, value } };
  },

  setRef(doc, random) {
    const index = random.pick(relatable(doc));
    const obj = index === undefined ? undefined : objectAt(doc, index);
    const field = obj && random.pick(classProperties(primaryType(obj)).filter((entry) => entry.kind === 'ref' && entry.key !== 'creationInfo'));
    if (index === undefined || !field) return null;
    const outside = graphOf(doc).some((item) => isKindOf(primaryType(item), 'SpdxDocument'));
    const targets = graphOf(doc).flatMap((item) => {
      const type = primaryType(item);
      const fits = isKindOf(type, field.of ?? 'Element') && !(field.key === 'rootElement' && isKindOf(type, 'SpdxDocument'));
      return fits && isRelatable(item) ? [elementId(item) ?? ''] : [];
    });
    const values = new Set<string>();
    for (let count = field.many ? Math.max(field.least, 1) + random.int(3) : 1; count > 0 || values.size < field.least; count -= 1) {
      if (count < -20) return null;
      const value = outside && (random.next() < 0.2 || targets.length === 0) ? `https://example.org/outside/${random.int(100)}` : random.pick(targets);
      if (value !== undefined) values.add(value);
    }
    if (values.size === 0) return null;
    const value = field.many ? [...values] : [...values][0] ?? '';
    return { document: setProperty(doc, index, field.key, value), touched: [idAt(doc, index)], kept: [{ do: 'set', at: index, key: field.key, value }], set: { at: index, key: field.key, value } };
  },

  removeProperty(doc, random) {
    const index = random.pick(relatable(doc));
    const obj = index === undefined ? undefined : objectAt(doc, index);
    const fields = obj ? classProperties(primaryType(obj)) : [];
    const key = obj && random.pick(Object.keys(obj).filter((name) => !['type', 'spdxId', 'import'].includes(name) && !fields.some((field) => field.key === name && field.required)));
    if (index === undefined || key === undefined) return null;
    return { document: removeProperty(doc, index, key), touched: [idAt(doc, index)], kept: [{ do: 'removeProperty', at: index, key }], set: { at: index, key } };
  },
};

export function chooseRename(doc: SpdxDocument, random: Random): KeptEdit | null {
  const at = random.int(graphOf(doc).length);
  const key = (['spdxId', '@id'] as const).find((name) => typeof graphOf(doc)[at]?.[name] === 'string');
  return key ? { do: 'set', at, key, value: `${key === '@id' ? '_:' : 'https://example.org/'}renamed-${random.int(1e6)}` } : null;
}

// Any element, and also with its referrers left as they are, which EDITS leaves out.
export function chooseDelete(doc: SpdxDocument, random: Random): KeptEdit | null {
  const count = graphOf(doc).length;
  return count === 0 ? null : { do: 'delete', at: random.int(count), withReferrers: random.next() < 0.5 };
}

export function choosePaste(first: SpdxDocument, doc: SpdxDocument, random: Random): KeptEdit {
  const of = random.next() < 0.5 ? 'first' : 'now';
  return { do: 'paste', of, places: some(random, relatable(of === 'first' ? first : doc), 4) };
}

export function nextEdit(doc: SpdxDocument, random: Random): { name: string; applied: Applied } | null {
  const names = Object.keys(EDITS);
  while (names.length > 0) {
    const [name] = names.splice(random.int(names.length), 1);
    const applied = name === undefined ? null : EDITS[name]?.(doc, random) ?? null;
    if (name !== undefined && applied && applied.document !== doc) return { name, applied };
  }
  return null;
}
