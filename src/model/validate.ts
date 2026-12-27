import type { ErrorObject, ValidateFunction } from 'ajv';
import { graphOf, type SpdxDocument } from './document.ts';
import type { JsonObject } from './json.ts';
import { RELATIONSHIP_TYPES } from './schema-facts.generated.ts';
import { modelIssuesOf, type ModelIssue } from './conformance.ts';

export interface ValidationIssue {
  instancePath: string;
  message: string;
  graphIndex: number | null;
  // The property of the object in @graph, or of the root, that holds the cause.
  field: string | null;
}

export interface Findings {
  issues: readonly ValidationIssue[];
  modelIssues: readonly ModelIssue[];
}

// The document as the validation reads it. Another root object stands for another state of the document.
export interface ValidationSource {
  root: JsonObject;
  // The members of @graph in their order, `size` at a time. A document without members gives one empty list.
  members(size: number): Iterable<readonly JsonObject[]>;
}

export const sourceOf = (doc: SpdxDocument): ValidationSource => ({
  root: doc.root,
  * members(size) {
    const graph = graphOf(doc);
    for (let from = 0; from === 0 || from < graph.length; from += size) yield graph.slice(from, from + size);
  },
});

const findingsByRoot = new WeakMap<JsonObject, Findings>();

const IN_GRAPH = /^\/@graph\/(\d+)/;

// The schema checks each member by itself, so a part of @graph gives the errors of the whole at shifted indexes.
export function* findingsInChunks({ root, members }: ValidationSource, chunk: number, loadValidator: () => ValidateFunction): Generator<void, Findings> {
  const known = findingsByRoot.get(root);
  if (known) return known;
  const validateSpdx = loadValidator();
  const inGraph: ValidationIssue[] = [];
  const atRoot: ValidationIssue[] = [];
  const modelIssues: ModelIssue[] = [];
  let from = 0;
  for (const part of members(chunk)) {
    const errors = validateSpdx({ ...root, '@graph': part }) ? [] : validateSpdx.errors ?? [];
    const found = errors.map((error) => toIssue(error, from));
    const specific = new Set<number>();
    for (const issue of found) {
      if (issue.graphIndex !== null && !isWrapperError(issue)) specific.add(issue.graphIndex);
    }
    for (const issue of found) {
      if (issue.graphIndex === null) atRoot.push(issue);
      else if (!specific.has(issue.graphIndex) || !isWrapperError(issue)) inGraph.push(issue);
    }
    for (const issue of modelIssuesOf(part, from)) modelIssues.push(issue);
    from += part.length;
    yield;
  }
  const ofRoot = inGraph.length === 0 ? atRoot : atRoot.filter((issue) => !isWrapperError(issue) && !isRepeatedGraphError(issue));
  const findings = { issues: unique([...inGraph, ...ofRoot]), modelIssues };
  findingsByRoot.set(root, findings);
  return findings;
}

export function relationshipTypeValues(): string[] {
  return [...RELATIONSHIP_TYPES];
}

const DETAIL_PARAMS = ['unevaluatedProperty', 'missingProperty', 'additionalProperty', 'allowedValues', 'allowedValue', 'pattern'] as const;

function toIssue(error: ErrorObject, from: number): ValidationIssue {
  const at = IN_GRAPH.exec(error.instancePath);
  const below = error.instancePath.slice(at?.[0].length ?? 0);
  const graphIndex = at ? Number(at[1]) + from : null;
  return {
    instancePath: at ? `/@graph/${graphIndex}${below}` : below,
    message: describe(error),
    graphIndex,
    field: below.split('/', 2)[1]?.replaceAll('~1', '/').replaceAll('~0', '~') ?? namedProperty(error.params),
  };
}

function describe(error: ErrorObject): string {
  const message = error.message ?? error.keyword;
  const params: unknown = error.params;
  if (typeof params !== 'object' || params === null) return message;
  for (const name of DETAIL_PARAMS) {
    if (!Object.hasOwn(params, name)) continue;
    const value: unknown = Reflect.get(params, name);
    const shown = typeof value === 'string' ? value : JSON.stringify(value);
    if (shown === undefined || message.includes(shown)) continue;
    return `${message}: ${shown}`;
  }
  return message;
}

function unique(issues: ValidationIssue[]): ValidationIssue[] {
  const seen = new Set<string>();
  return issues.filter((issue) => {
    const mark = `${issue.instancePath}\0${issue.message}`;
    if (seen.has(mark)) return false;
    seen.add(mark);
    return true;
  });
}

// An error inside @graph leaves @graph unevaluated at the root, so the root
// repeats it in this form.
function isRepeatedGraphError(issue: ValidationIssue): boolean {
  return issue.instancePath === '' && issue.message === 'must NOT have unevaluated properties: @graph';
}

const WRAPPER_ERROR = /^must match "(?:then|else|if)" schema$|^must match a schema in anyOf$|^must match exactly one schema in oneOf$|^must be equal to constant: Not a /;

function isWrapperError(issue: ValidationIssue): boolean {
  return WRAPPER_ERROR.test(issue.message);
}

const FIELD_PARAMS = ['missingProperty', 'unevaluatedProperty', 'additionalProperty'] as const;

function namedProperty(params: unknown): string | null {
  if (typeof params !== 'object' || params === null) return null;
  for (const name of FIELD_PARAMS) {
    const value: unknown = Reflect.get(params, name);
    if (typeof value === 'string') return value;
  }
  return null;
}
