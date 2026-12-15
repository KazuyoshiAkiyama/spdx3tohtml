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
  // The property of the object in @graph: key itself, or the one that holds the inline element.
  field: string;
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

export function modelMinCount(cls: string, key: string): number {
  return modelBounds(cls).find((bound) => bound.key === key)?.minCount ?? 0;
}

const properties = new Map(CLASS_PROPERTIES);
const schemaRequired = new Map<string, ReadonlySet<string>>();

function requiredBySchema(cls: string): ReadonlySet<string> {
  const known = schemaRequired.get(cls);
  if (known) return known;
  const keys = new Set<string>();
  for (const owner of lineage(cls)) {
    for (const fact of properties.get(owner) ?? []) {
      if (fact.required) keys.add(fact.key);
    }
  }
  schemaRequired.set(cls, keys);
  return keys;
}

export function requiredCount(cls: string, key: string): number {
  const facts = lineage(cls).flatMap((owner) => properties.get(owner) ?? []).filter((fact) => fact.key === key && fact.required);
  return Math.max(modelMinCount(cls, key), ...facts.map((fact) => fact.minItems ?? 1));
}

export function countOf(value: Json | undefined): number {
  if (value === undefined || value === null) return 0;
  return Array.isArray(value) ? value.length : 1;
}

export function objectModelIssues(obj: JsonObject, graphIndex: number, holder?: string): ModelIssue[] {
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
      field: holder ?? bound.key,
      count,
      minCount: bound.minCount,
      ...(bound.maxCount === undefined ? {} : { maxCount: bound.maxCount }),
    });
  }
  // A collection that lists elements names at least one of them as a root.
  // The model states this in words and gives rootElement no minimum.
  if (isKindOf(cls, 'ElementCollection') && parents.has(cls) && countOf(obj['element']) > 0 && countOf(obj['rootElement']) === 0) {
    issues.push({ graphIndex, id: elementId(obj), cls, key: 'rootElement', field: holder ?? 'rootElement', count: 0, minCount: 1 });
  }
  return issues;
}

const issuesByRoot = new WeakMap<JsonObject, ModelIssue[]>();

function inlineElements(top: JsonObject): { holder: string; element: JsonObject }[] {
  const found: { holder: string; element: JsonObject }[] = [];
  const walk = (value: Json, holder: string): void => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item, holder);
      return;
    }
    if (!isJsonObject(value)) return;
    if (typeof value['spdxId'] === 'string') found.push({ holder, element: value });
    for (const child of Object.values(value)) walk(child, holder);
  };
  for (const [key, child] of Object.entries(top)) walk(child, key);
  return found;
}

export function drain<R>(run: Generator<unknown, R>): R {
  for (;;) {
    const step = run.next();
    if (step.done) return step.value;
  }
}

export function checkModelConformance(doc: SpdxDocument): ModelIssue[] {
  return drain(conforming(doc, Infinity));
}

export function* conforming(doc: SpdxDocument, chunk: number): Generator<number, ModelIssue[]> {
  const known = issuesByRoot.get(doc.root);
  if (known) return known;
  const graph = graphOf(doc);
  const issues: ModelIssue[] = [];
  for (let from = 0; from < graph.length; from += chunk) {
    if (from > 0) yield from;
    graph.slice(from, from + chunk).forEach((obj, at) => {
      issues.push(...objectModelIssues(obj, from + at));
      for (const { holder, element } of inlineElements(obj)) issues.push(...objectModelIssues(element, from + at, holder));
    });
  }
  issuesByRoot.set(doc.root, issues);
  return issues;
}
