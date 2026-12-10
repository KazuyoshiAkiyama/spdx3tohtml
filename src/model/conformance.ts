import { isKindOf, primaryType } from './classify.ts';
import { elementId, graphOf, type SpdxDocument } from './document.ts';
import { isJsonObject, type Json, type JsonObject } from './json.ts';
import { MODEL_CARDINALITY_UPDATES } from './model-cardinality.generated.ts';
import { CLASS_PARENTS, CLASS_PROPERTIES } from './schema-facts.generated.ts';

// The cardinality that the SPDX 3 model sets on a property a class inherits,
// which the JSON Schema does not carry.
export interface ModelBound {
  key: string;
  minCount: number;
  maxCount?: number;
}

export interface ModelIssue {
  graphIndex: number;
  id: string | undefined;
  cls: string;
  key: string;
  count: number;
  minCount: number;
  maxCount?: number;
}

const parents = new Map<string, readonly string[]>(CLASS_PARENTS);
const updates = new Map(MODEL_CARDINALITY_UPDATES);
const boundCache = new Map<string, readonly ModelBound[]>();

function lineage(name: string): string[] {
  const ordered: string[] = [];
  const queue = [name];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined || ordered.includes(current)) continue;
    ordered.push(current);
    queue.push(...(parents.get(current) ?? []));
  }
  return ordered;
}

// The updates of a class and of its ancestors. Where two classes of the
// lineage update one property, the larger minimum and the smaller maximum hold.
export function modelBounds(cls: string): readonly ModelBound[] {
  const known = boundCache.get(cls);
  if (known) return known;
  const merged = new Map<string, ModelBound>();
  if (parents.has(cls)) {
    for (const owner of lineage(cls)) {
      for (const update of updates.get(owner) ?? []) {
        const held = merged.get(update.key) ?? { key: update.key, minCount: 0 };
        const maxCount = least(held.maxCount, update.maxCount);
        merged.set(update.key, {
          key: update.key,
          minCount: Math.max(held.minCount, update.minCount ?? 0),
          ...(maxCount === undefined ? {} : { maxCount }),
        });
      }
    }
  }
  const bounds = [...merged.values()];
  boundCache.set(cls, bounds);
  return bounds;
}

function least(left: number | undefined, right: number | undefined): number | undefined {
  if (left === undefined) return right;
  if (right === undefined) return left;
  return Math.min(left, right);
}

// How many values of a property the model requires of a class: 0 when the
// model leaves the property as the schema has it.
export function modelMinCount(cls: string, key: string): number {
  return modelBounds(cls).find((bound) => bound.key === key)?.minCount ?? 0;
}

const schemaRequired = new Map<string, ReadonlySet<string>>();

// The properties the schema itself requires of a class. The check leaves a
// missing one to the schema validation, so one mistake is reported once.
function requiredBySchema(cls: string): ReadonlySet<string> {
  const known = schemaRequired.get(cls);
  if (known) return known;
  const properties = new Map(CLASS_PROPERTIES);
  const keys = new Set<string>();
  for (const owner of lineage(cls)) {
    for (const fact of properties.get(owner) ?? []) {
      if (fact.required) keys.add(fact.key);
    }
  }
  schemaRequired.set(cls, keys);
  return keys;
}

// The model counts values: an absent property and null are none, a list is
// its items, and any other value is one.
function countOf(value: Json | undefined): number {
  if (value === undefined || value === null) return 0;
  return Array.isArray(value) ? value.length : 1;
}

export function objectModelIssues(obj: JsonObject, graphIndex: number): ModelIssue[] {
  const cls = primaryType(obj);
  const issues: ModelIssue[] = [];
  for (const bound of modelBounds(cls)) {
    const count = countOf(obj[bound.key]);
    const short = count < bound.minCount && !(count === 0 && requiredBySchema(cls).has(bound.key));
    const over = bound.maxCount !== undefined && count > bound.maxCount;
    if (!short && !over) continue;
    issues.push({
      graphIndex,
      id: elementId(obj),
      cls,
      key: bound.key,
      count,
      minCount: bound.minCount,
      ...(bound.maxCount === undefined ? {} : { maxCount: bound.maxCount }),
    });
  }
  // A collection that lists elements names at least one of them as a root.
  // The model states this in words and gives rootElement no minimum.
  if (isKindOf(cls, 'ElementCollection') && parents.has(cls) && countOf(obj['element']) > 0 && countOf(obj['rootElement']) === 0) {
    issues.push({ graphIndex, id: elementId(obj), cls, key: 'rootElement', count: 0, minCount: 1 });
  }
  return issues;
}

const issuesByRoot = new WeakMap<JsonObject, ModelIssue[]>();

// The elements written inline inside a top-level object, at any depth, in
// document order. An inline element is an object with a string spdxId.
function inlineElements(top: JsonObject): JsonObject[] {
  const found: JsonObject[] = [];
  const walk = (value: Json): void => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (!isJsonObject(value)) return;
    if (typeof value['spdxId'] === 'string') found.push(value);
    walkChildren(value);
  };
  const walkChildren = (obj: JsonObject): void => {
    for (const key of Object.keys(obj)) {
      const child = obj[key];
      if (child !== undefined) walk(child);
    }
  };
  walkChildren(top);
  return found;
}

// Every property of every object of the graph, and of every element written
// inline inside one, that falls outside the cardinality the model sets for
// its class. An issue of an inline element carries the graph index of the
// top-level object that encloses it.
export function checkModelConformance(doc: SpdxDocument): ModelIssue[] {
  const known = issuesByRoot.get(doc.root);
  if (known) return known;
  const issues = graphOf(doc).flatMap((obj, index) => [
    ...objectModelIssues(obj, index),
    ...inlineElements(obj).flatMap((inline) => objectModelIssues(inline, index)),
  ]);
  issuesByRoot.set(doc.root, issues);
  return issues;
}
